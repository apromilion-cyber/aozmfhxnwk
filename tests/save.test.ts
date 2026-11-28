import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize, SaveError, serialize } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { simulateRun } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const load = (text: string) => deserialize(text, content);

describe('세이브', () => {
  it('직렬화 왕복 후 동일하다', () => {
    const s = simulateRun(game(7), content, 7, 50).state;
    expect(load(serialize(s))).toEqual(s);
  });

  it('손상된 파일은 SaveError', () => {
    expect(() => load('{not json')).toThrow(SaveError);
    expect(() => load('[]')).toThrow(SaveError);
    expect(() => load(`{"version":${SAVE_VERSION},"seed":"x"}`)).toThrow(SaveError);
  });

  it('미래 버전 세이브는 거부한다', () => {
    const raw = { ...game(1), version: SAVE_VERSION + 1 };
    expect(() => load(JSON.stringify(raw))).toThrow(/최신 버전/);
  });

  it('마이그레이션이 없는 구버전은 거부한다', () => {
    const raw = { ...game(1), version: 0 };
    expect(() => load(JSON.stringify(raw))).toThrow(SaveError);
  });
});

describe('세이브 마이그레이션', () => {
  const v1Text = readFileSync(new URL('./fixtures/save-v1.json', import.meta.url), 'utf8');
  const v1 = JSON.parse(v1Text);

  it('v1(M1) 세이브를 불러오면 성장 기록이 보존된다', () => {
    const s = load(v1Text);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.player.name).toBe(v1.player.name);
    expect(s.player.baseStats).toEqual(v1.player.baseStats);
    expect(s.player.arts).toEqual(v1.player.arts);
    expect(s.player.exp).toBe(v1.player.exp);
    expect(s.player.silver).toBe(v1.player.silver);
    expect(s.tick).toBe(v1.tick);
    expect(s.record.kills).toBe(v1.record.kills);
  });

  it('변환된 세이브는 시작 마을에서 정상적으로 이어진다', () => {
    const s = load(v1Text);
    expect(s.player).toMatchObject(s.world.start);
    expect(s.npcs.length).toBeGreaterThan(0);
    const next = step(s, { type: 'look' }, content).state;
    expect(next.status).toBe('exploring');
    expect(load(serialize(next))).toEqual(next);
  });
});
