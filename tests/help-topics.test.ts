import { describe, expect, it } from 'vitest';
import { argOptions } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, game, inCombat } from './helpers/fixtures.js';

const help = (s: GameState, line: string) => step(s, parseCommand(line)!, content).messages;
const NAMES = ['탐험', '인물', '마을', '전투', '성장', '생애', '정보', '기타'];

describe('M20.4 도움말 분류', () => {
  it('도움 [분류]를 읽고, 도움말도 도움이다', () => {
    expect(parseCommand('도움 전투')).toEqual({ type: 'help', topic: '전투' });
    expect(parseCommand('도움말')).toEqual({ type: 'help' });
    expect(parseCommand('h')).toEqual({ type: 'help' });
  });

  it('도움은 분류 목록: 번호. 이름 — 요약, 그리고 쓰는 법', () => {
    const out = help(game(1), '도움');
    const rows = out.filter((l) => /^ {2}\d\. /.test(l));
    expect(rows.map((l) => l.replace(/^ {2}\d\. (\S+) — .+$/, '$1'))).toEqual(NAMES);
    expect(out.join('\n')).toContain('도움 [분류]');
    expect(out.join('\n')).toContain('도움 전체');
  });

  it('번호와 이름은 같은 분류, 분류 화면은 제목 줄 + 명령 줄', () => {
    const byName = help(game(1), '도움 전투');
    expect(help(game(1), '도움 4')).toEqual(byName);
    expect(byName[0]).toBe('도움말 · 전투');
    expect(byName.join('\n')).toContain('협공 [적 번호]');
    expect(byName.join('\n')).not.toContain('객잔');
  });

  it('도움 전체는 모든 분류의 줄을 다 담고, 각 줄은 한 분류에만', () => {
    const all = help(game(1), '도움 전체');
    const parts = NAMES.flatMap((n) => help(game(1), `도움 ${n}`).slice(1));
    expect(all.filter((l) => !l.startsWith('도움말'))).toEqual(parts);
    expect(new Set(parts).size).toBe(parts.length);
    for (const key of [
      '보기(l)',
      '객잔(inn)',
      '심법 [번호]',
      '경영 모집',
      '저장(save)',
      'Tab 자동완성',
    ])
      expect(all.join('\n'), key).toContain(key);
  });

  it('모르는 분류는 없다고 하고 목록을 보인다', () => {
    const out = help(game(1), '도움 요리');
    expect(out[0]).toContain('그런 분류는 없다');
    expect(out.filter((l) => /^ {2}\d\. /.test(l))).toHaveLength(8);
  });

  it('전투 중 도움은 전투 분류를 바로, 다른 분류 안내를 붙인다', () => {
    const out = help(inCombat('nokrim_thug'), '도움');
    expect(out[0]).toBe('도움말 · 전투');
    expect(out.at(-1)).toContain('도움 [분류]');
  });

  it('도움은 시간을 쓰지 않는다', () => {
    const s = game(1);
    expect(step(s, parseCommand('도움 탐험')!, content).state.tick).toBe(s.tick);
  });

  it('Tab 완성·이름→번호용 분류 이름 + 전체', () => {
    expect(argOptions(game(1), content, 'help')).toEqual([...NAMES, '전체']);
  });
});
