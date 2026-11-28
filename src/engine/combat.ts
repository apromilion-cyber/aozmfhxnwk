import type { Balance, Content, Enemy, MartialArt, Stats } from '../content/schema.js';
import { getArt, getEnemy } from '../content/lookup.js';
import type { Rng } from '../core/rng.js';
import { attackArts, effectiveStats, evasion, maxInternal } from './character.js';
import type { Ctx } from './context.js';
import type { Player } from './state.js';
import { gainArtExp, gainExp } from './growth.js';

export interface AttackInput {
  attacker: Stats;
  defender: Stats;
  defenderEvasion: number;
  art: MartialArt;
  stage: number;
  defending: boolean;
}

export interface AttackOutcome {
  hit: boolean;
  crit: boolean;
  damage: number;
}

export function hitChance(
  b: Balance,
  attacker: Stats,
  defender: Stats,
  defEvasion: number,
): number {
  const p = b.baseHitChance + (attacker.agi - defender.agi) * b.hitPerAgiDiff - defEvasion;
  return Math.max(b.minHitChance, Math.min(b.maxHitChance, p));
}

/** 공격 1회 판정. 순수 함수 (난수는 인자로 받은 rng 에서만). */
export function resolveAttack(b: Balance, rng: Rng, input: AttackInput): AttackOutcome {
  const { attacker, defender, art, stage } = input;
  if (!rng.chance(hitChance(b, attacker, defender, input.defenderEvasion))) {
    return { hit: false, crit: false, damage: 0 };
  }
  const crit = rng.chance(b.critChance);
  const variance = 1 + (rng.next() * 2 - 1) * b.damageVariance;
  let dmg = (art.power * (1 + stage * b.artStageDamageBonus) + attacker.str) * variance;
  dmg -= defender.con * b.defenseReductionPerCon;
  if (crit) dmg *= b.critMultiplier;
  if (input.defending) dmg *= b.defendDamageMultiplier;
  return { hit: true, crit, damage: Math.max(1, Math.round(dmg)) };
}

/** 기대 피해량 (난수 없이 평균값). 위협도 판정용. */
function expectedDamage(b: Balance, input: AttackInput): number {
  const { attacker, defender, art, stage } = input;
  const hit = hitChance(b, attacker, defender, input.defenderEvasion);
  const raw = art.power * (1 + stage * b.artStageDamageBonus) + attacker.str;
  const dmg = Math.max(1, raw - defender.con * b.defenseReductionPerCon);
  return hit * dmg * (1 + b.critChance * (b.critMultiplier - 1));
}

export type Threat = 'trivial' | 'even' | 'dangerous' | 'deadly';

/**
 * 위협도: (내가 적을 쓰러뜨리는 데 걸리는 턴) / (적이 나를 쓰러뜨리는 데 걸리는 턴).
 * 공정한 죽음(RULES 5.3)을 위해 전투 시작 시 플레이어에게 알린다.
 */
export function assessThreat(p: Player, enemy: Enemy, c: Content): Threat {
  const b = c.balance;
  const me = effectiveStats(p, c);
  const myBest = Math.max(
    ...attackArts(p, c)
      .filter(({ art }) => art.internalCost <= p.internalEnergy)
      .map(({ art, stage }) =>
        expectedDamage(b, {
          attacker: me,
          defender: enemy.stats,
          defenderEvasion: 0,
          art,
          stage,
          defending: false,
        }),
      ),
  );
  const enemyArt = enemyChooseArt(enemy, enemy.internalEnergy, c);
  const theirs = expectedDamage(b, {
    attacker: enemy.stats,
    defender: me,
    defenderEvasion: evasion(p, c),
    art: enemyArt,
    stage: enemy.artStage,
    defending: false,
  });
  const ratio = enemy.hp / myBest / (Math.max(1, p.hp) / theirs);
  if (ratio < 0.5) return 'trivial';
  if (ratio < 1.2) return 'even';
  if (ratio < 2.5) return 'dangerous';
  return 'deadly';
}

const THREAT_TEXT: Record<Threat, string> = {
  trivial: '상대의 기세가 약하다. 어렵지 않게 제압할 수 있겠다.',
  even: '팽팽한 기세가 맞부딪힌다. 해볼 만한 상대다.',
  dangerous: '상대의 기세가 심상치 않다. 방심하면 목숨이 위태롭다.',
  deadly: '숨이 막힐 듯한 살기! 지금의 나로서는 감당할 수 없는 상대다. 도주를 고려하라.',
};

