import { getFaction } from '../content/lookup.js';
import { steps, type Site } from '../world/generate.js';
import type { Ctx } from './context.js';
import { factionHome, npcLabel, npcRealmIndex } from './npc.js';
import { changeRep, changeVirtue } from './reputation.js';
import { rememberDelivery } from './relationships.js';
import type { Npc, Quest, WorldEvent } from './state.js';
import { territoryAt } from './territory.js';

/** 전쟁·청부와 무관한 의뢰의 기본값 */
const PLAIN = { rewardInfamy: 0, enemyFactionId: null, eventId: null } as const;

const isEvil = (ctx: Ctx, factionId: string | null) => {
  const a = factionId ? getFaction(ctx.c, factionId).alignment : null;
  return a === '사파' || a === '마교';
};

/** 진행 중인 전쟁 */
export const activeWars = (ctx: Ctx): WorldEvent[] =>
  ctx.s.events.filter((e) => e.kind === 'war' && !e.done);

const factionOfKind = (ctx: Ctx, kind: string) =>
  ctx.c.factions.find((f) => f.kind === kind)?.id ?? null;

/** 모든 마을의 의뢰 게시판을 새로 채운다 */
export function refreshBoards(ctx: Ctx): void {
  const s = ctx.s;
  const rng = ctx.rng('world');
  const towns = s.world.sites.filter((x) => x.kind === 'town');
  const targeted = targetedSet(ctx);
  s.questBoard = [];
  for (const town of towns) {
    for (let i = 0; i < ctx.c.balance.questBoardSize; i++) {
      const q = rng.chance(0.5) ? makeBounty(ctx, town, targeted) : makeDelivery(ctx, town, towns);
      if (q) s.questBoard.push(q);
    }
    const contract = makeContract(ctx, town, targeted);
    if (contract) s.questBoard.push(contract);
  }
  for (const war of activeWars(ctx)) postWarQuests(ctx, war);
}

function targetedSet(ctx: Ctx): Set<string | null> {
  return new Set(
    [...ctx.s.player.quests, ...ctx.s.questBoard].map((q) => q.targetNpcId).filter(Boolean),
  );
}

/**
 * 흑도 청부: 사파·마교가 협객의 목을 산다. 사파·마교의 영역에 든 마을에는 늘,
 * 그 밖의 마을에는 가끔 붙는다. 완수하면 은자와 함께 악명이 쌓인다 (마두의 길).
 */
function makeContract(ctx: Ctx, town: Site, targeted: Set<string | null>): Quest | null {
  const s = ctx.s;
  const rng = ctx.rng('world');
  const owner = territoryAt(s, town.x, town.y) || null;
  let sponsor = isEvil(ctx, owner) ? owner : null;
  if (!sponsor) {
    if (!rng.chance(0.3)) return null;
    const evil = s.factions.filter((f) => isEvil(ctx, f.id));
    if (evil.length === 0) return null;
    sponsor = rng.pick(evil).id;
  }
  const marks = s.npcs.filter((n) => {
    if (!n.alive || targeted.has(n.id) || steps(n, town) > 14) return false;
    const a = n.factionId ? getFaction(ctx.c, n.factionId).alignment : null;
    return a === '정파' || (n.factionId === null && n.honor > 0.3);
  });
  if (marks.length === 0) return null;
  const target = rng.pick(marks);
  targeted.add(target.id);
  const r = npcRealmIndex(target, ctx.c);
  return {
    id: nextId(ctx),
    kind: 'bounty',
    siteId: town.id,
    title: `[흑도 청부] ${getFaction(ctx.c, sponsor).name}의 의뢰: ${npcLabel(target, ctx.c)} 제거 (${ctx.c.realms[r]?.name})`,
    targetNpcId: target.id,
    destSiteId: null,
    deadlineDay: null,
    rewardSilver: 25 + r * 20,
    rewardFame: 0,
    rewardFactionId: sponsor,
    rewardRep: 8,
    rewardInfamy: ctx.c.balance.contractInfamy,
    enemyFactionId: null,
    eventId: null,
  };
}

/** 세력 본거지에서 가장 가까운 마을 (본거지가 마을이면 그곳) */
function nearestTown(ctx: Ctx, factionId: string): Site | undefined {
  const home = factionHome(ctx.s.world, factionId);
  if (!home) return undefined;
  return ctx.s.world.sites
    .filter((x) => x.kind === 'town')
    .sort((a, b) => steps(a, home) - steps(b, home) || a.id.localeCompare(b.id))[0];
}

/**
 * 전쟁 의뢰: 양쪽 세력이 본거지 근처 마을 게시판에 암살·정탐을 건다.
 * 플레이어와 원수지간인 세력은 의뢰를 맡기지 않는다. 같은 사건·세력의 의뢰가 이미 있으면 건너뛴다.
 */
