import { describe, expect, it, vi } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState, Quest } from '../src/engine/state.js';
import { realmIndex } from '../src/content/lookup.js';
import {
  checkArrival,
  completeQuest,
  postGuardQuests,
  refreshBoards,
} from '../src/engine/quests.js';
import { victory } from '../src/engine/combat-end.js';
import { expireCuts, isCut, rollCut, townPrice, tradeRoutes } from '../src/engine/trade.js';
import { territoryAt } from '../src/engine/territory.js';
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

  it('전쟁 중인 세력의 땅에 있는 마을은 물가가 오르고, 전쟁이 끝나면 없어진다', () => {
    const s0 = game(1);
    const town = townsOf(s0).find((t) => territoryAt(s0, t.x, t.y))!;
    const s = calmDay(s0, town.id);
    const owner = territoryAt(s, town.x, town.y);
    const enemy = s.factions.find((f) => f.id !== owner)!.id;
    s.events.push({
      id: 999,
      kind: 'war',
      factions: [enemy, owner],
      siteId: null,
      startDay: s.day,
      endDay: s.day + 10,
      done: false,
      score: 0,
      winner: null,
      field: [],
      playerRound: 0,
    });
    const p = townPrice(ctxOf(s), town);
    expect(p.mult).toBe(content.balance.trade.warPrice);
    const name = content.factions.find((f) => f.id === owner)!.name;
    expect(p.reasons.join()).toContain(`「${name}」의 전쟁`);
    s.events.at(-1)!.done = true;
    expect(townPrice(ctxOf(s), town).reasons).toEqual([]);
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

describe('M18.3 끊김과 교역 의뢰', () => {
  /** 끊김이 나는 첫 날의 ctx */
  function cutDay(seed = 1) {
    for (let d = 1; d < 300; d++) {
      const s = structuredClone(game(seed));
      s.day = d;
      const ctx = ctxOf(s);
      const route = rollCut(ctx);
      if (route) return { ctx, route };
    }
    throw new Error('끊김 없음');
  }

  it('끊김 판정은 world 난수를 쓰지 않고 결정론', () => {
    const a = cutDay();
    const b = cutDay();
    expect(b.route).toEqual(a.route);
    expect(b.ctx.s.day).toBe(a.ctx.s.day);
    const s = structuredClone(game(1));
    s.day = a.ctx.s.day;
    const ctx = ctxOf(s);
    const spy = vi.spyOn(ctx, 'rng');
    rollCut(ctx);
    expect(spy).not.toHaveBeenCalled();
    expect(isCut(ctx.s, a.route.id)).toBe(true);
    expect(ctx.s.tradeCuts?.[0]?.untilDay).toBe(s.day + content.balance.trade.cutDays);
  });

  it('기한이 지나면 길이 다시 열리고 소문이 돈다', () => {
    const { ctx, route } = cutDay();
    ctx.s.day += content.balance.trade.cutDays;
    expireCuts(ctx);
    expect(isCut(ctx.s, route.id)).toBe(false);
    expect(ctx.s.rumors.at(-1)?.text).toContain('상단');
  });

  it('끊기면 두 마을에 길 지키기 의뢰 (다시 불러도 중복 없음)', () => {
    const { ctx, route } = cutDay();
    postGuardQuests(ctx, route);
    postGuardQuests(ctx, route);
    const guards = ctx.s.questBoard.filter((q) => q.routeId === route.id && !q.rewardInfamy);
    expect(guards.length).toBeGreaterThan(0);
    expect(guards.length).toBeLessThanOrEqual(2);
    expect(new Set(guards.map((q) => q.siteId)).size).toBe(guards.length);
    expect(new Set(guards.map((q) => q.targetNpcId)).size).toBe(guards.length);
    expect(guards[0]!.title).toContain('상단 길 지키기');
    expect(guards[0]!.kind).toBe('bounty');
  });

  it('길 지키기를 마치면 길이 열린다', () => {
    const { ctx, route } = cutDay();
    postGuardQuests(ctx, route);
    const q = ctx.s.questBoard.find((x) => x.routeId === route.id)!;
    ctx.s.player.quests.push(q);
    completeQuest(ctx, q);
    expect(isCut(ctx.s, route.id)).toBe(false);
    expect(ctx.out.join('\n')).toContain('다시 열렸다');
  });

  it('게시판의 상단 털기 청부를 마치면 길이 끊긴다', () => {
    const ctx = ctxOf(structuredClone(game(1)));
    refreshBoards(ctx);
    const q = ctx.s.questBoard.find((x) => x.routeId && x.rewardInfamy > 0)!;
    expect(q.title).toContain('상단 털기');
    expect(q.kind).toBe('delivery');
    ctx.s.player.quests.push(q);
    completeQuest(ctx, q);
    expect(ctx.s.tradeCuts).toEqual([
      expect.objectContaining({ routeId: q.routeId, byPlayer: true }),
    ]);
  });
});

describe('M18.3 문파 영향력', () => {
  function leading(): GameState {
    const s = structuredClone(game(1));
    s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
    s.player.fame = 60;
    s.player.silver = 260;
    return run(s, '창파 이끌기').state;
  }
  const deliveryAt = (s: GameState, siteId: string, routeId?: string): Quest => ({
    id: 'qx',
    kind: 'delivery',
    siteId,
    title: '서신',
    targetNpcId: null,
    destSiteId: siteId,
    deadlineDay: null,
    rewardSilver: 1,
    rewardFame: 0,
    rewardFactionId: null,
    rewardRep: 0,
    rewardInfamy: 0,
    enemyFactionId: null,
    eventId: null,
    ...(routeId ? { routeId } : {}),
  });

  it('이끄는 동안 의뢰를 마치면 그 마을 영향력이 오른다 (지키기는 더, 최대 100)', () => {
    const s = leading();
    const other = townsOf(s).find((t) => t.id !== s.ownSect!.siteId)!;
    const ctx = ctxOf(s);
    completeQuest(ctx, deliveryAt(s, other.id));
    const amt = () => ctx.s.ownSect!.influence.find((x) => x.siteId === other.id)?.amount;
    expect(amt()).toBe(content.balance.trade.questInfluence);
    expect(ctx.out.join('\n')).toContain('영향력');
    completeQuest(ctx, deliveryAt(s, other.id, 'a~b'));
    expect(amt()).toBe(content.balance.trade.questInfluence + content.balance.trade.guardInfluence);
    ctx.s.ownSect!.influence.find((x) => x.siteId === other.id)!.amount = 99;
    completeQuest(ctx, deliveryAt(s, other.id));
    expect(amt()).toBe(100);
  });

  it('문파가 없으면 영향력도 문구도 없다', () => {
    const s = structuredClone(game(1));
    const ctx = ctxOf(s);
    completeQuest(ctx, deliveryAt(s, townsOf(s)[0]!.id));
    expect(ctx.out.join('\n')).not.toContain('영향력');
  });

  it('경영 화면에 영향권 줄', () => {
    const s = leading();
    const hq = s.world.sites.find((x) => x.id === s.ownSect!.siteId)!;
    expect(text(run(s, '경영'))).toContain(`영향권: ${hq.name} 20`);
  });
});

describe('상단 습격 전투', () => {
  function raiding() {
    const ctx = ctxOf(structuredClone(game(1)));
    refreshBoards(ctx);
    const q = ctx.s.questBoard.find((x) => x.routeId && x.rewardInfamy > 0)!;
    ctx.s.player.quests.push(q);
    return { ctx, q };
  }

  it('털기 청부를 지고 목적지에 닿으면 표사와 1:1로 싸우고, 의뢰는 아직 남는다', () => {
    const { ctx, q } = raiding();
    expect(checkArrival(ctx, q.destSiteId!)).toBe(true);
    expect(ctx.s.status).toBe('combat');
    expect(ctx.s.combat!.enemies).toHaveLength(1);
    expect(ctx.s.combat!.enemies[0]!.snapshot.name).toBe('사해표국 표사');
    expect(ctx.s.combat!.raidQuestId).toBe(q.id);
    expect(ctx.s.player.quests.map((x) => x.id)).toContain(q.id);
    expect(ctx.out.join('\n')).toContain('상단을 덮쳤다');
  });

  it('표사를 쓰러뜨리면 청부를 마치고 길이 끊긴다', () => {
    const { ctx, q } = raiding();
    checkArrival(ctx, q.destSiteId!);
    victory(ctx, ctx.s.combat!.enemies[0]!.snapshot);
    expect(ctx.s.player.quests.map((x) => x.id)).not.toContain(q.id);
    expect(isCut(ctx.s, q.routeId!)).toBe(true);
  });

  it('싸움에서 빠져나와도 청부가 남아, 다시 닿으면 또 싸운다', () => {
    const { ctx, q } = raiding();
    checkArrival(ctx, q.destSiteId!);
    ctx.s.status = 'exploring';
    ctx.s.combat = null;
    expect(isCut(ctx.s, q.routeId!)).toBe(false);
    expect(checkArrival(ctx, q.destSiteId!)).toBe(true);
    expect(ctx.s.combat!.raidQuestId).toBe(q.id);
  });

  it('보통 배달은 지금처럼 닿자마자 마친다', () => {
    const ctx = ctxOf(structuredClone(game(1)));
    refreshBoards(ctx);
    const q = ctx.s.questBoard.find((x) => x.kind === 'delivery' && !x.routeId)!;
    ctx.s.player.quests.push(q);
    expect(checkArrival(ctx, q.destSiteId!)).toBe(false);
    expect(ctx.s.player.quests).toHaveLength(0);
    expect(ctx.s.status).toBe('exploring');
  });
});
