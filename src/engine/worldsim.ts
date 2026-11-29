import { getFaction, getRegion } from '../content/lookup.js';
import { tileAt, zoneAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { onNpcSlain } from './master.js';
import {
  createNpc,
  factionHome,
  inheritGear,
  npcLabel,
  npcPower,
  npcRealmIndex,
  rollNpcGear,
} from './npc.js';
import { expireQuests, postGuardQuests, refreshBoards } from './quests.js';
import { expireCuts, rollCut } from './trade.js';
import { dailyEvents } from './events.js';
import { dailyArcs } from './arcs.js';
import { addRumor } from './rumor.js';
import { assignTies, tieEnemies } from './ties.js';
import { dailySectCheck } from './sect.js';
import { landmarkRumor } from './landmark.js';
import type { Npc } from './state.js';
import { computeTerritory } from './territory.js';
import { dailyCompanions } from './companions.js';
import { dailyFamily } from './family-life.js';
import { dailyOwnSect } from './sect-manage.js';

const HOSTILE = -30;

/** 현재 tick 까지 밀린 날짜만큼 월드를 진행시킨다 */
export function advanceWorld(ctx: Ctx): void {
  const today = Math.floor(ctx.s.tick / ctx.c.balance.ticksPerDay);
  while (ctx.s.day < today) {
    ctx.s.day += 1;
    dailyTick(ctx);
  }
}

/**
 * 하루치 월드 시뮬레이션. 플레이어가 보지 않는 곳에서도 강호는 움직인다.
 * 성능 예산: NPC 100명 기준 1회 < 16ms (tests/worldsim.test.ts)
 */
export function dailyTick(ctx: Ctx): void {
  growFactions(ctx);
  const companions = new Set(
    ctx.c.balance.companionsEnabled ? ctx.s.player.companions.map((ally) => ally.npcId) : [],
  );
  moveNpcs(ctx, companions);
  resolveDuels(ctx, companions);
  resolveClashes(ctx);
  respawn(ctx);
  dailyEvents(ctx);
  dailyArcs(ctx);
  ctx.s.territory = computeTerritory(ctx.s, ctx.c);
  expireQuests(ctx);
  dailySectCheck(ctx);
  dailyCompanions(ctx);
  dailyFamily(ctx);
  expireCuts(ctx);
  const cut = rollCut(ctx);
  if (cut) postGuardQuests(ctx, cut);
  dailyOwnSect(ctx);
  landmarkRumor(ctx);
  if (ctx.s.day % ctx.c.balance.questRefreshDays === 0) refreshBoards(ctx);
}

function placeName(ctx: Ctx, x: number, y: number): string {
  const t = tileAt(ctx.s.world, x, y);
  if (!t) return '어딘가';
  const site = t.siteId ? ctx.s.world.sites.find((s) => s.id === t.siteId) : undefined;
  return site?.name ?? getRegion(ctx.c, t.regionId).name;
}

function growFactions(ctx: Ctx): void {
  const b = ctx.c.balance;
  for (const f of ctx.s.factions) {
    f.power = Math.max(
      b.factionMinPower,
      Math.min(b.factionMaxPower, f.power + b.factionGrowthPerDay),
    );
  }
}

/**
 * 인물의 하루. 플레이어와 다른 권역에 있는 인물은 간소하게 (M14.6): `farNpcStride`일에 한 번만
 * 그 날수만큼 몰아서 움직이고 수련한다. 보는 이가 없는 곳의 결과(얼마나 가고 얼마나 크는가)는 같다.
 */
function moveNpcs(ctx: Ctx, companions: ReadonlySet<string>): void {
  const rng = ctx.rng('world');
  const sites = ctx.s.world.sites;
  const masterId = ctx.s.player.master?.npcId;
  const disciples = new Set(ctx.s.player.disciples.map((d) => d.npcId));
  const b = ctx.c.balance;
  const w = ctx.s.world;
  const here = zoneAt(w, ctx.s.player.x, ctx.s.player.y);
  const multi = w.zones.length > 1;
  for (const n of ctx.s.npcs) {
    if (!n.alive) continue;
    if (n.id === masterId || disciples.has(n.id)) {
      n.exp += b.npcTrainExpPerDay; // 사부와 제자는 거처에 머물며 수련한다
      continue;
    }
    if (companions.has(n.id)) continue;
    let days = 1;
    if (multi && zoneAt(w, n.x, n.y) !== here) {
      days = b.farNpcStride;
      if ((ctx.s.day + (Number(n.id.slice(4)) || 0)) % days !== 0) continue;
    }
    if (n.goalKind === 'train') {
      n.exp += b.npcTrainExpPerDay * days;
      n.goalDays = Math.max(0, n.goalDays - days);
      if (n.goalDays <= 0) {
        n.goalKind = 'travel';
        n.goalSiteId = rng.pick(sites).id;
      }
      continue;
    }
    const goal = sites.find((s) => s.id === n.goalSiteId);
    if (!goal) {
      n.goalSiteId = rng.pick(sites).id;
      continue;
    }
    for (let i = 0; i < 3 * days && (n.x !== goal.x || n.y !== goal.y); i++) {
      if (Math.abs(goal.x - n.x) >= Math.abs(goal.y - n.y)) n.x += Math.sign(goal.x - n.x);
      else n.y += Math.sign(goal.y - n.y);
    }
    if (n.x === goal.x && n.y === goal.y) {
      n.goalKind = 'train';
      n.goalDays = rng.int(2, 6);
    }
  }
}

function relationBetween(ctx: Ctx, a: Npc, b: Npc): number {
  if (a.factionId && b.factionId) {
    if (a.factionId === b.factionId) return 100;
    return ctx.s.factions.find((f) => f.id === a.factionId)?.relations[b.factionId] ?? 0;
  }
  // 낭인은 성향이 정반대인 상대와 부딪힌다
  return a.honor * b.honor < -0.25 ? HOSTILE - 1 : 0;
}

function resolveDuels(ctx: Ctx, companions: ReadonlySet<string>): void {
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  const byTile = new Map<number, Npc[]>();
  for (const n of ctx.s.npcs) {
    if (!n.alive || companions.has(n.id)) continue;
    const key = n.y * ctx.s.world.width + n.x;
    const list = byTile.get(key);
    if (list) list.push(n);
    else byTile.set(key, [n]);
  }
  for (const group of byTile.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const c = group[j];
        if (!a?.alive || !c?.alive) continue;
        if (relationBetween(ctx, a, c) > HOSTILE) continue;
        if (!rng.chance(b.duelChance * Math.max(a.temper, c.temper))) continue;
        const pa = npcPower(a, ctx.c) * (0.5 + rng.next());
        const pc = npcPower(c, ctx.c) * (0.5 + rng.next());
        const [winner, loser] = pa >= pc ? [a, c] : [c, a];
        const lethal = rng.chance(b.duelDeathChance);
        winner.exp += 5 + npcRealmIndex(loser, ctx.c) * 5;
        const vars = {
          winner: npcLabel(winner, ctx.c),
          loser: npcLabel(loser, ctx.c),
          place: placeName(ctx, a.x, a.y),
        };
        if (lethal) {
          loser.alive = false;
          inheritGear(winner, loser, ctx.c);
          onNpcSlain(ctx, loser, winner);
          tieEnemies(ctx.s.npcs, loser, winner, b.bonds.maxTies);
          const lf = ctx.s.factions.find((f) => f.id === loser.factionId);
          if (lf) lf.power = Math.max(b.factionMinPower, lf.power - 2);
          addRumor(ctx, ctx.worldText('npcDeath', vars), npcRealmIndex(loser, ctx.c) >= 3 ? 2 : 1);
        } else {
          // 패자는 본거지로 물러난다
          const home = loser.factionId ? factionHome(ctx.s.world, loser.factionId) : undefined;
          loser.goalKind = 'travel';
          loser.goalSiteId = home?.id ?? loser.goalSiteId;
          if (npcRealmIndex(winner, ctx.c) >= 2) addRumor(ctx, ctx.worldText('duel', vars), 1);
        }
      }
    }
  }
}

