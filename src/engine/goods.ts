/**
 * 교역품(2026-12): 나는 권역의 마을에서 사서 다른 권역에 비싸게 판다. 짐은 `player.cargo`(선택 필드).
 * 짐 값이 클수록 길 위의 습격이 잦아지고(`cargoRisk`), 싸움에서 도망치면 짐 절반을 잃는다(`dropCargo`).
 */
import type { TradeAction } from './commands.js';
import type { Content, Good } from '../content/schema.js';
import { siteAt, zoneAt, type Site } from '../world/generate.js';
import type { Ctx } from './context.js';
import type { GameState } from './state.js';
import { priceLine, townPrice } from './trade.js';

const zoneOf = (s: GameState, t: Site) => zoneAt(s.world, t.x, t.y);
const cargoOf = (s: GameState) => s.player.cargo ?? [];
const cargoCount = (s: GameState) => cargoOf(s).reduce((n, x) => n + x.qty, 0);

/** 이 마을에서 살 수 있는 교역품 (나는 권역이 이 마을 권역) */
export const goodsHere = (ctx: Ctx, town: Site): Good[] =>
  ctx.c.goods.filter((g) => g.origin === zoneOf(ctx.s, town));

/** 사는 값: 기본값 × 마을 물가 (상인 평판 할인은 쓰지 않는다) */
export const goodBuyPrice = (ctx: Ctx, g: Good, town: Site): number =>
  Math.max(1, Math.round(g.price * (1 + townPrice(ctx, town).mult / 100)));

/** 이 마을에 몰아 판 양 중 아직 회복되지 않은 짐 수 */
function glutQty(s: GameState, c: Content, g: Good, town: Site): number {
  const e = s.goodsSold?.find((x) => x.siteId === town.id && x.goodId === g.id);
  return e ? Math.max(0, e.qty - (s.day - e.day) * c.balance.goods.glutRecover) : 0;
}

/** 몰아 판 탓의 판매가 하락 % (최대 `glutMax`) */
export function glutPct(s: GameState, c: Content, g: Good, town: Site, extra = 0): number {
  const b = c.balance.goods;
  return Math.min(b.glutMax, (glutQty(s, c, g, town) + extra) * b.glutPerUnit);
}

/** 파는 값: 기본값 × 같은·다른 권역 배율 × 마을 물가(영향력 할인 뺌) × 몰아 판 하락. `extra` = 이번에 앞서 판 짐 */
export function goodSellPrice(ctx: Ctx, g: Good, town: Site, extra = 0): number {
  const b = ctx.c.balance.goods;
  const zone = g.origin === zoneOf(ctx.s, town) ? b.sameZoneSell : b.farSell;
  const glut = 1 - glutPct(ctx.s, ctx.c, g, town, extra) / 100;
  return Math.max(
    1,
    Math.round(g.price * zone * (1 + townPrice(ctx, town, true).mult / 100) * glut),
  );
}

/** 판 양을 기록한다 (남은 양 + 판 양, 그날) */
function noteSold(s: GameState, c: Content, g: Good, town: Site, qty: number): void {
  const left = glutQty(s, c, g, town);
  const rest = (s.goodsSold ?? []).filter((x) => !(x.siteId === town.id && x.goodId === g.id));
  s.goodsSold = [...rest, { siteId: town.id, goodId: g.id, qty: left + qty, day: s.day }];
}

/** 짐 값에 따른 습격 배율: 짐이 없으면 1, 최대 `riskMax` */
export function cargoRisk(s: GameState, c: Content): number {
  const b = c.balance.goods;
  const value = cargoOf(s).reduce(
    (sum, x) => sum + (c.goods.find((g) => g.id === x.id)?.price ?? 0) * x.qty,
    0,
  );
  return Math.min(b.riskMax, 1 + value * b.riskPerSilver);
}

/** 싸움에서 도망치면 짐마다 절반(올림)을 잃는다. 난수 없음 */
export function dropCargo(ctx: Ctx): void {
  const p = ctx.s.player;
  if (!p.cargo?.length) return;
  const lost = p.cargo.reduce((n, x) => n + Math.ceil(x.qty / 2), 0);
  p.cargo = p.cargo.map((x) => ({ id: x.id, qty: Math.floor(x.qty / 2) })).filter((x) => x.qty > 0);
  ctx.say(`허겁지겁 달아나느라 교역품 ${lost}짐을 길에 흘리고 왔다.`);
}

