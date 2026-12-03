import { Rng } from '../core/rng.js';
import type { Archetype, Content, Stats } from '../content/schema.js';
import { GEAR_SLOTS } from '../content/schema.js';
import { getArt, getFaction, getItem, realmFor } from '../content/lookup.js';
import { gearStats } from './character.js';
import type { WorldMap } from '../world/generate.js';
import type { Foe, GameState, Npc } from './state.js';

/** 플레이어에게 원한을 품어 기습할 수 있는 호감의 상한. */
export const NPC_GRUDGE_THRESHOLD = -50;

/** 수위에 해당하는 인물의 경지 단계 (0 = 삼류 이하). 인물은 balance.npcRealmCap 위로 오르지 않는다 (M15) */
export function npcRealmAt(c: Content, exp: number): number {
  return Math.min(c.realms.indexOf(realmFor(c, exp)), c.balance.npcRealmCap);
}

/** NPC 경지 단계 (0 = 삼류 이하) */
export function npcRealmIndex(npc: Pick<Npc, 'exp'>, c: Content): number {
  return npcRealmAt(c, npc.exp);
}

export function npcLabel(npc: Npc, c: Content): string {
  if (!npc.factionId) return `낭인 ${npc.name}`;
  const f = getFaction(c, npc.factionId);
  return `${f.name} ${f.memberTitle} ${npc.name}`;
}

/** 전투력 지표. 시뮬레이션의 간이 결투 판정에 쓴다. */
export function npcPower(npc: Npc, c: Content): number {
  return 10 + npc.exp / 4 + npcRealmIndex(npc, c) * 15;
}

export function npcStats(npc: Npc, c: Content): Stats {
  const r = npcRealmIndex(npc, c);
  const base = 4 + r * 2;
  return {
    str: base + Math.round(npc.temper * 2),
    agi: base + (npc.honor > 0 ? 1 : 0),
    con: base + 1,
    wis: base,
  };
}

/** NPC 가 펼치는 초식: 주무공 + 경지에 맞는 소속 세력의 공격 무공 */
function npcArts(npc: Npc, realmIdx: number, c: Content): string[] {
  const arts = [npc.artId];
  if (!npc.factionId) return arts;
  for (const id of getFaction(c, npc.factionId).arts) {
    const a = getArt(c, id);
    if (a.power > 0 && a.tier <= realmIdx + 1 && !arts.includes(id)) arts.push(id);
  }
  return arts;
}

/** NPC 를 전투 상대 스냅샷으로 변환 */
export function npcFoe(npc: Npc, c: Content): Foe {
  const r = npcRealmIndex(npc, c);
  const art = getArt(c, npc.artId);
  const realm = c.realms[r]?.name ?? '';
  const base = npcStats(npc, c);
  const add = gearStats(npc.gear, c);
  const weapon = npcWeapon(npc, c);
  return {
    name: npc.name,
    description: `${npcLabel(npc, c)}. ${realm} 경지의 무인이다.${weapon ? ` 손에 ${weapon}을(를) 쥐고 있다.` : ''}`,
    stats: {
      str: base.str + add.str,
      agi: base.agi + add.agi,
      con: base.con + add.con,
      wis: base.wis + add.wis,
    },
    maxHp: 40 + r * 25,
    internalEnergy: 10 + r * 8,
    arts: npcArts(npc, r, c),
    artStage: Math.min(art.maxStage, 1 + r * 2),
    exp: 10 + r * 15,
    silver: [r * 3, 5 + r * 10],
    factionId: npc.factionId,
    npcId: npc.id,
    gear: [...npc.gear],
  };
}

/** 차고 있는 무기의 이름 (없으면 null) */
export function npcWeapon(npc: Npc, c: Content): string | null {
  const id = npc.gear.find((x) => getItem(c, x).kind === 'weapon');
  return id ? getItem(c, id).name : null;
}

/**
 * 인물의 장비: 경지가 높을수록 자리마다 찰 확률·등급이 오르고, 무기는 주무공 계열을 따른다.
 * 시드·NPC id 로 정하므로 월드 난수를 흔들지 않고, 구버전 세이브 변환에도 같은 장비가 나온다.
 */
export function rollNpcGear(seed: number, npc: Npc, c: Content): string[] {
  const b = c.balance;
  const r = npcRealmIndex(npc, c);
  const rng = new Rng(Rng.hashSeed(`${seed}:gear:${npc.id}`));
  const style = getArt(c, npc.artId).style;
  const out: string[] = [];
  for (const slot of GEAR_SLOTS) {
    if (!rng.chance(b.npcGearChance[slot][r] ?? 0)) continue;
    const top = Math.max(1, Math.min(b.npcGearMaxTier, r));
    const tier = top > 1 && rng.chance(0.3) ? top - 1 : top;
    let pool = c.items.filter((it) => it.kind === slot && it.shop !== false && it.tier === tier);
    if (slot === 'weapon') {
      const same = pool.filter((it) => it.gear?.style === style);
      if (same.length) pool = same;
    }
    if (pool.length) out.push(rng.pick(pool).id);
  }
  return out;
}

/** 결투에서 이긴 이가 진 이의 장비를 거둔다: 빈 자리는 채우고, 더 좋은 것은 바꿔 찬다 */
export function inheritGear(winner: Npc, loser: Npc, c: Content): void {
  for (const id of loser.gear) {
    const it = getItem(c, id);
    const i = winner.gear.findIndex((x) => getItem(c, x).kind === it.kind);
    if (i < 0) winner.gear.push(id);
    else if (getItem(c, winner.gear[i] ?? id).tier < it.tier) winner.gear[i] = id;
  }
  loser.gear = [];
}

