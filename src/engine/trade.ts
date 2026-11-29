/** 영향권과 교역 (M18.3): 상단 길·끊김·마을 물가. 난수는 시드 해시라 world 스트림을 흔들지 않는다. */
import { Rng } from '../core/rng.js';
import { steps, zoneAt, type Site, type WorldMap } from '../world/generate.js';
import type { Ctx } from './context.js';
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

/** 마을 물가 배율(퍼센트 합)과 그 이유. 장의 출렁임 · 끊긴 길 · 내 문파 영향력 */
export function townPrice(ctx: Ctx, town: Site): { mult: number; reasons: string[] } {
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
  const o = s.ownSect;
  const amount = o?.influence.find((x) => x.siteId === town.id)?.amount ?? 0;
  const off = Math.min(b.influencePriceMax, Math.floor(amount * b.influencePrice));
  if (o && off) {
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
