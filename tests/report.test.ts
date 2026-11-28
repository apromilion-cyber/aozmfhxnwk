import { describe, expect, it } from 'vitest';
import {
  aggregate,
  causeCategory,
  formatMarkdown,
  quantile,
  summarizeChain,
  summarizeRun,
} from '../src/sim/report.js';
import { content } from './helpers/fixtures.js';

describe('밸런스 리포트', () => {
  it('분위수', () => {
    expect(quantile([5, 1, 3], 0.5)).toBe(3);
    expect(quantile([], 0.5)).toBe(0);
  });

  it('사인 분류: 적 이름·특수 사인은 그대로, 출혈·NPC 는 묶는다', () => {
    const enemy = content.enemies[0]?.name ?? '';
    expect(causeCategory(enemy, content)).toBe(enemy);
    expect(causeCategory('주화입마', content)).toBe('주화입마');
    expect(causeCategory('흑랑아도에 입은 상처', content)).toBe('출혈');
    expect(causeCategory('독고검', content)).toBe('NPC 무인');
  });

  it('판 요약은 시드로만 정해지고, 집계·마크다운이 만들어진다', () => {
    const a = summarizeRun(0, content, { maxSteps: 300 });
    expect(summarizeRun(0, content, { maxSteps: 300 })).toEqual(a);
    expect(a.reach[0]).toBe(0);
    expect(a.expAt.length).toBeGreaterThan(0);
    const runs = [a, summarizeRun(1, content, { maxSteps: 300 })];
    const chains = [summarizeChain(0, content, 2, 200)];
    const r = aggregate(runs, chains, content);
    expect(r.runs).toBe(2);
    expect(r.survival[0]?.alive).toBeLessThanOrEqual(1);
    expect(r.chains.perLife.length).toBe(2);
    const md = formatMarkdown(r, { contentStats: ['콘텐츠: 테스트'] });
    expect(md).toContain('# 밸런스 리포트');
    expect(md).toContain('## 성장 곡선');
  });
});
