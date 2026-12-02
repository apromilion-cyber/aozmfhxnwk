import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { moveEncounterChance } from '../src/engine/encounter.js';
import { cargoRisk, dropCargo, goodBuyPrice, goodSellPrice } from '../src/engine/goods.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { cutRoute, townPrice, tradeRoutes } from '../src/engine/trade.js';
import { zoneAt, type Site } from '../src/world/generate.js';
import { content, ctxOf, game, inCombat } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const zoneOf = (s: GameState, t: Site) => zoneAt(s.world, t.x, t.y);
const good = (id: string) => content.goods.find((g) => g.id === id)!;

/** 출렁임 없는 주로 맞추고 그 마을에 선 생애 */
function at(zone: string, seed = 1): { s: GameState; town: Site } {
  const base = game(seed);
  const town = base.world.sites.find((x) => x.kind === 'town' && zoneOf(base, x) === zone)!;
  for (let w = 0; w < 60; w++) {
    const s = structuredClone(base);
    s.day = w * 7;
    s.tick = s.day * content.balance.ticksPerDay;
    s.player.x = town.x;
    s.player.y = town.y;
    s.player.silver = 5000;
    if (townPrice(ctxOf(s), town).reasons.length === 0) return { s, town };
  }
  throw new Error('출렁임 없는 주가 없다');
}

describe('교역 파싱', () => {
  it('화면·구매·판매와 수량', () => {
    expect(parseCommand('교역')).toEqual({ type: 'trade', action: 'view' });
    expect(parseCommand('교역 구매 1 3')).toEqual({
      type: 'trade',
      action: 'buy',
      index: 0,
      qty: 3,
    });
    expect(parseCommand('교역 판매 2')).toEqual({
      type: 'trade',
      action: 'sell',
      index: 1,
      qty: 1,
    });
    expect(parseCommand('교역 구매')).toBeNull();
    expect(parseCommand('교역 판매 1 0')).toBeNull();
    expect(parseCommand('교역 훔치기 1')).toBeNull();
  });
});

describe('교역품 사고팔기', () => {
  it('나는 권역의 마을에서만 판다', () => {
    const { s } = at('jungwon');
    const r = text(run(s, '교역'));
    expect(r).toContain(good('silk').name);
    expect(r).not.toContain(good('salt').name);
  });

  it('사면 은자가 줄고 짐에 들어간다', () => {
    const { s, town } = at('jungwon');
    const price = goodBuyPrice(ctxOf(s), good('silk'), town);
    expect(price).toBe(good('silk').price);
    const r = run(s, '교역 구매 1 3');
    expect(r.state.player.silver).toBe(5000 - price * 3);
    expect(r.state.player.cargo).toEqual([{ id: 'silk', qty: 3 }]);
  });

  it('다른 권역에서 비싸게, 같은 권역에서 싸게 판다', () => {
    const { s, town } = at('jungwon');
    const far = at('seoyeok');
    const silk = good('silk');
    const sell = content.balance.goods;
    expect(goodSellPrice(ctxOf(s), silk, town)).toBe(Math.round(silk.price * sell.sameZoneSell));
    expect(goodSellPrice(ctxOf(far.s), silk, far.town)).toBe(Math.round(silk.price * sell.farSell));
    far.s.player.cargo = [{ id: 'silk', qty: 2 }];
    const r = run(far.s, '교역 판매 1 2');
    const second = Math.round(silk.price * sell.farSell * (1 - sell.glutPerUnit / 100));
    expect(r.state.player.silver).toBe(5000 + Math.round(silk.price * sell.farSell) + second);
    expect(r.state.player.cargo ?? []).toEqual([]);
  });

  it('짐 한도를 넘거나 은자가 모자라면 사지 못한다', () => {
    const { s } = at('jungwon');
    const max = content.balance.goods.maxCargo;
    const full = run(s, `교역 구매 1 ${max + 1}`);
    expect(full.state.player.cargo ?? []).toEqual([]);
    expect(text(full)).toContain('짐');
    const poor = structuredClone(s);
    poor.player.silver = 1;
    expect(run(poor, '교역 구매 1').state.player.silver).toBe(1);
  });

  it('마을 밖에서는 교역할 수 없다', () => {
    const s = structuredClone(game(1));
    const town = s.world.sites.find((x) => x.kind === 'town')!;
    s.player.x = town.x + 30;
    expect(text(run(s, '교역'))).toContain('마을에서만');
  });

  it('끊긴 길은 파는 값을 올리고, 문파 영향력은 파는 값을 깎지 않는다', () => {
    const { s, town } = at('seoyeok');
    const silk = good('silk');
    const base = goodSellPrice(ctxOf(s), silk, town);
    const route = tradeRoutes(s.world).find((r) => r.a === town.id || r.b === town.id)!;
    const ctx = ctxOf(s);
    cutRoute(ctx, route, false);
    expect(goodSellPrice(ctx, silk, town)).toBeGreaterThan(base);
    let t = at('seoyeok').s;
    t.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
    t.player.fame = 60;
    t = run(t, '창파 이끌기').state;
    t.ownSect!.influence = [{ siteId: town.id, amount: 100 }];
    expect(goodSellPrice(ctxOf(t), silk, town)).toBe(base);
    expect(goodBuyPrice(ctxOf(t), silk, town)).toBeLessThanOrEqual(silk.price);
  });
});

