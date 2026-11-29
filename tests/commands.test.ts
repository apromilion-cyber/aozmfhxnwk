import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';

describe('parseCommand', () => {
  it.each([
    ['북', { type: 'move', dir: 'n' }],
    ['go e', { type: 'move', dir: 'e' }],
    ['휴식', { type: 'rest' }],
    ['수련 2', { type: 'train', index: 1 }],
    ['t', { type: 'train', index: null }],
    ['a', { type: 'attack', index: 0 }],
    ['동행', { type: 'recruit', index: null, confirm: false }],
    ['동행 2', { type: 'recruit', index: 1, confirm: false }],
    ['동행 2 확정', { type: 'recruit', index: 1, confirm: true }],
    ['동료', { type: 'companions' }],
    ['작별 1', { type: 'dismiss', index: 0 }],
    ['공격 3', { type: 'attack', index: 2, targetOrArt: true }],
    ['공격 2 1', { type: 'attack', index: 0, target: 1 }],
    ['2', { type: 'attack', index: 1 }],
    ['a x', { type: 'attack', index: -1, targetOrArt: true }],
    ['방어', { type: 'defend' }],
    ['f', { type: 'flee' }],
    ['무공', { type: 'arts' }],
    ['  ST  ', { type: 'status' }],
    ['지도', { type: 'map', list: false }],
    ['지도 목록', { type: 'map', list: true }],
    ['ㅣ', { type: 'look' }],
    ['ㄴ', { type: 'move', dir: 's' }],
    ['ㅁ', { type: 'attack', index: 0 }],
    ['안내 끄기', { type: 'tutorial', on: false }],
    ['안내 켜기', { type: 'tutorial', on: true }],
    ['안내', { type: 'tutorial', on: null }],
    ['대화', { type: 'talk', index: 0 }],
    ['대화 2', { type: 'talk', index: 1 }],
    ['도전', { type: 'challenge', index: null }],
    ['도전 1', { type: 'challenge', index: 0 }],
    ['객잔', { type: 'inn' }],
    ['소문', { type: 'rumor' }],
    ['구매 3', { type: 'buy', index: 2 }],
    ['u 1', { type: 'use', index: 0 }],
    ['수락', { type: 'accept', index: null }],
    ['일지', { type: 'journal' }],
    ['평판', { type: 'rep' }],
    ['???', null],
    ['', null],
  ])('%j', (input, expected) => {
    expect(parseCommand(input)).toEqual(expected);
  });
});
