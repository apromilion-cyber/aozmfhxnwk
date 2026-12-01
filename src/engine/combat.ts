/**
 * 턴제 전투 진행: 시작·메뉴·플레이어와 적의 차례.
 * 계산은 `combat-math.ts`, 위협도는 `threat.ts`, 끝맺음은 `combat-end.ts`. 바깥에서는 이 모듈로 가져다 쓴다.
 */
import { dropCargo } from './goods.js';
import { foeChooseArt, matchup, resolveAttack } from './combat-math.js';
import { defeatEnemy, endOfRound, HEAVY_HIT, LOW_HP, playerDies } from './combat-end.js';
import { assessThreat, groupWarning, threatNotes, type Threat } from './threat.js';
import type { Content, MartialArt } from '../content/schema.js';
import {
  armorValue,
  foeArmor,
  foeEvasion,
  foeWeaponBonus,
  attackArts,
  effectiveStats,
  evasion,
  maxHp,
  maxInternal,
  AFFINITY_MARK,
  artMultiplier,
  heartAffinity,
  heartArt,
  weaponBonus,
} from './character.js';
import { companionFalls } from './companions.js';
import type { Ctx } from './context.js';
import { gainArtExp } from './growth.js';
import { boutLost } from './events.js';
import { addInjury } from './injury.js';
import {
  breakCharge,
  chargingEnemies,
  patternTurn,
  phaseFoe,
  phasePower,
  takeBig,
  updatePhase,
} from './pattern.js';
import {
  combatAllies,
  fighterLabel,
  firstEnemy,
  groupRoster,
  isGroupCombat,
  newFighter,
} from './combat-participants.js';
import {
  applyOnHit,
  consumeStun,
  narrateGroupStrike,
  narrateMatchup,
  npcStrike,
} from './combat-strike.js';
import {
  formationActs,
  formationLines,
  formationGuard,
  formationPower,
  onEnemyStruck,
  startFormation,
} from './formation.js';
import type { CombatState, FighterState, Foe, Player } from './state.js';

const THREAT_TEXT: Record<Threat, string> = {
  trivial: '상대의 기세가 약하다. 어렵지 않게 제압할 수 있겠다.',
  even: '팽팽한 기세가 맞부딪힌다. 해볼 만한 상대다.',
  dangerous: '상대의 기세가 심상치 않다. 방심하면 목숨이 위태롭다.',
  deadly: '숨이 막힐 듯한 살기! 지금의 나로서는 감당할 수 없는 상대다. 도주를 고려하라.',
};

/** 생애 수정자(천겁 등)에 따른 적 강화 배율 */
export function foeScale(ctx: Ctx): number {
  return ctx.s.run.modifiers.reduce(
    (m, id) => m * (ctx.c.legacy.modifiers.find((x) => x.id === id)?.foeScale ?? 1),
    1,
  );
}

function scaleFoe(foe: Foe, k: number): Foe {
  if (k === 1) return foe;
  return {
    ...foe,
    maxHp: Math.round(foe.maxHp * k),
    stats: { ...foe.stats, str: Math.round(foe.stats.str * k) },
  };
}

export function startCombat(
  ctx: Ctx,
  rawFoe: Foe,
  options: { reinforcements?: Foe[]; solo?: boolean; formation?: string } = {},
): void {
  const scale = foeScale(ctx);
  const foe = scaleFoe(rawFoe, scale);
  const reinforcements = (options.reinforcements ?? []).map((enemy) => scaleFoe(enemy, scale));
  ctx.s.status = 'combat';
  const combat: CombatState = {
    allies: combatAllies(ctx, [foe, ...reinforcements], options.solo ?? false),
    enemies: [newFighter(foe), ...reinforcements.map(newFighter)],
    round: 1,
    bout: null,
    revenge: null,
  };
  ctx.s.combat = combat;
  const p = ctx.s.player;
  if (reinforcements.length) {
    ctx.say('⚔ 적 무리와 교전한다.');
    for (const enemy of combat.enemies) {
      ctx.say(
        ...threatNotes(p, enemy.snapshot, ctx.c).map(
          (note) => `  · ${fighterLabel(combat, enemy)}: ${note}`,
        ),
      );
    }
  } else {
    ctx.say(
      `⚔ 【${foe.name}】 — ${foe.description}`,
      `  ${THREAT_TEXT[assessThreat(p, foe, ctx.c)]}`,
      ...threatNotes(p, foe, ctx.c).map((n) => `  · ${n}`),
    );
  }
  if (options.formation && reinforcements.length) startFormation(ctx, combat, options.formation);
  ctx.say(...combatMenu(p, ctx.c, combat));
}

