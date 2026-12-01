import { getRegion } from '../content/lookup.js';
import { cargoRisk } from './goods.js';
import { siteAt, tileAt } from '../world/generate.js';
import { enemyFoe, startCombat } from './combat.js';
import { isCompanion } from './companions.js';
import { getEnemy } from '../content/lookup.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { NPC_GRUDGE_THRESHOLD, npcRealmIndex, npcsHere } from './npc.js';
import { realmFor } from '../content/lookup.js';
import { isHostileFaction } from './reputation.js';
import { startGroup, startNpcFight, storyGroup } from './story-group.js';
import { territoryAt } from './territory.js';

export function currentDanger(ctx: Ctx): number {
  const tile = tileAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  return tile ? getRegion(ctx.c, tile.regionId).danger : 0;
}

/** 이동 시 인카운터 확률: 위험도에 비례, 관도 위에서는 줄어든다 */
export function moveEncounterChance(ctx: Ctx): number {
  const b = ctx.c.balance;
  const tile = tileAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  const mods = ctx.s.run.modifiers.reduce(
    (m, id) => m * (ctx.c.legacy.modifiers.find((x) => x.id === id)?.encounterMultiplier ?? 1),
    1,
  );
  const base =
    (b.encounterBaseChance + currentDanger(ctx) * b.encounterPerDanger) *
    mods *
    cargoRisk(ctx.s, ctx.c);
  return tile?.road ? base * b.roadEncounterMultiplier : base;
}

/**
 * 확률 chance 로 현재 지역 위험도에 맞는 인카운터를 발생시킨다.
 * 인카운터에 세력이 지정돼 있으면 그 세력의 영역에서 더 자주 일어난다.
 * @param combatOnly 휴식·수련 중 기습처럼 전투만 허용할 때
 */
export function rollEncounter(ctx: Ctx, chance: number, combatOnly = false): boolean {
  const rng = ctx.rng('encounter');
  if (!rng.chance(chance)) return false;
  const danger = currentDanger(ctx);
  const owner = territoryAt(ctx.s, ctx.s.player.x, ctx.s.player.y);
  const boost = ctx.c.balance.territoryEncounterBoost;
  const terrain = tileAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.terrain;
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  const landmark = site?.kind === 'landmark' ? site.refId : null;
  // 산적의 습격: 산악이나 산적 세력의 땅에서 쉬거나 길을 가다 기습당하면 무리가 된다
  const banditGround =
    terrain === '산악' ||
    (!!owner && ctx.c.factions.find((f) => f.id === owner)?.kind === 'bandits');
  if (combatOnly && banditGround && rng.chance(ctx.c.balance.storyGroups.raidChance)) {
    const raid = storyGroup(ctx, 'raid');
    if (raid) {
      startGroup(ctx, raid, 'groupRaid');
      return true;
    }
  }
  const candidates = ctx.c.encounters.filter(
    (e) =>
      (e.landmark ? e.landmark === landmark : true) &&
      danger >= e.minDanger &&
      danger <= e.maxDanger &&
      (!combatOnly || e.kind === 'combat') &&
      !(e.kind === 'combat' && e.triggers) && // 장면용 무리는 story-group.ts 가 고른다
      (!e.terrains || (terrain !== undefined && e.terrains.includes(terrain))),
  );
  if (candidates.length === 0) return false;
  const enc = rng.weighted(
    candidates.map((e) => ({
      item: e,
      weight: e.weight * (e.faction && e.faction === owner ? boost : 1),
    })),
  );
  ctx.s.record.encounters += 1;
  ctx.say('', ctx.pickText(enc.text, { name: ctx.s.player.name }, `enc.${enc.id}`));
  if (enc.kind === 'combat') {
    const reinforcements = (enc.reinforcements ?? []).map((id) => enemyFoe(getEnemy(ctx.c, id)));
    startCombat(ctx, enemyFoe(getEnemy(ctx.c, enc.enemyId)), {
      reinforcements,
      ...(enc.formation ? { formation: enc.formation } : {}),
    });
  } else applyEffects(ctx, enc.effects, enc.landmark ? 'landmark' : 'event');
  return true;
}

/**
 * 같은 칸의 NPC 가 덤벼드는지 판정.
 * - 플레이어와 원수지간인 세력의 문도
 * - 플레이어에게 원한이 있는 NPC
 * - 악랄하고 호전적인 자 (마을 밖에서만)
 */
export function checkNpcAmbush(ctx: Ctx): boolean {
  const inTown = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.kind === 'town';
  const rng = ctx.rng('encounter');
  const playerRealm = ctx.c.realms.indexOf(realmFor(ctx.c, ctx.s.player.exp));
  for (const npc of npcsHere(ctx.s)) {
    if (isCompanion(ctx, npc.id)) continue;
    const grudge = npc.relation <= NPC_GRUDGE_THRESHOLD;
    const hostile = isHostileFaction(ctx, npc.factionId) || grudge;
    // 악인은 해볼 만한 상대를 노린다. 고수는 하수를 상대하지 않는다.
    const predator =
      !inTown &&
      npc.honor < -0.5 &&
      npc.temper > 0.7 &&
      npcRealmIndex(npc, ctx.c) <= playerRealm + 1;
    if (!hostile && !predator) continue;
    if (!rng.chance(hostile ? ctx.c.balance.npcAmbushChance : 0.25)) continue;
    ctx.s.record.encounters += 1;
    ctx.say('', ctx.worldText('npcAmbush', { name: npc.name, player: ctx.s.player.name }));
    startNpcFight(ctx, npc, 'ambush');
    return true;
  }
  return false;
}
