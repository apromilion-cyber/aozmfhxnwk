import { Rng } from '../core/rng.js';
import type { Npc, NpcTie } from './state.js';

export interface TieRule {
  kinChance: number;
  maxTies: number;
}

/** 두 인물을 서로 잇는다. 자기 자신·이미 이은 짝·자리가 없는 쪽이 있으면 잇지 않는다. */
export function addTie(a: Npc, b: Npc, bond: NpcTie['bond'], maxTies: number): boolean {
  if (a.id === b.id || a.ties.length >= maxTies || b.ties.length >= maxTies) return false;
  if (a.ties.some((t) => t.npcId === b.id)) return false;
  a.ties.push({ npcId: b.id, bond });
  b.ties.push({ npcId: a.id, bond });
  return true;
}

/**
 * M17.2: `ids`의 인물에게 관계를 붙인다 (시드·id 해시 난수라 월드 난수와 무관, 같은 시드 → 같은 관계).
 * 같은 세력의 벗 하나, `kinChance` 확률로 아무 인물과 혈육. 새 강호·리스폰·v12 세이브 변환이 부른다.
 */
export function assignTies(
  npcs: Npc[],
  seed: number,
  ids: ReadonlySet<string>,
  rule: TieRule,
): void {
  const alive = npcs.filter((n) => n.alive);
  const byFaction = new Map<string, Npc[]>();
  for (const n of alive) {
    if (!n.factionId) continue;
    const list = byFaction.get(n.factionId);
    if (list) list.push(n);
    else byFaction.set(n.factionId, [n]);
  }
  for (const n of alive) {
    if (!ids.has(n.id)) continue;
    const rng = new Rng(Rng.hashSeed(`${seed}:ties:${n.id}`));
    const mates = n.factionId ? (byFaction.get(n.factionId) ?? []) : [];
    if (mates.length > 1) {
      const friend = mates[rng.int(0, mates.length - 1)];
      if (friend) addTie(n, friend, 'friend', rule.maxTies);
    }
    if (alive.length > 1 && rng.chance(rule.kinChance)) {
      const kin = alive[rng.int(0, alive.length - 1)];
      if (kin) addTie(n, kin, 'kin', rule.maxTies);
    }
  }
}

/** 인물끼리 죽였을 때: 죽은 이의 혈육·벗이 이긴 이를 원수로 단다 (자리가 남을 때). */
export function tieEnemies(npcs: readonly Npc[], loser: Npc, winner: Npc, maxTies: number): void {
  for (const t of loser.ties) {
    if (t.bond === 'enemy') continue;
    const other = npcs.find((n) => n.id === t.npcId);
    if (other?.alive) addTie(other, winner, 'enemy', maxTies);
  }
}