const goodName = (c: Content, id: string) => c.goods.find((g) => g.id === id)?.name ?? id;

/** 소지품 화면의 짐 줄 */
export function cargoLines(s: GameState, c: Content): string[] {
  const cargo = cargoOf(s);
  if (!cargo.length) return [];
  return [
    `교역품 짐 ${cargoCount(s)}/${c.balance.goods.maxCargo} (교역 판매 [번호] — 마을)`,
    ...cargo.map((x) => `  · ${goodName(c, x.id)} ×${x.qty}`),
  ];
}

function tradeScreen(ctx: Ctx, town: Site): void {
  const here = goodsHere(ctx, town);
  const cargo = cargoOf(ctx.s);
  const risk = cargoRisk(ctx.s, ctx.c);
  ctx.say(
    `${town.name} 교역 (교역 구매 [번호] [수량] · 교역 판매 [짐 번호] [수량])`,
    priceLine(ctx, town),
    here.length ? '이 고장에서 나는 물건:' : '이 고장에서 나는 교역품은 없다.',
    ...here.map(
      (g, i) => `  ${i + 1}. ${g.name} — ${goodBuyPrice(ctx, g, town)}냥 · ${g.description}`,
    ),
    `짐 ${cargoCount(ctx.s)}/${ctx.c.balance.goods.maxCargo}${risk > 1 ? ` · 길 위의 습격 ×${risk.toFixed(1)}` : ''}`,
    ...cargo.map((x, i) => {
      const g = ctx.c.goods.find((d) => d.id === x.id);
      const glut = g ? glutPct(ctx.s, ctx.c, g, town) : 0;
      return `  ${i + 1}. ${goodName(ctx.c, x.id)} ×${x.qty} — 여기서 팔면 ${g ? goodSellPrice(ctx, g, town) : 0}냥${glut > 0 ? ` (몰아 판 탓 −${glut}%)` : ''}`;
    }),
  );
}

/** `교역` · `교역 구매 N [수량]` · `교역 판매 N [수량]` (마을에서만) */
export function trade(ctx: Ctx, action: TradeAction, index = -1, qty = 1): void {
  const s = ctx.s;
  const town = siteAt(s.world, s.player.x, s.player.y);
  if (town?.kind !== 'town') return ctx.say('교역은 마을에서만 할 수 있다.');
  if (action === 'view') return tradeScreen(ctx, town);
  const p = s.player;
  if (action === 'buy') {
    const g = goodsHere(ctx, town)[index];
    if (!g) return ctx.say('그런 교역품은 여기서 나지 않는다. (교역)');
    const max = ctx.c.balance.goods.maxCargo;
    if (cargoCount(s) + qty > max) return ctx.say(`짐이 넘친다. (짐 ${cargoCount(s)}/${max})`);
    const cost = goodBuyPrice(ctx, g, town) * qty;
    if (p.silver < cost) return ctx.say(`은자가 모자란다. (필요 ${cost}냥, 소지 ${p.silver}냥)`);
    p.silver -= cost;
    const slot = cargoOf(s).find((x) => x.id === g.id);
    if (slot) slot.qty += qty;
    else p.cargo = [...cargoOf(s), { id: g.id, qty }];
    return ctx.say(`${g.name} ${qty}짐을 ${cost}냥에 사서 짐에 실었다.`);
  }
  const slot = cargoOf(s)[index];
  const g = slot && ctx.c.goods.find((d) => d.id === slot.id);
  if (!slot || !g) return ctx.say('그런 짐은 없다. (교역)');
  if (slot.qty < qty) return ctx.say(`${g.name}은(는) ${slot.qty}짐뿐이다.`);
  let gain = 0;
  for (let k = 0; k < qty; k++) gain += goodSellPrice(ctx, g, town, k);
  noteSold(s, ctx.c, g, town, qty);
  p.silver += gain;
  slot.qty -= qty;
  p.cargo = cargoOf(s).filter((x) => x.qty > 0);
  ctx.say(`${g.name} ${qty}짐을 팔아 은자 ${gain}냥을 받았다.`);
}
