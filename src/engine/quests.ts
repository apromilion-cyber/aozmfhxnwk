import { startGroup, storyGroup } from './story-group.js';
import { getEnemy, getFaction } from '../content/lookup.js';
import { startCombat } from './combat.js';
import { enemyFoe } from './combat-math.js';
import { steps, type Site } from '../world/generate.js';
import type { Topic } from '../content/schema.js';
import type { Rng } from '../core/rng.js';
import { remember } from './bonds.js';
import { addRumor } from './rumor.js';
import { questInfluence } from './sect-manage.js';
import type { Ctx } from './context.js';
import { factionHome, npcLabel, npcRealmIndex } from './npc.js';
import { changeRep, changeVirtue } from './reputation.js';
import type { Npc, Quest, WorldEvent } from './state.js';
import { territoryAt } from './territory.js';
import {
  cutRoute,
  isCut,
  openRoute,
  raidTarget,
  routeName,
  tradeRoutes,
  type Route,
} from './trade.js';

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
  for (const c of s.tradeCuts ?? []) {
    const route = tradeRoutes(s.world).find((r) => r.id === c.routeId);
    if (route) postGuardQuests(ctx, route);
  }
  postRaidContract(ctx);
}

/**
 * M18.3 길 지키기: 끊긴 길의 두 마을이 길 가운데에서 가장 가까운 산적 인물을 현상수배한다.
 * 같은 길·마을의 의뢰가 이미 있으면 건너뛴다. 산적 인물이 없으면 의뢰도 없다.
 */
export function postGuardQuests(ctx: Ctx, route: Route): void {
  const s = ctx.s;
  const targeted = targetedSet(ctx);
  const [a, b] = [route.a, route.b].map((id) => s.world.sites.find((x) => x.id === id));
  if (!a || !b) return;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  for (const town of [a, b]) {
    const already = [...s.questBoard, ...s.player.quests].some(
      (q) => q.routeId === route.id && q.siteId === town.id && !q.rewardInfamy,
    );
    if (already) continue;
    const bandit = s.npcs
      .filter(
        (n) =>
          n.alive &&
          !targeted.has(n.id) &&
          !!n.factionId &&
          getFaction(ctx.c, n.factionId).kind === 'bandits',
      )
      .sort((p, q) => steps(p, mid) - steps(q, mid) || p.id.localeCompare(q.id))[0];
    if (!bandit) return;
    targeted.add(bandit.id);
    const q = bountyOn(ctx, town, bandit);
    q.title = `[교역] ${routeName(s, route)} 지키기: ${q.title.replace('현상수배: ', '')}`;
    q.rewardFactionId = factionOfKind(ctx, 'merchant');
    q.routeId = route.id;
    s.questBoard.push(q);
  }
}

/** M18.3 상단 털기: 산적이 한 마을에 배달 꼴 흑도 청부를 건다. 완수하면 그 길이 끊긴다 */
function postRaidContract(ctx: Ctx): void {
  const t = raidTarget(ctx);
  const town = t && ctx.s.world.sites.find((x) => x.id === t.route.a);
  if (!t || !town) return;
  ctx.s.questBoard.push({
    id: nextId(ctx),
    kind: 'delivery',
    siteId: town.id,
    title: `[흑도 청부] ${getFaction(ctx.c, t.factionId).name}의 의뢰: ${routeName(ctx.s, t.route)} 상단 털기`,
    targetNpcId: null,
    destSiteId: t.route.b,
    deadlineDay: null,
    rewardSilver: ctx.c.balance.trade.raidSilver,
    rewardFame: 0,
    rewardFactionId: t.factionId,
    rewardRep: 5,
    rewardInfamy: ctx.c.balance.contractInfamy,
    enemyFactionId: null,
    eventId: null,
    routeId: t.route.id,
  });
}