const MARK = (m: number) => (m > 1 ? '▲' : m < 1 ? '▼' : '');

export function combatMenu(p: Player, c: Content, combat: CombatState | null = null): string[] {
  const multipleEnemies = (combat?.enemies.length ?? 0) > 1;
  const stance = multipleEnemies ? null : (combat?.enemies[0].stance ?? null);
  const arts = attackArts(p, c)
    .map(
      ({ art, stage }, i) =>
        `${i + 1}.${art.name}${MARK(matchup(c, art.style, stance))}${AFFINITY_MARK[heartAffinity(p, c, art)]}(${art.style} ${stage}성, 내력 ${art.internalCost})`,
    )
    .join('  ');
  const lines = combat && isGroupCombat(combat) ? groupRoster(combat) : [];
  if (combat && multipleEnemies) lines.push(groupWarning(p, combat, c));
  if (combat) lines.push(...formationLines(c, combat));
  for (const enemy of combat ? chargingEnemies(combat) : [])
    lines.push(
      `‼ ${fighterLabel(combat!, enemy)}이(가) 기를 모으는 중이다. 다음 차례에 큰 초식이 온다.`,
    );
  if (combat && combat.allies.length > 1 && c.balance.companionsEnabled)
    lines.push('⚠ 동료는 기혈이 다하면 이 생애 동안 다시 살아나지 않는다.');
  lines.push(`초식: ${arts}`);
  if (stance) lines.push(`상대 자세: ${stance} (▲ 상극으로 깨뜨림 · ▼ 상대 자세에 막힘)`);
  const heart = heartArt(p, c);
  if (heart)
    lines.push(
      `심법: ${heart.name}[${heart.nature}] (◎ 같은 성질 · ○ 무난 · ✕ 상극: 위력이 줄고 내상 위험)`,
    );
  const attack = multipleEnemies ? '공격 [적 번호] [초식 번호 생략 가능](a)' : '공격 [번호](a)';
  const combo =
    combat && livingAllies(combat).length > 0
      ? ` · 협공 [적 번호] [초식](co, 내력 +${c.balance.combo.internalCost})`
      : '';
  lines.push(`명령: ${attack}${combo} · 방어(d) · 도주(f) · 사용 [번호](u) · 상태(st)`);
  return lines;
}

/**
 * 플레이어가 기절해 있으면 행동을 잃고 상대 차례로 넘어간다.
 * 호출자(step)는 true 를 받으면 명령을 처리하지 않는다.
 */
export function playerStunned(ctx: Ctx): boolean {
  const combat = ctx.s.combat;
  if (!combat || !consumeStun(ctx, combat.allies[0].status, ctx.s.player.name)) return false;
  foeTurn(ctx, false);
  return true;
}

function livingAllies(combat: CombatState): FighterState[] {
  const [, ...allies] = combat.allies;
  return allies.filter((ally) => ally.hp > 0);
}

/**
 * 동료가 먼저 돕고, 살아 있는 적이 번호 순으로 공격한다 (차륜진이면 나선 한 명만).
 * 협공으로 동료가 이미 친 라운드면(alliesActed) 동료는 다시 치지 않는다.
 */
export function foeTurn(ctx: Ctx, defending: boolean, alliesActed = false): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const [, ...allies] = combat.allies;
  for (const ally of alliesActed ? [] : allies) {
    const enemy = firstEnemy(combat);
    if (!enemy) return false;
    if (ally.hp <= 0) continue;
    npcStrike(ctx, combat, ally, enemy);
    if (enemy.hp <= 0) defeatEnemy(ctx, enemy);
    if (!ctx.s.combat) return false;
  }

  for (const [index, enemy] of combat.enemies.entries()) {
    if (enemy.hp <= 0 || !formationActs(ctx.c, combat, enemy)) continue;
    updatePhase(ctx, combat, enemy);
    breakCharge(ctx, combat, enemy);
    const turn = enemy.status.stunned ? 'normal' : patternTurn(ctx, combat, enemy);
    if (turn === 'charge') continue;
    const big = turn === 'release' ? takeBig(ctx, combat, enemy) : undefined;
    const targets = [null, ...allies.filter((ally) => ally.hp > 0)];
    const target = big ? null : targets[index % targets.length];
    if (target) {
      npcStrike(ctx, combat, enemy, target);
      if (target.hp <= 0) companionFalls(ctx, target);
      continue;
    }
    if (strikePlayer(ctx, combat, enemy, defending, big)) return true;
    if (ctx.s.player.hp <= 0) {
      combat.round += 1;
      return playerDies(ctx, enemy.snapshot.name, enemy.snapshot);
    }
  }
  combat.round += 1;
  return endOfRound(ctx);
}

