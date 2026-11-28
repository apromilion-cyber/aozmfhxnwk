import { describe, expect, it } from 'vitest';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { eligibleFortunes } from '../src/engine/fortune.js';
import { advanceWorld } from '../src/engine/worldsim.js';
import { zoneAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const DIRS = [
  ['e', -1, 0],
  ['w', 1, 0],
  ['s', 0, -1],
  ['n', 0, 1],
] as const;

/** 명승 바로 옆 칸에 세워 두고, 들어서는 방향을 돌려준다 */
function besideLandmark(s: GameState, id: string) {
  const site = s.world.sites.find((x) => x.kind === 'landmark' && x.refId === id)!;
  for (const [dir, dx, dy] of DIRS) {
    const x = site.x + dx;
    const y = site.y + dy;
    if (x < 0 || y < 0 || x >= s.world.width || y >= s.world.height) continue;
    s.player.x = x;
    s.player.y = y;
    return { site, dir };
  }
  throw new Error('옆 칸 없음');
}

describe('명승 (M14.5)', () => {
  it('명승마다 강호에 하나씩, 정해진 권역에 선다', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = game(seed);
      for (const l of content.landmarks) {
        const sites = s.world.sites.filter((x) => x.kind === 'landmark' && x.refId === l.id);
        expect(sites).toHaveLength(1);
        expect(sites[0]!.name).toBe(l.name);
        if (l.zone) expect(zoneAt(s.world, sites[0]!.x, sites[0]!.y)).toBe(l.zone);
      }
    }
  });

  it('처음 밟으면 기록하고 고유한 서술과 깨달음을 준다. 이어진 기연이 일어날 수 있다', () => {
    const always = { ...content, balance: { ...content.balance, landmarkFortuneChance: 1 } };
    for (const l of content.landmarks) {
      const s = game(1);
      const { dir } = besideLandmark(s, l.id);
      const insight = s.player.insight;
      const r = step(s, { type: 'move', dir }, always);
      expect(r.state.record.landmarks).toEqual([l.id]);
      const text = r.messages.join('\n');
      expect(text).toContain(l.name);
      expect(l.description.some((d) => text.includes(typeof d === 'string' ? d : d.text))).toBe(
        true,
      );
      if (l.visit?.insight) expect(r.state.player.insight).toBeGreaterThan(insight);
      // 이어진 기연
      expect(r.state.status).toBe('event');
      const f = content.fortunes.find((x) => x.id === r.state.event?.fortuneId);
      expect(f?.landmark).toBe(l.id);
    }
  });

  it('명승에 매인 기연은 들판에서 일어나지 않는다', () => {
    const s = game(1);
    for (const t of s.world.tiles.slice(0, 400)) {
      if (t.siteId) continue;
      s.player.x = t.x;
      s.player.y = t.y;
      expect(eligibleFortunes(ctxOf(s)).some((f) => f.landmark)).toBe(false);
    }
  });

  it('밟지 않은 명승의 소문이 강호에 돈다', () => {
    const s = game(2);
    const ctx = ctxOf(s);
    ctx.s.tick = content.balance.ticksPerDay * content.balance.landmarkRumorDays * 3;
    advanceWorld(ctx);
    const names = content.landmarks.map((l) => l.name);
    expect(ctx.s.rumors.some((r) => names.some((n) => r.text.includes(n)))).toBe(true);
  });
});
