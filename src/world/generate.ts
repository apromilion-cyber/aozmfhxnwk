import type { Rng } from '../core/rng.js';
import type { Content, Faction, Region, Terrain } from '../content/schema.js';
import { valueNoiseGrid } from './noise.js';

export interface Tile {
  x: number;
  y: number;
  terrain: Terrain;
  regionId: string;
  road: boolean;
  siteId: string | null;
}

/**
 * 장소 종류. town 마을 · hq 본산 · gate 권역 사이 관문 (M14) · station 역참 · ferry 나루 (M14.3 먼 길)
 * · landmark 명승 (M14.5) · delve 비경 (M14.4)
 */
export const SITE_KINDS = ['town', 'hq', 'gate', 'station', 'ferry', 'landmark', 'delve'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export interface Site {
  id: string;
  name: string;
  kind: SiteKind;
  x: number;
  y: number;
  /** 본산의 주인, 또는 마을을 본거지로 삼은 세력 */
  factionId: string | null;
  /** 명승·비경의 콘텐츠 id, 관문이면 바깥 권역 id */
  refId: string | null;
}

/** 권역의 자리 (M14) */
export interface ZonePlacement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorldMap {
  width: number;
  height: number;
  tiles: Tile[]; // row-major: index = y * width + x
  sites: Site[];
  start: { x: number; y: number };
  zones: ZonePlacement[];
}

/** 콘텐츠의 권역들이 이루는 강호 지도 크기와 마을 총수 */
export function worldSize(c: Content): { width: number; height: number; towns: number } {
  return {
    width: Math.max(...c.zones.map((z) => z.x + z.width)),
    height: Math.max(...c.zones.map((z) => z.y + z.height)),
    towns: c.zones.reduce((n, z) => n + z.towns, 0),
  };
}

/** (x, y) 가 속한 권역 id (지도 밖이면 undefined) */
export function zoneAt(world: WorldMap, x: number, y: number): string | undefined {
  return world.zones.find((z) => x >= z.x && y >= z.y && x < z.x + z.width && y < z.y + z.height)
    ?.id;
}

export function tileAt(world: WorldMap, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return undefined;
  return world.tiles[y * world.width + x];
}

export function siteAt(world: WorldMap, x: number, y: number): Site | undefined {
  const id = tileAt(world, x, y)?.siteId;
  return id ? world.sites.find((s) => s.id === id) : undefined;
}

export const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** 맨해튼 거리 (이동 칸 수) */
export const steps = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** 시작점 주변 안전 지대 반경 */
const CRADLE_RADIUS = 4;

function terrainFor(elevation: number, moisture: number): Exclude<Terrain, '도시'> {
  if (elevation > 0.8) return '설원';
  if (elevation > 0.63) return '산악';
  if (elevation < 0.18) return '강호';
  if (moisture < 0.3) return '사막';
  if (moisture > 0.7) return '밀림';
  return '평야';
}

/**
 * 시드 기반 월드 생성. 동일 시드 + 동일 콘텐츠 → 동일 월드.
 * 1) 노이즈로 지형  2) 시작점에서 멀수록 위험한 지역 배정
 * 3) 마을·본산 배치  4) 마을을 최소 신장 트리로 잇는 관도
 */
export function generateWorld(rng: Rng, content: Content): WorldMap {
  const zone = content.zones.find((z) => z.start) ?? content.zones[0];
  if (!zone) throw new Error('권역이 없습니다');
  const { width, height } = zone;
  const elevation = valueNoiseGrid(rng.fork('elevation'), width, height, 3, 6);
  const moisture = valueNoiseGrid(rng.fork('moisture'), width, height, 2, 8);
  const center = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
  const maxDist = distance({ x: 0, y: 0 }, center);
  const regionRng = rng.fork('region');

  const tiles: Tile[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // 시작 요람: 중앙 근처는 고도를 낮추고 습도를 중간으로 당겨 평야가 되게 한다.
      // (갓 출도한 무인이 첫걸음에 설산·독무 늪으로 떨어지지 않도록)
      const cradle = Math.min(1, distance({ x, y }, center) / CRADLE_RADIUS);
      const e = (elevation[i] ?? 0.5) * (0.55 + 0.45 * cradle);
      const m = 0.5 + ((moisture[i] ?? 0.5) - 0.5) * cradle;
      const terrain = terrainFor(Math.max(e, 0.25 * (1 - cradle) + e * cradle), m);
      const targetDanger = (distance({ x, y }, center) / maxDist) * 9;
      tiles.push({
        x,
        y,
        terrain,
        regionId: pickRegion(regionRng, content.regions, terrain, targetDanger).id,
        road: false,
        siteId: null,
      });
    }
  }
  const world: WorldMap = {
    width,
    height,
    tiles,
    sites: [],
    start: center,
    zones: [{ id: zone.id, x: 0, y: 0, width, height }],
  };
  placeSites(world, rng.fork('sites'), content, zone.towns);
  buildRoads(world);
  return world;
}

function pickRegion(
  rng: Rng,
  regions: readonly Region[],
  terrain: Terrain,
  target: number,
): Region {
  const candidates = regions.filter((r) => r.terrain === terrain);
  return rng.weighted(
    candidates.map((r) => ({ item: r, weight: r.weight / (1 + (r.danger - target) ** 2) })),
  );
}