function strikePlayer(
  ctx: Ctx,
  combat: CombatState,
  enemy: FighterState,
  defending: boolean,
  big?: { art: MartialArt; power: number },
): boolean {
  const player = combat.allies[0];
  const foe = enemy.snapshot;
  const p = ctx.s.player;
  const name = fighterLabel(combat, enemy);
  if (consumeStun(ctx, enemy.status, name)) return false;
  const art =
    big?.art ?? foeChooseArt(phaseFoe(ctx.c, enemy), enemy.internalEnergy, player.stance, ctx.c);
  enemy.internalEnergy -= art.internalCost;
  const m = matchup(ctx.c, art.style, player.stance);
  enemy.stance = art.style;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: foe.stats,
    defender: effectiveStats(p, ctx.c),
    defenderEvasion: evasion(p, ctx.c),
    art,
    stage: foe.artStage,
    defending,
    multiplier: m * formationPower(ctx.c, combat) * phasePower(ctx.c, enemy) * (big?.power ?? 1),
    armor: armorValue(p, ctx.c),
    bonus: foeWeaponBonus(foe.gear, ctx.c, art),
  });
  const max = maxHp(p, ctx.c);
  const after = p.hp - out.damage;
  const vars = {
    attacker: foe.name,
    art: art.name,
    dmg: out.damage,
    style: art.style,
    heavy: out.damage >= max * HEAVY_HIT,
    low: after > 0 && after <= max * LOW_HP,
    lethal: after <= 0,
    defending,
  };
  if (out.hit) narrateMatchup(ctx, m, { art: art.name, target: p.name, stance: player.stance });
  if (isGroupCombat(combat)) narrateGroupStrike(ctx, out, name, p.name, art.name);
  else ctx.narrate(out.hit ? (out.crit ? 'enemyCrit' : 'enemyHit') : 'enemyMiss', vars);
  if (!out.hit) return false;
  p.hp = Math.max(0, after);
  return p.hp > 0 && applyOnHit(ctx, art, { name: p.name, status: player.status }, enemy);
}

/**
 * 주인공의 공격. 협공(combo)이면 살아 있는 동료가 먼저 같은 적을 치고, 한 명이라도 맞히면
 * 주인공의 초식 위력이 `balance.combo.bonus`배가 된다. 협공은 내력을 더 쓴다 (M16.4).
 */
