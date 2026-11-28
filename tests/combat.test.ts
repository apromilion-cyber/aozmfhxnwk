import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { getArt } from '../src/content/lookup.js';
import {
  assessThreat,
  enemyFoe,
  hitChance,
  resolveAttack,
  startCombat,
} from '../src/engine/combat.js';
import { Ctx } from '../src/engine/context.js';
import { getEnemy } from '../src/content/lookup.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, game, inCombat } from './helpers/fixtures.js';

const b = content.balance;
const stats = { str: 6, agi: 6, con: 6, wis: 6 };

describe('공격 판정', () => {
  it('명중률은 상·하한을 벗어나지 않는다', () => {
    expect(hitChance(b, { ...stats, agi: 100 }, stats, 0)).toBe(b.maxHitChance);
    expect(hitChance(b, stats, { ...stats, agi: 100 }, 0)).toBe(b.minHitChance);
  });

  it('피해는 최소 1이다', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 200; i++) {
      const out = resolveAttack(b, rng, {
        attacker: { ...stats, str: 0 },
        defender: { ...stats, con: 100 },
        defenderEvasion: 0,
        art: getArt(content, 'bare_hand'),
        stage: 1,
        defending: false,
      });
      if (out.hit) expect(out.damage).toBe(1);
    }
  });

  it('방어 중에는 평균 피해가 줄어든다', () => {
    const avg = (defending: boolean) => {
      const rng = new Rng(42);
      let total = 0;
      for (let i = 0; i < 500; i++) {
        total += resolveAttack(b, rng, {
          attacker: stats,
          defender: stats,
          defenderEvasion: 0,
          art: getArt(content, 'samjae_geom'),
          stage: 3,
          defending,
        }).damage;
      }
      return total / 500;
    };
    expect(avg(true)).toBeLessThan(avg(false) * 0.6);
  });
});

describe('전투 흐름', () => {
  it('전투는 승리 또는 사망으로 끝나며 상태가 일관된다', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s: GameState = inCombat('nokrim_thug', seed);
      for (let i = 0; i < 200 && s.status === 'combat'; i++) {
        s = step(s, { type: 'attack', index: 0 }, content).state;
      }
      expect(['exploring', 'dead']).toContain(s.status);
      expect(s.combat).toBeNull();
      if (s.status === 'dead') expect(s.record.causeOfDeath).toBe('녹림도');
      else expect(s.record.kills).toBe(1);
    }
  });

  it('승리하면 수위 경험과 무공 숙련을 얻는다', () => {
    let s = inCombat('wild_dog', 3);
    const before = structuredClone(s.player);
    while (s.status === 'combat') s = step(s, { type: 'attack', index: 0 }, content).state;
    expect(s.status).toBe('exploring');
    expect(s.player.exp).toBeGreaterThan(before.exp);
    const art = s.player.arts.find((a) => a.id === 'taejo_jangkwon')!;
    const prev = before.arts.find((a) => a.id === 'taejo_jangkwon')!;
    expect(art.stage * 100 + art.exp).toBeGreaterThan(prev.stage * 100 + prev.exp);
  });

  it('내력이 부족하면 초식을 펼칠 수 없고 턴도 소모되지 않는다', () => {
    let s = inCombat('nokrim_thug', 1, 'fallen_clan'); // 삼재검법 내력 2
    s = { ...s, player: { ...s.player, internalEnergy: 0 } };
    const r = step(s, { type: 'attack', index: 0 }, content);
    expect(r.messages.join()).toMatch(/내력이 부족/);
    expect(r.state.combat).toEqual(s.combat);
    expect(r.state.player.hp).toBe(s.player.hp);
  });

  it('없는 초식 번호는 무시된다', () => {
    const s = inCombat('nokrim_thug');
    const r = step(s, { type: 'attack', index: 99 }, content);
    expect(r.state.combat).toEqual(s.combat);
  });

  it('도주에 성공하면 탐험으로 돌아간다', () => {
    let escaped = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = step(inCombat('nokrim_thug', seed), { type: 'flee' }, content);
      if (r.state.status === 'exploring') escaped++;
    }
    expect(escaped).toBeGreaterThan(5);
    expect(escaped).toBeLessThan(40);
  });

  it('전투 중에는 이동할 수 없다', () => {
    const s = inCombat('nokrim_thug');
    const r = step(s, { type: 'move', dir: 'n' }, content);
    expect(r.state.player.x).toBe(s.player.x);
    expect(r.state.player.y).toBe(s.player.y);
  });
});

describe('위협도', () => {
  it('갓 출도한 무인에게 들개는 쉽고, 설산 백호는 치명적이다', () => {
    const p = game(1).player;
    expect(['trivial', 'even']).toContain(
      assessThreat(p, enemyFoe(getEnemy(content, 'wild_dog')), content),
    );
    expect(assessThreat(p, enemyFoe(getEnemy(content, 'snow_beast')), content)).toBe('deadly');
  });

  it('전투 시작 시 위협도를 알린다', () => {
    const ctx = new Ctx(game(1), content);
    startCombat(ctx, enemyFoe(getEnemy(content, 'snow_beast')));
    expect(ctx.out.join('\n')).toMatch(/감당할 수 없는 상대/);
  });
});
