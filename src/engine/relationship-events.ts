import { getRegion } from '../content/lookup.js';
import { Rng } from '../core/rng.js';
import { steps, tileAt, zoneAt } from '../world/generate.js';
import { isCompanion } from './companions.js';
import type { Ctx } from './context.js';
import { canStartFortune, startFortune } from './fortune.js';
import { isHostileFaction } from './reputation.js';

/** 소문을 들은 인물이 가까이에 오면, 다른 기연이나 교전이 없는 때 찾아온다. */
export function visitForRelationship(ctx: Ctx): void {
  const { s, c } = ctx;
  if (
    !c.balance.relationshipsEnabled ||
    s.status !== 'exploring' ||
    s.delve ||
    !s.relationships.length
  )
    return;
  const p = s.player;
  for (const memory of s.relationships) {
    const { from, toward, originNpcId } = memory;
    if (
      from.kind !== 'npc' ||
      toward.kind !== 'player' ||
      !memory.heardFromNpcId ||
      !originNpcId ||
      memory.visited
    )
      continue;
    if (from.npcId === p.master?.npcId || isCompanion(ctx, from.npcId)) continue;
    const visitor = s.npcs.find((npc) => npc.id === from.npcId && npc.alive);
    if (
      !visitor ||
      steps(p, visitor) > c.balance.relationships.visitRange ||
      zoneAt(s.world, visitor.x, visitor.y) !== zoneAt(s.world, p.x, p.y)
    )
      continue;
    if (memory.kind === 'favor' && isHostileFaction(ctx, visitor.factionId)) continue;
    const tile = tileAt(s.world, p.x, p.y);
    if (!tile) return;
    const region = getRegion(c, tile.regionId);
    const matches = c.fortunes.filter(
      (f) =>
        f.relationship?.kind === memory.kind &&
        memory.strength >= f.relationship.minStrength &&
        f.terrains.includes(region.terrain) &&
        region.danger >= f.minDanger &&
        canStartFortune(ctx, f),
    );
    if (!matches.length) continue;
    // 은원 하나에 같은 사건이 선택되며, 전투·인카운터의 난수열을 소비하지 않는다.
    const rng = new Rng(
      Rng.hashSeed(`${s.seed}:relationship:${originNpcId}:${memory.sourceId}:${memory.tick}`),
    );
    const fortune = rng.weighted(matches.map((f) => ({ item: f, weight: f.weight })));
    memory.visited = true;
    visitor.met = true;
    startFortune(ctx, fortune, { visitorNpcId: visitor.id, originNpcId });
    return;
  }
}