export function playerAttack(ctx: Ctx, index: number, target?: number, combo = false): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const p = ctx.s.player;
  let enemy = target === undefined ? firstEnemy(combat) : combat.enemies[target];
  if (!enemy || enemy.hp <= 0) {
    ctx.say('공격할 수 있는 적 번호가 아니다.', ...combatMenu(p, ctx.c, combat));
    return;
  }
  const choice = attackArts(p, ctx.c)[index];
  if (!choice) {
    ctx.say('그런 초식은 없다.', ...combatMenu(p, ctx.c, combat));
    return;
  }
  const { art, stage } = choice;
  const partners = combo ? livingAllies(combat) : [];
  if (combo && !partners.length) {
    ctx.say('함께 협공할 동료가 없다.', ...combatMenu(p, ctx.c, combat));
    return; // 턴 소모 없음
  }
  const cost = art.internalCost + (combo ? ctx.c.balance.combo.internalCost : 0);
  if (p.internalEnergy < cost) {
    ctx.say(
      `내력이 부족해 ${combo ? '협공으로 ' : ''}${art.name}을(를) 펼칠 수 없다. (내력 ${p.internalEnergy}/${cost})`,
    );
    return; // 턴 소모 없음
  }
  if (isGroupCombat(combat) && playerStunned(ctx)) return;
  p.internalEnergy -= cost;
  let comboLanded = false;
  for (const ally of partners) {
    if (enemy.hp <= 0) break;
    comboLanded = npcStrike(ctx, combat, ally, enemy) || comboLanded;
    if (enemy.hp <= 0) defeatEnemy(ctx, enemy);
    if (!ctx.s.combat) return;
  }
  if (enemy.hp <= 0) {
    const next = firstEnemy(combat);
    if (!next) return;
    enemy = next;
    comboLanded = false;
  }
  const player = combat.allies[0];
  const foe = enemy.snapshot;
  const name = fighterLabel(combat, enemy);
  if (comboLanded)
    ctx.narrate('comboStrike', {
      allies: partners.map((ally) => ally.snapshot.name).join('와(과) '),
      target: name,
      art: art.name,
    });
  const m = matchup(ctx.c, art.style, enemy.stance);
  player.stance = art.style;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: effectiveStats(p, ctx.c),
    defender: foe.stats,
    defenderEvasion: foeEvasion(foe.gear, ctx.c),
    art,
    stage,
    defending: false,
    multiplier:
      m *
      artMultiplier(p, ctx.c, art) *
      (comboLanded ? ctx.c.balance.combo.bonus : 1) *
      formationGuard(ctx.c, combat, enemy),
    bonus: weaponBonus(p, ctx.c, art),
    armor: foeArmor(foe.gear, ctx.c),
  });
  const after = enemy.hp - out.damage;
  const vars = {
    art: art.name,
    target: name,
    dmg: out.damage,
    style: art.style,
    heavy: out.damage >= foe.maxHp * HEAVY_HIT,
    low: after > 0 && after <= foe.maxHp * LOW_HP,
    lethal: after <= 0,
    first: combat.round <= 1,
  };
  if (out.hit) narrateMatchup(ctx, m, { art: art.name, target: name, stance: enemy.stance });
  if (isGroupCombat(combat)) narrateGroupStrike(ctx, out, p.name, name, art.name);
  else ctx.narrate(out.hit ? (out.crit ? 'playerCrit' : 'playerHit') : 'playerMiss', vars);
  if (out.hit) {
    enemy.hp = Math.max(0, after);
    if (enemy.hp > 0) applyOnHit(ctx, art, { name, status: enemy.status, fighter: enemy });
    onEnemyStruck(ctx, enemy, { style: art.style, combo: comboLanded });
  }
  gainArtExp(ctx, art.id, ctx.c.balance.combatArtExp);
  if (heartAffinity(p, ctx.c, art) === 'clash' && clashBackfire(ctx, art.name)) return;
  if (enemy.hp <= 0) defeatEnemy(ctx, enemy);
  if (ctx.s.combat) foeTurn(ctx, false, partners.length > 0);
}

/** 심법과 상극인 초식을 억지로 펼치면 기운이 엇갈려 내상을 입을 수 있다 (M15.3). 죽으면 true */
function clashBackfire(ctx: Ctx, artName: string): boolean {
  const h = ctx.c.balance.heart;
  if (!ctx.rng('combat').chance(h.clashInjuryChance)) return false;
  ctx.say(`  (심법과 ${artName}의 기운이 엇갈려 경맥이 저릿하다 — 내상 +${h.clashInjury})`);
  return addInjury(ctx, h.clashInjury, '심법과 상극인 초식');
}

export function playerDefend(ctx: Ctx): void {
  const p = ctx.s.player;
  ctx.narrate('defend', { low: p.hp <= maxHp(p, ctx.c) * LOW_HP });
  p.internalEnergy = Math.min(
    maxInternal(p, ctx.c),
    p.internalEnergy + ctx.c.balance.defendInternalRegen,
  );
  foeTurn(ctx, true);
}

export function playerFlee(ctx: Ctx): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  if (combat.bout) return boutLost(ctx, combat.bout, true);
  const b = ctx.c.balance;
  const foe = combat.enemies.reduce<Foe | undefined>(
    (fastest, enemy) =>
      enemy.hp > 0 && (!fastest || enemy.snapshot.stats.agi > fastest.stats.agi)
        ? enemy.snapshot
        : fastest,
    undefined,
  );
  if (!foe) return;
  const agiDiff = effectiveStats(ctx.s.player, ctx.c).agi - foe.stats.agi;
  const chance = Math.max(0.05, Math.min(0.95, b.fleeBaseChance + agiDiff * b.fleePerAgiDiff));
  if (ctx.rng('combat').chance(chance)) {
    const p = ctx.s.player;
    ctx.narrate('fleeSuccess', { low: p.hp <= maxHp(p, ctx.c) * LOW_HP });
    dropCargo(ctx);
    ctx.s.status = 'exploring';
    ctx.s.combat = null;
    ctx.s.event = null; // 기연에서 벌어진 싸움이었다면 인연도 거기까지
    return;
  }
  ctx.narrate('fleeFail', { attacker: foe.name });
  foeTurn(ctx, false);
}

export { enemyFoe, hitChance, matchup, resolveAttack } from './combat-math.js';
export type { AttackInput, AttackOutcome } from './combat-math.js';
export {
  assessCombatThreat,
  assessThreat,
  threatNotes,
  threatRatio,
  type Threat,
} from './threat.js';