export function startCombat(ctx: Ctx, enemyId: string): void {
  const enemy = getEnemy(ctx.c, enemyId);
  ctx.s.status = 'combat';
  ctx.s.combat = { enemyId, hp: enemy.hp, internalEnergy: enemy.internalEnergy, round: 1 };
  ctx.say(
    `⚔ 【${enemy.name}】 — ${enemy.description}`,
    `  ${THREAT_TEXT[assessThreat(ctx.s.player, enemy, ctx.c)]}`,
    ...combatMenu(ctx.s.player, ctx.c),
  );
}

export function combatMenu(p: Player, c: Content): string[] {
  const arts = attackArts(p, c)
    .map(({ art, stage }, i) => `${i + 1}.${art.name}(${stage}성, 내력 ${art.internalCost})`)
    .join('  ');
  return [`초식: ${arts}`, '명령: 공격 [번호](a) · 방어(d) · 도주(f) · 상태(st)'];
}

function enemyChooseArt(enemy: Enemy, internal: number, c: Content): MartialArt {
  const affordable = enemy.arts
    .map((id) => getArt(c, id))
    .filter((a) => a.internalCost <= internal)
    .sort((a, b) => b.power - a.power || a.id.localeCompare(b.id));
  return affordable[0] ?? getArt(c, 'bare_hand');
}

/** 적의 차례. 플레이어가 쓰러지면 true. */
function enemyTurn(ctx: Ctx, defending: boolean): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const enemy = getEnemy(ctx.c, combat.enemyId);
  const p = ctx.s.player;
  const art = enemyChooseArt(enemy, combat.internalEnergy, ctx.c);
  combat.internalEnergy -= art.internalCost;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: enemy.stats,
    defender: effectiveStats(p, ctx.c),
    defenderEvasion: evasion(p, ctx.c),
    art,
    stage: enemy.artStage,
    defending,
  });
  const vars = { attacker: enemy.name, art: art.name, dmg: out.damage };
  if (!out.hit) ctx.narrate('enemyMiss', vars);
  else {
    ctx.narrate(out.crit ? 'enemyCrit' : 'enemyHit', vars);
    p.hp = Math.max(0, p.hp - out.damage);
  }
  combat.round += 1;
  if (p.hp <= 0) {
    ctx.narrate('death');
    ctx.s.status = 'dead';
    ctx.s.combat = null;
    ctx.s.record.causeOfDeath = enemy.name;
    return true;
  }
  return false;
}

function victory(ctx: Ctx, enemy: Enemy): void {
  const r = ctx.rng('combat');
  const silver = r.int(enemy.silver[0], enemy.silver[1]);
  ctx.narrate('victory', { target: enemy.name });
  ctx.s.status = 'exploring';
  ctx.s.combat = null;
  ctx.s.record.kills += 1;
  ctx.s.player.silver += silver;
  ctx.say(`무공 수위 +${enemy.exp}${silver > 0 ? ` · 은자 ${silver}냥을 챙겼다.` : ''}`);
  gainExp(ctx, enemy.exp);
}

export function playerAttack(ctx: Ctx, index: number): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const p = ctx.s.player;
  const choice = attackArts(p, ctx.c)[index];
  if (!choice) {
    ctx.say('그런 초식은 없다.', ...combatMenu(p, ctx.c));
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
  const enemy = getEnemy(ctx.c, combat.enemyId);
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: effectiveStats(p, ctx.c),
    defender: enemy.stats,
    defenderEvasion: 0,
    art,
    stage,
    defending: false,
  });
  const vars = { art: art.name, target: enemy.name, dmg: out.damage };
  if (!out.hit) ctx.narrate('playerMiss', vars);
  else {
    ctx.narrate(out.crit ? 'playerCrit' : 'playerHit', vars);
    combat.hp = Math.max(0, combat.hp - out.damage);
  }
  gainArtExp(ctx, art.id, ctx.c.balance.combatArtExp);
  if (combat.hp <= 0) return victory(ctx, enemy);
  enemyTurn(ctx, false);
}

export function playerDefend(ctx: Ctx): void {
  const p = ctx.s.player;
  ctx.narrate('defend');
  p.internalEnergy = Math.min(
    maxInternal(p, ctx.c),
    p.internalEnergy + ctx.c.balance.defendInternalRegen,
  );
  enemyTurn(ctx, true);
}

export function playerFlee(ctx: Ctx): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const enemy = getEnemy(ctx.c, combat.enemyId);
  const b = ctx.c.balance;
  const agiDiff = effectiveStats(ctx.s.player, ctx.c).agi - enemy.stats.agi;
  const chance = Math.max(0.05, Math.min(0.95, b.fleeBaseChance + agiDiff * b.fleePerAgiDiff));
  if (ctx.rng('combat').chance(chance)) {
    ctx.narrate('fleeSuccess');
    ctx.s.status = 'exploring';
    ctx.s.combat = null;
    return;
  }
  ctx.narrate('fleeFail', { attacker: enemy.name });
  enemyTurn(ctx, false);
}
