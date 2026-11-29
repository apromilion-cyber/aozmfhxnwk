import { describe, expect, it } from 'vitest';
import { getFortune } from '../src/content/lookup.js';
import { availableChoices, eligibleFortunes, startFortune } from '../src/engine/fortune.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/** 지정 기연을 시작한 상태 */
function inFortune(id: string, seed = 1): GameState {
  const ctx = ctxOf(game(seed));
  startFortune(ctx, getFortune(content, id));
  return ctx.commit();
}

/** 지형이 맞는 마을 밖 타일로 옮긴다 */
function moveTo(s: GameState, terrain: string, minDanger: number): void {
  const t = s.world.tiles.find((x) => {
    const r = content.regions.find((rr) => rr.id === x.regionId);
    return !x.siteId && r?.terrain === terrain && r.danger >= minDanger;
  })!;
  s.player.x = t.x;
  s.player.y = t.y;
}

describe('기연', () => {
  it('기연이 시작되면 선택을 내려야 하고 다른 행동은 막힌다', () => {
    const s = inFortune('cliff_cave');
    expect(s.status).toBe('event');
    const r = step(s, { type: 'move', dir: 'n' }, content);
    expect(r.state.player).toMatchObject({ x: s.player.x, y: s.player.y });
    expect(r.messages.join('\n')).toMatch(/선택/);
  });

  it('숫자만 입력해도 선택지를 고른다. 노드를 따라가 비급을 얻는다', () => {
    let s = inFortune('cliff_cave');
    s.player.baseStats.agi = 99; // 판정 성공
    s = step(s, { type: 'attack', index: 0 }, content).state; // 덩굴을 타고 내려간다
    expect(s.event?.node).toBe('cave');
    s = step(s, { type: 'choose', index: 0 }, content).state; // 절을 올리고 책자를 거둔다
    expect(s.status).toBe('exploring');
    expect(s.event).toBeNull();
    expect(s.player.manuals[0]).toMatchObject({ manualId: 'manual_swaewol', fragments: 4 });
    expect(s.player.flags).toContain('cave_elder');
  });

  it('판정에 실패해도 이야기는 이어지고 사건 피해로는 죽지 않는다', () => {
    let s = inFortune('cliff_cave');
    s.player.baseStats.agi = -99;
    s.player.hp = 5;
    s = step(s, { type: 'choose', index: 0 }, content).state;
    expect(s.player.hp).toBe(1);
    expect(s.event?.node).toBe('cave');
  });

  it('일회성 기연은 다시 일어나지 않는다', () => {
    const s = inFortune('cliff_cave');
    moveTo(s, '산악', 2);
    expect(eligibleFortunes(ctxOf(s)).map((f) => f.id)).not.toContain('cliff_cave');
  });

  it('플래그가 필요한 후속 기연은 앞 기연을 겪어야 열린다', () => {
    const s = game(1);
    moveTo(s, '평야', 0);
    expect(eligibleFortunes(ctxOf(s)).map((f) => f.id)).not.toContain('elder_return');
    s.player.flags.push('elder_disciple');
    expect(eligibleFortunes(ctxOf(s)).map((f) => f.id)).toContain('elder_return');
  });

  it('전투로 이어진 기연은 이기면 다음 노드로 계속된다', () => {
    let s = inFortune('spirit_herb');
    s = step(s, { type: 'choose', index: 0 }, content).state; // 정면으로 싸운다
    expect(s.status).toBe('combat');
    expect(s.event?.afterWin).toBe('fruit');
    s.combat!.enemies[0].hp = 1;
    s.player.baseStats.agi = 99;
    for (let i = 0; i < 10 && s.status === 'combat'; i++)
      s = step(s, { type: 'attack', index: 0 }, content).state;
    expect(s.status).toBe('event');
    expect(s.event?.node).toBe('fruit');
  });

  it('기연 중 싸움에서 도망치면 인연도 끝난다', () => {
    let s = inFortune('spirit_herb');
    s = step(s, { type: 'choose', index: 0 }, content).state;
    s.player.baseStats.agi = 999; // 도주 확정
    s = step(s, { type: 'flee' }, content).state;
    expect(s.status).toBe('exploring');
    expect(s.event).toBeNull();
  });

  it('영약을 삼키면 자질이 영구히 오른다', () => {
    const s = inFortune('spirit_herb');
    s.event!.node = 'fruit';
    s.player.baseStats.con = 99;
    const r = step(s, { type: 'choose', index: 0 }, content).state;
    expect(r.player.baseStats.con).toBe(100);
  });

  it('조건이 맞지 않는 선택지는 숨긴다', () => {
    const ctx = ctxOf(inFortune('old_battlefield'));
    expect(availableChoices(ctx).length).toBe(2);
  });
});
