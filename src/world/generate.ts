import type { Rng } from '../core/rng.js';
import type { Content, Faction, Region, Terrain, Zone } from '../content/schema.js';
import { zonesTouch } from '../content/geometry.js';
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

/** 시작 권역 (콘텐츠 로더가 꼭 하나임을 검증한다) */
export function startZone(c: Content): Zone {
  const z = c.zones.find((x) => x.start) ?? c.zones[0];
  if (!z) throw new Error('권역이 없습니다');
  return z;
}

/** 권역 안의 칸들을 권역 안 행 우선 순서로 (시작 권역의 생성 순서를 지키기 위해) */
function zoneTiles(world: WorldMap, z: ZonePlacement): Tile[] {
  const out: Tile[] = [];
  for (let y = z.y; y < z.y + z.height; y++)
    for (let x = z.x; x < z.x + z.width; x++) {
      const t = tileAt(world, x, y);
      if (t) out.push(t);
    }
  return out;
}

/**
 * 권역마다 어느 권역과 이어지는가 (시작 권역에서 너비 우선, 콘텐츠 순서).
 * 시작 권역이 아닌 권역은 저보다 시작에 가까운 이웃 하나와 관문으로 이어진다.
 */
export function zoneParents(c: Content): Map<string, string> {
  const parents = new Map<string, string>();
  const start = startZone(c);
  const queue = [start];
  const seen = new Set([start.id]);
  while (queue.length) {
    const cur = queue.shift() as Zone;
    for (const z of c.zones) {
      if (seen.has(z.id) || !zonesTouch(cur, z)) continue;
      seen.add(z.id);
      parents.set(z.id, cur.id);
      queue.push(z);
    }
  }
  return parents;
}

/** 두 권역의 맞댄 변 위의 칸들: [바깥 권역 쪽 칸, 안쪽 권역 쪽 칸] */
function borderPairs(
  outer: Zone,
  inner: Zone,
): [{ x: number; y: number }, { x: number; y: number }][] {
  const pairs: [{ x: number; y: number }, { x: number; y: number }][] = [];
  const ys = [Math.max(outer.y, inner.y), Math.min(outer.y + outer.height, inner.y + inner.height)];
  const xs = [Math.max(outer.x, inner.x), Math.min(outer.x + outer.width, inner.x + inner.width)];
  if (outer.x + outer.width === inner.x)
    for (let y = ys[0] as number; y < (ys[1] as number); y++)
      pairs.push([
        { x: inner.x - 1, y },
        { x: inner.x, y },
      ]);
  else if (inner.x + inner.width === outer.x)
    for (let y = ys[0] as number; y < (ys[1] as number); y++)
      pairs.push([
        { x: outer.x, y },
        { x: outer.x - 1, y },
      ]);
  else if (outer.y + outer.height === inner.y)
    for (let x = xs[0] as number; x < (xs[1] as number); x++)
      pairs.push([
        { x, y: inner.y - 1 },
        { x, y: inner.y },
      ]);
  else if (inner.y + inner.height === outer.y)
    for (let x = xs[0] as number; x < (xs[1] as number); x++)
      pairs.push([
        { x, y: outer.y },
        { x, y: outer.y - 1 },
      ]);
  return pairs;
}

/** 권역에 놓일 지역 후보: 이 권역 것 → 권역 없는 것 → 같은 지형 전부 (빈칸은 content:report 가 경고) */
export function zoneRegions(c: Content, zone: Zone, terrain: Terrain): Region[] {
  const same = c.regions.filter((r) => r.terrain === terrain);
  const own = same.filter((r) => r.zone === zone.id);
  if (own.length) return own;
  const free = same.filter((r) => !r.zone);
  return free.length ? free : same;
}

/**
 * 시드 기반 월드 생성. 동일 시드 + 동일 콘텐츠 → 동일 월드.
 * 강호는 권역(`data/zones.json`) 직사각형을 이어 붙인 한 장의 지도다.
 * 1) 시작 권역: 노이즈 지형, 시작 마을에서 멀수록 위험 (M13 까지의 강호와 같은 방식)
 * 2) 다른 권역: 지형 성향을 더한 노이즈, 관문에서 멀수록 위험
 * 3) 권역마다 마을·본산, 마을을 잇는 관도  4) 관문과 그 양쪽 마을을 잇는 길
 */
