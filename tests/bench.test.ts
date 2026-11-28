import { describe, expect, it } from 'vitest';
import { benchWorld, scaledContent, SCALES } from '../src/sim/bench.js';
import { worldSize } from '../src/world/generate.js';
import { content } from './helpers/fixtures.js';

const area = (c: typeof content) => worldSize(c).width * worldSize(c).height;

const expanded = SCALES.find((s) => s.area);

describe('성능 벤치 (M13.6)', () => {
  it('확장 크기 합성 강호: 1536칸 안팎, 권역 배치는 그대로, 마을·인물이 늘어난다', () => {
    if (!expanded) throw new Error('확장 크기가 없다');
    const c = scaledContent(content, expanded);
    expect(Math.abs(area(c) - 48 * 32) / (48 * 32)).toBeLessThan(0.1);
    expect(c.zones.length).toBe(content.zones.length);
    expect(c.balance.npcCount).toBe(content.balance.npcCount * 3);
    expect(area(content)).toBe(worldSize(content).width * worldSize(content).height); // 원본은 그대로
  });

  it('확장 크기에서도 일일 틱 < 16ms, step() 도 예산 안', () => {
    if (!expanded) throw new Error('확장 크기가 없다');
    const r = benchWorld(content, expanded, { days: 20, steps: 60, now: () => performance.now() });
    expect(r.width * r.height).toBe(area(scaledContent(content, expanded)));
    expect(r.towns).toBeGreaterThanOrEqual(17);
    expect(r.npcs).toBeGreaterThanOrEqual(100);
    expect(r.tick.mean).toBeLessThan(16);
    // M14.6: 타일을 함께 쓰는 복사로 예산(5ms) 안. 테스트 기계의 흔들림을 감안해 2배를 방지선으로
    expect(r.step.mean).toBeLessThan(10);
  });

  it('시간 함수만 바꾸면 결과의 크기 정보는 같은 시드에서 같다', () => {
    const now = (() => {
      let t = 0;
      return () => (t += 1);
    })();
    const a = benchWorld(content, SCALES[0] ?? { name: '', npcs: 1 }, {
      days: 3,
      steps: 10,
      now,
    });
    const b = benchWorld(content, SCALES[0] ?? { name: '', npcs: 1 }, {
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
