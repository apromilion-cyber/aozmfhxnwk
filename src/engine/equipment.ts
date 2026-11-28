import { Rng } from '../core/rng.js';
import type { Content, GearSlot, Item } from '../content/schema.js';
import { GEAR_SLOTS } from '../content/schema.js';
import { getItem, getRegion } from '../content/lookup.js';
import { tileAt, type Site } from '../world/generate.js';
import { clampVitals } from './character.js';
import type { Ctx } from './context.js';
import type { Foe, Player } from './state.js';

export const SLOT_NAME: Record<GearSlot, string> = {
  weapon: '무기',
  armor: '호신구',
  trinket: '장신구',
};

const SLOT_ALIASES: Record<string, GearSlot> = {
  무기: 'weapon',
  weapon: 'weapon',
  호신구: 'armor',
  방어구: 'armor',
  armor: 'armor',
  장신구: 'trinket',
  trinket: 'trinket',
};

/** "무기"/"1" 같은 인자 → 슬롯 */
export function parseSlot(arg: string): GearSlot | null {
  const n = Number(arg);
  if (Number.isInteger(n) && n >= 1 && n <= GEAR_SLOTS.length) return GEAR_SLOTS[n - 1] ?? null;
  return SLOT_ALIASES[arg] ?? null;
}

export const isGear = (it: Item): it is Item & { kind: GearSlot } => it.kind !== 'consumable';

/** 장비 효과를 한 줄로 */
export function gearSummary(it: Item): string {
  const g = it.gear;
  if (!g) return '';
  const parts = [
    g.damage ? `${g.style ? `${g.style} ` : ''}위력 +${g.damage}` : '',
    g.armor ? `방어 +${g.armor}` : '',
    g.evasion ? `회피 +${Math.round(g.evasion * 100)}%` : '',
    g.internal ? `내력 +${g.internal}` : '',
    ...Object.entries(g.stats ?? {}).map(([k, v]) => (v ? `${STAT_NAME[k] ?? k} +${v}` : '')),
  ].filter(Boolean);
  return parts.join(' · ');
}

const STAT_NAME: Record<string, string> = { str: '근력', agi: '민첩', con: '체질', wis: '오성' };

/** 소지품 목록에 붙일 꼬리표: "[무기] 검법 위력 +4" */
export function itemTag(it: Item): string {
  return isGear(it) ? ` [${SLOT_NAME[it.kind]}·${it.tier}품] ${gearSummary(it)}` : '';
}

export function equipmentLines(p: Player, c: Content): string[] {
  return [
    '착용 중인 장비 (해제 [무기/호신구/장신구])',
    ...GEAR_SLOTS.map((slot, i) => {
      const id = p.equipment[slot];
      const it = id ? getItem(c, id) : null;
      return `  ${i + 1}. ${SLOT_NAME[slot]}: ${it ? `${it.name} — ${gearSummary(it)}` : '없음'}`;
    }),
  ];
}

function addToInventory(p: Player, id: string): void {
  const slot = p.inventory.find((x) => x.id === id);
  if (slot) slot.qty += 1;
  else p.inventory.push({ id, qty: 1 });
}

function removeFromInventory(p: Player, index: number): void {
  const slot = p.inventory[index];
  if (!slot) return;
  slot.qty -= 1;
  if (slot.qty <= 0) p.inventory.splice(index, 1);
}

/** 소지품 번호의 장비를 착용한다. 같은 자리의 장비는 소지품으로 돌아간다. */
export function equip(ctx: Ctx, index: number): boolean {
  const p = ctx.s.player;
  const slot = p.inventory[index];
  if (!slot) {
    ctx.say('그런 물건은 없다. (소지품: i)');
    return false;
  }
  const it = getItem(ctx.c, slot.id);
  if (!isGear(it)) {
    ctx.say(`${it.name}은(는) 몸에 걸칠 수 있는 물건이 아니다.`);
    return false;
  }
  if (ctx.s.status === 'combat') {
    ctx.say('싸우는 중에는 장비를 바꿀 수 없다.');
    return false;
  }
  removeFromInventory(p, index);
  const prev = p.equipment[it.kind];
  if (prev) addToInventory(p, prev);
  p.equipment[it.kind] = it.id;
  clampVitals(p, ctx.c);
  ctx.say(
    `${it.name}을(를) ${SLOT_NAME[it.kind]}로 갖추었다. (${gearSummary(it)})` +
      (prev ? ` ${getItem(ctx.c, prev).name}은(는) 짐에 넣었다.` : ''),
  );
  return true;
}

