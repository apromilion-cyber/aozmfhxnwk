import { describe, expect, it } from 'vitest';
import { summarizeChain, type ChainSummary } from '../src/sim/report.js';
import { chronicleSection, chronicleStats, renderSections, SECTIONS } from '../src/sim/sections.js';
import { content } from './helpers/fixtures.js';

describe('M19.7 연대기 사슬 요약', () => {
  const plain = summarizeChain(2, content, 3, 150);
  const chron = summarizeChain(2, content, 3, 150, true);

  it('연대기 사슬은 2생째부터 이어 온 강호로 시작한다', () => {
    expect(plain.chronicled).toBe(0);
    expect(chron.chronicled).toBe(2);
    expect(plain.timeline).toBe(0);
    expect(chron.timeline).toBeGreaterThan(0);
  });

  it('첫 생애는 두 모드가 같고, 생애별 지표가 생애 수만큼 쌓인다', () => {
    expect(chron.days[0]).toBe(plain.days[0]);
    expect(chron.endings[0]).toBe(plain.endings[0]);
    expect(chron.tops[0]).toBe(plain.tops[0]);
    for (const x of [chron, plain])
      for (const xs of [x.endings, x.tops, x.factionCounts, x.npcCounts])
        expect(xs).toHaveLength(3);
    expect(chron.factionCounts[0]).toBeGreaterThan(0);
    expect(chron.npcCounts[0]).toBeGreaterThan(0);
  });
});

const fake = (o: Partial<ChainSummary>): ChainSummary => ({
  ...summarizeChain(0, content, 1, 5),
  ...o,
});

describe('M19.7 연대기 집계', () => {
  it('짝 비교: 2생 이후 생존 중앙값 비·판도 교체·손상·엔딩 종 수', () => {
    const chains = [
      fake({ days: [5, 10, 20, 30], endings: ['death', 'death', 'hermit', 'death'] }),
    ];
    const chronicles = [
      fake({
        days: [5, 12, 24, 36],
        endings: ['death', 'founder', 'death', 'death'],
        tops: ['a', 'a', 'b', 'b'],
        factionCounts: [13, 12, 11, 9],
        npcCounts: [300, 200, 180, 160],
        timeline: 8,
      }),
    ];
    const s = chronicleStats(chains, chronicles);
    expect(s.plainMedian).toBe(20);
    expect(s.chronicleMedian).toBe(24);
    expect(s.medianRatio).toBeCloseTo(1.2);
    expect(s.topChanged).toBeCloseTo(1 / 3); // 2생→3생만 바뀜 (a→a, a→b, b→b)
    expect(s.factionsRatio).toBeCloseTo(9 / 12);
    expect(s.npcsRatio).toBeCloseTo(160 / 200);
    expect(s.endingKinds).toBe(3);
    expect(s.timeline).toBe(8);
  });

  it('빈 입력은 0', () => {
    const s = chronicleStats([], []);
    expect(s.medianRatio).toBe(0);
    expect(s.topChanged).toBe(0);
    expect(s.endingKinds).toBe(0);
  });

  it('섹션: 등록되고, 연대기 사슬이 없으면 그리지 않는다', () => {
    expect(SECTIONS).toContain(chronicleSection);
    const base = { runs: [], chains: [fake({})], long: [], c: content };
    expect(renderSections(base).some((r) => r.id === 'chronicle')).toBe(false);
    const r = renderSections({ ...base, chronicles: [fake({ days: [3, 4] })] }).find(
      (x) => x.id === 'chronicle',
    )!;
    expect(r.markdown.join('\n')).toContain('M19 완료 기준');
    expect(r.console[0]).toContain('연대기');
  });
});
