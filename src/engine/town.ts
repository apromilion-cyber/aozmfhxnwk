import { getItem } from '../content/lookup.js';
import { siteAt, type Site } from '../world/generate.js';
import { maxHp, maxInternal } from './character.js';
import { bondJournalLines } from './bonds.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { equip, isGear, itemTag, noteGear, sell, sellPrice, shopStock } from './equipment.js';
import { cargoLines } from './goods.js';
import { healInjury } from './injury.js';
import { deliveryDays } from './quests.js';
import { freshRumors } from './rumor.js';
import { priceLine, townPrice } from './trade.js';

function currentTown(ctx: Ctx) {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (site?.kind !== 'town') {
    ctx.say('마을에서만 할 수 있다.');
    return null;
  }
  return site;
}

function pay(ctx: Ctx, cost: number): boolean {
  if (ctx.s.player.silver < cost) {
    ctx.say(`은자가 모자란다. (필요 ${cost}냥, 소지 ${ctx.s.player.silver}냥)`);
    return false;
  }
  ctx.s.player.silver -= cost;
  return true;
}

/** 객잔: 은자를 내고 하룻밤 푹 쉰다. 기습 없음. */
export function inn(ctx: Ctx): void {
  if (!currentTown(ctx) || !pay(ctx, ctx.c.balance.innPrice)) return;
  const p = ctx.s.player;
  ctx.s.tick += ctx.c.balance.restTicks * 3;
  p.hp = maxHp(p, ctx.c);
  p.internalEnergy = maxInternal(p, ctx.c);
  ctx.say(`객잔에 방을 잡고 푹 쉬었다. 기혈과 내력이 가득 찼다. (-${ctx.c.balance.innPrice}냥)`);
  const healed = healInjury(ctx, ctx.c.balance.innInjuryHeal);
  if (healed > 0) ctx.say(`(내상 -${healed}, 남은 내상 ${p.injury})`);
  p.internalEnergy = maxInternal(p, ctx.c);
}

/** 소문 듣기: 아직 듣지 못한 최근 소문을 알려준다 */
export function hearRumors(ctx: Ctx): void {
  if (!currentTown(ctx) || !pay(ctx, ctx.c.balance.rumorPrice)) return;
  const p = ctx.s.player;
  const fresh = freshRumors(ctx, 4);
  p.rumorCursor = ctx.s.rumorSeq;
  ctx.say('점소이에게 은자 한 닢을 쥐여 주고 귀를 기울인다.');
  if (fresh.length === 0) ctx.say(`  ${ctx.worldText('noRumor')}`);
  for (const r of fresh) ctx.say(`  · (${r.day + 1}일)${r.weight >= 3 ? ' ⚑' : ''} ${r.text}`);
  ctx.say(`  ${ctx.worldText('hearsay')}`);
}

/** 사는 값: 상인 평판 할인 뒤 마을 물가 배율 (M18.3). 판매가는 그대로 */
export function itemPrice(ctx: Ctx, base: number, town?: Site): number {
  const merchant = ctx.s.factions.find(
    (f) => ctx.c.factions.find((d) => d.id === f.id)?.kind === 'merchant',
  );
  const rep = merchant?.playerRep ?? 0;
  const mult = town ? townPrice(ctx, town).mult : 0;
  return Math.max(1, Math.round(base * (1 - rep / 250) * (1 + mult / 100)));
}

export function shop(ctx: Ctx): void {
  const town = currentTown(ctx);
  if (!town) return;
  ctx.say(
    '상점에 진열된 물건 (구매 [번호] · 판매 [소지품 번호])',
    priceLine(ctx, town),
    ...shopStock(ctx, town).map(
      (it, i) =>
        `  ${i + 1}. ${it.name} — ${itemPrice(ctx, it.price, town)}냥${itemTag(it)} · ${it.description}`,
    ),
  );
}

export function buy(ctx: Ctx, index: number): void {
  const town = currentTown(ctx);
  if (!town) return;
  const item = shopStock(ctx, town)[index];
  if (!item) return ctx.say('그런 물건은 없다. (상점: shop)');
  if (!pay(ctx, itemPrice(ctx, item.price, town))) return;
  const inv = ctx.s.player.inventory;
  const slot = inv.find((x) => x.id === item.id);
  if (slot) slot.qty += 1;
  else inv.push({ id: item.id, qty: 1 });
  if (isGear(item)) noteGear(ctx, 'shop');
  ctx.say(`${item.name}을(를) 샀다.${isGear(item) ? ' (착용 [번호]로 갖춘다)' : ''}`);
}