export function postWarQuests(ctx: Ctx, war: WorldEvent): void {
  const s = ctx.s;
  const targeted = targetedSet(ctx);
  for (const [i, sponsor] of war.factions.entries()) {
    const enemy = war.factions[1 - i];
    const town = nearestTown(ctx, sponsor);
    const rep = s.factions.find((f) => f.id === sponsor)?.playerRep ?? 0;
    if (!enemy || !town || rep <= -25) continue;
    const already = [...s.questBoard, ...s.player.quests].some(
      (q) => q.eventId === war.id && q.rewardFactionId === sponsor,
    );
    if (already) continue;
    const sName = getFaction(ctx.c, sponsor).name;
    const evil = isEvil(ctx, sponsor) ? 5 : 0;
    const base = {
      siteId: town.id,
      rewardFactionId: sponsor,
      enemyFactionId: enemy,
      eventId: war.id,
    };
    const mark = s.npcs
      .filter((n): n is Npc => n.alive && n.factionId === enemy && !targeted.has(n.id))
      .sort((a, b) => b.exp - a.exp || a.id.localeCompare(b.id))[0];
    if (mark) {
      const r = npcRealmIndex(mark, ctx.c);
      s.questBoard.push({
        ...base,
        id: nextId(ctx),
        kind: 'bounty',
        title: `[전쟁] ${sName}의 청부: ${npcLabel(mark, ctx.c)} 암살 (${ctx.c.realms[r]?.name})`,
        targetNpcId: mark.id,
        destSiteId: null,
        deadlineDay: null,
        rewardSilver: 30 + r * 20,
        rewardFame: 6 + r * 4,
        rewardRep: 15,
        rewardInfamy: evil,
      });
    }
    const hq = factionHome(s.world, enemy);
    if (hq && hq.id !== town.id) {
      const d = steps(town, hq);
      s.questBoard.push({
        ...base,
        id: nextId(ctx),
        kind: 'delivery',
        title: `[전쟁] ${sName}의 밀명: ${hq.name} 정탐`,
        targetNpcId: null,
        destSiteId: hq.id,
        deadlineDay: null,
        rewardSilver: 10 + d,
        rewardFame: 4 + Math.floor(d / 6),
        rewardRep: 10,
        rewardInfamy: evil,
      });
    }
  }
}

function nextId(ctx: Ctx): string {
  ctx.s.questSeq += 1;
  return `q${ctx.s.questSeq}`;
}

function makeBounty(ctx: Ctx, town: Site, targeted: Set<string | null>): Quest | null {
  const s = ctx.s;
  const villains = s.npcs.filter((n) => {
    if (!n.alive || targeted.has(n.id)) return false;
    const kind = n.factionId ? getFaction(ctx.c, n.factionId).kind : null;
    const wicked = kind === 'bandits' || kind === 'cult' || (kind === null && n.honor < -0.3);
    return wicked && steps(n, town) <= 14;
  });
  if (villains.length === 0) return null;
  const target = ctx.rng('world').pick(villains);
  targeted.add(target.id);
  const r = npcRealmIndex(target, ctx.c);
  return {
    id: nextId(ctx),
    kind: 'bounty',
    siteId: town.id,
    title: `현상수배: ${npcLabel(target, ctx.c)} (${ctx.c.realms[r]?.name})`,
    targetNpcId: target.id,
    destSiteId: null,
    deadlineDay: null,
    rewardSilver: 15 + r * 15,
    rewardFame: 3 + r * 3,
    rewardFactionId: factionOfKind(ctx, 'government'),
    rewardRep: 8,
    ...PLAIN,
  };
}

function makeDelivery(ctx: Ctx, town: Site, towns: Site[]): Quest | null {
  const others = towns.filter((t) => t.id !== town.id);
  if (others.length === 0) return null;
  const dest = ctx.rng('world').pick(others);
  const d = steps(town, dest);
  return {
    id: nextId(ctx),
    kind: 'delivery',
    siteId: town.id,
    title: `${dest.name}까지 서신 전달`,
    targetNpcId: null,
    destSiteId: dest.id,
    deadlineDay: null, // 수락 시점에 정한다
    rewardSilver: 5 + d,
    rewardFame: 1 + Math.floor(d / 8),
    rewardFactionId: factionOfKind(ctx, 'merchant'),
    rewardRep: 5,
    ...PLAIN,
  };
}

