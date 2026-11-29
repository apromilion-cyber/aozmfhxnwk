import { describe, expect, it } from 'vitest';
import {
  summarizeChain,
  summarizeRun,
  type ChainSummary,
  type RunSummary,
} from '../src/sim/report.js';
import { bondsSection, bondsStats, SECTIONS } from '../src/sim/sections.js';
import { content } from './helpers/fixtures.js';

const base = summarizeRun(0, content, { maxSteps: 30 });
const run = (days: number, bonds: Partial<RunSummary['bonds']>, master = false): RunSummary => ({
  ...base,
  days,
  master,
  bonds: { ...base.bonds, ...bonds },
});
const chain = (lives: number, childHeirLives: number, points: number[]): ChainSummary => ({
  ...summarizeChain(0, content, 1, 5),
  days: Array.from({ length: lives }, () => 10),
  childHeirLives,
  points,
});

describe('인연 지표 (M17.7)', () => {
  it('30일 이상 산 생애의 은원 사건 비율·혼인·자녀·제자·비밀·사사, 사슬의 자녀 후손 비율', () => {
    const runs = [
      run(40, { visits: 2, married: true, children: 1, secrets: 1 }, true),
      run(35, { visits: 0, disciples: 2, lessons: 3 }),
      run(31, { visits: 1 }),
      run(10, { visits: 3, married: true }),
    ];
    const pts = Array.from({ length: 10 }, (_, i) => 50 + i * 5);
    const b = bondsStats(runs, [chain(10, 2, pts), chain(10, 0, pts)]);
    expect(b.long).toBe(3);
    expect(b.visitedLong).toBeCloseTo(2 / 3);
    expect(b.married).toBe(0.5);
    expect(b.children).toBe(0.25);
    expect(b.disciples).toBe(0.25);
    expect(b.secrets).toBe(0.25);
    expect(b.master).toBe(0.25);
    expect(b.childHeir).toBeCloseTo(2 / 20);
    expect(b.pointsRatio).toBeCloseTo(95 / 50);
  });

  it('한 판 요약은 은원·혼인·제자를 센다 (같은 시드 → 같은 값)', () => {
    const a = summarizeRun(3, content, { maxSteps: 600 });
    expect(a.bonds.visits).toBeGreaterThanOrEqual(0);
    if (a.bonds.children > 0) expect(a.bonds.married).toBe(true);
    expect(summarizeRun(3, content, { maxSteps: 600 }).bonds).toEqual(a.bonds);
  });

  it('사슬 요약은 자녀 후손 생애를 후손 생애 안에서 센다', () => {
    const ch = summarizeChain(1, content, 3, 200);
    expect(ch.childHeirLives).toBeLessThanOrEqual(ch.heirLives);
  });

  it('"인연" 섹션이 등록되고 완료 기준을 보인다', () => {
    expect(SECTIONS).toContain(bondsSection);
    const input = { runs: [run(40, { visits: 1 })], chains: [], long: [], c: content };
    expect(bondsSection.markdown(input).join('\n')).toContain('10%');
    expect(bondsSection.console(input)[0]).toContain('인연');
  });
});
