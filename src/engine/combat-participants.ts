/** 전투 참가자의 생성과 화면에 표시할 번호. 쓰러진 적도 번호를 유지한다. */
import type { Ctx } from './context.js';
import { npcFoe } from './npc.js';
import { noStatus, type CombatState, type FighterState, type Foe } from './state.js';

export function newFighter<T extends Foe>(snapshot: T) {
  return {
    snapshot,
    hp: snapshot.maxHp,
    internalEnergy: snapshot.internalEnergy,
    stance: null,
    status: noStatus(),
    ...(snapshot.pattern ? { pattern: { phase: 0, charging: false, cooldown: 0 } } : {}),
  };
}

export function combatAllies(ctx: Ctx, enemies: Foe[], solo: boolean): CombatState['allies'] {
  const allies: CombatState['allies'] = [{ kind: 'player', stance: null, status: noStatus() }];
  if (solo || !ctx.c.balance.companionsEnabled) return allies;
  for (const { npcId } of ctx.s.player.companions) {
    const npc = ctx.s.npcs.find((n) => n.id === npcId && n.alive);
    if (npc && !enemies.some((enemy) => enemy.npcId === npcId))
      allies.push(newFighter({ ...npcFoe(npc, ctx.c), npcId }));
  }
  return allies;
}

export const isGroupCombat = (combat: CombatState): boolean =>
  combat.enemies.length > 1 || combat.allies.length > 1;

export const firstEnemy = (combat: CombatState): FighterState | undefined =>
  combat.enemies.find((enemy) => enemy.hp > 0);

export function fighterLabel(combat: CombatState, fighter: FighterState): string {
  const enemyIndex = combat.enemies.indexOf(fighter);
  if (enemyIndex < 0) {
    const allyIndex = combat.allies.findIndex((ally) => ally === fighter);
    return `동료 ${allyIndex}번 ${fighter.snapshot.name}`;
  }
  return combat.enemies.length === 1
    ? fighter.snapshot.name
    : `적 ${enemyIndex + 1}번 ${fighter.snapshot.name}`;
}

export function groupRoster(combat: CombatState): string[] {
  const [, ...allies] = combat.allies;
  return [...combat.enemies, ...allies].map((fighter) => {
    const label = fighterLabel(combat, fighter);
    if (fighter.hp <= 0) return `${label} 쓰러짐`;
    const conditions = [
      fighter.stance ? `자세 ${fighter.stance}` : '',
      fighter.status.bleed > 0 ? '출혈' : '',
      fighter.status.stunned ? '기절' : '',
    ].filter(Boolean);
    return [`${label} 기혈 ${fighter.hp}/${fighter.snapshot.maxHp}`, ...conditions].join(' · ');
  });
}