export function generateWorld(rng: Rng, content: Content): WorldMap {
  const size = worldSize(content);
  const start = startZone(content);
  const world: WorldMap = {
    width: size.width,
    height: size.height,
    tiles: [],
    sites: [],
    start: { x: start.x + Math.floor(start.width / 2), y: start.y + Math.floor(start.height / 2) },
    zones: content.zones.map((z) => ({
      id: z.id,
      x: z.x,
      y: z.y,
      width: z.width,
      height: z.height,
    })),
  };
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++)
      world.tiles.push({ x, y, terrain: '평야', regionId: 'town', road: false, siteId: null });

  // 시작 권역: 난수 스트림까지 M13 의 강호와 같다
  terrainStart(world, rng, content, start);
  const parents = zoneParents(content);
  const gates = new Map<string, { x: number; y: number }>();
  for (const z of content.zones) {
    if (z.start) continue;
    const parent = content.zones.find((p) => p.id === parents.get(z.id));
    if (!parent) continue;
    gates.set(z.id, terrainOuter(world, rng.fork(`zone:${z.id}`), content, z, parent));
  }

  const names = new Set<string>();
  const homeZone = (f: Faction) =>
    f.zone && content.zones.some((z) => z.id === f.zone) ? f.zone : start.id;
  const sr = rng.fork('sites');
  placeStartSites(world, sr, content, start, names);
  for (const f of content.factions)
    if (!f.dormant && homeZone(f) === start.id)
      placeFactionHq(world, f, sr, content, zoneTiles(world, start));
  buildRoads(world, start);
  // 관문은 바깥 권역 쪽 칸에 서므로 시작 권역의 배치와 겹치지 않는다. 바깥 권역의 마을보다 먼저 세운다.
  for (const [zoneId, g] of gates) placeGate(world, content, zoneId, g);
  for (const z of content.zones) {
    if (z.start) continue;
    const zr = rng.fork(`zone:${z.id}`).fork('sites');
    placeOuterSites(world, zr, content, z, names);
    for (const f of content.factions)
      if (!f.dormant && homeZone(f) === z.id)
        placeFactionHq(world, f, zr, content, zoneTiles(world, z));
    buildRoads(world, z);
  }
  for (const [zoneId, g] of gates) connectGate(world, g, [zoneId, parents.get(zoneId) ?? start.id]);
  // 역참·나루 (M14.3): 다른 배치를 흔들지 않게 따로 난수를 쓰고 맨 나중에 놓는다
  const tr = rng.fork('travel');
  for (const z of content.zones) placeTravelSites(world, tr.fork(z.id), z);
  // 비경 (M14.4)
  const dr = rng.fork('delve');
  for (const d of content.delves) placeFixedSite(world, dr.fork(d.id), content, d, 'delve');
  // 명승 (M14.5)
  const lr = rng.fork('landmark');
  for (const l of content.landmarks) placeFixedSite(world, lr.fork(l.id), content, l, 'landmark');
  return world;
}

/** 시작 권역의 지형·지역 (시작 마을에서 멀수록 위험). 권역 안 좌표로 계산해 자리만 옮긴다. */
function terrainStart(world: WorldMap, rng: Rng, content: Content, zone: Zone): void {
  const { width, height } = zone;
  const elevation = valueNoiseGrid(rng.fork('elevation'), width, height, 3, 6);
  const moisture = valueNoiseGrid(rng.fork('moisture'), width, height, 2, 8);
  const center = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
  const maxDist = distance({ x: 0, y: 0 }, center);
  const regionRng = rng.fork('region');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // 시작 요람: 중앙 근처는 고도를 낮추고 습도를 중간으로 당겨 평야가 되게 한다.
      // (갓 출도한 무인이 첫걸음에 설산·독무 늪으로 떨어지지 않도록)
      const cradle = Math.min(1, distance({ x, y }, center) / CRADLE_RADIUS);
      const e = (elevation[i] ?? 0.5) * (0.55 + 0.45 * cradle) + zone.terrain.elevation * cradle;
      const m = 0.5 + ((moisture[i] ?? 0.5) - 0.5) * cradle + zone.terrain.moisture * cradle;
      const terrain = terrainFor(Math.max(e, 0.25 * (1 - cradle) + e * cradle), m);
      const targetDanger = (distance({ x, y }, center) / maxDist) * 9;
      const t = tileAt(world, zone.x + x, zone.y + y) as Tile;
      t.terrain = terrain;
      t.regionId = pickRegion(regionRng, zoneRegions(content, zone, terrain), targetDanger).id;
    }
  }
}

