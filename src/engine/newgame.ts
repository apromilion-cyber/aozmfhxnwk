import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { generateWorld } from '../world/generate.js';
import { Ctx } from './context.js';
import { factionLeaderName, generateNpcs, rollNpcGear } from './npc.js';
import { refreshBoards } from './quests.js';
import { assignTies } from './ties.js';
import { newPlayer, SAVE_VERSION, type GameState } from './state.js';
import { maxHp, maxInternal } from './character.js';
import { computeTerritory } from './territory.js';
import { noteZone, revealAround } from './explore.js';
import { emptySetup, type LifeSetup } from './legacy.js';
import { legendNpcs, placeLegends, spreadLegends } from './legends.js';
import { discipleNpcs, spreadDisciples } from './disciples.js';
import { expCap, getArt, getItem, getRegion, WALL_OPEN } from '../content/lookup.js';
import { distance, zoneAt } from '../world/generate.js';
import { FAMILY_SECT_ID, familyFaction, withStateContent } from './family.js';
import { addRumor } from './rumor.js';
import { seatNewFactions } from './seat.js';
import { compressYears } from './chronicle.js';
import type { FactionState, Npc } from './state.js';

/**
 * 새 생애 시작. 같은 시드 + 같은 콘텐츠 + 같은 계승 설정 → 같은 강호.
 * setup 은 계승(legacy.ts buildSetup)의 결과. 생략하면 계승 없는 첫 생애.
 */
export function newGame(
  seed: number,
  playerName: string,
  backgroundId: string,
  raw: Content,
  setup: LifeSetup = emptySetup(),
): GameState {
  // 가문의 문파(M11)·자창무공(M15.5)이 있으면 이 강호에서는 그것도 콘텐츠의 일부다
  const content = withStateContent(raw, setup.familySect, setup.createdArts);
  const root = new Rng(seed);
  const past = setup.chronicle; // M19.1: 이어 가는 강호 (없으면 새로 만든다)
  // M19.2: 생애 사이의 세월을 압축해 돌린다 (fork 는 순수라 다른 스트림은 그대로)
  const gap = content.balance.chronicle.gapYears;
  const aged = past
    ? compressYears(past.snapshot, past.year - gap, gap, seed, root.fork('chronicle'), content)
    : null;
  const world = aged ? aged.snapshot.world : generateWorld(root.fork('world'), content);
  const legendRng = root.fork('legends');
  // shortcut: 무덤 자리를 고른 뒤 새 가문 문파 본거지를 세워 드물게 겹칠 수 있다, 문제가 되면 seat 를 먼저
  const legends = placeLegends(legendRng, world, content, setup.legends);
  const fresh: Npc[] = past
    ? legendNpcs(legendRng, world, content, setup.legends)
    : [
        ...generateNpcs(root.fork('npcs'), world, content),
        ...legendNpcs(legendRng, world, content, setup.legends),
        ...discipleNpcs(legendRng, world, content, setup.disciples, setup.lineage !== null),
      ];
  const freshIds = new Set(fresh.map((n) => n.id));
  const kept = aged ? inheritedNpcs(aged.snapshot.npcs).filter((n) => !freshIds.has(n.id)) : [];
  // 세월 동안 새로 난 인물도 강호의 관계(혈육·벗)를 새로 맺는다
  const tied = new Set(freshIds);
  if (past) {
    const before = new Set(past.snapshot.npcs.map((n) => n.id));
    for (const n of kept) if (!before.has(n.id)) tied.add(n.id);
  }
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
    factions: aged
      ? inheritedFactions(aged.snapshot.factions)
      : content.factions
          .filter((f) => !f.dormant)
          .map((f) => ({
            id: f.id,
            power: f.power,
            relations: { ...f.relations },
            playerRep: 0,
            leader: factionLeaderName(seed, f.id, 0, content),
          })),
    npcs: [...kept, ...fresh.map((n) => ({ ...n, gear: rollNpcGear(seed, n, content) }))],
    rumors: [],
    rumorSeq: 0,
    events: [],
    eventSeq: 0,
    questBoard: [],
    questSeq: 0,
    player: newPlayer(seed, playerName, backgroundId, world.start, content),
    combat: null,
    event: null,
    delve: null,
    record: {
      kills: 0,
      encounters: 0,
      steps: 0,
      questsDone: 0,
      causeOfDeath: null,
      killer: null,
      gearGained: {},
      endingId: null,
      sectName: null,
      zones: [],
      travels: 0,
      landmarks: [],
      delveRooms: [],
      insightGained: {},
      trials: { tried: 0, failed: 0, passed: [] },
      bonds: { repaid: 0, avenged: 0, spread: 0 },
    },
    run: { modifiers: [...setup.modifiers], startId: setup.start.id, lineage: setup.lineage },
    legends,
    textMemory: {},
    // M20.2: 이어 온 강호는 첫 생애가 아니라 안내가 꺼져 있지만, 연대기 안내 하나만은 띄운다
    // shortcut: 본 안내는 생애마다 비므로 연대기 생애마다 다시 뜬다, 계승 기록에 본 안내를 둘 때 바꾼다
    tutorial:
      past && !setup.tutorial
        ? {
            on: true,
            seen: content.tutorial.filter((t) => t.trigger !== 'chronicle').map((t) => t.id),
          }
        : { on: setup.tutorial, seen: [] },
    familySect: setup.familySect,
    ownSect: null,
    era: past
      ? { year: past.year, chronicle: true, history: [...past.timeline, ...aged!.history] }
      : { year: content.balance.chronicle.startYear, chronicle: false },
  };
  if (past) seatNewFactions(state, content); // 스냅샷 뒤에 생긴 세력 (새 가문 문파 등)
  applySetup(state, content, setup);
  assignTies(state.npcs, seed, tied, content.balance.bonds);
  noteZone(state);
  state.territory = computeTerritory(state, content);
  const ctx = new Ctx(state, raw);
  // 가문의 문파 소문을 전설보다 먼저: 하루 소문 상한에서 같은 중요도면 먼저 난 것이 남는다
  spreadFamilySect(ctx, setup);
  spreadChronicle(ctx);
  spreadLegends(ctx);
  spreadDisciples(ctx, setup.disciples);
  refreshBoards(ctx);
  revealAround(ctx, 2);
  // 시작 권역의 마을·역참·나루와 권역 사이 관문은 누구나 안다 (먼 권역의 마을은 가 봐야 안다)
  const home = zoneAt(world, world.start.x, world.start.y);
  for (const site of world.sites) {
    const local =
      (site.kind === 'town' || site.kind === 'station' || site.kind === 'ferry') &&
      zoneAt(world, site.x, site.y) === home;
    if (local || site.kind === 'gate') ctx.s.explored[site.y * world.width + site.x] = true;
  }
  return ctx.commit();
}

