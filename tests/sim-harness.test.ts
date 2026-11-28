import { describe, expect, it } from 'vitest';
import { newGame } from '../src/engine/newgame.js';
import { DEFAULT_BOT, heuristicCommand, LONG_BOT, simulateRun } from '../src/sim/bot.js';
import { applyOverride, compareLines, parseOverride } from '../src/sim/compare.js';
import { LATE_DAYS } from '../src/sim/days.js';
import {
  aggregate,
  formatMarkdown,
  formatSummary,
  summarizeRun,
  type RunSummary,
} from '../src/sim/report.js';
import { lateCurve, renderSections, wideStats, type Section } from '../src/sim/sections.js';
import { content } from './helpers/fixtures.js';

const fake = (days: number, realmAt: number[]): RunSummary => ({
  ...summarizeRun(0, content, { maxSteps: 30 }),
  days,
  realmAt,
});

describe('시뮬 하네스 (M13.5)', () => {
  it('섹션은 등록 순서대로 그려지고, ready 가 거짓이면 빠진다', () => {
    const input = { runs: [], chains: [], long: [], c: content };
    const a: Section = { id: 'a', title: 'A', console: () => ['a'], markdown: () => ['md-a'] };
    const b: Section = { ...a, id: 'b', title: 'B', ready: () => false };
    expect(renderSections(input, [a, b]).map((s) => s.id)).toEqual(['a']);
  });

  it('후반 곡선: 날마다 살아 있는 비율과 경지 분포', () => {
    const long = [
      fake(100, [3, 4, 4]),
      fake(70, [3, 3, -1]),
      fake(20, [-1, -1, -1]),
      fake(40, [2, -1, -1]),
    ];
    const l = lateCurve({ runs: [fake(65, [3, 3, -1])], chains: [], long, c: content });
    expect(l.runs).toBe(4);
    expect(l.alive).toEqual([0.75, 0.5, 0.25]);
    expect(l.realms[2]).toEqual([[content.realms[4]?.name, 1]]);
    expect(l.base).toEqual({ d60: 1, d100: 0 });
    expect(LATE_DAYS.length).toBe(l.alive.length);
  });

  it('오래 버티는 봇을 돌리지 않으면 후반 곡선 섹션은 리포트에 없다', () => {
    const runs = [summarizeRun(0, content, { maxSteps: 200 })];
    expect(formatMarkdown(aggregate(runs, [], content), { contentStats: [] })).not.toContain(
      '## 후반 곡선',
    );
    const r = aggregate(runs, [], content, [fake(100, [3, 4, 4])]);
    expect(formatMarkdown(r, { contentStats: [] })).toContain('## 후반 곡선');
    expect(formatSummary(r).some((l) => l.startsWith('후반:'))).toBe(true);
  });

  it('넓은 강호 (M14.8): 권역 방문·먼 길·비경·하루 사건', () => {
    const base = fake(10, [-1, -1, -1]);
    const w = (wide: Partial<RunSummary['wide']>): RunSummary => ({
      ...base,
      wide: { ...base.wide, ...wide },
    });
    const ids = content.zones.map((z) => z.id);
    const runs = [
      w({ zones: ids.slice(0, 3), travels: 2, delveEntries: 1, delveDeath: true, happenings: 10 }),
      w({ zones: ids.slice(0, 1), travels: 0, delveEntries: 0, happenings: 20, landmarks: 1 }),
    ];
    const s = wideStats(runs, content);
    expect(s.zonesAtLeast.slice(0, 3)).toEqual([1, 0.5, 0.5]);
    expect(s.zoneVisit[0]).toEqual([content.zones[0]?.name, 1]);
    expect(s.travelUse).toBe(0.5);
    expect(s.travelsPerRun).toBe(1);
    expect(s.delveEntry).toBe(0.5);
    expect(s.delveDeathOfEntered).toBe(1);
    expect(s.landmarkVisit).toBe(0.5);
    expect(s.happeningsPerDay).toBe(1.5);
    // 실제 한 판의 요약에도 시작 권역이 들어 있다
    expect(base.wide.zones[0]).toBe(content.zones.find((z) => z.start)?.id);
  });

  it('simulateRun 은 stop 조건에서 멈춘다', () => {
    const s = newGame(5, '봇', content.backgrounds[0]?.id ?? '', content);
    const { state } = simulateRun(s, content, 5, 5000, undefined, undefined, (x) => x.tick >= 24);
    expect(state.tick).toBeGreaterThanOrEqual(24);
    expect(state.tick).toBeLessThan(24 + content.balance.ticksPerDay * 2);
  });

  it('봇 성향: 같은 시드 → 같은 명령, 기본값은 DEFAULT_BOT', () => {
    expect(LONG_BOT.voluntaryEnds).toBe(false);
    const s = newGame(3, '봇', content.backgrounds[0]?.id ?? '', content);
    const one = simulateRun(s, content, 9, 200, (x, c, rng) =>
      heuristicCommand(x, c, rng, DEFAULT_BOT),
    );
    const two = simulateRun(s, content, 9, 200);
    expect(one.state).toEqual(two.state);
  });

  it('비교: 키=값 해석, 없는 키·다른 타입은 거부, 원본은 그대로', () => {
    expect(parseOverride('encounterBaseChance=0.3')).toEqual({
      key: 'encounterBaseChance',
      value: 0.3,
    });
    expect(parseOverride('x=abc').value).toBe('abc');
    expect(() => parseOverride('novalue')).toThrow();
    const before = content.balance.encounterBaseChance;
    const c2 = applyOverride(content, { key: 'encounterBaseChance', value: 0.3 });
    expect(c2.balance.encounterBaseChance).toBe(0.3);
    expect(content.balance.encounterBaseChance).toBe(before);
    expect(() => applyOverride(content, { key: 'nope', value: 1 })).toThrow(/없습니다/);
    expect(() => applyOverride(content, { key: 'encounterBaseChance', value: 'x' })).toThrow();
  });

  it('비교 줄은 지표마다 기준 → 바꾼 값을 보여 준다', () => {
    const runs = [summarizeRun(0, content, { maxSteps: 200 })];
    const r = aggregate(runs, [], content);
    const lines = compareLines(r, r, 'k=1', content);
    expect(lines[0]).toContain('k=1');
    expect(lines.slice(1).every((l) => l.includes('→'))).toBe(true);
  });
});