/** 다른 권역의 지형·지역. 관문 자리를 정해 돌려준다 (관문에서 멀수록 위험). */
function terrainOuter(
  world: WorldMap,
  rng: Rng,
  content: Content,
  zone: Zone,
  parent: Zone,
): { x: number; y: number } {
  const { width, height } = zone;
  const elevation = valueNoiseGrid(rng.fork('elevation'), width, height, 3, 6);
  const moisture = valueNoiseGrid(rng.fork('moisture'), width, height, 2, 8);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const t = tileAt(world, zone.x + x, zone.y + y) as Tile;
      t.terrain = terrainFor(
        (elevation[i] ?? 0.5) + zone.terrain.elevation,
        (moisture[i] ?? 0.5) + zone.terrain.moisture,
      );
    }
  // 관문: 맞댄 변의 가운데 절반에서, 양쪽 모두 물·설원이 아닌 칸 (없으면 가운데)
  const pairs = borderPairs(zone, parent);
  const mid = pairs.slice(Math.floor(pairs.length / 4), Math.ceil((pairs.length * 3) / 4));
  const passable = (p: { x: number; y: number }) => {
    const t = tileAt(world, p.x, p.y);
    return !!t && t.terrain !== '강호' && t.terrain !== '설원';
  };
  const good = mid.filter(([o, i]) => passable(o) && passable(i));
  const pick = good.length ? rng.pick(good) : (pairs[Math.floor(pairs.length / 2)] ?? pairs[0]);
  if (!pick) throw new Error(`권역 ${zone.id} 이(가) ${parent.id} 와 맞닿지 않습니다`);
  const gate = pick[0];
  const g = tileAt(world, gate.x, gate.y) as Tile;
  if (g.terrain === '강호' || g.terrain === '설원') g.terrain = '평야';
  let maxDist = 1;
  for (let y = zone.y; y < zone.y + height; y++)
    for (let x = zone.x; x < zone.x + width; x++)
      maxDist = Math.max(maxDist, distance({ x, y }, gate));
  const [lo, hi] = zone.danger;
  const regionRng = rng.fork('region');
  for (const t of zoneTiles(world, zone)) {
    const target = lo + (hi - lo) * (distance(t, gate) / maxDist);
    t.regionId = pickRegion(regionRng, zoneRegions(content, zone, t.terrain), target).id;
  }
  return gate;
}

function pickRegion(rng: Rng, candidates: readonly Region[], target: number): Region {
  return rng.weighted(
    candidates.map((r) => ({ item: r, weight: r.weight / (1 + (r.danger - target) ** 2) })),
  );
}

/** 마을 만들기 도구 (이름은 강호 전체에서 겹치지 않는다) */
function townMaker(world: WorldMap, rng: Rng, content: Content, usedNames: Set<string>) {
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
  return (t: Tile) => {
    const id = `town_${world.sites.length}`;
    world.sites.push({
      id,
      name: townName(),
      kind: 'town',
      factionId: null,
      refId: null,
      x: t.x,
      y: t.y,
    });
    t.siteId = id;
    t.terrain = '도시';
    t.regionId = 'town';
  };
}

const farFrom = (world: WorldMap, min: number) => (t: Tile) =>
  world.sites.every((s) => distance(s, t) >= min);