function resolveClashes(ctx: Ctx): void {
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  const { width, height } = ctx.s.world;
  const contact = new Map<string, number>(); // "a|b" → 접경 타일 index
  const terr = ctx.s.territory;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const a = terr[i] ?? '';
      if (!a) continue;
      for (const j of [x + 1 < width ? i + 1 : -1, y + 1 < height ? i + width : -1]) {
        const c = j >= 0 ? (terr[j] ?? '') : '';
        if (!c || c === a) continue;
        const key = a < c ? `${a}|${c}` : `${c}|${a}`;
        if (!contact.has(key)) contact.set(key, i);
      }
    }
  }
  for (const [key, tileIndex] of [...contact].sort(([k1], [k2]) => k1.localeCompare(k2))) {
    const [aId, cId] = key.split('|') as [string, string];
    const fa = ctx.s.factions.find((f) => f.id === aId);
    const fc = ctx.s.factions.find((f) => f.id === cId);
    if (!fa || !fc || (fa.relations[cId] ?? 0) > HOSTILE) continue;
    const aggression = Math.max(
      getFaction(ctx.c, aId).aggression,
      getFaction(ctx.c, cId).aggression,
    );
    if (!rng.chance(b.clashChance * aggression)) continue;
    const aWins = rng.next() * (fa.power + fc.power) < fa.power;
    const [winner, loser] = aWins ? [fa, fc] : [fc, fa];
    loser.power = Math.max(b.factionMinPower, loser.power - rng.int(4, 10));
    winner.power = Math.min(b.factionMaxPower, winner.power + 2);
    fa.relations[cId] = Math.max(-100, (fa.relations[cId] ?? 0) - 2);
    fc.relations[aId] = fa.relations[cId];
    const t = ctx.s.world.tiles[tileIndex];
    addRumor(
      ctx,
      ctx.worldText('clash', {
        a: getFaction(ctx.c, aId).name,
        b: getFaction(ctx.c, cId).name,
        winner: getFaction(ctx.c, winner.id).name,
        loser: getFaction(ctx.c, loser.id).name,
        place: t ? placeName(ctx, t.x, t.y) : '어딘가',
      }),
      2,
    );
  }
}