/** 의뢰 기한(일): 쉬지 않고 걸으면 넉넉히 닿을 정도 */
export function deliveryDays(ctx: Ctx, q: Quest): number {
  const from = ctx.s.world.sites.find((x) => x.id === q.siteId);
  const to = ctx.s.world.sites.find((x) => x.id === q.destSiteId);
  if (!from || !to) return 1;
  return 1 + Math.ceil(steps(from, to) / 6);
}

/** 게시판과 인물의 부탁이 같은 의뢰 한도와 서신 기한을 사용한다. */
export function takeQuest(ctx: Ctx, quest: Omit<Quest, 'id'> & { id?: string }): Quest | null {
  const { quests } = ctx.s.player;
  const { maxActiveQuests } = ctx.c.balance;
  if (quests.length >= maxActiveQuests) {
    ctx.say(`한 번에 맡을 수 있는 의뢰는 ${maxActiveQuests}개까지다.`);
    return null;
  }
  const taken: Quest = { ...quest, id: quest.id ?? nextId(ctx) };
  if (taken.kind === 'delivery') taken.deadlineDay = ctx.s.day + deliveryDays(ctx, taken);
  quests.push(taken);
  return taken;
}

export function acceptedQuestLine(quest: Quest): string {
  const deadline = quest.deadlineDay === null ? '' : ` (기한 ${quest.deadlineDay + 1}일째까지)`;
  return `의뢰를 맡았다: ${quest.title}${deadline}`;
}

export function completeQuest(ctx: Ctx, q: Quest): void {
  const p = ctx.s.player;
  p.quests = p.quests.filter((x) => x.id !== q.id);
  p.silver += q.rewardSilver;
  p.fame += q.rewardFame;
  ctx.s.record.questsDone += 1;
  p.infamy += q.rewardInfamy;
  if (q.rewardInfamy > 0) changeVirtue(p, -5);
  const infamy = q.rewardInfamy > 0 ? `, 악명 +${q.rewardInfamy}` : '';
  ctx.say(`✔ 의뢰 완수: ${q.title} — 은자 ${q.rewardSilver}냥, 명성 +${q.rewardFame}${infamy}`);
  if (q.rewardFactionId) changeRep(ctx, q.rewardFactionId, q.rewardRep);
  rememberDelivery(ctx, q);
  if (q.enemyFactionId) changeRep(ctx, q.enemyFactionId, -10);
  const war = q.eventId === null ? undefined : activeWars(ctx).find((e) => e.id === q.eventId);
  if (war && q.rewardFactionId) {
    war.score += (q.rewardFactionId === war.factions[0] ? 1 : -1) * ctx.c.balance.warQuestScore;
    ctx.say(`(${getFaction(ctx.c, q.rewardFactionId).name}의 전황이 유리해졌다.)`);
  }
}

/** 마을 도착 시 호송 의뢰 확인 */
export function checkArrival(ctx: Ctx, siteId: string): void {
  for (const q of [...ctx.s.player.quests]) {
    if (q.kind === 'delivery' && q.destSiteId === siteId) completeQuest(ctx, q);
  }
}

/** NPC 처치 시 현상수배 확인 */
export function checkBounty(ctx: Ctx, npcId: string): void {
  for (const q of [...ctx.s.player.quests]) {
    if (q.kind === 'bounty' && q.targetNpcId === npcId) completeQuest(ctx, q);
  }
}

/** 하루가 지날 때: 기한 초과·대상 사망 의뢰 정리 */
export function expireQuests(ctx: Ctx): void {
  const s = ctx.s;
  for (const q of [...s.player.quests]) {
    if (q.deadlineDay !== null && s.day > q.deadlineDay) {
      s.player.quests = s.player.quests.filter((x) => x.id !== q.id);
      ctx.say(`✘ 의뢰 실패: ${q.title} — 기한이 지났다.`);
      if (q.rewardFactionId) changeRep(ctx, q.rewardFactionId, -q.rewardRep);
    }
    if (q.targetNpcId && !s.npcs.find((n) => n.id === q.targetNpcId)?.alive) {
      s.player.quests = s.player.quests.filter((x) => x.id !== q.id);
      ctx.say(`의뢰 소멸: ${q.title} — 대상이 다른 이의 손에 죽었다.`);
    }
  }
  const warOver = (q: Quest) =>
    q.eventId !== null && !activeWars(ctx).some((e) => e.id === q.eventId);
  for (const q of [...s.player.quests]) {
    if (!warOver(q)) continue;
    s.player.quests = s.player.quests.filter((x) => x.id !== q.id);
    ctx.say(`의뢰 소멸: ${q.title} — 전쟁이 끝났다.`);
  }
  s.questBoard = s.questBoard.filter(
    (q) => !warOver(q) && (!q.targetNpcId || s.npcs.find((n) => n.id === q.targetNpcId)?.alive),
  );
}
