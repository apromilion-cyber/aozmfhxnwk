import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';

describe('Rng', () => {
  it('같은 시드는 같은 수열을 만든다', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect(Array.from({ length: 10 }, () => a.next())).toEqual(
      Array.from({ length: 10 }, () => b.next()),
    );
  });

  it('save/restore 후 수열이 이어진다', () => {
    const a = new Rng(7);
    a.next();
    const b = new Rng(a.save());
    expect(b.next()).toBe(a.next());
  });

  it('int 는 범위를 벗어나지 않는다', () => {
    const r = new Rng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(1, 6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
  });

  it('fork 는 라벨별로 독립 스트림을 만든다', () => {
    const r = new Rng(99);
    expect(r.fork('world').next()).not.toBe(r.fork('combat').next());
  });
});