/** M18.3 교역 의뢰를 마쳤을 때: 털기는 길을 끊고, 지키기는 길을 연다 */
function settleRouteQuest(ctx: Ctx, q: Quest): void {
  const s = ctx.s;
  const route = tradeRoutes(s.world).find((r) => r.id === q.routeId);
  if (!route) return;
  if (q.rewardInfamy > 0) {
    if (isCut(s, route.id)) return;
    cutRoute(ctx, route, true);
    ctx.say(`${routeName(s, route)}의 상단이 털렸다. 한동안 물건이 끊긴다.`);
    addRumor(ctx, `누군가 ${routeName(s, route)}의 상단을 털었다.`, 2);
  } else if (isCut(s, route.id)) {
    openRoute(ctx, route.id);
    ctx.say(`${routeName(s, route)}이 다시 열렸다. 상단이 길을 나선다.`);
  }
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

function makeBounty(
  ctx: Ctx,
  town: Site,
  targeted: Set<string | null>,
  rng: Rng = ctx.rng('world'),
): Quest | null {
  const s = ctx.s;
  const villains = s.npcs.filter((n) => {
    if (!n.alive || targeted.has(n.id)) return false;
    const kind = n.factionId ? getFaction(ctx.c, n.factionId).kind : null;
    const wicked = kind === 'bandits' || kind === 'cult' || (kind === null && n.honor < -0.3);
    return wicked && steps(n, town) <= 14;
  });
  if (villains.length === 0) return null;
  const target = rng.pick(villains);
  targeted.add(target.id);
  return bountyOn(ctx, town, target);
}

function bountyOn(ctx: Ctx, town: Site, target: Npc): Quest {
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

function makeDelivery(
  ctx: Ctx,
  town: Site,
  towns: Site[],
  rng: Rng = ctx.rng('world'),
): Quest | null {
  const others = towns.filter((t) => t.id !== town.id);
  if (others.length === 0) return null;
  const dest = rng.pick(others);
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

/**
 * M17.3 인물의 부탁: 가장 가까운 마을에서 건 의뢰로 만든다 (`encounter` 스트림).
 * 현상수배는 그 인물의 살아 있는 원수, 없으면 근처 악인, 그도 없으면 배달로 바꾼다.
 */
export function postRequest(ctx: Ctx, npc: Npc, topic: Topic): Quest | null {
  const s = ctx.s;
  const towns = s.world.sites.filter((x) => x.kind === 'town');
  const home = towns.reduce<Site | null>(
    (best, t) => (!best || steps(npc, t) < steps(npc, best) ? t : best),
    null,
  );
  if (!home) return null;
  const rng = ctx.rng('encounter');
  let q: Quest | null = null;
  if (topic.request === 'bounty') {
    const foe = npc.ties
      .filter((t) => t.bond === 'enemy')
      .map((t) => s.npcs.find((n) => n.id === t.npcId && n.alive))
      .find((n) => n !== undefined);
    q = foe ? bountyOn(ctx, home, foe) : makeBounty(ctx, home, new Set([npc.id]), rng);
  }
  q ??= makeDelivery(ctx, home, towns, rng);
  if (!q) return null;
  q.title += ` (부탁: ${npc.name})`;
  q.rewardFactionId = null;
  q.fromNpcId = npc.id;
  if (q.kind === 'delivery') q.deadlineDay = s.day + deliveryDays(ctx, q);
  return q;
}

/** 의뢰 기한(일): 쉬지 않고 걸으면 넉넉히 닿을 정도 */
export function deliveryDays(ctx: Ctx, q: Quest): number {
  const from = ctx.s.world.sites.find((x) => x.id === q.siteId);
  const to = ctx.s.world.sites.find((x) => x.id === q.destSiteId);
  if (!from || !to) return 1;
  return 1 + Math.ceil(steps(from, to) / 6);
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
  if (q.enemyFactionId) changeRep(ctx, q.enemyFactionId, -10);
  const war = q.eventId === null ? undefined : activeWars(ctx).find((e) => e.id === q.eventId);
  if (war && q.rewardFactionId) {
    war.score += (q.rewardFactionId === war.factions[0] ? 1 : -1) * ctx.c.balance.warQuestScore;
    ctx.say(`(${getFaction(ctx.c, q.rewardFactionId).name}의 전황이 유리해졌다.)`);
  }
  const from = q.fromNpcId ? ctx.s.npcs.find((n) => n.id === q.fromNpcId && n.alive) : undefined;
  if (from) remember(ctx, from, 'favor', ctx.c.balance.talk.requestFavor, '부탁을 들어주었다');
  if (q.routeId) settleRouteQuest(ctx, q);
  questInfluence(ctx, q.siteId, !!q.routeId && q.rewardInfamy === 0);
}

/**
 * 마을 도착 시 호송 의뢰 확인. 전쟁 정탐을 마치면 적 순찰대가 막아선다.
 * 상단 털기 청부는 닿자마자 마치지 않고 표사와 1:1로 싸워 이겨야 마친다 (싸움이 시작되면 true)
 */
export function checkArrival(ctx: Ctx, siteId: string): boolean {
  let patrol: string | null = null;
  let raid: Quest | null = null;
  for (const q of [...ctx.s.player.quests]) {
    if (q.kind !== 'delivery' || q.destSiteId !== siteId) continue;
    if (q.routeId && q.rewardInfamy > 0) {
      raid ??= q;
      continue;
    }
    completeQuest(ctx, q);
    if (q.eventId !== null && q.enemyFactionId) patrol = q.enemyFactionId;
  }
  const enc = patrol && ctx.s.status !== 'combat' ? storyGroup(ctx, 'war', patrol) : null;
  if (patrol && enc) {
    startGroup(ctx, enc, 'groupWarPatrol', { faction: getFaction(ctx.c, patrol).name });
    return true;
  }
  return raid !== null && startRaid(ctx, raid);
}

/** 상단 습격: 사해표국 표사 한 명이 표물을 지킨다 (◆B: 무리가 아니라 1:1) */
function startRaid(ctx: Ctx, q: Quest): boolean {
  if (ctx.s.status === 'combat') return false;
  ctx.say('⚔ 표물을 실은 상단을 덮쳤다. 표사가 칼을 뽑는다.');
  startCombat(ctx, enemyFoe(getEnemy(ctx.c, 'escort_guard')));
  if (ctx.s.combat) ctx.s.combat.raidQuestId = q.id;
  return true;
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
