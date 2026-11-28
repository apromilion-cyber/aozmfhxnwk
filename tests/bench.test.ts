import { describe, expect, it } from 'vitest';
import { benchWorld, scaledContent, SCALES } from '../src/sim/bench.js';
import { content } from './helpers/fixtures.js';

const expanded = SCALES.find((s) => s.area > 1);

describe('성능 벤치 (M13.6)', () => {
  it('확장 크기 합성 강호: 지도 4배 면적, 마을·인물이 늘어난다', () => {
    if (!expanded) throw new Error('확장 크기가 없다');
    const c = scaledContent(content, expanded);
    expect(c.balance.mapWidth * c.balance.mapHeight).toBe(
      content.balance.mapWidth * content.balance.mapHeight * 4,
    );
    expect(c.balance.npcCount).toBe(content.balance.npcCount * 3);
    expect(content.balance.mapWidth).toBe(24); // 원본 콘텐츠는 그대로
  });

  it('확장 크기에서도 일일 틱 < 16ms (step 은 기록만: 상태 깊은 복사 비용이 크기에 비례)', () => {
    if (!expanded) throw new Error('확장 크기가 없다');
    const r = benchWorld(content, expanded, { days: 20, steps: 60, now: () => performance.now() });
    expect(r.width * r.height).toBe(content.balance.mapWidth * content.balance.mapHeight * 4);
    expect(r.towns).toBeGreaterThan(content.balance.townCount);
    expect(r.npcs).toBeGreaterThanOrEqual(100);
    expect(r.tick.mean).toBeLessThan(16);
    // 재앙 방지선 (예산 5ms 의 3배). 예산 자체는 M14.6 에서 맞춘다.
    expect(r.step.mean).toBeLessThan(15);
  });

  it('시간 함수만 바꾸면 결과의 크기 정보는 같은 시드에서 같다', () => {
    const now = (() => {
      let t = 0;
      return () => (t += 1);
    })();
    const a = benchWorld(content, SCALES[0] ?? { name: '', area: 1, towns: 1, npcs: 1 }, {
      days: 3,
      steps: 10,
      now,
    });
    const b = benchWorld(content, SCALES[0] ?? { name: '', area: 1, towns: 1, npcs: 1 }, {
      days: 3,
      steps: 10,
      now,
    });
    expect({ ...a, generateMs: 0, tick: 0, step: 0 }).toEqual({
      ...b,
      generateMs: 0,
      tick: 0,
      step: 0,
    });
    expect(a.tick.mean).toBe(1);
  });
});
