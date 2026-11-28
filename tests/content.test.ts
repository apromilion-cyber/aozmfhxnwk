import { describe, expect, it } from 'vitest';
import { loadContent, parseContent } from '../src/content/load.js';

const valid = () =>
  structuredClone(loadContent()) as Record<string, unknown> & ReturnType<typeof loadContent>;

describe('content', () => {
  it('실제 데이터는 검증을 통과한다', () => {
    expect(() => loadContent()).not.toThrow();
  });

  it('존재하지 않는 무공을 참조하면 실패한다', () => {
    const c = valid();
    c.backgrounds[0]!.startingArts = ['no_such_art'];
    expect(() => parseContent(c)).toThrow(/잘못된 참조/);
  });

  it('존재하지 않는 적을 참조하면 실패한다', () => {
    const c = valid();
    const enc = c.encounters.find((e) => e.kind === 'combat')!;
    (enc as { enemyId: string }).enemyId = 'ghost';
    expect(() => parseContent(c)).toThrow(/잘못된 참조/);
  });

  it('중복 id 는 실패한다', () => {
    const c = valid();
    c.enemies.push(structuredClone(c.enemies[0]!));
    expect(() => parseContent(c)).toThrow(/중복 id/);
  });

  it('서술 변주가 3개 미만이면 실패한다', () => {
    const c = valid();
    c.narration.death = ['하나', '둘'];
    expect(() => parseContent(c)).toThrow();
  });
});