function placeSites(world: WorldMap, rng: Rng, content: Content, townCount: number): void {
  const b = content.balance;
  const farFromSites = (t: Tile) => world.sites.every((s) => distance(s, t) >= b.siteMinDistance);
  const occupy = (t: Tile, site: Omit<Site, 'x' | 'y'>) => {
    world.sites.push({ ...site, x: t.x, y: t.y });
    t.siteId = site.id;
  };
  const usedNames = new Set<string>();
  const townName = () => {
    const n = content.names;
    for (let i = 0; i < 50; i++) {
      const name = rng.pick(n.townPrefix) + rng.pick(n.townSuffix) + rng.pick(n.townKind);
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
    return `마을${usedNames.size + 1}`;
  };
  const makeTown = (t: Tile) => {
    occupy(t, {
      id: `town_${world.sites.length}`,
      name: townName(),
      kind: 'town',
      factionId: null,
      refId: null,
    });
    t.terrain = '도시';
    t.regionId = 'town';
  };

  // 시작 마을: 중앙에서 가장 가까운 물이 아닌 칸
  const land = world.tiles.filter((t) => t.terrain !== '강호');
  const startTile = [...(land.length ? land : world.tiles)].sort(
    (a, b2) => distance(a, world.start) - distance(b2, world.start) || a.y - b2.y || a.x - b2.x,
  )[0];
  if (!startTile) throw new Error('월드에 타일이 없습니다');
  makeTown(startTile);
  world.start = { x: startTile.x, y: startTile.y };

  // 길목 마을 (M11): 시작 마을에서 적당히 떨어진 고리(waypointMin~Max)에, 서로 다른 방향으로.
  // 갓 태어난 몸으로 버틸 만한 마을이 여럿 있어야 대안 시작점(먼 객지·옛 사문)이 겹치지 않는다.
  const angle = (t: { x: number; y: number }) =>
    Math.atan2(t.y - world.start.y, t.x - world.start.x);
  const apart = (a: number, b2: number) => {
    const d = Math.abs(a - b2) % (2 * Math.PI);
    return Math.min(d, 2 * Math.PI - d);
  };
  const ring: number[] = [];
  for (let k = 0; k < b.waypointTowns && world.sites.length < townCount; k++) {
    const pool = world.tiles.filter((t) => {
      if (t.siteId || t.terrain === '강호' || t.terrain === '설원' || !farFromSites(t))
        return false;
      const d = distance(t, world.start);
      return (
        d >= b.waypointMin &&
        d <= b.waypointMax &&
        ring.every((a) => apart(a, angle(t)) >= (Math.PI * 2) / (b.waypointTowns + 1))
      );
    });
    if (!pool.length) break;
    const t = rng.pick(pool);
    ring.push(angle(t));
    makeTown(t);
  }

  // 나머지 마을: 거리 제약을 지키며 무작위 배치 (실패하면 제약 완화)
  for (let attempt = 0; world.sites.length < townCount && attempt < 2000; attempt++) {
    const t = rng.pick(world.tiles);
    const relaxed = attempt > 1000;
    if (t.siteId || t.terrain === '강호' || t.terrain === '설원') continue;
    if (!relaxed && !farFromSites(t)) continue;
    makeTown(t);
  }

  // 세력 본거지
  for (const f of content.factions) placeFactionHq(world, f, rng, content);
}

/**
 * 세력 하나의 본거지를 세운다. 도시를 본거지로 삼는 세력은 주인 없는 마을을 차지하고,
 * 나머지는 맞는 지형에 본산을 연다. 구버전 세이브의 강호에 새 세력을 들일 때도 쓴다.
 */
export function placeFactionHq(world: WorldMap, f: Faction, rng: Rng, content: Content): void {
  const towns = world.sites.filter((s) => s.kind === 'town');
  if (f.hqTerrain.includes('도시')) {
    // 아직 주인이 없는 마을 중 시작 마을이 아닌 곳을 우선
    const free = towns.filter((s) => s.factionId === null);
    const town = free.find((s) => s.id !== towns[0]?.id) ?? free[0] ?? towns[0];
    if (town) town.factionId = f.id;
    return;
  }
  const far = (t: Tile) =>
    world.sites.every((s) => distance(s, t) >= content.balance.siteMinDistance);
  const near = (t: Tile) => f.hqNear === undefined || distance(t, world.start) <= f.hqNear;
  const fits = world.tiles.filter((t) => !t.siteId && f.hqTerrain.includes(t.terrain) && far(t));
  const candidates = fits.filter(near).length ? fits.filter(near) : fits;
  const pool = candidates.length ? candidates : world.tiles.filter((t) => !t.siteId);
  const t = rng.pick(pool);
  world.sites.push({
    id: `hq_${f.id}`,
    name: f.hqName,
    kind: 'hq',
    factionId: f.id,
    refId: null,
    x: t.x,
    y: t.y,
  });
  t.siteId = `hq_${f.id}`;
}

/** 마을들을 최소 신장 트리(Prim)로 연결하고, 맨해튼 경로로 관도를 깐다 */
function buildRoads(world: WorldMap): void {
  const towns = world.sites.filter((s) => s.kind === 'town');
  if (towns.length < 2) return;
  const connected = [towns[0] as Site];
  const rest = towns.slice(1);
  while (rest.length) {
    let best: { from: Site; idx: number; d: number } | null = null;
    for (const from of connected) {
      rest.forEach((to, idx) => {
        const d = steps(from, to);
        if (!best || d < best.d) best = { from, idx, d };
      });
    }
    if (!best) break;
    const { from, idx } = best;
    const [to] = rest.splice(idx, 1);
    if (!to) break;
    layRoad(world, from, to);
    connected.push(to);
  }
}

function layRoad(world: WorldMap, a: Site, b: Site): void {
  let { x, y } = a;
  const mark = () => {
    const t = tileAt(world, x, y);
    if (t) t.road = true;
  };
  mark();
  while (x !== b.x || y !== b.y) {
    // 남은 거리가 긴 축으로 먼저 이동 → 대각선에 가까운 계단형 길
    if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x);
    else y += Math.sign(b.y - y);
    mark();
  }
}