export function sellItem(ctx: Ctx, index: number): void {
  if (!currentTown(ctx)) return;
  sell(ctx, index);
}

export function inventoryLines(ctx: Ctx): string[] {
  const inv = ctx.s.player.inventory;
  const cargo = cargoLines(ctx.s, ctx.c);
  if (inv.length === 0) return ['소지품이 없다.', ...cargo];
  return [
    '소지품 (사용 [번호] · 착용 [번호] · 판매 [번호](마을))',
    ...inv.map((x, i) => {
      const it = getItem(ctx.c, x.id);
      return `  ${i + 1}. ${it.name} ×${x.qty}${itemTag(it)} · 되팔면 ${sellPrice(ctx.c, it)}냥`;
    }),
    ...cargo,
  ];
}

/** 아이템 사용. 성공하면 true (전투 중이면 호출자가 상대 턴을 진행한다). 장비는 착용한다. */
export function useItem(ctx: Ctx, index: number): boolean {
  const inv = ctx.s.player.inventory;
  const slot = inv[index];
  if (!slot) {
    ctx.say(...inventoryLines(ctx));
    return false;
  }
  const item = getItem(ctx.c, slot.id);
  if (isGear(item)) {
    equip(ctx, index);
    return false; // 장비 교체는 전투 턴을 쓰지 않는다 (전투 중에는 거절된다)
  }
  ctx.say(`${item.name}을(를) 사용했다.`);
  applyEffects(ctx, item.effects, 'item');
  slot.qty -= 1;
  if (slot.qty <= 0) inv.splice(index, 1);
  return true;
}

export function board(ctx: Ctx): void {
  const town = currentTown(ctx);
  if (!town) return;
  const list = ctx.s.questBoard.filter((q) => q.siteId === town.id);
  if (list.length === 0) return ctx.say('게시판이 비어 있다. 며칠 뒤 다시 와 보자.');
  ctx.say(
    `${town.name} 의뢰 게시판 (수락 [번호])`,
    ...list.map(
      (q, i) => `  ${i + 1}. ${q.title} — 은자 ${q.rewardSilver}냥 · 명성 ${q.rewardFame}`,
    ),
  );
}

export function accept(ctx: Ctx, index: number): void {
  const town = currentTown(ctx);
  if (!town) return;
  const p = ctx.s.player;
  const list = ctx.s.questBoard.filter((q) => q.siteId === town.id);
  const q = list[index];
  if (!q) return ctx.say('그런 의뢰는 없다. (의뢰: board)');
  if (p.quests.length >= ctx.c.balance.maxActiveQuests) {
    return ctx.say(`한 번에 맡을 수 있는 의뢰는 ${ctx.c.balance.maxActiveQuests}개까지다.`);
  }
  ctx.s.questBoard = ctx.s.questBoard.filter((x) => x.id !== q.id);
  const taken = { ...q };
  if (q.kind === 'delivery') taken.deadlineDay = ctx.s.day + deliveryDays(ctx, q);
  p.quests.push(taken);
  ctx.say(
    `의뢰를 맡았다: ${q.title}${taken.deadlineDay !== null ? ` (기한 ${taken.deadlineDay + 1}일째까지)` : ''}`,
  );
}

export function journal(ctx: Ctx): void {
  const p = ctx.s.player;
  const bonds = bondJournalLines(ctx);
  if (p.quests.length === 0) return ctx.say('맡은 의뢰가 없다.', ...bonds);
  ctx.say(
    '맡은 의뢰',
    ...p.quests.map((q) => {
      const deadline = q.deadlineDay !== null ? ` · 기한 ${q.deadlineDay + 1}일째` : '';
      const where =
        q.kind === 'bounty'
          ? (() => {
              const n = ctx.s.npcs.find((x) => x.id === q.targetNpcId);
              return n ? ` · 최근 목격: (${n.x}, ${n.y})` : '';
            })()
          : (() => {
              const d = ctx.s.world.sites.find((x) => x.id === q.destSiteId);
              return d ? ` · 목적지 (${d.x}, ${d.y})` : '';
            })();
      return `  · ${q.title}${deadline}${where}`;
    }),
    ...bonds,
  );
}
