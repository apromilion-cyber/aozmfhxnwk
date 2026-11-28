import { describe, expect, it } from 'vitest';
import { deserialize, SaveError, serialize } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { simulateRun } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

describe('세이브', () => {
  it('직렬화 왕복 후 동일하다', () => {
    const s = simulateRun(game(7), content, 7, 50).state;
    expect(deserialize(serialize(s))).toEqual(s);
  });

  it('손상된 파일은 SaveError', () => {
    expect(() => deserialize('{not json')).toThrow(SaveError);
    expect(() => deserialize('[]')).toThrow(SaveError);
    expect(() => deserialize('{"version":1,"seed":"x"}')).toThrow(SaveError);
  });

  it('미래 버전 세이브는 거부한다', () => {
    const raw = { ...game(1), version: SAVE_VERSION + 1 };
    expect(() => deserialize(JSON.stringify(raw))).toThrow(/최신 버전/);
  });

  it('마이그레이션이 없는 구버전은 거부한다', () => {
    const raw = { ...game(1), version: 0 };
    expect(() => deserialize(JSON.stringify(raw))).toThrow(SaveError);
  });
});
