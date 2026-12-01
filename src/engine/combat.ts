/**
 * 턴제 전투 진행: 시작·메뉴·플레이어와 적의 차례.
 * 계산은 `combat-math.ts`, 위협도는 `threat.ts`, 끝맺음은 `combat-end.ts`. 바깥에서는 이 모듈로 가져다 쓴다.
 */
import { foeChooseArt, matchup, resolveAttack, type AttackMove } from './combat-math.js';
import { defeatEnemy, endOfRound, HEAVY_HIT, LOW_HP, playerDies } from './combat-end.js';
import { assessThreat, groupWarning, threatNotes, type Threat } from './threat.js';
import type { Content, Formation, MartialStyle } from '../content/schema.js';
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
import { cancelEnemySpecial, enemySpecialLines, takeEnemyAttack } from './enemy-pattern.js';
import { formationLines, formationMultiplier, rotationAttacker } from './formation.js';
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
  options: { reinforcements?: Foe[]; solo?: boolean; formation?: Formation } = {},
): void {
  const scale = foeScale(ctx);
  const foe = scaleFoe(rawFoe, scale);
  const reinforcements = (options.reinforcements ?? []).map((enemy) => scaleFoe(enemy, scale));
  ctx.s.status = 'combat';
  const combat: CombatState = {
    allies: combatAllies(ctx, [foe, ...reinforcements], options.solo ?? false),
    enemies: [newFighter(foe), ...reinforcements.map(newFighter)],
    ...(options.formation ? { formation: { ...options.formation } } : {}),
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
  if (combat) lines.push(...formationLines(combat), ...enemySpecialLines(combat, c));
  if (combat && c.balance.companionsEnabled) {
    const [, ...allies] = combat.allies;
    if (allies.length) lines.push('⚠ 동료는 기혈이 다하면 이 생애 동안 다시 살아나지 않는다.');
    if (allies.some((ally) => ally.hp > 0))
      lines.push(
        '협공: 내 초식이 적중하면, 다른 계열 초식을 고른 동료 한 명이 같은 적을 더 강하게 친다.',
      );
  }
  lines.push(`초식: ${arts}`);
  if (stance) lines.push(`상대 자세: ${stance} (▲ 상극으로 깨뜨림 · ▼ 상대 자세에 막힘)`);
  const heart = heartArt(p, c);
  if (heart)
    lines.push(
      `심법: ${heart.name}[${heart.nature}] (◎ 같은 성질 · ○ 무난 · ✕ 상극: 위력이 줄고 내상 위험)`,
    );
  const attack = multipleEnemies ? '공격 [적 번호] [초식 번호 생략 가능](a)' : '공격 [번호](a)';
  lines.push(`명령: ${attack} · 방어(d) · 도주(f) · 사용 [번호](u) · 상태(st)`);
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

/** 동료가 먼저 돕고, 적이 차례를 맞는다. */
export function foeTurn(
  ctx: Ctx,
  defending: boolean,
  opening?: { target: FighterState; style: MartialStyle },
): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const [, ...allies] = combat.allies;
  for (const ally of allies) {
    if (ally.hp <= 0) continue;
    const followUp =
      opening && opening.target.hp > 0 && !ally.status.stunned && ctx.c.balance.companionsEnabled
        ? foeChooseArt(ally.snapshot.arts, ally.internalEnergy, opening.target.stance, ctx.c)
        : undefined;
    const jointAttack = opening && followUp && followUp.style !== opening.style;
    const enemy = opening && jointAttack ? opening.target : firstEnemy(combat);
    if (!enemy) return false;
    if (jointAttack && followUp) {
      npcStrike(ctx, combat, ally, enemy, {
        art: followUp,
        powerMultiplier: ctx.c.balance.companions.followUpMultiplier,
        followUp: true,
      });
      opening = undefined;
    } else npcStrike(ctx, combat, ally, enemy);
    if (enemy.hp <= 0) defeatEnemy(ctx, enemy);
    if (!ctx.s.combat) return false;
  }

  const front = rotationAttacker(combat);
  for (const [index, enemy] of combat.enemies.entries()) {
    if (enemy.hp <= 0) continue;
    if ((front && enemy !== front) || consumeStun(ctx, enemy.status, fighterLabel(combat, enemy))) {
      cancelEnemySpecial(ctx, combat, enemy);
      continue;
    }
    const targets = [null, ...allies.filter((ally) => ally.hp > 0)];
    const target = targets[index % targets.length];
    const stance = target ? target.stance : combat.allies[0].stance;
    const attack = takeEnemyAttack(ctx, combat, enemy, stance);
    if (target) {
      npcStrike(ctx, combat, enemy, target, attack);
      if (target.hp <= 0) companionFalls(ctx, target);
      continue;
    }
    if (strikePlayer(ctx, combat, enemy, attack, defending)) return true;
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
  { art, powerMultiplier }: AttackMove,
  defending: boolean,
): boolean {
  const player = combat.allies[0];
  const foe = enemy.snapshot;
  const p = ctx.s.player;
  const name = fighterLabel(combat, enemy);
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
    multiplier: m * formationMultiplier(combat.formation, 'enemy') * powerMultiplier,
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

export function playerAttack(ctx: Ctx, index: number, target?: number): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const p = ctx.s.player;
  const enemy = target === undefined ? firstEnemy(combat) : combat.enemies[target];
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
  if (p.internalEnergy < art.internalCost) {
    ctx.say(
      `내력이 부족해 ${art.name}을(를) 펼칠 수 없다. (내력 ${p.internalEnergy}/${art.internalCost})`,
    );
    return; // 턴 소모 없음
  }
  if (isGroupCombat(combat) && playerStunned(ctx)) return;
  p.internalEnergy -= art.internalCost;
  const player = combat.allies[0];
  const foe = enemy.snapshot;
  const name = fighterLabel(combat, enemy);
  const m = matchup(ctx.c, art.style, enemy.stance);
  player.stance = art.style;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: effectiveStats(p, ctx.c),
    defender: foe.stats,
    defenderEvasion: foeEvasion(foe.gear, ctx.c),
    art,
    stage,
    defending: false,
    multiplier: m * artMultiplier(p, ctx.c, art) * formationMultiplier(combat.formation, 'ally'),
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
  }
  gainArtExp(ctx, art.id, ctx.c.balance.combatArtExp);
  if (heartAffinity(p, ctx.c, art) === 'clash' && clashBackfire(ctx, art.name)) return;
  if (enemy.hp <= 0) defeatEnemy(ctx, enemy);
  if (ctx.s.combat)
    foeTurn(ctx, false, out.hit && enemy.hp > 0 ? { target: enemy, style: art.style } : undefined);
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
