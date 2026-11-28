import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { maxHp } from '../src/engine/character.js';
import {
  buildSetup,
  defaultChoices,
  LEGACY_VERSION,
  parseLegacy,
  recordLife,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { livesFrom } from '../src/sim/beta.js';
import { heuristicCommand, randomCommand, simulateRun } from '../src/sim/bot.js';
import { BUNDLE_KIND } from '../src/ui/bundle.js';
import { content } from './helpers/fixtures.js';

/**
 * 세이브 호환성 회귀 (M6): 지금까지 나온 모든 버전의 세이브 픽스처가
 * 현재 콘텐츠·엔진에서 불러와지고, 그대로 이어서 플레이해도 깨지지 않아야 한다.
 * 콘텐츠를 늘리거나 고칠 때 기존 id 를 지우면 여기서 걸린다.
 */
const dir = new URL('./fixtures/', import.meta.url);
const versionOf = (f: string) => Number(/\d+/.exec(f)?.[0]);
const fixturesFor = (pattern: RegExp) =>
  readdirSync(dir)
    .filter((f) => pattern.test(f))
    .sort((a, b) => versionOf(a) - versionOf(b));
const allVersions = (last: number) => Array.from({ length: last }, (_, i) => i + 1);
const saveFixtures = fixturesFor(/^save-v\d+\.json$/);
const legacyFixtures = fixturesFor(/^legacy-v\d+\.json$/);

describe('세이브 호환성 회귀', () => {
  it('v1 부터 현재 버전까지 픽스처가 빠짐없이 있다', () => {
    expect(saveFixtures.map(versionOf)).toEqual(allVersions(SAVE_VERSION));
  });

  it.each(saveFixtures)('%s: 불러와서 300수를 이어 둬도 불변식이 유지된다', (file) => {
    const text = readFileSync(new URL(file, dir), 'utf8');
    let s = deserialize(text, content);
    expect(s.version).toBe(SAVE_VERSION);
    const rng = new Rng(file.length * 31);
    for (let i = 0; i < 300 && s.status !== 'dead' && s.status !== 'ended'; i++) {
      const cmd = i % 5 === 4 ? randomCommand(rng) : heuristicCommand(s, content, rng);
      s = step(s, cmd, content).state;
      expect(s.player.hp).toBeGreaterThanOrEqual(0);
      expect(s.player.hp).toBeLessThanOrEqual(maxHp(s.player, content));
      expect(s.combat !== null).toBe(s.status === 'combat');
    }
    expect(deserialize(serialize(s), content)).toEqual(s);
  });
});

describe('계승 호환성 회귀', () => {
  it('v1 부터 현재 버전까지 픽스처가 빠짐없이 있다', () => {
    expect(legacyFixtures.map(versionOf)).toEqual(allVersions(LEGACY_VERSION));
  });

  it.each(legacyFixtures)('%s: 베타 집계에 쓰고 다음 생애를 결산한다', (file) => {
    const text = readFileSync(new URL(file, dir), 'utf8');
    const raw = JSON.parse(text);
    const legacy = parseLegacy(text);
    expect(legacy.version).toBe(LEGACY_VERSION);
    expect(legacy.points).toBe(raw.points);
    expect(legacy.lives).toHaveLength(raw.lives.length);
    expect(legacy.lives).toMatchObject(raw.lives);
    expect(livesFrom(raw)).toEqual(legacy.lives);
    expect(livesFrom({ kind: BUNDLE_KIND, legacy: raw })).toEqual(legacy.lives);

    const { setup } = buildSetup(legacy, defaultChoices(content), content);
    const state = newGame(57, '검증무인', 'farmer_son', content, setup);
    expect(state.familySect?.name ?? null).toBe(setup.familySect?.name ?? null);
    const ended = simulateRun(state, content, 1057, 3000).state;
    const { legacy: next, record } = recordLife(legacy, ended, content);
    expect(next.lives).toEqual([...legacy.lives, record]);
    expect(next.points).toBe(legacy.points + record.points);
    expect(parseLegacy(JSON.stringify(next))).toEqual(next);
  });

  it.each([undefined, null, {}])('생애 목록이 손상된 v1 기록을 거부한다 (%j)', (lives) => {
    const raw = { version: 1, points: 12, lives };
    expect(() => parseLegacy(JSON.stringify(raw))).toThrow(/생애 목록/);
    expect(livesFrom(raw)).toBeNull();
  });
});
