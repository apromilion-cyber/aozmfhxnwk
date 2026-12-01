import { getArt } from '../content/lookup.js';
import type { Content, MartialStyle } from '../content/schema.js';
import { foeChooseArt, type AttackMove } from './combat-math.js';
import { fighterLabel } from './combat-participants.js';
import type { Ctx } from './context.js';
import { rotationAttacker } from './formation.js';
import type { CombatState, FighterState, Foe } from './state.js';

export function regularFoeArts(foe: Foe): readonly string[] {
  return foe.phases ? [...foe.arts, ...foe.phases.flatMap((phase) => phase.arts)] : foe.arts;
}

function phaseIndex(enemy: FighterState) {
  return (
    enemy.snapshot.phases?.findLastIndex(
      (phase) => enemy.hp * 100 <= enemy.snapshot.maxHp * phase.hpAtMost,
    ) ?? -1
  );
}

export function preparedSpecial(enemy: FighterState, round: number) {
  const special = enemy.special;
  if (enemy.hp <= 0 || special?.round !== round) return undefined;
  return enemy.snapshot.phases?.[special.phaseIndex]?.special;
}

export function cancelEnemySpecial(ctx: Ctx, combat: CombatState, enemy: FighterState): void {
  const special = preparedSpecial(enemy, combat.round);
  if (!special) return;
  delete enemy.special?.round;
  ctx.narrate('enemyInterrupt', {
    attacker: fighterLabel(combat, enemy),
    art: getArt(ctx.c, special.artId).name,
  });
}

export function takeEnemyAttack(
  ctx: Ctx,
  combat: CombatState,
  enemy: FighterState,
  targetStance: MartialStyle | null,
): AttackMove {
  const special = preparedSpecial(enemy, combat.round);
  if (special) {
    const art = getArt(ctx.c, special.artId);
    if (art.internalCost <= enemy.internalEnergy) {
      delete enemy.special?.round;
      return { art, powerMultiplier: special.powerMultiplier };
    }
    cancelEnemySpecial(ctx, combat, enemy);
  }
  const phase = enemy.snapshot.phases?.[phaseIndex(enemy)];
  const arts = phase?.arts ?? enemy.snapshot.arts;
  return { art: foeChooseArt(arts, enemy.internalEnergy, targetStance, ctx.c), powerMultiplier: 1 };
}

/** 출혈까지 정산하고 라운드 번호가 넘어간 뒤, 다음 적 행동을 예고한다. */
export function announceEnemySpecials(ctx: Ctx, combat: CombatState): void {
  if (combat.allies[0].status.stunned) return;
  const front = rotationAttacker(combat);
  for (const enemy of combat.enemies) {
    if (enemy.hp <= 0 || enemy.status.stunned || (front && front !== enemy)) continue;
    const index = phaseIndex(enemy);
    if (index <= (enemy.special?.phaseIndex ?? -1)) continue;
    const special = enemy.snapshot.phases?.[index]?.special;
    if (!special) continue;
    const art = getArt(ctx.c, special.artId);
    if (art.internalCost > enemy.internalEnergy) continue;
    enemy.special = { phaseIndex: index, round: combat.round };
    ctx.narrate('enemyPrepare', { attacker: fighterLabel(combat, enemy), art: art.name });
  }
}

export function enemySpecialLines(combat: CombatState, c: Content): string[] {
  return combat.enemies.flatMap((enemy) => {
    const special = preparedSpecial(enemy, combat.round);
    if (!special) return [];
    return [
      `⚠ 큰 초식 예고. ${fighterLabel(combat, enemy)}이(가) 이번 라운드에 ${getArt(c, special.artId).name}을(를) 펼친다. 방어하거나 적을 기절시키면 대응할 수 있다.`,
    ];
  });
}
