import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import type { GameState } from '../src/engine/state.js';
import { cloneState, step } from '../src/engine/step.js';
import { heuristicCommand, randomCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const freezeTiles = (s: GameState) => {
  for (const t of s.world.tiles) Object.freeze(t);
  Object.freeze(s.world.tiles);
};

describe('성능 (M14.6)', () => {
  it('작업용 복사본은 지도 타일을 함께 쓰고 나머지는 따로 가진다', () => {
    const s = game(1);
    const c = cloneState(s);
    expect(c).toEqual(s);
    expect(c.world.tiles).toBe(s.world.tiles);
    expect(c.world).not.toBe(s.world);
    expect(c.world.sites).not.toBe(s.world.sites);
    expect(c.npcs).not.toBe(s.npcs);
    expect(c.explored).not.toBe(s.explored);
  });

  it('플레이 중에는 어떤 명령도 지도 타일을 바꾸지 않는다 (얼린 타일로 봇·퍼즈를 돌린다)', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let s = game(seed);
      freezeTiles(s);
      const rng = new Rng(seed);
      for (let i = 0; i < 400 && s.status !== 'dead' && s.status !== 'ended'; i++) {
        const cmd = i % 4 === 3 ? randomCommand(rng) : heuristicCommand(s, content, rng);
        s = step(s, cmd, content).state;
      }
      expect(Object.isFrozen(s.world.tiles)).toBe(true);
    }
  });

  it('step 은 입력 상태를 바꾸지 않는다', () => {
    const s = game(3);
    const before = structuredClone(s);
    const rng = new Rng(3);
    let cur = s;
    for (let i = 0; i < 50; i++)
      cur = step(cur, heuristicCommand(cur, content, rng), content).state;
    expect(s).toEqual(before);
  });
});
