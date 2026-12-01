/** 동행 계약, 일일 보수와 이탈, 전투에서의 영구 사망. */
import type { Content } from '../content/schema.js';
import type { Ctx } from './context.js';
import { NPC_GRUDGE_THRESHOLD, archetypeWage, npcLabel, npcsHere } from './npc.js';
import { isHostileFaction } from './reputation.js';
import { MAX_COMPANIONS, type FighterState, type GameState, type Npc } from './state.js';

type RecruitBlock =
  | 'disabled'
  | 'away'
  | 'already'
  | 'full'
  | 'virtue'
  | 'reputation'
  | 'silver'
  | 'affinity'
  | 'grudge';

export function isCompanion(ctx: { s: GameState; c: Content }, npcId: string): boolean {
  return (
    ctx.c.balance.companionsEnabled && ctx.s.player.companions.some((ally) => ally.npcId === npcId)
  );
}

/** M17.4: 배우자는 착수금·보수 없이 동행한다 */
const isSpouse = (ctx: Ctx, npcId: string): boolean => ctx.s.player.spouse?.npcId === npcId;
/** 2026-12: 착수금·자정 보수는 인물 원형의 배율을 따른다 */
const hireFee = (ctx: Ctx, npc: Npc): number =>
  isSpouse(ctx, npc.id)
    ? 0
    : Math.round(ctx.c.balance.companions.hireFee * archetypeWage(ctx.s.seed, npc, ctx.c));
const dailyWage = (ctx: Ctx, npc: Npc): number =>
  isSpouse(ctx, npc.id)
    ? 0
    : Math.round(ctx.c.balance.companions.dailyWage * archetypeWage(ctx.s.seed, npc, ctx.c));

function opposedVirtue(ctx: Ctx, npc: Npc): boolean {
  const { opposedVirtue: virtue, opposedHonor: honor } = ctx.c.balance.companions;
  const p = ctx.s.player;
  return (p.virtue <= -virtue && npc.honor >= honor) || (p.virtue >= virtue && npc.honor <= -honor);
}

function factionRep(ctx: Ctx, npc: Npc): number {
  return ctx.s.factions.find((f) => f.id === npc.factionId)?.playerRep ?? 0;
}

function badReputation(ctx: Ctx, npc: Npc): boolean {
  return (
    npc.factionId !== null &&
    (factionRep(ctx, npc) < ctx.c.balance.companions.minFactionRep ||
      isHostileFaction(ctx, npc.factionId))
  );
}

/** 플레이어와 봇이 공유하는 영입 판정. 친분은 다른 조건을 갖췄을 때 마지막으로 확인한다. */
export function recruitBlock(ctx: Ctx, npc: Npc): RecruitBlock | null {
  const b = ctx.c.balance.companions;
  const p = ctx.s.player;
  if (!ctx.c.balance.companionsEnabled) return 'disabled';
  if (!npc.alive || npc.x !== p.x || npc.y !== p.y) return 'away';
  if (isCompanion(ctx, npc.id)) return 'already';
  if (p.companions.length >= MAX_COMPANIONS) return 'full';
  if (opposedVirtue(ctx, npc)) return 'virtue';
  if (badReputation(ctx, npc)) return 'reputation';
  if (npc.relation <= NPC_GRUDGE_THRESHOLD) return 'grudge';
  if (p.silver < hireFee(ctx, npc)) return 'silver';
  if (npc.relation < b.minRelation) return 'affinity';
  return null;
}

function blockText(ctx: Ctx, npc: Npc): string {
  const b = ctx.c.balance.companions;
  switch (recruitBlock(ctx, npc)) {
    case 'disabled':
      return '동료 기능이 꺼져 있다.';
    case 'away':
      return '지금 이곳에 없다.';
    case 'already':
      return '이미 동행 중이다.';
    case 'full':
      return `동행은 최대 ${MAX_COMPANIONS}명이다.`;
    case 'virtue':
      return '성향이 서로 반대라 함께할 수 없다.';
    case 'reputation':
      return `소속 세력의 평판이 부족하다 (현재 ${factionRep(ctx, npc)}).`;
    case 'grudge':
      return '원한을 품은 인물이라 동행을 청할 수 없다.';
    case 'silver':
      return `착수금 ${hireFee(ctx, npc)}냥이 필요하다.`;
    case 'affinity':
      return `호감 ${npc.relation}/${b.minRelation}. 대화로 친분을 쌓을 수 있다.`;
    case null:
      return '동행을 청할 수 있다.';
  }
}

