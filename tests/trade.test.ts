import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { townPrice, tradeRoutes } from '../src/engine/trade.js';
import { zoneAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const townsOf = (s: GameState) => s.world.sites.filter((x) => x.kind === 'town');

/** 출렁임이 0인 주를 찾아 그 날로 맞춘 생애 (다른 이유만 보려고) */
function calmDay(s: GameState, townId: string): GameState {
  for (let w = 0; w < 60; w++) {
    const t = structuredClone(s);
    t.day = w * 7;
    t.tick = t.day * 12;
    const town = t.world.sites.find((x) => x.id === townId)!;
    if (townPrice(ctxOf(t), town).reasons.length === 0) return t;
  }
  throw new Error('출렁임 없는 주가 없다');
}

describe('M18.3 상단 길', () => {
  it('같은 시드 같은 길, 중복 없음, 같은 권역의 두 마을', () => {
    const s = game(1);
    const a = tradeRoutes(s.world);
    expect(tradeRoutes(game(1).world)).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
    for (const r of a) {
      const ta = s.world.sites.find((x) => x.id === r.a)!;
      const tb = s.world.sites.find((x) => x.id === r.b)!;
      expect(ta.kind).toBe('town');
      expect(tb.kind).toBe('town');
      expect(r.a < r.b).toBe(true);
      expect(zoneAt(s.world, ta.x, ta.y)).toBe(zoneAt(s.world, tb.x, tb.y));
    }
  });

  it('마을마다 적어도 한 길 (같은 권역에 다른 마을이 있으면)', () => {
    const s = game(2);
    const routes = tradeRoutes(s.world);
    for (const t of townsOf(s)) {
      const z = zoneAt(s.world, t.x, t.y);
      const peers = townsOf(s).filter((o) => o.id !== t.id && zoneAt(s.world, o.x, o.y) === z);
      if (peers.length) expect(routes.some((r) => r.a === t.id || r.b === t.id)).toBe(true);
    }
  });
});

describe('M18.3 물가', () => {
  it('장의 출렁임: 결정론, −10~+10, 이유가 글자로', () => {
    const s = game(1);
    const town = townsOf(s)[0]!;
    const seen = new Set<number>();
    for (let w = 0; w < 30; w++) {
      const t = structuredClone(s);
      t.day = w * 7;
      const p = townPrice(ctxOf(t), town);
      expect(townPrice(ctxOf(t), town)).toEqual(p);
      expect(Math.abs(p.mult)).toBeLessThanOrEqual(10);
      seen.add(p.mult);
      if (p.mult !== 0) expect(p.reasons.join()).toMatch(/장이 넉넉하다|물건이 귀하다/);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('끊긴 길은 양쪽 마을 물가를 올리고 이유에 길 이름', () => {
    const s0 = game(1);
    const route = tradeRoutes(s0.world)[0]!;
    const s = calmDay(s0, route.a);
    s.tradeCuts = [{ routeId: route.id, untilDay: s.day + 5, byPlayer: false }];
    const town = s.world.sites.find((x) => x.id === route.a)!;
    const p = townPrice(ctxOf(s), town);
    expect(p.mult).toBe(content.balance.trade.cutPrice);
    expect(p.reasons.join()).toContain('상단 길이 끊겼다');
  });

  it('내 문파 영향력은 물가를 내린다 (최대 influencePriceMax)', () => {
    const s0 = game(1);
    const town = townsOf(s0)[0]!;
    const s = calmDay(s0, town.id);
    const sect = {
      name: '청운문',
      siteId: town.id,
      foundedDay: 0,
      treasury: 0,
      members: [],
      facilities: [],
      influence: [{ siteId: town.id, amount: 50 }],
      missions: [],
      lastSettleDay: s.day,
    };
    s.ownSect = sect;
    const p = townPrice(ctxOf(s), town);
    expect(p.mult).toBe(-10);
    expect(p.reasons.join()).toContain('「청운문」의 영향력');
    sect.influence[0]!.amount = 100;
    expect(townPrice(ctxOf(s), town).mult).toBe(-content.balance.trade.influencePriceMax);
  });

  it('상점 화면에 물가 줄이 나오고 값에 배율이 든다', () => {
    const s0 = game(1);
    const route = tradeRoutes(s0.world)[0]!;
    const s = calmDay(s0, route.a);
    const town = s.world.sites.find((x) => x.id === route.a)!;
    s.player.x = town.x;
    s.player.y = town.y;
    const calm = text(run(s, '상점'));
    expect(calm).toContain('물가 보통');
    s.tradeCuts = [{ routeId: route.id, untilDay: s.day + 5, byPlayer: false }];
    const dear = text(run(s, '상점'));
    expect(dear).toMatch(/물가 \+25% — .*상단 길이 끊겼다/);
    const price = (t: string) => Number(/1\. .+? — (\d+)냥/.exec(t)![1]);
    expect(price(dear)).toBeGreaterThan(price(calm));
  });
});