/**
 * 이어 가는 강호의 인물: 새 주인공을 모른다 (관계·기억은 전생 주인공의 것이었다).
 * 인물끼리의 관계는 남은 인물만 가리킨다 — 죽은 이의 id 는 리스폰이 다시 쓴다.
 */
function inheritedNpcs(npcs: Npc[]): Npc[] {
  const ids = new Set(npcs.map((n) => n.id));
  return structuredClone(npcs).map((n) => ({
    ...n,
    relation: 0,
    memory: [],
    met: false,
    ties: n.ties.filter((t) => ids.has(t.npcId)),
  }));
}

/** 이어 가는 강호의 세력: 판도는 그대로, 평판은 새 주인공의 것으로 */
function inheritedFactions(fs: FactionState[]): FactionState[] {
  return structuredClone(fs).map((f) => ({ ...f, playerRep: 0 }));
}

/**
 * 가문의 문파: 다른 세력과의 관계를 맞추고(세력 정의의 관계를 상대 쪽에도),
 * 가문을 이은 후손이면 평판을 얹어 주고, 강호에 소문을 낸다.
 */
function spreadFamilySect(ctx: Ctx, setup: LifeSetup): void {
  const fs = setup.familySect;
  if (!fs) return;
  const def = familyFaction(fs, ctx.c);
  for (const f of ctx.s.factions) {
    const rel = def.relations[f.id];
    if (rel !== undefined) f.relations[FAMILY_SECT_ID] = rel;
  }
  const mine = ctx.s.factions.find((f) => f.id === FAMILY_SECT_ID);
  if (mine && setup.lineage) mine.playerRep += ctx.c.balance.familySectHeirRep;
  const hq = ctx.s.world.sites.find((x) => x.factionId === FAMILY_SECT_ID && x.kind === 'hq');
  addRumor(
    ctx,
    ctx.worldText('familySect', {
      sect: fs.name,
      founder: fs.founder,
      where: hq ? `(${hq.x}, ${hq.y})` : '어딘가',
    }),
    2,
  );
}

/** M19.3 이어 온 강호의 첫날: 지난해까지의 연표 마지막 줄(지난 세월, 없으면 전생)이 소문으로 돈다 */
function spreadChronicle(ctx: Ctx): void {
  const { era } = ctx.s;
  const h = era.chronicle ? era.history?.filter((x) => x.year < era.year).at(-1) : undefined;
  if (!h) return;
  const vars = { year: String(h.year), ago: String(ctx.s.era.year - h.year), text: h.text };
  addRumor(ctx, ctx.worldText('chronicleRumor', vars), 2);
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
  p.createdArts = [...setup.createdArts];
  p.insight += setup.insight;
  if (setup.insight > 0) state.record.insightGained.legacy = setup.insight;
  p.fame += setup.fame;
  p.flags.push(...setup.openWalls.map((id) => WALL_OPEN + id));
  // 물려받은 수위도 돌파 시련을 넘지 못한다 (M15), 가문이 연 벽은 빼고 (사슬 길)
  p.exp = Math.min(p.exp + setup.exp, expCap(c, p.exp, setup.openWalls));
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