describe('짐의 위험', () => {
  it('짐이 없으면 1, 값에 비례해 오르고 상한에서 멈춘다', () => {
    const s = structuredClone(game(1));
    expect(cargoRisk(s, content)).toBe(1);
    s.player.cargo = [{ id: 'silk', qty: 1 }];
    const one = cargoRisk(s, content);
    expect(one).toBeGreaterThan(1);
    s.player.cargo = [{ id: 'silk', qty: 1000 }];
    expect(cargoRisk(s, content)).toBe(content.balance.goods.riskMax);
  });

  it('걷기 습격 확률에 곱해진다', () => {
    const s = structuredClone(game(1));
    const before = moveEncounterChance(ctxOf(s));
    s.player.cargo = [{ id: 'silk', qty: 3 }];
    expect(moveEncounterChance(ctxOf(s))).toBeCloseTo(before * cargoRisk(s, content));
  });

  it('도망치면 짐마다 절반(올림)을 잃는다', () => {
    const s = structuredClone(game(1));
    s.player.cargo = [
      { id: 'silk', qty: 3 },
      { id: 'salt', qty: 1 },
    ];
    const ctx = ctxOf(s);
    dropCargo(ctx);
    expect(ctx.s.player.cargo).toEqual([{ id: 'silk', qty: 1 }]);
  });

  it('도망에 성공한 싸움 뒤에는 짐이 줄어 있다 (결정론)', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = inCombat('wolf_pack', seed);
      s.player.cargo = [{ id: 'silk', qty: 4 }];
      const a = run(s, '도주');
      expect(run(s, '도주').state).toEqual(a.state);
      if (a.state.status !== 'exploring') continue;
      expect(a.state.player.cargo).toEqual([{ id: 'silk', qty: 2 }]);
      return;
    }
    throw new Error('도망에 성공한 시드가 없다');
  });
});

describe('판매가 하락', () => {
  const b = content.balance.goods;
  const sold = (s: GameState, town: Site, qty: number, day = s.day) => {
    s.goodsSold = [{ siteId: town.id, goodId: 'silk', qty, day }];
  };

  it('같은 마을에 몰아 팔수록 값이 내리고 상한에서 멈춘다', () => {
    const { s, town } = at('seoyeok');
    const base = goodSellPrice(ctxOf(s), good('silk'), town);
    sold(s, town, 2);
    expect(goodSellPrice(ctxOf(s), good('silk'), town)).toBe(
      Math.round(good('silk').price * b.farSell * (1 - (2 * b.glutPerUnit) / 100)),
    );
    sold(s, town, 999);
    expect(goodSellPrice(ctxOf(s), good('silk'), town)).toBe(
      Math.round(good('silk').price * b.farSell * (1 - b.glutMax / 100)),
    );
    expect(base).toBe(Math.round(good('silk').price * b.farSell));
  });

  it('날이 가면 회복하고, 다른 물건·마을은 그대로', () => {
    const { s, town } = at('seoyeok');
    const base = goodSellPrice(ctxOf(s), good('silk'), town);
    sold(s, town, 3, s.day - Math.ceil(3 / b.glutRecover));
    expect(goodSellPrice(ctxOf(s), good('silk'), town)).toBe(base);
    sold(s, town, 3);
    const other = content.goods.find((g) => g.id !== 'silk' && g.origin !== 'seoyeok')!;
    const otherBase = Math.round(other.price * b.farSell);
    expect(goodSellPrice(ctxOf(s), other, town)).toBe(otherBase);
  });

  it('팔면 기록이 쌓이고 화면에 하락을 보인다 (결정론)', () => {
    const { s, town } = at('seoyeok');
    s.player.cargo = [{ id: 'silk', qty: 5 }];
    const a = run(s, '교역 판매 1 3');
    expect(a.state.goodsSold).toEqual([{ siteId: town.id, goodId: 'silk', qty: 3, day: s.day }]);
    expect(text(run(a.state, '교역'))).toContain(`몰아 판 탓 −${3 * b.glutPerUnit}%`);
    expect(run(s, '교역 판매 1 3').state).toEqual(a.state);
  });
});
