import { describe, expect, it } from 'vitest';
import { getManual } from '../src/content/lookup.js';
import { bookstallStock, decode, giveFragments } from '../src/engine/manuals.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/** 해독이 끝날 때까지 반복 (기습은 무시) */
function decodeAll(s: GameState): GameState {
  for (let i = 0; i < 40 && s.player.manuals.length > 0 && s.status !== 'dead'; i++) {
    s = step(s, { type: 'decode', index: 0 }, content).state;
    s.status = s.status === 'dead' ? 'dead' : 'exploring';
    s.combat = null;
  }
  return s;
}

describe('비급', () => {
  it('단편은 같은 비급끼리 합쳐지고 최대치를 넘지 않는다', () => {
    const ctx = ctxOf(game(1));
    giveFragments(ctx, 'manual_swaewol', 2, false);
    giveFragments(ctx, 'manual_swaewol', 5, false);
    expect(ctx.s.player.manuals).toHaveLength(1);
    expect(ctx.s.player.manuals[0]?.fragments).toBe(getManual(content, 'manual_swaewol').fragments);
  });

  it('위작 단편이 섞이면 사본 전체가 위작이다', () => {
    const ctx = ctxOf(game(1));
    giveFragments(ctx, 'manual_gyeongun', 1, false);
    giveFragments(ctx, 'manual_gyeongun', 1, true);
    expect(ctx.s.player.manuals[0]?.forged).toBe(true);
  });

  it('단편이 모자라면 해독할 수 없다', () => {
    const ctx = ctxOf(game(1));
    giveFragments(ctx, 'manual_swaewol', 1, false);
    expect(decode(ctx, 0)).toBe(false);
    expect(ctx.s.tick).toBe(0);
  });

  it('진본을 끝까지 해독하면 무공을 익힌다', () => {
    const s = game(1);
    s.player.manuals = [
      { manualId: 'manual_pasan', fragments: 3, progress: 0, forged: false, knownForged: false },
    ];
    const done = decodeAll(s);
    expect(done.player.manuals).toHaveLength(0);
    expect(done.player.arts.some((a) => a.id === 'pasan_do')).toBe(true);
  });

  it('위작을 끝까지 해독하면 무공 대신 내상을 입는다 (간파 못 한 경우)', () => {
    const s = game(1);
    s.player.baseStats.wis = 0; // 간파 불가
    s.player.manuals = [
      { manualId: 'manual_pasan', fragments: 3, progress: 0, forged: true, knownForged: false },
    ];
    const done = decodeAll(s);
    expect(done.player.arts.some((a) => a.id === 'pasan_do')).toBe(false);
    expect(done.player.injury).toBeGreaterThanOrEqual(content.balance.forgeryInjury);
  });

  it('감정하면 위작이 드러나고, 드러난 위작은 해독하지 않고 버린다', () => {
    const s = game(1);
    s.player.silver = 100;
    s.player.manuals = [
      { manualId: 'manual_samjae', fragments: 1, progress: 0, forged: true, knownForged: false },
    ];
    const a = step(s, { type: 'appraise', index: 0 }, content).state;
    expect(a.player.manuals[0]?.knownForged).toBe(true);
    expect(a.player.silver).toBe(100 - content.balance.appraisePrice);
    const d = step(a, { type: 'decode', index: 0 }, content).state;
    expect(d.player.manuals).toHaveLength(0);
    expect(d.player.injury).toBe(0);
  });

  it('서책 노점의 물건은 같은 주·같은 마을이면 같다', () => {
    const ctx = ctxOf(game(1));
    const town = ctx.s.world.sites.find((x) => x.kind === 'town')!;
    const a = bookstallStock(ctx, town.id).map((m) => m.id);
    expect(bookstallStock(ctx, town.id).map((m) => m.id)).toEqual(a);
    expect(a).toHaveLength(content.balance.bookstallSize);
    for (const id of a) expect(getManual(content, id).price).toBeGreaterThan(0);
  });

  it('노점에서 단편을 사면 은자가 줄고 단편이 생긴다', () => {
    const s = game(1);
    s.player.silver = 200;
    const r = step(s, { type: 'buybook', index: 0 }, content).state;
    expect(r.player.manuals).toHaveLength(1);
    expect(r.player.silver).toBeLessThan(200);
  });
});