export function unequip(ctx: Ctx, slot: GearSlot | null): void {
  const p = ctx.s.player;
  if (!slot) return ctx.say(...equipmentLines(p, ctx.c));
  if (ctx.s.status === 'combat') return ctx.say('싸우는 중에는 장비를 바꿀 수 없다.');
  const id = p.equipment[slot];
  if (!id) return ctx.say(`${SLOT_NAME[slot]} 자리는 비어 있다.`);
  p.equipment[slot] = null;
  addToInventory(p, id);
  clampVitals(p, ctx.c);
  ctx.say(`${getItem(ctx.c, id).name}을(를) 풀어 짐에 넣었다.`);
}

/** 마을 상점의 진열. 소모품은 늘 있고, 장비는 마을·주(週)마다 몇 가지가 바뀐다. */
export function shopStock(ctx: Ctx, town: Site): Item[] {
  const b = ctx.c.balance;
  const tile = tileAt(ctx.s.world, town.x, town.y);
  const danger = tile ? getRegion(ctx.c, tile.regionId).danger : 0;
  const maxTier = Math.min(b.shopMaxTier, 2 + Math.floor(danger / 3));
  const consumables = ctx.c.items.filter((it) => it.shop && !isGear(it));
  const gear = ctx.c.items.filter((it) => it.shop && isGear(it) && it.tier <= maxTier);
  const week = Math.floor(ctx.s.day / 7);
  const rng = new Rng(Rng.hashSeed(`${ctx.s.seed}:${town.id}:${week}`));
  const picked: Item[] = [];
  const pool = [...gear];
  while (picked.length < b.shopGearCount && pool.length) {
    picked.push(...pool.splice(rng.int(0, pool.length - 1), 1));
  }
  picked.sort((a, b2) => ctx.c.items.indexOf(a) - ctx.c.items.indexOf(b2));
  return [...consumables, ...picked];
}

/** 팔면 받는 값 */
export const sellPrice = (c: Content, it: Item): number =>
  Math.max(1, Math.floor(it.price * c.balance.sellRatio));

export function sell(ctx: Ctx, index: number): void {
  const p = ctx.s.player;
  const slot = p.inventory[index];
  if (!slot) return ctx.say('그런 물건은 없다. (소지품: i)');
  const it = getItem(ctx.c, slot.id);
  const price = sellPrice(ctx.c, it);
  removeFromInventory(p, index);
  p.silver += price;
  ctx.say(`${it.name}을(를) 팔아 은자 ${price}냥을 받았다.`);
}

/** 적의 강함 → 장비 등급. 수위 보상(exp)이 클수록 높다. */
export function foeTier(foe: Foe): number {
  const level = Math.sqrt(Math.max(0, foe.exp - 4) / 1.5);
  return Math.max(1, Math.min(5, Math.ceil(level / 2)));
}

/** 전리품: 쓰러뜨린 상대가 가끔 장비를 남긴다 */
export function dropGear(ctx: Ctx, foe: Foe): void {
  const b = ctx.c.balance;
  const r = ctx.rng('combat');
  const chance = foe.npcId ? b.gearDropChanceNpc : b.gearDropChance;
  if (!r.chance(chance)) return;
  const tier = foeTier(foe);
  const pool = ctx.c.items.filter((it) => isGear(it) && it.tier <= tier && it.tier >= tier - 1);
  if (pool.length === 0) return;
  const it = r.pick(pool);
  addToInventory(ctx.s.player, it.id);
  noteGear(ctx, 'drop');
  ctx.narrate('gearDrop', { target: foe.name, item: it.name });
}

/** npc: 강호의 인물이 차던 장비 · foe: 이름 있는 적(데이터)이 차던 장비 · drop: 등급표 무작위 */
export type GearSource = 'shop' | 'drop' | 'npc' | 'foe' | 'fortune';

/** 장비를 얻은 경로를 기록한다 (시뮬 리포트: 인물의 장비가 차지하는 몫) */
export function noteGear(ctx: Ctx, source: GearSource): void {
  const g = ctx.s.record.gearGained;
  g[source] = (g[source] ?? 0) + 1;
}

/**
 * 쓰러뜨린 상대의 장비. 실제로 차고 있던 장비가 있으면 그것을 거두고(자리마다 npcGearDrop 확률로 온전히),
 * 없으면 예전처럼 등급표에서 가끔 하나를 남긴다.
 */
export function dropFoeGear(ctx: Ctx, foe: Foe): void {
  if (foe.gear.length === 0) return dropGear(ctx, foe);
  const r = ctx.rng('combat');
  let kept = 0;
  for (const id of foe.gear) {
    if (!r.chance(ctx.c.balance.npcGearDrop)) continue;
    kept += 1;
    addToInventory(ctx.s.player, id);
    noteGear(ctx, foe.npcId ? 'npc' : 'foe');
    ctx.narrate('gearTaken', { target: foe.name, item: getItem(ctx.c, id).name });
  }
  if (kept === 0) ctx.say(`${foe.name}이(가) 차고 있던 장비는 싸움 통에 못 쓰게 되었다.`);
}
