import { describe, expect, it } from 'vitest';
import { dailyTick } from '../src/engine/worldsim.js';
import { step } from '../src/engine/step.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

describe('월드 시뮬레이션', () => {
  it('성능 예산: NPC 100명 이상에서 하루 틱 < 16ms', () => {
    const ctx = ctxOf(game(3));
    expect(ctx.s.npcs.filter((n) => n.alive).length).toBeGreaterThanOrEqual(100);
    dailyTick(ctx); // 워밍업
    const t = performance.now();
    const days = 50;
    for (let i = 0; i < days; i++) dailyTick(ctx);
    expect((performance.now() - t) / days).toBeLessThan(16);
  });

  it('200일이 지나도 불변식이 유지된다', () => {
    const ctx = ctxOf(game(4));
    const b = content.balance;
    for (let d = 0; d < 200; d++) {
      ctx.s.day += 1;
      dailyTick(ctx);
    }
    const s = ctx.commit();
    const alive = s.npcs.filter((n) => n.alive);
    expect(alive.length).toBeGreaterThan(b.npcCount * 0.6); // 인구가 바닥나지 않는다
    expect(new Set(s.npcs.map((n) => n.id)).size).toBe(s.npcs.length); // id 중복 없음
    for (const n of alive) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThan(s.world.width);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThan(s.world.height);
    }
    for (const f of s.factions) {
      expect(f.power).toBeGreaterThanOrEqual(b.factionMinPower);
      expect(f.power).toBeLessThanOrEqual(b.factionMaxPower);
    }
    expect(s.rumors.length).toBeLessThanOrEqual(b.maxRumors);
    expect(s.rumorSeq).toBeGreaterThan(0); // 무언가 일어났다
    expect(s.questBoard.length).toBeGreaterThan(0);
  });

  it('시간이 흐르는 행동을 하면 그만큼 날짜가 진행된다', () => {
    let s = game(1);
    for (let i = 0; i < 8; i++) s = step(s, { type: 'rest' }, content).state;
    expect(s.day).toBe(Math.floor(s.tick / content.balance.ticksPerDay));
    expect(s.day).toBeGreaterThan(0);
  });

  it('NPC 는 시간이 지나면 움직인다', () => {
    const ctx = ctxOf(game(5));
    const before = ctx.s.npcs.map((n) => `${n.x},${n.y}`);
    for (let d = 0; d < 5; d++) dailyTick(ctx);
    const after = ctx.s.npcs.slice(0, before.length).map((n) => `${n.x},${n.y}`);
    const moved = after.filter((p, i) => p !== before[i]).length;
    expect(moved).toBeGreaterThan(before.length * 0.3);
  });
});
