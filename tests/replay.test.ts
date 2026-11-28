import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { maxHp, maxInternal } from '../src/engine/character.js';
import type { Command } from '../src/engine/commands.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { heuristicCommand, randomCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

/** 봇으로 명령 로그를 기록 */
function record(seed: number, n: number): Command[] {
  const rng = new Rng(seed + 999);
  const log: Command[] = [];
  let s = game(seed);
  for (let i = 0; i < n && s.status !== 'dead'; i++) {
    const cmd = heuristicCommand(s, content, rng);
    log.push(cmd);
    s = step(s, cmd, content).state;
  }
  return log;
}

const replay = (initial: GameState, log: Command[]) =>
  log.reduce((s, cmd) => step(s, cmd, content).state, initial);

describe('리플레이 결정론', () => {
  it('같은 시드 + 같은 명령 로그 = 같은 결과', () => {
    for (const seed of [1, 2, 3]) {
      const log = record(seed, 300);
      expect(replay(game(seed), log)).toEqual(replay(game(seed), log));
    }
  });

  it('중간에 저장/불러오기를 해도 결과가 같다', () => {
    const log = record(11, 300);
    const half = Math.floor(log.length / 2);
    const continuous = replay(game(11), log);
    const mid = deserialize(serialize(replay(game(11), log.slice(0, half))), content);
    expect(replay(mid, log.slice(half))).toEqual(continuous);
  });

  it('메시지 출력도 결정적이다', () => {
    const log = record(5, 100);
    const run = () => {
      let s = game(5);
      const out: string[] = [];
      for (const cmd of log) {
        const r = step(s, cmd, content);
        s = r.state;
        out.push(...r.messages);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe('퍼징 (무작위 명령)', () => {
  it('어떤 명령 순서에도 불변식이 유지된다', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const bg = content.backgrounds[seed % content.backgrounds.length]!.id;
      const rng = new Rng(seed * 7);
      let s = game(seed, bg);
      for (let i = 0; i < 300 && s.status !== 'dead'; i++) {
        const before = serialize(s);
        const cmd = randomCommand(rng);
        const next = step(s, cmd, content).state;
        if (serialize(s) !== before) expect.fail(`입력 상태가 변경됨: ${JSON.stringify(cmd)}`);
        s = next;

        const p = s.player;
        expect(p.hp).toBeGreaterThanOrEqual(0);
        expect(p.hp).toBeLessThanOrEqual(maxHp(p, content));
        expect(p.internalEnergy).toBeGreaterThanOrEqual(0);
        expect(p.internalEnergy).toBeLessThanOrEqual(maxInternal(p, content));
        expect(p.silver).toBeGreaterThanOrEqual(0);
        expect(s.combat !== null).toBe(s.status === 'combat');
        expect(s.status === 'dead').toBe(p.hp === 0);
        expect(Number.isFinite(p.exp + p.insight + s.tick)).toBe(true);
        expect(p.quests.length).toBeLessThanOrEqual(content.balance.maxActiveQuests);
        expect(p.inventory.every((x) => x.qty >= 1)).toBe(true);
        expect(s.day).toBe(Math.floor(s.tick / content.balance.ticksPerDay));
      }
      expect(deserialize(serialize(s), content)).toEqual(s);
    }
  }, 20_000); // 12시드 × 수백 수: 혼자서 약 4.5초, 전체 실행 중에는 기본 5초를 넘길 수 있다
});
