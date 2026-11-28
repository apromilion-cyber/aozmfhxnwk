import { describe, expect, it } from 'vitest';
import { realmFor } from '../src/content/lookup.js';
import { maxHp } from '../src/engine/character.js';
import { Ctx } from '../src/engine/context.js';
import { gainArtExp, gainExp } from '../src/engine/growth.js';
import { step } from '../src/engine/step.js';
import { content, game } from './helpers/fixtures.js';

describe('성장', () => {
  it('수련은 시간을 소모하고 숙련도를 올린다', () => {
    const s = game(1);
    const r = step(s, { type: 'train', index: 0 }, content);
    expect(r.state.tick).toBe(s.tick + content.balance.trainTicks);
    const a = r.state.player.arts[0]!;
    expect(a.stage > 1 || a.exp > 0).toBe(true);
  });

  it('숙련도가 차면 성(成)이 오르고 최대 단계를 넘지 않는다', () => {
    const ctx = new Ctx(game(1), content);
    gainArtExp(ctx, 'taejo_jangkwon', 100000);
    const a = ctx.s.player.arts[0]!;
    expect(a.stage).toBe(10);
    expect(a.exp).toBe(0);
    expect(ctx.out.join()).toMatch(/대성/);
  });

  it('깨달음은 수련에 소모된다', () => {
    const s = game(1);
    s.player.insight = 5;
    const r = step(s, { type: 'train', index: 0 }, content);
    expect(r.state.player.insight).toBe(2);
  });

  it('경지가 오르면 능력치와 기혈 상한이 오르고 회복된다', () => {
    const ctx = new Ctx(game(1), content);
    const hpBefore = maxHp(ctx.s.player, content);
    ctx.s.player.hp = 1;
    gainExp(ctx, content.realms[2]!.expRequired);
    expect(realmFor(content, ctx.s.player.exp).id).toBe(content.realms[2]!.id);
    expect(maxHp(ctx.s.player, content)).toBeGreaterThan(hpBefore);
    expect(ctx.s.player.hp).toBe(maxHp(ctx.s.player, content));
  });

  it('없는 무공 번호로는 수련할 수 없다', () => {
    const s = game(1);
    const r = step(s, { type: 'train', index: 9 }, content);
    expect(r.state.tick).toBe(s.tick);
  });
});
