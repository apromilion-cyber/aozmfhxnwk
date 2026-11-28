import { Rng } from '../core/rng.js';
import type { Content, Stats } from '../content/schema.js';
import { getArt, getFaction, realmFor } from '../content/lookup.js';
import type { WorldMap } from '../world/generate.js';
import type { Foe, GameState, Npc } from './state.js';

/** NPC 경지 단계 (0 = 삼류 이하) */
export function npcRealmIndex(npc: Npc, c: Content): number {
  return c.realms.indexOf(realmFor(c, npc.exp));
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
  return {
    name: npc.name,
    description: `${npcLabel(npc, c)}. ${realm} 경지의 무인이다.`,
    stats: npcStats(npc, c),
    maxHp: 40 + r * 25,
    internalEnergy: 10 + r * 8,
    arts: npcArts(npc, r, c),
    artStage: Math.min(art.maxStage, 1 + r * 2),
    exp: 10 + r * 15,
    silver: [r * 3, 5 + r * 10],
    factionId: npc.factionId,
    npcId: npc.id,
  };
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

export function createNpc(
  rng: Rng,
  c: Content,
  id: string,
  factionId: string | null,
  home: { x: number; y: number },
  world: WorldMap,
): Npc {
  const realmIdx = rng.weighted(
    c.realms.map((_, i) => ({ item: i, weight: REALM_WEIGHTS[i] ?? 1 })),
  );
  const realm = c.realms[realmIdx] ?? c.realms[0];
  const pool = factionId
    ? getFaction(c, factionId).arts
    : c.martialArts
        .filter((a) => a.power > 0 && a.tier <= 2 && a.id !== 'bare_hand')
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
  };
}

/** 세력의 본거지 (본산 또는 본거지 마을) */
export function factionHome(world: WorldMap, factionId: string) {
  return world.sites.find((s) => s.factionId === factionId);
}

export function generateNpcs(rng: Rng, world: WorldMap, c: Content): Npc[] {
  const npcs: Npc[] = [];
  for (const f of c.factions) {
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