/**
 * 인물 원형(2026-12): 협의가 범위에 드는 원형 중 시드·id 해시로 하나 (없으면 null). 상태에 두지 않는다 — 협의는 바뀌지 않는다.
 * shortcut: 원형 데이터를 고치면 진행 중인 생애의 인물 원형도 바뀐다, 문제가 되면 `npc.archetype` 선택 필드로
 */
export function npcArchetype(
  seed: number,
  npc: Pick<Npc, 'id' | 'honor'>,
  c: Content,
): Archetype | null {
  const fit = c.archetypes.filter((a) => npc.honor >= a.honor[0] && npc.honor <= a.honor[1]);
  if (!fit.length) return null;
  return new Rng(Rng.hashSeed(`${seed}:archetype:${npc.id}`)).pick(fit);
}

/** 동료 착수금·보수 배율 (원형이 없으면 1) */
export function archetypeWage(seed: number, npc: Pick<Npc, 'id' | 'honor'>, c: Content): number {
  return npcArchetype(seed, npc, c)?.wage ?? 1;
}

/** 플레이어와 같은 칸에 있는 살아 있는 NPC */
export function npcsHere(s: GameState): Npc[] {
  return s.npcs.filter((n) => n.alive && n.x === s.player.x && n.y === s.player.y);
}

export function npcName(rng: Rng, c: Content): string {
  const n = c.names;
  const given = rng.pick(n.given) + (rng.chance(0.7) ? rng.pick(n.given) : '');
  return rng.pick(n.surnames) + given;
}

/** 세력의 n 대 수장 이름. 시드·세력·대수로 정해진다 (구버전 세이브 변환에도 같은 이름). */
export function factionLeaderName(seed: number, factionId: string, n: number, c: Content): string {
  return npcName(new Rng(Rng.hashSeed(`${seed}:leader:${factionId}:${n}`)), c);
}

/** 경지 분포: 대부분 하수, 소수의 고수 */
const REALM_WEIGHTS = [30, 30, 22, 13, 5];
// 그 위의 경지(M15)는 무게 0: 강호에 처음부터 서 있는 초절정 이상은 고수 원형(M15.6)으로만

export function createNpc(
  rng: Rng,
  c: Content,
  id: string,
  factionId: string | null,
  home: { x: number; y: number },
  world: WorldMap,
): Npc {
  const realmIdx = rng.weighted(
    c.realms
      .map((_, i) => ({ item: i, weight: REALM_WEIGHTS[i] ?? 0 }))
      .filter((x) => x.weight > 0),
  );
  const realm = c.realms[realmIdx] ?? c.realms[0];
  const pool = factionId
    ? getFaction(c, factionId).arts
    : c.martialArts
        .filter(
          (a) => a.power > 0 && a.tier <= 2 && a.id !== 'bare_hand' && !a.id.startsWith('created_'),
        )
        .map((a) => a.id);
  const attackPool = pool.filter((id) => getArt(c, id).power > 0);
  const align = factionId ? getFaction(c, factionId).alignment : '중립';
  const honorBias = align === '정파' ? 0.5 : align === '사파' || align === '마교' ? -0.5 : 0;
  const clampXY = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));
  return {
    id,
    name: npcName(rng, c),
    factionId,
    x: clampXY(home.x + rng.int(-2, 2), world.width),
    y: clampXY(home.y + rng.int(-2, 2), world.height),
    exp: (realm?.expRequired ?? 0) + rng.int(0, 20),
    artId: rng.pick(attackPool.length ? attackPool : ['taejo_jangkwon']),
    alive: true,
    honor: Math.max(-1, Math.min(1, honorBias + (rng.next() - 0.5))),
    temper: rng.next(),
    goalKind: 'travel',
    goalSiteId: rng.pick(world.sites).id,
    goalDays: 0,
    relation: 0,
    met: false,
    gear: [],
    memory: [],
    ties: [],
  };
}

/** 세력의 본거지 (본산 또는 본거지 마을) */
export function factionHome(world: WorldMap, factionId: string) {
  return world.sites.find((s) => s.factionId === factionId);
}

export function generateNpcs(rng: Rng, world: WorldMap, c: Content): Npc[] {
  const npcs: Npc[] = [];
  for (const f of c.factions) {
    if (f.dormant) continue;
    const home = factionHome(world, f.id) ?? world.start;
    for (let i = 0; i < f.members; i++) {
      npcs.push(createNpc(rng, c, `npc_${npcs.length}`, f.id, home, world));
    }
  }
  const towns = world.sites.filter((s) => s.kind === 'town');
  while (npcs.length < c.balance.npcCount) {
    const home = rng.pick(towns.length ? towns : world.sites);
    npcs.push(createNpc(rng, c, `npc_${npcs.length}`, null, home, world));
  }
  return npcs;
}

/** 목록 정리 후에도 id 가 겹치지 않도록 가장 큰 번호 + 1 */
export function nextNpcId(npcs: Npc[]): string {
  let max = -1;
  for (const n of npcs) max = Math.max(max, Number(n.id.slice(4)) || 0);
  return `npc_${max + 1}`;
}
