import { describe, expect, it } from 'vitest';
import { checkIndex, planSources, renderIndex, SOURCES } from '../scripts/content-index.js';
import { parseContent } from '../src/content/load.js';
import { rawContent } from '../src/content/sources.gen.js';
import { content } from './helpers/fixtures.js';

const base = SOURCES.map((s) => `${s.name}.json`);

describe('콘텐츠 색인 (M13.2)', () => {
  it('저장소의 색인이 data/ 와 맞는다', () => {
    expect(checkIndex()).toBeNull();
  });

  it('단일 파일 다음에 폴더 파일을 이름순으로 잇는다', () => {
    const plan = planSources([...base, 'enemies/b.json', 'enemies/a.json', 'enemies/note.txt']);
    expect(plan.find((p) => p.key === 'enemies')?.files).toEqual([
      'enemies.json',
      'enemies/a.json',
      'enemies/b.json',
    ]);
  });

  it('폴더만 있어도 된다 (목록형)', () => {
    const files = [...base.filter((f) => f !== 'fortunes.json'), 'fortunes/x.json'];
    expect(planSources(files).find((p) => p.key === 'fortunes')?.files).toEqual([
      'fortunes/x.json',
    ]);
    expect(renderIndex(files)).toContain("import fortunes0 from '../../data/fortunes/x.json'");
  });

  it('객체형 콘텐츠는 폴더로 나눌 수 없고, 빠진 콘텐츠는 오류', () => {
    expect(() => planSources([...base, 'balance/extra.json'])).toThrow(/파일 하나/);
    expect(() => planSources(base.filter((f) => f !== 'items.json'))).toThrow(/items/);
  });

  it('같은 목록 → 같은 색인 (파일 순서와 무관)', () => {
    const files = [...base, 'enemies/b.json', 'enemies/a.json'];
    expect(renderIndex(files)).toBe(renderIndex([...files].reverse()));
  });

  it('나눠 담은 목록을 이어 붙이면 한 파일과 같은 콘텐츠', () => {
    const enemies = rawContent.enemies as unknown[];
    const split = parseContent({
      ...rawContent,
      enemies: [...enemies.slice(0, 20), ...enemies.slice(20)],
    });
    expect(split).toEqual(content);
  });
});
