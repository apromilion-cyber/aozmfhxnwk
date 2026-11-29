/**
 * 턴제 전투 진행: 시작·메뉴·플레이어와 적의 차례.
 * 계산은 `combat-math.ts`, 위협도는 `threat.ts`, 끝맺음은 `combat-end.ts`. 바깥에서는 이 모듈로 가져다 쓴다.
 */
import { foeChooseArt, matchup, resolveAttack } from './combat-math.js';
import { endOfRound, HEAVY_HIT, LOW_HP, playerDies, victory } from './combat-end.js';
import { assessThreat, threatNotes, type Threat } from './threat.js';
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
import type { Ctx } from './context.js';
import { gainArtExp } from './growth.js';
import { boutLost } from './events.js';
import { addInjury } from './injury.js';
import { noStatus, type CombatState, type CombatStatus, type Foe, type Player } from './state.js';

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

export function startCombat(ctx: Ctx, rawFoe: Foe): void {
  const foe = scaleFoe(rawFoe, foeScale(ctx));
  ctx.s.status = 'combat';
  ctx.s.combat = {
    allies: [{ kind: 'player', stance: null, status: noStatus() }],
    enemies: [
      {
        snapshot: foe,
        hp: foe.maxHp,
        internalEnergy: foe.internalEnergy,
        stance: null,
        status: noStatus(),
      },
    ],
    round: 1,
    bout: null,
    revenge: null,
  };
  ctx.say(
    `⚔ 【${foe.name}】 — ${foe.description}`,
    `  ${THREAT_TEXT[assessThreat(ctx.s.player, foe, ctx.c)]}`,
    ...threatNotes(ctx.s.player, foe, ctx.c).map((n) => `  · ${n}`),
    ...combatMenu(ctx.s.player, ctx.c, ctx.s.combat),
  );
}

const MARK = (m: number) => (m > 1 ? '▲' : m < 1 ? '▼' : '');

export function combatMenu(p: Player, c: Content, combat: CombatState | null = null): string[] {
  const stance = combat?.enemies[0].stance ?? null;
  const arts = attackArts(p, c)
    .map(
      ({ art, stage }, i) =>
        `${i + 1}.${art.name}${MARK(matchup(c, art.style, stance))}${AFFINITY_MARK[heartAffinity(p, c, art)]}(${art.style} ${stage}성, 내력 ${art.internalCost})`,
    )
    .join('  ');
  const lines = [`초식: ${arts}`];
  if (stance) lines.push(`상대 자세: ${stance} (▲ 상극으로 깨뜨림 · ▼ 상대 자세에 막힘)`);
  const heart = heartArt(p, c);
  if (heart)
    lines.push(
      `심법: ${heart.name}[${heart.nature}] (◎ 같은 성질 · ○ 무난 · ✕ 상극: 위력이 줄고 내상 위험)`,
    );
  lines.push('명령: 공격 [번호](a) · 방어(d) · 도주(f) · 사용 [번호](u) · 상태(st)');
  return lines;
}

/** 상극/피상극 서술 */
function narrateMatchup(
  ctx: Ctx,
  m: number,
  vars: { art: string; target: string; stance: string | null },
): void {
  if (!vars.stance || m === 1) return;
  ctx.narrate(m > 1 ? 'counter' : 'countered', { ...vars, stance: vars.stance });
}

/** 적중 부가 효과를 상대 상태에 건다. 대상이 플레이어면 내상은 영구 피해로 남는다. */
function applyOnHit(
  ctx: Ctx,
  art: MartialArt,
  target: { name: string; status: CombatStatus; isPlayer: boolean },
): boolean {
  const fx = art.onHit;
  if (!fx || !ctx.rng('combat').chance(fx.chance)) return false;
  switch (fx.status) {
    case 'bleed':
      target.status.bleed = ctx.c.balance.bleedRounds;
      target.status.bleedDmg = Math.max(target.status.bleedDmg, fx.power);
      return false;
    case 'stun':
      target.status.stunned = true;
      ctx.narrate('stun', { target: target.name });
      return false;
    case 'injury': {
      if (!target.isPlayer) {
        const enemy = ctx.s.combat?.enemies[0];
        if (enemy) enemy.internalEnergy = Math.max(0, enemy.internalEnergy - fx.power * 2);
        ctx.say(`${target.name}의 내력이 흐트러진다.`);
        return false;
      }
      ctx.narrate('injuryInflicted', { dmg: fx.power });
      return addInjury(ctx, fx.power, ctx.s.combat?.enemies[0].snapshot.name ?? '내상');
    }
  }
}

