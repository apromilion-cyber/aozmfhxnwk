import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { argOptions, completeArg, resolveArgName } from '../src/engine/args.js';
import { content, game } from './helpers/fixtures.js';

describe('인자 자동완성·이름 변환', () => {
  it('수련: 익힌 무공 이름으로 완성하고, 이름을 번호로 바꾼다', () => {
    const s = game(1, 'fallen_clan');
    const names = s.player.arts.map((a) => getArt(content, a.id).name);
    expect(argOptions(s, content, 'train')).toEqual(names);
    const second = names[1] ?? '';
    expect(completeArg(s, content, `수련 ${second.slice(0, 1)}`)).toContain(`수련 ${second}`);
    expect(resolveArgName(s, content, `수련 ${second}`)).toBe('수련 2');
    expect(resolveArgName(s, content, `t ${second}`)).toBe('t 2');
  });

  it('소지품: 띄어쓰기 있는 이름, 앞부분만 친 이름', () => {
    const s = game(1);
    s.player.inventory.push({ id: 'wound_salve', qty: 2 }, { id: 'willow_darts', qty: 1 });
    expect(resolveArgName(s, content, '착용 유엽비도 한 벌')).toBe('착용 2');
    expect(resolveArgName(s, content, '사용 금창')).toBe('사용 1');
    expect(completeArg(s, content, '판매 유')).toEqual(['판매 유엽비도 한 벌']);
  });

  it('번호·모르는 이름·인자 없는 명령은 그대로 둔다', () => {
    const s = game(1);
    expect(resolveArgName(s, content, '수련 1')).toBe('수련 1');
    expect(resolveArgName(s, content, '수련 없는무공')).toBe('수련 없는무공');
    expect(resolveArgName(s, content, '보기')).toBe('보기');
    expect(resolveArgName(s, content, '해제 무기')).toBe('해제 무기');
    expect(completeArg(s, content, '보기 ')).toEqual([]);
    expect(completeArg(s, content, '해제 호')).toEqual(['해제 호신구']);
  });
});
