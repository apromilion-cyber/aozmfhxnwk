import { describe, expect, it } from 'vitest';
import { maxHp, maxInternal, attackArts } from '../src/engine/character.js';
import { rollStats } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

describe('캐릭터 생성', () => {
  it('같은 시드·출신은 같은 캐릭터와 월드를 만든다', async () => {
    const { newGame } = await import('../src/engine/newgame.js');
    expect(newGame(123, 'a', 'farmer_son', content)).toEqual(
      newGame(123, 'a', 'farmer_son', content),
    );
  });

  it('시작 마을에서 출발하고 주변이 밝혀져 있다', () => {
    const s = game(1);
    expect(s.player.x).toBe(s.world.start.x);
    expect(s.player.y).toBe(s.world.start.y);
    expect(s.explored[s.player.y * s.world.width + s.player.x]).toBe(true);
  });

  it('출신 보너스가 자질에 반영된다', () => {
    const { min, max } = content.balance.statRoll;
    for (let seed = 0; seed < 50; seed++) {
      const st = rollStats(seed, 'farmer_son', content); // con +3
      expect(st.con).toBeGreaterThanOrEqual(min + 3);
      expect(st.con).toBeLessThanOrEqual(max + 3);
    }
  });

  it('출신의 시작 무공을 익히고, 기혈·내력이 가득 찬 채 시작한다', () => {
    const s = game(1, 'fallen_clan');
    expect(s.player.arts.map((a) => a.id)).toEqual(['samjae_geom', 'toenap_simbeop']);
    expect(s.player.hp).toBe(maxHp(s.player, content));
    expect(s.player.internalEnergy).toBe(maxInternal(s.player, content));
    expect(s.status).toBe('exploring');
  });

  it('공격 초식 목록은 보조 무공을 제외하고 맨손을 마지막에 둔다', () => {
    const s = game(1, 'beggar_orphan'); // 태조장권 + 연화보(신법)
    expect(attackArts(s.player, content).map((a) => a.art.id)).toEqual([
      'taejo_jangkwon',
      'bare_hand',
    ]);
  });

  it('상태는 JSON 왕복 후에도 동일하다', () => {
    const s = game(5);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
