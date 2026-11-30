import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { argOptions } from '../src/engine/args.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { pathBetween, routesFrom, zoneMapLines } from '../src/engine/travel.js';
import { simulateRun } from '../src/sim/bot.js';
import { zoneAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/** 역참 위에 선 상태 (노자 넉넉히) */
function atStation(seed = 1, kind: 'station' | 'ferry' = 'station'): GameState {
  const s = game(seed);
  const st = s.world.sites.find((x) => x.kind === kind);
  if (!st) throw new Error(`${kind} 없음`);
  s.player.x = st.x;
  s.player.y = st.y;
  s.player.silver = 500;
  return s;
}

describe('먼 길 (M14.3)', () => {
  it('강호마다 역참이 권역의 정의만큼 서고, 이름은 곁 마을을 딴다', () => {
    for (const seed of [1, 2, 3]) {
      const s = game(seed);
      for (const z of content.zones) {
        const st = s.world.sites.filter(
          (x) => x.kind === 'station' && zoneAt(s.world, x.x, x.y) === z.id,
        );
        expect(st.length).toBe(Math.min(z.stations, z.towns));
        for (const x of st) expect(x.name.endsWith(' 역참')).toBe(true);
      }
      for (const f of s.world.sites.filter((x) => x.kind === 'ferry'))
        expect(s.world.tiles[f.y * s.world.width + f.x]?.terrain).toBe('강호');
    }
  });

  it('역참에서는 다른 역참으로만, 권역 순·가까운 순으로 행선지를 보인다', () => {
    const s = atStation();
    const routes = routesFrom(s, content);
    expect(routes.length).toBe(s.world.sites.filter((x) => x.kind === 'station').length - 1);
    expect(routes.every((r) => r.site.kind === 'station')).toBe(true);
    for (const r of routes) {
      expect(r.ticks).toBe(Math.max(1, Math.ceil(r.dist / content.balance.travel.horseSpeed)));
      expect(r.fare).toBeGreaterThan(0);
      expect(r.incident).toBeGreaterThanOrEqual(0);
      expect(r.incident).toBeLessThanOrEqual(content.balance.travel.incidentMax);
    }
    expect(argOptions(s, content, 'travel')).toEqual(routes.map((r) => r.site.name));
    // 역참이 아니면 갈 곳이 없다
    expect(routesFrom(game(1), content)).toEqual([]);
  });

  it('여정 목록에 시간·삯·길 위의 위험을 글로 보인다', () => {
    const s = atStation();
    const out = step(s, { type: 'travel', index: null }, content).messages.join('\n');
    expect(out).toContain('1. ');
    expect(out).toContain('삯');
    expect(out).toContain('길 위의 위험');
    const none = step(game(1), parseCommand('여정')!, content).messages.join('\n');
    expect(none).toContain('역참이나 나루에서만');
  });

  it('여정: 삯을 내고 시간이 흐르며, 도착하거나 길 위에서 내린다 (같은 시드 → 같은 결과)', () => {
    let arrived = 0;
    let stopped = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const s = atStation(seed);
      const r = routesFrom(s, content)[0];
      if (!r) continue;
      const a = step(s, { type: 'travel', index: 0 }, content);
      expect(step(s, { type: 'travel', index: 0 }, content)).toEqual(a);
      const n = a.state;
      expect(n.player.silver).toBeLessThanOrEqual(500 - r.fare + 200); // 길 위의 일이 은자를 줄 수도 있다
      expect(n.record.travels).toBe(1);
      expect(n.tick).toBeGreaterThan(s.tick);
      if (n.player.x === r.site.x && n.player.y === r.site.y) {
        arrived++;
        expect(n.tick).toBe(s.tick + r.ticks);
        expect(n.player.silver).toBe(500 - r.fare);
      } else {
        stopped++;
        const path = pathBetween(s.player, r.site);
        expect(path.some((p) => p.x === n.player.x && p.y === n.player.y)).toBe(true);
      }
    }
    expect(arrived).toBeGreaterThan(0);
    expect(arrived + stopped).toBeGreaterThan(0);
  });

  it('삯이 모자라면 떠나지 않는다', () => {
    const s = atStation();
    s.player.silver = 0;
    const r = step(s, { type: 'travel', index: 0 }, content);
    expect(r.state.player.x).toBe(s.player.x);
    expect(r.state.tick).toBe(s.tick);
    expect(r.messages.join('\n')).toContain('모자란다');
  });

  it('처음 밟는 권역은 기록되고 권역 설명이 나온다', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const s = atStation(seed);
      const routes = routesFrom(s, content);
      const i = routes.findIndex((r) => !s.record.zones.includes(r.zoneId));
      if (i < 0) continue;
      const res = step(s, { type: 'travel', index: i }, content);
      const zone = zoneAt(res.state.world, res.state.player.x, res.state.player.y)!;
      if (zone === s.record.zones[0]) continue; // 길 위에서 내렸다
      expect(res.state.record.zones).toEqual([...s.record.zones, zone]);
      const def = content.zones.find((z) => z.id === zone)!;
      expect(res.messages).toContain(def.description);
      return;
    }
    throw new Error('다른 권역으로 가는 여정을 찾지 못했다');
  });

  it('걸어서 권역 경계를 넘으면 알린다', () => {
    const s = game(1);
    const gate = s.world.sites.find((x) => x.kind === 'gate')!;
    const zone = content.zones.find((z) => z.id === gate.refId)!;
    const inner = s.world.zones.find((z) => z.id !== zone.id)!;
    // 관문에서 안쪽 권역으로 한 칸 옮겨 선 뒤 관문으로 걸어 들어간다
    const dirs = [
      ['e', -1, 0],
      ['w', 1, 0],
      ['s', 0, -1],
      ['n', 0, 1],
    ] as const;
    for (const [dir, dx, dy] of dirs) {
      const x = gate.x + dx;
      const y = gate.y + dy;
      if (zoneAt(s.world, x, y) !== inner.id) continue;
      s.player.x = x;
      s.player.y = y;
      const res = step(s, { type: 'move', dir }, content);
      expect(res.state.record.zones).toContain(zone.id);
      expect(res.messages.join('\n')).toContain(zone.description);
      return;
    }
    throw new Error('관문 옆 칸이 없다');
  });

  it('권역 지도: 권역마다 방향·위험·관문을 글로 (낭독 모드용)', () => {
    const s = game(1);
    expect(parseCommand('지도 권역')).toEqual({ type: 'map', list: false, zones: true });
    const lines = zoneMapLines(ctxOf(s));
    for (const z of content.zones) expect(lines.join('\n')).toContain(z.name);
    expect(lines.some((l) => l.includes('지금 있는 곳'))).toBe(true);
    expect(lines.some((l) => l.includes('관문'))).toBe(true);
    const out = step(s, parseCommand('지도 권역')!, content).messages;
    expect(out).toEqual(lines);
  });

  it('봇도 역참을 쓴다', () => {
    let travels = 0;
    for (let i = 0; i < 30 && travels === 0; i++) {
      const r = simulateRun(game(100 + i), content, 900 + i, 1500);
      travels += r.state.record.travels;
    }
    expect(travels).toBeGreaterThan(0);
  }, 20_000);
});
