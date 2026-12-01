import type { Formation } from '../content/schema.js';
import { fighterLabel } from './combat-participants.js';
import type { Ctx } from './context.js';
import type { CombatState, FighterState } from './state.js';

/** 포위진은 적의 공격을, 차륜진은 진에 맞서는 쪽의 공격을 바꾼다. */
export function formationMultiplier(
  formation: Formation | undefined,
  attacker: 'enemy' | 'ally',
): number {
  if (!formation) return 1;
  const applies =
    attacker === 'enemy' ? formation.kind === 'encirclement' : formation.kind === 'rotation';
  return applies ? formation.powerMultiplier : 1;
}

export function formationLines(combat: CombatState): string[] {
  const formation = combat.formation;
  if (!formation) return [];
  const anchor = combat.enemies[formation.anchor - 1];
  if (!anchor) return [];
  const effect =
    formation.kind === 'encirclement'
      ? '적이 에워싸 초식의 위력이 강해진다.'
      : '적 하나가 나서고 나머지는 엄호한다. 주인공과 동료의 초식 위력이 줄어든다.';
  return [
    `⚠ 진법 【${formation.name}】. ${effect}`,
    `진의 중심은 ${fighterLabel(combat, anchor)}. 이 적을 쓰러뜨리거나 기절시키면 진이 깨진다.`,
  ];
}

/** 차륜진에서는 살아 있는 적이 번호 순으로 한 차례씩 앞에 선다. */
export function rotationAttacker(combat: CombatState): FighterState | undefined {
  if (combat.formation?.kind !== 'rotation') return undefined;
  const living = combat.enemies.filter((enemy) => enemy.hp > 0);
  return living[(combat.round - 1) % living.length];
}

/** 중심이 끊기거나 적이 하나만 남으면 이 싸움에서는 다시 진을 짜지 못한다. */
export function checkFormation(ctx: Ctx, combat: CombatState): void {
  const formation = combat.formation;
  if (!formation) return;
  const anchor = combat.enemies[formation.anchor - 1];
  const living = combat.enemies.filter((enemy) => enemy.hp > 0).length;
  if (anchor && anchor.hp > 0 && !anchor.status.stunned && living >= 2) return;
  delete combat.formation;
  ctx.narrate('formationBreak', { formation: formation.name });
}
