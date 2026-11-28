import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { generateWorld } from '../world/generate.js';
import { Ctx } from './context.js';
import { factionLeaderName, generateNpcs, rollNpcGear } from './npc.js';
import { refreshBoards } from './quests.js';
import { newPlayer, SAVE_VERSION, type GameState } from './state.js';
import { maxHp, maxInternal } from './character.js';
import { computeTerritory } from './territory.js';
import { revealAround } from './explore.js';
import { emptySetup, type LifeSetup } from './legacy.js';
import { legendNpcs, placeLegends, spreadLegends } from './legends.js';
import { getArt, getItem, getRegion } from '../content/lookup.js';
import { distance } from '../world/generate.js';

/**
 * 새 생애 시작. 같은 시드 + 같은 콘텐츠 + 같은 계승 설정 → 같은 강호.
 * setup 은 계승(legacy.ts buildSetup)의 결과. 생략하면 계승 없는 첫 생애.
 */
export function newGame(
  seed: number,
  playerName: string,
  backgroundId: string,
  content: Content,
  setup: LifeSetup = emptySetup(),
): GameState {
  const root = new Rng(seed);
  const world = generateWorld(root.fork('world'), content);
  const legendRng = root.fork('legends');
  const legends = placeLegends(legendRng, world, content, setup.legends);
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rngs: {
      encounter: root.fork('encounter').save(),
      combat: root.fork('combat').save(),
      growth: root.fork('growth').save(),
      narration: root.fork('narration').save(),
      world: root.fork('worldsim').save(),
    },
    tick: 0,
    day: 0,
    status: 'exploring',
    world,
    explored: world.tiles.map(() => false),
    territory: [],
    factions: content.factions.map((f) => ({
      id: f.id,
      power: f.power,
      relations: { ...f.relations },
      playerRep: 0,
      leader: factionLeaderName(seed, f.id, 0, content),
    })),
    npcs: [
      ...generateNpcs(root.fork('npcs'), world, content),
      ...legendNpcs(legendRng, world, content, setup.legends),
    ].map((n) => ({ ...n, gear: rollNpcGear(seed, n, content) })),
    rumors: [],
    rumorSeq: 0,
    events: [],
    eventSeq: 0,
    questBoard: [],
    questSeq: 0,
    player: newPlayer(seed, playerName, backgroundId, world.start, content),
    combat: null,
    event: null,
    record: {
      kills: 0,
      encounters: 0,
      steps: 0,
      questsDone: 0,
      causeOfDeath: null,
      killer: null,
      gearGained: {},
      endingId: null,
    },
    run: { modifiers: [...setup.modifiers], startId: setup.start.id, lineage: setup.lineage },
    legends,
    textMemory: {},
    tutorial: { on: setup.tutorial, seen: [] },
  };
  applySetup(state, content, setup);
  state.territory = computeTerritory(state, content);
  const ctx = new Ctx(state, content);
  spreadLegends(ctx);
  refreshBoards(ctx);
  revealAround(ctx, 2);
  // 마을 위치는 누구나 안다
  for (const site of world.sites) {
    if (site.kind === 'town') ctx.s.explored[site.y * world.width + site.x] = true;
  }
  return ctx.commit();
}

/** 계승 설정을 갓 태어난 플레이어에게 적용한다 */
function applySetup(state: GameState, c: Content, setup: LifeSetup): void {
  const p = state.player;
  for (const k of ['str', 'agi', 'con', 'wis'] as const) p.baseStats[k] += setup.statBonus[k];
  const silverMult = setup.modifiers.reduce(
    (m, id) => m * (c.legacy.modifiers.find((x) => x.id === id)?.startSilverMultiplier ?? 1),
    1,
  );
  p.silver = Math.floor(p.silver * silverMult) + setup.silver;
  p.insight += setup.insight;
  p.fame += setup.fame;
  p.exp += setup.exp;
  for (const id of setup.items) {
    getItem(c, id);
    const slot = p.inventory.find((x) => x.id === id);
    if (slot) slot.qty += 1;
    else p.inventory.push({ id, qty: 1 });
  }
  for (const id of setup.arts) {
    getArt(c, id);
    if (!p.arts.some((a) => a.id === id)) p.arts.push({ id, stage: 1, exp: 0 });
  }
  const start = startPosition(state, c, setup);
  p.x = start.x;
  p.y = start.y;
  if (setup.start.kind === 'hq' && setup.start.factionId) {
    const f = state.factions.find((x) => x.id === setup.start.factionId);
    if (f) f.playerRep = Math.min(100, f.playerRep + c.balance.sectGateRep);
  }
  p.hp = maxHp(p, c);
  p.internalEnergy = maxInternal(p, c);
}

/** 마을 주변(맨해튼 거리 3)의 평균 위험도 */
function townDanger(state: GameState, c: Content, t: { x: number; y: number }): number {
  let sum = 0;
  let n = 0;
  for (const tile of state.world.tiles) {
    if (Math.abs(tile.x - t.x) + Math.abs(tile.y - t.y) > 3) continue;
    sum += getRegion(c, tile.regionId).danger;
    n++;
  }
  return n ? sum / n : 0;
}

/**
 * 시작 위치. 대안 시작점도 갓 태어난 몸으로 버틸 만한 마을(주변 위험도 ≤ altStartMaxDanger)
 * 중에서 고른다. 그런 마을이 없으면 가장 안전한 마을.
 */
function startPosition(state: GameState, c: Content, setup: LifeSetup): { x: number; y: number } {
  const w = state.world;
  if (setup.start.kind === 'default') return w.start;
  const towns = w.sites.filter(
    (s) => s.kind === 'town' && (s.x !== w.start.x || s.y !== w.start.y),
  );
  const safe = towns.filter((t) => townDanger(state, c, t) <= c.balance.altStartMaxDanger);
  const pool = safe.length
    ? safe
    : [...towns].sort((a, b) => townDanger(state, c, a) - townDanger(state, c, b)).slice(0, 1);
  const anchor =
    setup.start.kind === 'hq'
      ? w.sites.find((s) => s.kind === 'hq' && s.factionId === setup.start.factionId)
      : undefined;
  const sorted =
    setup.start.kind === 'far_town'
      ? // 고향에서 가장 먼 곳
        [...pool].sort(
          (a, b) => distance(b, w.start) - distance(a, w.start) || a.id.localeCompare(b.id),
        )
      : // 옛 사문의 본산에서 가장 가까운 곳
        [...pool].sort(
          (a, b) =>
            distance(a, anchor ?? w.start) - distance(b, anchor ?? w.start) ||
            a.id.localeCompare(b.id),
        );
  return sorted[0] ?? w.start;
}
