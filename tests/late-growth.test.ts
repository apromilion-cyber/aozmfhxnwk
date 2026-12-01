import { describe, expect, it } from 'vitest';
import { summarizeRun, type ChainSummary, type RunSummary } from '../src/sim/report.js';
import { lateGrowthSection, lateGrowthStats } from '../src/sim/sections.js';
import { content } from './helpers/fixtures.js';

const base = summarizeRun(0, content, { maxSteps: 30 });
const peak = content.realms.findIndex((r) => r.id === 'peak');
const sup = content.realms.findIndex((r) => r.id === 'super_peak');

const run = (realmAt: number[], growth: Partial<RunSummary['growth']> = {}): RunSummary => ({
  ...base,
  realmAt,
  realm: Math.max(0, ...realmAt),
  reach: content.realms.map((_, i) => (realmAt.some((r) => r >= i) ? 10 : -1)),
  growth: { ...base.growth, ...growth },
});

describe('후반 성장 (M15.7)', () => {
  it('60·100일 생존자의 절정·초절정 비율, 돌파·심법·자창무공·사슬 최고 경지', () => {
    const long = [
      run([peak, peak, sup], {
        tried: 2,
        failed: 1,
        passed: ['super_peak'],
        heart: 'toenap_simbeop',
      }),
      run([peak, peak, peak], { tried: 1, failed: 1, passed: ['super_peak'] }),
      run([3, 3, -1], { tried: 1, failed: 1, trialDeath: true, created: 1 }),
      run([2, -1, -1]),
    ];
    const chains = [{ maxRealm: peak }, { maxRealm: sup }] as ChainSummary[];
    const g = lateGrowthStats({ runs: [], chains, long, c: content });
    expect(g.peakAt).toEqual([
      { day: 60, alive: 3, peakUp: 2 / 3, superUp: 0 },
      { day: 100, alive: 2, peakUp: 1, superUp: 0.5 },
    ]);
    expect(g.superReached).toBe(0.25);
    expect([g.tried, g.failed, g.deaths]).toEqual([4, 3, 1]);
    expect(g.fortunePassed).toBe(1); // 폐관 실패뿐인데 벽을 넘은 판 하나
    expect(g.heartUse).toBe(0.25);
    expect(g.hearts).toEqual([['토납심법', 0.25]]);
    expect(g.created).toBe(0.25);
    expect(g.chainTop).toEqual([
      ['절정', 0.5],
      ['초절정', 0.5],
    ]);
    const md = lateGrowthSection.markdown({ runs: [], chains, long, c: content }).join('\n');
    expect(md).toContain('| 100 | 2 | 100% | 50% |');
    expect(md).toContain('시도의 25%');
    expect(md).toContain('기연으로 넘은 벽 1번');
  });
});