function terms(ctx: Ctx, npc?: Npc): string[] {
  const b = ctx.c.balance.companions;
  const pay = npc
    ? `착수금 ${hireFee(ctx, npc)}냥 · 자정마다 보수 ${dailyWage(ctx, npc)}냥`
    : `착수금 기본 ${b.hireFee}냥 · 자정마다 1명당 보수 기본 ${b.dailyWage}냥(인물 원형에 따라 다름)`;
  return [
    `${pay} · 처음 충성도 ${b.startingLoyalty}.`,
    `호감 ${b.minRelation} 이상 · 소속 세력의 평판 ${b.minFactionRep} 이상.`,
    `내 성향이 ±${b.opposedVirtue}에 이르고 상대가 반대쪽(성향 강도 ${b.opposedHonor * 100} 이상)이면 충돌한다.`,
    `보수를 못 주면 충성도 -${b.unpaidLoss}, 성향이나 평판이 어긋나면 -${b.conflictLoss}. 충성도 0이면 떠난다.`,
    '악랄한 동료는 충성도가 다하면 원한을 품고 떠난다. 다시 마주치면 기습할 수 있다.',
    '동료는 전투에서 기혈이 다하면 이 생애 동안 다시 살아나지 않는다.',
    '배우자는 착수금과 보수 없이 동행한다.',
  ];
}

export function recruit(ctx: Ctx, index: number | null, confirm: boolean): void {
  if (!ctx.c.balance.companionsEnabled) return ctx.say('동료 기능이 꺼져 있다.');
  const here = npcsHere(ctx.s);
  if (index === null) {
    ctx.say(...terms(ctx), '동행 [번호]로 조건을 보고 동행 [번호] 확정으로 청한다.');
    if (!here.length) ctx.say('이곳에 함께 갈 인물이 없다.');
    here.forEach((npc, i) => ctx.say(`${i + 1}. ${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`));
    return;
  }
  const npc = here[index];
  if (!npc) return ctx.say('그런 인물 번호가 아니다. 동행으로 이곳의 인물을 확인한다.');
  if (!confirm) {
    const rep = npc.factionId === null ? '' : ` · 평판 ${factionRep(ctx, npc)}`;
    ctx.say(
      `${npcLabel(npc, ctx.c)} · 호감 ${npc.relation}${rep} · 상대 성향 ${(npc.honor * 100).toFixed(1)} · 내 성향 ${ctx.s.player.virtue}.`,
      blockText(ctx, npc),
      ...terms(ctx, npc),
    );
    return;
  }
  if (recruitBlock(ctx, npc)) return ctx.say(`${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`);
  const b = ctx.c.balance.companions;
  ctx.s.player.silver -= hireFee(ctx, npc);
  ctx.s.player.companions.push({ npcId: npc.id, loyalty: b.startingLoyalty });
  npc.met = true;
  ctx.say(ctx.worldText('companionJoined', { name: npc.name }), ...terms(ctx, npc));
}

export function companionsCommand(ctx: Ctx): void {
  if (!ctx.c.balance.companionsEnabled) return ctx.say('동료 기능이 꺼져 있다.');
  const companions = ctx.s.player.companions;
  if (!companions.length) return ctx.say('동행하는 이가 없다. 동행으로 영입 조건을 확인한다.');
  ctx.say(
    '동행 중인 인물 · 평상시 작별 [번호]로 동행을 끝낸다.',
    `다음 자정 보수 총 ${companions.reduce((sum, x) => {
      const npc = ctx.s.npcs.find((n) => n.id === x.npcId && n.alive);
      return sum + (npc ? dailyWage(ctx, npc) : 0);
    }, 0)}냥 · 가진 은자 ${ctx.s.player.silver}냥.`,
  );
  companions.forEach(({ npcId, loyalty }, i) => {
    const npc = ctx.s.npcs.find((n) => n.id === npcId && n.alive);
    if (!npc) return;
    const strain = conflict(ctx, npc);
    ctx.say(
      `${i + 1}. ${npcLabel(npc, ctx.c)} · 호감 ${npc.relation} · 충성도 ${loyalty}${strain ? ` · ${strain}` : ''}`,
    );
  });
  ctx.say(...terms(ctx));
}

