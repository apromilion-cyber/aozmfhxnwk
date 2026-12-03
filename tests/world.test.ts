import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import {
  generateWorld,
  siteAt,
  tileAt,
  worldSize,
  zoneAt,
  type WorldMap,
} from '../src/world/generate.js';
import { valueNoiseGrid } from '../src/world/noise.js';
import { computeTerritory } from '../src/engine/territory.js';
import { content, game } from './helpers/fixtures.js';

const world = (seed: number) => generateWorld(new Rng(seed).fork('world'), content);

/** 관도만 따라 BFS 했을 때 닿는 마을 */
function townsReachableByRoad(w: WorldMap): Set<string> {
  const seen = new Set<number>();
  const queue = [w.start];
  const reached = new Set<string>();
  while (queue.length) {
    const { x, y } = queue.shift()!;
    const i = y * w.width + x;
    if (seen.has(i)) continue;
    seen.add(i);
    const site = siteAt(w, x, y);
    if (site?.kind === 'town') reached.add(site.id);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const t = tileAt(w, x + dx, y + dy);
      if (t?.road) queue.push({ x: t.x, y: t.y });
    }
  }
  return reached;
}

describe('노이즈', () => {
  it('[0,1] 범위이며 결정적이다', () => {
    const a = valueNoiseGrid(new Rng(1), 20, 10);
    expect(a).toEqual(valueNoiseGrid(new Rng(1), 20, 10));
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...a)).toBeLessThanOrEqual(1);
  });

  it('이웃 칸끼리 값이 연속적이다 (지형 연속성)', () => {
    const w = 24;
    const g = valueNoiseGrid(new Rng(3), w, 16);
    let jump = 0;
    for (let i = 0; i < g.length - 1; i++) if ((i + 1) % w) jump += Math.abs(g[i]! - g[i + 1]!);
    const avgNeighborDiff = jump / (g.length - 16);
    expect(avgNeighborDiff).toBeLessThan(0.15); // 완전 무작위라면 ~0.33
  });
});