function placeStartSites(
  world: WorldMap,
  rng: Rng,
  content: Content,
  zone: Zone,
  names: Set<string>,
): void {
  const b = content.balance;
  const tiles = zoneTiles(world, zone);
  const farFromSites = farFrom(world, b.siteMinDistance);
  const makeTown = townMaker(world, rng, content, names);
  let towns = 0;
  const add = (t: Tile) => {
    makeTown(t);
    towns++;
  };

  // 시작 마을: 중앙에서 가장 가까운 물이 아닌 칸
  const land = tiles.filter((t) => t.terrain !== '강호');
  const startTile = [...(land.length ? land : tiles)].sort(
    (a, b2) => distance(a, world.start) - distance(b2, world.start) || a.y - b2.y || a.x - b2.x,
  )[0];
  if (!startTile) throw new Error('월드에 타일이 없습니다');
  add(startTile);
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
  for (let k = 0; k < b.waypointTowns && towns < zone.towns; k++) {
    const pool = tiles.filter((t) => {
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
    add(t);
  }

  // 나머지 마을: 거리 제약을 지키며 무작위 배치 (실패하면 제약 완화)
  for (let attempt = 0; towns < zone.towns && attempt < 2000; attempt++) {
    const t = rng.pick(tiles);
    const relaxed = attempt > 1000;
    if (t.siteId || t.terrain === '강호' || t.terrain === '설원') continue;
    if (!relaxed && !farFromSites(t)) continue;
    add(t);
  }
}

/** 다른 권역의 마을 */
function placeOuterSites(
  world: WorldMap,
  rng: Rng,
  content: Content,
  zone: Zone,
  names: Set<string>,
): void {
  const tiles = zoneTiles(world, zone);
  const farFromSites = farFrom(world, content.balance.siteMinDistance);
  const makeTown = townMaker(world, rng, content, names);
  let towns = 0;
  for (let attempt = 0; towns < zone.towns && attempt < 2000; attempt++) {
    const t = rng.pick(tiles);
    if (t.siteId || t.terrain === '강호' || t.terrain === '설원') continue;
    if (attempt <= 1000 && !farFromSites(t)) continue;
    makeTown(t);
    towns++;
  }
}

/**
 * 역참은 권역의 마을 곁(2칸 안) 길가에, 나루는 뭍에 닿은 물가 칸에 선다.
 * 역참은 마을이 생긴 순서대로 (시작 권역이면 시작 마을부터).
 */
function placeTravelSites(world: WorldMap, rng: Rng, zone: Zone): void {
  const tiles = zoneTiles(world, zone);
  const towns = world.sites.filter((s) => s.kind === 'town' && zoneAt(world, s.x, s.y) === zone.id);
  const add = (t: Tile, kind: 'station' | 'ferry', name: string) => {
    const id = `${kind}_${world.sites.length}`;
    world.sites.push({ id, name, kind, factionId: null, refId: null, x: t.x, y: t.y });
    t.siteId = id;
  };
  for (let k = 0; k < Math.min(zone.stations, towns.length); k++) {
    const town = towns[k] as Site;
    const near = tiles
      .filter((t) => !t.siteId && t.terrain !== '강호' && steps(t, town) <= 2 && steps(t, town) > 0)
      .sort(
        (a, b) =>
          Number(b.road) - Number(a.road) ||
          steps(a, town) - steps(b, town) ||
          a.y - b.y ||
          a.x - b.x,
      );
    const t = near[0];
    if (!t) continue;
    layRoad(world, town, t);
    add(t, 'station', `${town.name} 역참`);
  }
  const land = (t: Tile) =>
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => {
      const n = tileAt(world, t.x + (dx ?? 0), t.y + (dy ?? 0));
      return !!n && n.terrain !== '강호';
    });
  const shore = tiles.filter((t) => !t.siteId && t.terrain === '강호' && land(t));
  const used = new Set<string>();
  for (let k = 0; k < zone.ferries && shore.length;) {
    const t = rng.pick(shore);
    shore.splice(shore.indexOf(t), 1);
    if (world.sites.some((s) => s.kind === 'ferry' && distance(s, t) < 6)) continue;
    k++;
    const town = [...towns].sort(
      (a, b) => steps(a, t) - steps(b, t) || a.id.localeCompare(b.id),
    )[0];
    const base = town ? `${town.name} 나루` : `${zone.name} 나루`;
    const name = used.has(base) ? `${base}(${k + 1})` : base;
    used.add(base);
    add(t, 'ferry', name);
  }
}

/** 데이터에 이름이 정해진 장소 (비경·명승) */
export interface FixedSiteDef {
  id: string;
  name: string;
  zone?: string | undefined;
  terrains: readonly Terrain[];
  minDanger: number;
}

/**
 * 비경·명승을 그 권역의 맞는 지형·위험도 칸에 세운다 (관도·다른 장소와 겹치지 않게).
 * 맞는 칸이 없으면 조건을 차례로 푼다: 위험도 → 지형. 권역이 없으면 시작 권역.
 */
export function placeFixedSite(
  world: WorldMap,
  rng: Rng,
  content: Content,
  def: FixedSiteDef,
  kind: 'delve' | 'landmark',
): void {
  const zone = content.zones.find((z) => z.id === def.zone) ?? startZone(content);
  const free = zoneTiles(world, zone).filter((t) => !t.siteId && !t.road && t.terrain !== '도시');
  const danger = (t: Tile) => content.regions.find((r) => r.id === t.regionId)?.danger ?? 0;
  const fits = free.filter((t) => def.terrains.includes(t.terrain));
  const best = fits.filter((t) => danger(t) >= def.minDanger);
  const pool = best.length ? best : fits.length ? fits : free;
  if (!pool.length) return;
  const t = rng.pick(pool);
  const id = `${kind}_${def.id}`;
  world.sites.push({ id, name: def.name, kind, factionId: null, refId: def.id, x: t.x, y: t.y });
  t.siteId = id;
}

/** 관문: 바깥 권역 쪽 칸에 세운다 */
function placeGate(
  world: WorldMap,
  content: Content,
  zoneId: string,
  at: { x: number; y: number },
): void {
  const zone = content.zones.find((z) => z.id === zoneId);
  const t = tileAt(world, at.x, at.y);
  if (!zone || !t) return;
  const id = `gate_${zoneId}`;
  world.sites.push({
    id,
    name: zone.gate ?? `${zone.name} 관문`,
    kind: 'gate',
    factionId: null,
    refId: zoneId,
    x: t.x,
    y: t.y,
  });
  t.siteId = id;
}

/** 관문과 양쪽 권역에서 가장 가까운 마을을 길로 잇는다 */
function connectGate(world: WorldMap, gate: { x: number; y: number }, zoneIds: string[]): void {
  for (const zid of zoneIds) {
    const towns = world.sites.filter((s) => s.kind === 'town' && zoneAt(world, s.x, s.y) === zid);
    const near = [...towns].sort(
      (a, b) => steps(a, gate) - steps(b, gate) || a.id.localeCompare(b.id),
    )[0];
    if (near) layRoad(world, near, gate);
  }
}

/**
 * 세력 하나의 본거지를 세운다. 도시를 본거지로 삼는 세력은 주인 없는 마을을 차지하고,
 * 나머지는 맞는 지형에 본산을 연다. 구버전 세이브의 강호에 새 세력을 들일 때도 쓴다.
 */
export function placeFactionHq(
  world: WorldMap,
  f: Faction,
  rng: Rng,
  content: Content,
  tiles: readonly Tile[] = world.tiles,
): void {
  const inArea = new Set(tiles);
  const towns = world.sites.filter(
    (s) => s.kind === 'town' && inArea.has(tileAt(world, s.x, s.y) as Tile),
  );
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
  const fits = tiles.filter((t) => !t.siteId && f.hqTerrain.includes(t.terrain) && far(t));
  const candidates = fits.filter(near).length ? fits.filter(near) : fits;
  const pool = candidates.length ? candidates : tiles.filter((t) => !t.siteId);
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

/** 권역의 마을들을 최소 신장 트리(Prim)로 연결하고, 맨해튼 경로로 관도를 깐다 */
function buildRoads(world: WorldMap, zone: ZonePlacement): void {
  const towns = world.sites.filter((s) => s.kind === 'town' && zoneAt(world, s.x, s.y) === zone.id);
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

function layRoad(world: WorldMap, a: { x: number; y: number }, b: { x: number; y: number }): void {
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