function removeCompanion(ctx: Ctx, npcId: string, keepCombatSeat = false): void {
  ctx.s.player.companions = ctx.s.player.companions.filter((ally) => ally.npcId !== npcId);
  const combat = ctx.s.combat;
  if (combat && !keepCombatSeat) {
    const [player, ...allies] = combat.allies;
    combat.allies = [player, ...allies.filter((ally) => ally.snapshot.npcId !== npcId)];
  }
}

function leave(ctx: Ctx, npc: Npc, lostLoyalty = false): void {
  removeCompanion(ctx, npc.id);
  const betrayal = lostLoyalty && npc.honor <= -ctx.c.balance.companions.opposedHonor;
  if (betrayal) npc.relation = Math.min(npc.relation, NPC_GRUDGE_THRESHOLD);
  ctx.say(ctx.worldText(betrayal ? 'companionBetrayed' : 'companionLeft', { name: npc.name }));
}

export function dismissCompanion(ctx: Ctx, index: number): void {
  if (!ctx.c.balance.companionsEnabled) return ctx.say('동료 기능이 꺼져 있다.');
  const id = ctx.s.player.companions[index]?.npcId;
  const npc = id && ctx.s.npcs.find((n) => n.id === id && n.alive);
  if (!npc) return ctx.say('그런 동료 번호가 아니다. 동료로 동행 목록을 확인한다.');
  leave(ctx, npc);
}

export function followPlayer(ctx: Ctx): void {
  if (!ctx.c.balance.companionsEnabled) return;
  const p = ctx.s.player;
  for (const ally of p.companions) {
    const npc = ctx.s.npcs.find((n) => n.id === ally.npcId && n.alive);
    if (npc) {
      npc.x = p.x;
      npc.y = p.y;
    }
  }
}

function conflict(ctx: Ctx, npc: Npc): string {
  const reasons: string[] = [];
  if (opposedVirtue(ctx, npc)) reasons.push('성향 충돌');
  if (badReputation(ctx, npc)) reasons.push('소속 세력 평판 하락');
  return reasons.join(' · ');
}

/** 보수는 목록 순서대로 낸다. 충돌과 체불은 합산해 충성도를 깎는다. */
export function dailyCompanions(ctx: Ctx): void {
  if (!ctx.c.balance.companionsEnabled) return;
  const p = ctx.s.player;
  const b = ctx.c.balance.companions;
  let wagesPaid = 0;
  for (const ally of p.companions) {
    const npc = ctx.s.npcs.find((n) => n.id === ally.npcId && n.alive);
    if (!npc) {
      removeCompanion(ctx, ally.npcId);
      continue;
    }
    const wage = dailyWage(ctx, npc);
    const paid = p.silver >= wage;
    if (paid) {
      p.silver -= wage;
      wagesPaid += wage;
    }
    const strain = conflict(ctx, npc);
    const loss = (paid ? 0 : b.unpaidLoss) + (strain ? b.conflictLoss : 0);
    ally.loyalty = loss
      ? Math.max(0, ally.loyalty - loss)
      : Math.min(100, ally.loyalty + b.dailyRecovery);
    if (loss) {
      const reasons = [paid ? '' : '보수 체불', strain].filter(Boolean).join(' · ');
      ctx.say(
        `⚠ ${npc.name} 동행 경고 · ${reasons} · 충성도 ${ally.loyalty}. 충성도 0이면 떠난다.`,
      );
    }
    if (ally.loyalty === 0) leave(ctx, npc, true);
  }
  if (wagesPaid) ctx.say(`동료 보수 ${wagesPaid}냥을 지급했다.`);
}

/** 쓰러진 참가자는 전투 화면에 남고, 실제 NPC와 동행 명단에는 죽음이 반영된다. */
export function companionFalls(ctx: Ctx, ally: FighterState): void {
  const id = ally.snapshot.npcId;
  if (!id) return;
  const npc = ctx.s.npcs.find((n) => n.id === id && n.alive);
  if (!npc) return;
  npc.x = ctx.s.player.x;
  npc.y = ctx.s.player.y;
  npc.alive = false;
  npc.fellAsCompanion = true;
  removeCompanion(ctx, id, true);
  ctx.say(ctx.worldText('companionFell', { name: npc.name }));
}
