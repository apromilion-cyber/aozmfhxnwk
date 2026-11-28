import { describe, expect, it } from 'vitest';
import { loadContent } from '../src/content/load.js';
import { parseCommand } from '../src/engine/commands.js';
import { newGame } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';

const content = loadContent();

describe('newGame', () => {
  it('같은 시드는 같은 월드를 만든다 (결정론)', () => {
    expect(newGame(123, 'a', content)).toEqual(newGame(123, 'a', content));
  });

  it('상태는 JSON 왕복 후에도 동일하다 (세이브 가능)', () => {
    const s = newGame(5, 'a', content);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('step', () => {
  it('이동은 원본 상태를 변경하지 않고 시간을 흐르게 한다', () => {
    const s = newGame(1, 'a', content);
    const snapshot = structuredClone(s);
    const { state } = step(s, { type: 'move', dir: 'n' }, content);
    expect(s).toEqual(snapshot);
    expect(state.player.y).toBe(s.player.y - 1);
    expect(state.tick).toBe(1);
  });

  it('맵 밖으로는 이동할 수 없다', () => {
    let s = newGame(1, 'a', content);
    for (let i = 0; i < 20; i++) s = step(s, { type: 'move', dir: 'w' }, content).state;
    expect(s.player.x).toBe(0);
  });
});

describe('parseCommand', () => {
  it.each([
    ['북', { type: 'move', dir: 'n' }],
    ['go e', { type: 'move', dir: 'e' }],
    ['휴식', { type: 'rest' }],
    ['???', null],
  ])('%s', (input, expected) => {
    expect(parseCommand(input)).toEqual(expected);
  });
});