describe('월드 생성 v2', () => {
  it('같은 시드는 같은 월드를 만든다', () => {
    expect(world(5)).toEqual(world(5));
    expect(world(5)).not.toEqual(world(6));
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('시드 %i: 구조적 불변식', (seed) => {
    const w = world(seed);
    const b = worldSize(content);
    expect(w.tiles).toHaveLength(b.width * b.height);
    // 시작점은 마을
    expect(siteAt(w, w.start.x, w.start.y)?.kind).toBe('town');
    // 마을 수, 세력 본거지
    expect(w.sites.filter((s) => s.kind === 'town')).toHaveLength(b.towns);
    for (const f of content.factions.filter((x) => !x.dormant))
      expect(w.sites.some((s) => s.factionId === f.id)).toBe(true);
    // 칸 하나에 장소 하나
    expect(new Set(w.sites.map((s) => `${s.x},${s.y}`)).size).toBe(w.sites.length);
    // 모든 마을은 관도로 이어져 있다
    expect(townsReachableByRoad(w).size).toBe(b.towns);
    // 지역은 지형과 일치
    for (const t of w.tiles) {
      expect(content.regions.find((r) => r.id === t.regionId)?.terrain).toBe(t.terrain);
    }
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 32])(
    '시드 %i: 시작 마을의 사방 중 적어도 하나는 안전하다 (위험도 2 이하)',
    (seed) => {
      const w = world(seed);
      const safe = [
        [0, -1],
        [0, 1],
        [1, 0],
        [-1, 0],
      ].filter(([dx, dy]) => {
        const t = tileAt(w, w.start.x + dx!, w.start.y + dy!);
        return t && content.regions.find((r) => r.id === t.regionId)!.danger <= 2;
      });
      expect(safe.length).toBeGreaterThan(0);
    },
  );

  it('시작점에서 멀수록 평균 위험도가 높다', () => {
    let near = 0;
    let far = 0;
    let nn = 0;
    let fn = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const w = world(seed);
      for (const t of w.tiles) {
        const d = Math.hypot(t.x - w.start.x, t.y - w.start.y);
        const danger = content.regions.find((r) => r.id === t.regionId)!.danger;
        if (d <= 4) {
          near += danger;
          nn++;
        } else if (d >= 10) {
          far += danger;
          fn++;
        }
      }
    }
    expect(far / fn).toBeGreaterThan(near / nn + 1.5);
  });
});

describe('세력 영역', () => {
  it('본거지 칸은 그 세력의 영역이다', () => {
    const s = game(2);
    const terr = computeTerritory(s, content);
    for (const site of s.world.sites.filter((x) => x.factionId)) {
      expect(terr[site.y * s.world.width + site.x]).toBe(site.factionId);
    }
  });

  it('세력이 커지면 영역도 넓어진다', () => {
    const s = game(2);
    const count = (id: string) => computeTerritory(s, content).filter((t) => t === id).length;
    const before = count('heukrang');
    s.factions.find((f) => f.id === 'heukrang')!.power *= 2;
    expect(count('heukrang')).toBeGreaterThan(before);
  });
});

describe('권역 (M14)', () => {
  const start = content.zones.find((z) => z.start)!;
  const outer = content.zones.filter((z) => !z.start);

  it('표본 권역이 둘 이상이고 강호 지도는 권역들의 바깥 직사각형이다', () => {
    expect(content.zones.length).toBeGreaterThanOrEqual(2);
    const w = world(3);
    expect(w.zones.map((z) => z.id)).toEqual(content.zones.map((z) => z.id));
    expect(w.width * w.height).toBe(content.zones.reduce((n, z) => n + z.width * z.height, 0));
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    '시드 %i: 권역마다 마을 수, 관문은 바깥 권역 쪽에서 길로 이어진다',
    (seed) => {
      const w = world(seed);
      for (const z of content.zones) {
        const towns = w.sites.filter((s) => s.kind === 'town' && zoneAt(w, s.x, s.y) === z.id);
        expect(towns).toHaveLength(z.towns);
      }
      expect(zoneAt(w, w.start.x, w.start.y)).toBe(start.id);
      for (const z of outer) {
        const gate = w.sites.find((s) => s.kind === 'gate' && s.refId === z.id);
        expect(gate?.name).toBe(z.gate);
        expect(zoneAt(w, gate!.x, gate!.y)).toBe(z.id);
        expect(tileAt(w, gate!.x, gate!.y)?.road).toBe(true);
      }
    },
  );

  it('권역에 매인 지역은 그 권역에만 놓인다 (그 지형의 다른 지역이 없을 때만 빌려 쓴다)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = world(seed);
      for (const t of w.tiles) {
        const r = content.regions.find((x) => x.id === t.regionId)!;
        const z = zoneAt(w, t.x, t.y);
        if (!r.zone || r.zone === z) continue;
        const local = content.regions.filter(
          (x) => x.terrain === t.terrain && (x.zone === z || !x.zone),
        );
        expect(local, `${t.regionId} @ ${z}`).toHaveLength(0);
      }
    }
  });

  it('세력의 본거지는 그 세력의 권역에 선다', () => {
    for (const seed of [1, 2, 3, 4]) {
      const w = world(seed);
      for (const f of content.factions.filter((x) => x.zone && !x.dormant)) {
        const hq = w.sites.find((s) => s.factionId === f.id);
        expect(zoneAt(w, hq!.x, hq!.y)).toBe(f.zone);
      }
    }
  });

  it('바깥 권역은 관문 곁이 가장 안전하고 멀수록 험해진다', () => {
    for (const z of outer) {
      let near = 0;
      let far = 0;
      let nn = 0;
      let nf = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const w = world(seed);
        const gate = w.sites.find((s) => s.kind === 'gate' && s.refId === z.id)!;
        for (const t of w.tiles) {
          if (zoneAt(w, t.x, t.y) !== z.id || t.siteId) continue;
          const d = Math.abs(t.x - gate.x) + Math.abs(t.y - gate.y);
          const danger = content.regions.find((r) => r.id === t.regionId)!.danger;
          if (d <= 3) {
            near += danger;
            nn++;
          } else if (d >= 12) {
            far += danger;
            nf++;
          }
        }
      }
      expect(near / nn).toBeLessThan(far / nf);
      expect(near / nn).toBeLessThanOrEqual(z.danger[0] + 2.5);
    }
  });
});
