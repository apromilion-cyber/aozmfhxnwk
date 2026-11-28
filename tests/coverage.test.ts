import { describe, expect, it } from 'vitest';
import { coverage, formatCoverage, orphanArts, realmForDanger } from '../src/content/coverage.js';
import type { Content } from '../src/content/schema.js';
import { content } from './helpers/fixtures.js';

describe('콘텐츠 분포 리포트 (M13.3)', () => {
  it('같은 콘텐츠 → 같은 리포트', () => {
    expect(formatCoverage(coverage(content))).toBe(formatCoverage(coverage(content)));
  });

  it('현재 콘텐츠는 도달 불가 항목이 없고, 총량은 실제 개수와 같다', () => {
    const r = coverage(content);
    expect(Object.values(r.orphans).flat()).toEqual([]);
    expect(r.totals.find((t) => t.key === 'enemies')?.now).toBe(content.enemies.length);
  });

  it('얻을 길이 없는 무공을 찾아낸다', () => {
    const lonely = {
      ...content.martialArts[1],
      id: 'lonely_art',
    } as Content['martialArts'][number];
    const c: Content = { ...content, martialArts: [...content.martialArts, lonely] };
    expect(orphanArts(c)).toEqual(['lonely_art']);
  });

  it('지형에서 경지 대역의 지역이 빠지면 경고한다', () => {
    const c: Content = {
      ...content,
      regions: content.regions.filter((r) => !(r.terrain === '평야' && r.danger <= 2)),
    };
    expect(
      coverage(c).warnings.some((w) => w.includes('지형 평야') && w.includes('삼류 이하')),
    ).toBe(true);
  });

  it('위험도 → 감당할 만한 최저 경지 (경계값)', () => {
    const safe = content.balance.realmSafeDanger;
    expect(realmForDanger(content, 0)).toBe(0);
    expect(realmForDanger(content, safe[0] ?? 0)).toBe(0);
    expect(realmForDanger(content, (safe[0] ?? 0) + 1)).toBe(1);
    expect(realmForDanger(content, 99)).toBe(safe.length - 1);
  });
});
