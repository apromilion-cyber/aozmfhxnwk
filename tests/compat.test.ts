import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { maxHp } from '../src/engine/character.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand, randomCommand } from '../src/sim/bot.js';
import { content } from './helpers/fixtures.js';

/**
 * 세이브 호환성 회귀 (M6): 지금까지 나온 모든 버전의 세이브 픽스처가
 * 현재 콘텐츠·엔진에서 불러와지고, 그대로 이어서 플레이해도 깨지지 않아야 한다.
 * 콘텐츠를 늘리거나 고칠 때 기존 id 를 지우면 여기서 걸린다.
 */
const dir = new URL('./fixtures/', import.meta.url);
const fixtures = readdirSync(dir)
  .filter((f) => /^save-v\d+\.json$/.test(f))
  .sort((a, b) => Number(/\d+/.exec(a)?.[0]) - Number(/\d+/.exec(b)?.[0]));

describe('세이브 호환성 회귀', () => {
  it('v1 부터 현재 버전까지 픽스처가 빠짐없이 있다', () => {
    const versions = fixtures.map((f) => Number(/\d+/.exec(f)?.[0]));
    expect(versions).toEqual(Array.from({ length: SAVE_VERSION }, (_, i) => i + 1));
  });

  it.each(fixtures)('%s: 불러와서 300수를 이어 둬도 불변식이 유지된다', (file) => {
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
