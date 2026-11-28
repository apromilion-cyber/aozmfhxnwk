import { getFaction } from '../content/lookup.js';
import { steps, type Site } from '../world/generate.js';
import type { Ctx } from './context.js';
import { npcLabel, npcRealmIndex } from './npc.js';
import { changeRep } from './reputation.js';
import type { Quest } from './state.js';

const factionOfKind = (ctx: Ctx, kind: string) =>
  ctx.c.factions.find((f) => f.kind === kind)?.id ?? null;

/** 모든 마을의 의뢰 게시판을 새로 채운다 */
export function refreshBoards(ctx: Ctx): void {
  const s = ctx.s;
  const rng = ctx.rng('world');
  const towns = s.world.sites.filter((x) => x.kind === 'town');
  const targeted = new Set(
    [...s.player.quests, ...s.questBoard].map((q) => q.targetNpcId).filter(Boolean),
  );
  s.questBoard = [];
  for (const town of towns) {
    for (let i = 0; i < ctx.c.balance.questBoardSize; i++) {
      const q = rng.chance(0.5) ? makeBounty(ctx, town, targeted) : makeDelivery(ctx, town, towns);
      if (q) s.questBoard.push(q);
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
  };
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
  ctx.say(`✔ 의뢰 완수: ${q.title} — 은자 ${q.rewardSilver}냥, 명성 +${q.rewardFame}`);
  if (q.rewardFactionId) changeRep(ctx, q.rewardFactionId, q.rewardRep);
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
  s.questBoard = s.questBoard.filter(
    (q) => !q.targetNpcId || s.npcs.find((n) => n.id === q.targetNpcId)?.alive,
  );
}