/** 목록 정리 후에도 id 가 겹치지 않도록 가장 큰 번호 + 1 */
function nextNpcId(npcs: Npc[]): string {
  let max = -1;
  for (const n of npcs) max = Math.max(max, Number(n.id.slice(4)) || 0);
  return `npc_${max + 1}`;
}

/** 세력은 문도를 새로 받아들이고, 낭인은 강호로 흘러든다 */
function respawn(ctx: Ctx): void {
  const rng = ctx.rng('world');
  const s = ctx.s;
  const alive = s.npcs.filter((n) => n.alive);
  if (alive.length >= ctx.c.balance.npcCount) return;
  const fresh = new Set<string>();
  for (const f of ctx.c.factions) {
    // 이 강호가 생길 때 없던 세력(구버전 세이브 이후 추가된 세력)은 본거지가 없으니 건너뛴다
    if (!s.factions.some((x) => x.id === f.id)) continue;
    const members = alive.filter((n) => n.factionId === f.id).length;
    if (members >= f.members || !rng.chance(0.3)) continue;
    const home = factionHome(s.world, f.id) ?? s.world.start;
    const npc = createNpc(rng, ctx.c, nextNpcId(s.npcs), f.id, home, s.world);
    npc.exp = rng.int(0, 30); // 신입은 하수
    npc.gear = rollNpcGear(s.seed, npc, ctx.c);
    s.npcs.push(npc);
    fresh.add(npc.id);
  }
  const factionSlots = ctx.c.factions
    .filter((f) => s.factions.some((x) => x.id === f.id))
    .reduce((sum, f) => sum + f.members, 0);
  const ronin = alive.filter((n) => n.factionId === null).length;
  const towns = s.world.sites.filter((x) => x.kind === 'town');
  if (ronin < ctx.c.balance.npcCount - factionSlots && towns.length && rng.chance(0.3)) {
    const npc = createNpc(rng, ctx.c, nextNpcId(s.npcs), null, rng.pick(towns), s.world);
    npc.exp = rng.int(0, 40);
    npc.gear = rollNpcGear(s.seed, npc, ctx.c);
    s.npcs.push(npc);
    fresh.add(npc.id);
  }
  if (fresh.size) assignTies(s.npcs, s.seed, fresh, ctx.c.balance.bonds);
  // 죽은 지 오래된 NPC 는 목록에서 정리 (세이브 크기 관리). 의뢰 대상은 남긴다.
  if (s.npcs.length > ctx.c.balance.npcCount * 2) {
    const keep = new Set([...s.player.quests, ...s.questBoard].map((q) => q.targetNpcId));
    const m = s.player.master;
    if (m) keep.add(m.npcId).add(m.enemyNpcId);
    const p = s.player;
    if (p.spouse) keep.add(p.spouse.npcId);
    for (const d of p.disciples) keep.add(d.npcId);
    s.npcs = s.npcs.filter((n) => n.alive || n.fellAsCompanion || keep.has(n.id));
  }
}
