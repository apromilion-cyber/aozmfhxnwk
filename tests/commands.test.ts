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
    ['공격 3', { type: 'attack', index: 2 }],
    ['2', { type: 'attack', index: 1 }],
    ['a x', { type: 'attack', index: -1 }],
    ['방어', { type: 'defend' }],
    ['f', { type: 'flee' }],
    ['무공', { type: 'arts' }],
    ['  ST  ', { type: 'status' }],
    ['???', null],
    ['', null],
  ])('%j', (input, expected) => {
    expect(parseCommand(input)).toEqual(expected);
  });
});
