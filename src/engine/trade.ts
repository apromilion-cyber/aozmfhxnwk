/** 영향권과 교역 (M18.3): 상단 길·끊김·마을 물가. 난수는 시드 해시라 world 스트림을 흔들지 않는다. */
import { Rng } from '../core/rng.js';
import { steps, zoneAt, type Site, type WorldMap } from '../world/generate.js';
import type { Ctx } from './context.js';
import { addRumor } from './rumor.js';
import { territoryAt } from './territory.js';
import type { GameState } from './state.js';

/** 상단 길: 두 마을 id (a < b), id는 `a~b` */
export interface Route {
  id: string;
  a: string;
  b: string;
}

/** 마을마다 같은 권역에서 가장 가까운 다른 마을(같으면 id 순)과 잇는다. 지도에서 정해지므로 상태가 없다. */
export function tradeRoutes(world: WorldMap): Route[] {
  const towns = world.sites.filter((x) => x.kind === 'town');
  const routes = new Map<string, Route>();
  for (const t of towns) {
    const z = zoneAt(world, t.x, t.y);
    const near = towns
      .filter((o) => o.id !== t.id && zoneAt(world, o.x, o.y) === z)
      .sort((p, q) => steps(t, p) - steps(t, q) || p.id.localeCompare(q.id))[0];
    if (!near) continue;
    const [a, b] = [t.id, near.id].sort();
    routes.set(`${a}~${b}`, { id: `${a}~${b}`, a: a!, b: b! });
  }
  return [...routes.values()].sort((p, q) => p.id.localeCompare(q.id));
}

const siteName = (s: GameState, id: string) => s.world.sites.find((x) => x.id === id)?.name ?? '?';
export const routeName = (s: GameState, r: Route) =>
  `${siteName(s, r.a)}–${siteName(s, r.b)} 상단 길`;

export const isCut = (s: GameState, routeId: string) =>
  (s.tradeCuts ?? []).some((c) => c.routeId === routeId);

/** 마을 물가 배율(퍼센트 합)과 그 이유. 장의 출렁임 · 끊긴 길 · 내 문파 영향력(`sell`이면 뺌: 파는 값을 깎지 않는다) */
export function townPrice(ctx: Ctx, town: Site, sell = false): { mult: number; reasons: string[] } {
  const s = ctx.s;
  const b = ctx.c.balance.trade;
  const reasons: string[] = [];
  let mult = 0;
  const week = Math.floor(s.day / 7);
  const n = Math.floor(b.marketSwing / 5);
  const swing = new Rng(Rng.hashSeed(`${s.seed}:market:${town.id}:${week}`)).int(-n, n) * 5;
  if (swing) {
    mult += swing;
    reasons.push(`${swing < 0 ? '장이 넉넉하다' : '물건이 귀하다'} ${pct(swing)}`);
  }
  const cut = tradeRoutes(s.world).find(
    (r) => (r.a === town.id || r.b === town.id) && isCut(s, r.id),
  );
  if (cut) {
    mult += b.cutPrice;
    reasons.push(`${routeName(s, cut)}이 끊겼다 ${pct(b.cutPrice)}`);
  }
  // 마을 칸을 다스리는 세력이 전쟁 중이면 물건이 귀하다 (activeWars는 quests→trade 순환이라 직접 거른다)
  const owner = territoryAt(s, town.x, town.y);
  if (owner && s.events.some((e) => e.kind === 'war' && !e.done && e.factions.includes(owner))) {
    mult += b.warPrice;
    const name = ctx.c.factions.find((f) => f.id === owner)?.name ?? owner;
    reasons.push(`「${name}」의 전쟁 ${pct(b.warPrice)}`);
  }
  const o = s.ownSect;
  const amount = o?.influence.find((x) => x.siteId === town.id)?.amount ?? 0;
  const off = Math.min(b.influencePriceMax, Math.floor(amount * b.influencePrice));
  if (o && off && !sell) {
    mult -= off;
    reasons.push(`「${o.name}」의 영향력 ${pct(-off)}`);
  }
  return { mult, reasons };
}

const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;

/** 상점 화면의 물가 줄 */
export function priceLine(ctx: Ctx, town: Site): string {
  const { mult, reasons } = townPrice(ctx, town);
  return reasons.length ? `물가 ${pct(mult)} — ${reasons.join(' · ')}` : '물가 보통';
}

const banditFaction = (ctx: Ctx) =>
  ctx.s.factions.find((f) => ctx.c.factions.find((d) => d.id === f.id)?.kind === 'bandits');

/** 길을 `cutDays`일 끊는다 */
export function cutRoute(ctx: Ctx, route: Route, byPlayer: boolean): void {
  ctx.s.tradeCuts = [
    ...(ctx.s.tradeCuts ?? []),
    { routeId: route.id, untilDay: ctx.s.day + ctx.c.balance.trade.cutDays, byPlayer },
  ];
}

/** 길을 다시 연다 */
export function openRoute(ctx: Ctx, routeId: string): void {
  ctx.s.tradeCuts = (ctx.s.tradeCuts ?? []).filter((c) => c.routeId !== routeId);
}

/** 자정 1: 기한이 지난 끊김을 지운다 */
export function expireCuts(ctx: Ctx): void {
  const s = ctx.s;
  for (const c of (s.tradeCuts ?? []).filter((x) => x.untilDay <= s.day)) {
    const route = tradeRoutes(s.world).find((r) => r.id === c.routeId);
    openRoute(ctx, c.routeId);
    if (route) addRumor(ctx, `${routeName(s, route)}에 다시 상단이 오간다.`, 1);
  }
}

/**
 * 자정 2: 시드·날짜 해시로 `cutChance`에 걸리면 산적이 끊기지 않은 길 하나를 끊는다.
 * 끊은 길을 돌려준다(길 지키기 의뢰는 호출자가 건다). 산적 세력이 없으면 끊지 않는다.
 */
export function rollCut(ctx: Ctx): Route | null {
  const s = ctx.s;
  if (!banditFaction(ctx)) return null;
  const rng = new Rng(Rng.hashSeed(`${s.seed}:trade:${s.day}`));
  if (!rng.chance(ctx.c.balance.trade.cutChance)) return null;
  const open = tradeRoutes(s.world).filter((r) => !isCut(s, r.id));
  if (!open.length) return null;
  const route = rng.pick(open);
  cutRoute(ctx, route, false);
  addRumor(ctx, `산적 떼가 ${routeName(s, route)}을 끊었다. 두 마을의 물건값이 뛴다.`, 2);
  return route;
}

/** 상단 털기 청부를 걸 길과 산적 세력 (시드·날짜 해시, 없으면 null) */
export function raidTarget(ctx: Ctx): { route: Route; factionId: string } | null {
  const s = ctx.s;
  const bandit = banditFaction(ctx);
  const taken = new Set(s.player.quests.map((q) => q.routeId));
  const open = tradeRoutes(s.world).filter((r) => !isCut(s, r.id) && !taken.has(r.id));
  if (!bandit || !open.length) return null;
  const rng = new Rng(Rng.hashSeed(`${s.seed}:raid:${s.day}`));
  return { route: rng.pick(open), factionId: bandit.id };
}