/** 기절한 쪽은 이번 행동을 잃는다. 잃었으면 true. */
function consumeStun(ctx: Ctx, status: CombatStatus, name: string): boolean {
  if (!status.stunned) return false;
  status.stunned = false;
  ctx.narrate('stunned', { target: name });
  return true;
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

/** 상대의 차례. 플레이어가 쓰러지면 true. */
export function foeTurn(ctx: Ctx, defending: boolean): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const player = combat.allies[0];
  const enemy = combat.enemies[0];
  const foe = enemy.snapshot;
  const p = ctx.s.player;
  if (!consumeStun(ctx, enemy.status, foe.name)) {
    const art = foeChooseArt(foe, enemy.internalEnergy, player.stance, ctx.c);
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
      multiplier: m,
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
    if (!out.hit) ctx.narrate('enemyMiss', vars);
    else {
      narrateMatchup(ctx, m, { art: art.name, target: p.name, stance: player.stance });
      ctx.narrate(out.crit ? 'enemyCrit' : 'enemyHit', vars);
      p.hp = Math.max(0, p.hp - out.damage);
      if (p.hp > 0 && applyOnHit(ctx, art, { name: p.name, status: player.status, isPlayer: true }))
        return true; // 내상으로 절명
    }
  }
  combat.round += 1;
  if (p.hp <= 0) return playerDies(ctx, foe.name);
  return endOfRound(ctx);
}

export function playerAttack(ctx: Ctx, index: number): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const p = ctx.s.player;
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
  p.internalEnergy -= art.internalCost;
  const player = combat.allies[0];
  const enemy = combat.enemies[0];
  const foe = enemy.snapshot;
  const m = matchup(ctx.c, art.style, enemy.stance);
  player.stance = art.style;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: effectiveStats(p, ctx.c),
    defender: foe.stats,
    defenderEvasion: foeEvasion(foe.gear, ctx.c),
    art,
    stage,
    defending: false,
    multiplier: m * artMultiplier(p, ctx.c, art),
    bonus: weaponBonus(p, ctx.c, art),
    armor: foeArmor(foe.gear, ctx.c),
  });
  const after = enemy.hp - out.damage;
  const vars = {
    art: art.name,
    target: foe.name,
    dmg: out.damage,
    style: art.style,
    heavy: out.damage >= foe.maxHp * HEAVY_HIT,
    low: after > 0 && after <= foe.maxHp * LOW_HP,
    lethal: after <= 0,
    first: combat.round <= 1,
  };
  if (!out.hit) ctx.narrate('playerMiss', vars);
  else {
    narrateMatchup(ctx, m, { art: art.name, target: foe.name, stance: enemy.stance });
    ctx.narrate(out.crit ? 'playerCrit' : 'playerHit', vars);
    enemy.hp = Math.max(0, enemy.hp - out.damage);
    if (enemy.hp > 0)
      applyOnHit(ctx, art, { name: foe.name, status: enemy.status, isPlayer: false });
  }
  gainArtExp(ctx, art.id, ctx.c.balance.combatArtExp);
  if (heartAffinity(p, ctx.c, art) === 'clash' && clashBackfire(ctx, art.name)) return;
  if (enemy.hp <= 0) return victory(ctx, foe);
  foeTurn(ctx, false);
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
  const foe = combat.enemies[0].snapshot;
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
export { assessThreat, threatNotes, threatRatio, type Threat } from './threat.js';
