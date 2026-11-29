/** 문파 경영 (M18.2): `경영` 화면·모집·수련·파견, 자정의 임무 결과와 주 정산. */
import { realmFor } from '../content/lookup.js';
import type { Mission } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import { siteAt } from '../world/generate.js';
import type { ManageAction } from './commands.js';
import type { Ctx } from './context.js';
import { npcName } from './npc.js';
import type { OwnSect } from './state.js';

type Member = OwnSect['members'][number];

const atHq = (ctx: Ctx, o: OwnSect) =>
  siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.id === o.siteId;
const idle = (o: OwnSect) => o.members.filter((m) => m.missionId === null);
const trainFlag = (ctx: Ctx) => `sect-train:${ctx.s.day}`;

/** 보낼 문도: 대기 중인 문도를 수위 높은 순(같으면 id 순)으로 */
function pickMembers(o: OwnSect, mission: Mission): Member[] {
  return idle(o)
    .sort((a, b) => b.exp - a.exp || a.id.localeCompare(b.id))
    .slice(0, mission.members);
}

/** 성공률: 기본 + 평균 수위 × oddsPerExp, 최대 0.95 */
export function missionOdds(ctx: Ctx, mission: Mission, members: readonly Member[]): number {
  const avg = members.length ? members.reduce((t, m) => t + m.exp, 0) / members.length : 0;
  return Math.min(0.95, mission.odds + avg * ctx.c.balance.sectManage.oddsPerExp);
}

export function weeklyIncome(ctx: Ctx, o: OwnSect): number {
  const total = o.influence.reduce((t, x) => t + x.amount, 0);
  return Math.floor(total * ctx.c.balance.sectManage.incomePerInfluence);
}
export const weeklyWage = (ctx: Ctx, o: OwnSect) =>
  o.members.length * ctx.c.balance.sectManage.wage;

/** 모집을 막는 까닭 (봇도 쓴다) */
export function recruitBlock(ctx: Ctx): string | null {
  const o = ctx.s.ownSect;
  const b = ctx.c.balance.sectManage;
  if (!o) return '이끄는 문파가 없다.';
  if (!atHq(ctx, o)) return '문도는 본산에서 모은다.';
  if (o.members.length >= b.maxMembers) return `문도가 이미 ${b.maxMembers}명이다.`;
  if (o.treasury < b.recruitCost) return `금고에 모집비 ${b.recruitCost}냥이 없다.`;
  return null;
}

/** 수련을 막는 까닭 (봇도 쓴다) */
export function trainBlock(ctx: Ctx): string | null {
  const o = ctx.s.ownSect;
  const b = ctx.c.balance.sectManage;
  if (!o) return '이끄는 문파가 없다.';
  if (!atHq(ctx, o)) return '수련은 본산에서 시킨다.';
  if (ctx.s.player.flags.includes(trainFlag(ctx))) return '오늘은 이미 수련을 시켰다.';
  if (!idle(o).length) return '수련할 문도가 없다.';
  if (o.treasury < b.trainCost) return `금고에 수련비 ${b.trainCost}냥이 없다.`;
  return null;
}

/** 지금 보낼 수 있는 임무 번호들 (봇도 쓴다) */
export function dispatchable(ctx: Ctx): number[] {
  const o = ctx.s.ownSect;
  if (!o) return [];
  const free = idle(o).length;
  return ctx.c.missions.flatMap((m, i) => (m.members <= free ? [i] : []));
}

/** 비어 있는 가장 작은 `<prefix><k>` */
function nextId(prefix: string, used: readonly string[]): string {
  let k = 1;
  while (used.includes(`${prefix}${k}`)) k += 1;
  return `${prefix}${k}`;
}

function view(ctx: Ctx, o: OwnSect): void {
  const b = ctx.c.balance.sectManage;
  const hq = ctx.s.world.sites.find((x) => x.id === o.siteId)?.name ?? '?';
  const nextSettle = Math.max(0, o.lastSettleDay + b.settleEvery - ctx.s.day);
  ctx.say(
    `문파 「${o.name}」 — 본산 ${hq} · 금고 ${o.treasury}냥`,
    `다음 정산 ${nextSettle}일 뒤 · 주 수입 ${weeklyIncome(ctx, o)}냥 · 주 녹봉 ${weeklyWage(ctx, o)}냥`,
    `문도 ${o.members.length}/${b.maxMembers}명`,
  );
  o.members.forEach((m, i) => {
    const job = o.missions.find((x) => x.id === m.missionId);
    const doing = job
      ? `임무 「${ctx.c.missions.find((x) => x.id === job.missionId)?.name ?? '?'}」 ${Math.max(0, job.dueDay - ctx.s.day)}일 남음`
      : '대기';
    ctx.say(
      `  ${i + 1}. ${m.name} · ${realmFor(ctx.c, m.exp).name} · 충성 ${m.loyalty} · ${doing}`,
    );
  });
  ctx.say('임무');
  ctx.c.missions.forEach((m, i) => {
    const odds = Math.round(missionOdds(ctx, m, pickMembers(o, m)) * 100);
    const gain = m.influence ? ` · 영향력 +${m.influence}` : '';
    ctx.say(
      `  ${i + 1}. 「${m.name}」 문도 ${m.members}명 · ${m.days}일 · 성공 ${odds}% · 보상 ${m.silver}냥${gain}`,
    );
  });
  ctx.say(
    `명령: 경영 모집(${b.recruitCost}냥, 본산) · 경영 수련(${b.trainCost}냥, 본산, 하루 한 번) · 경영 파견 [임무 번호]`,
  );
}

function recruit(ctx: Ctx, o: OwnSect): void {
  const why = recruitBlock(ctx);
  if (why) return ctx.say(why);
  const b = ctx.c.balance.sectManage;
  const id = nextId(
    'm',
    o.members.map((m) => m.id),
  );
  const name = npcName(new Rng(Rng.hashSeed(`${ctx.s.seed}:member:${o.name}:${id}`)), ctx.c);
  o.treasury -= b.recruitCost;
  o.members.push({
    id,
    name,
    exp: 0,
    loyalty: b.startLoyalty,
    joinedDay: ctx.s.day,
    missionId: null,
  });
  ctx.say(`${name}이(가) 「${o.name}」의 문하에 들었다. (금고 ${o.treasury}냥)`);
}

function train(ctx: Ctx, o: OwnSect): void {
  const why = trainBlock(ctx);
  if (why) return ctx.say(why);
  const b = ctx.c.balance.sectManage;
  o.treasury -= b.trainCost;
  ctx.s.player.flags.push(trainFlag(ctx));
  const pupils = idle(o);
  for (const m of pupils) m.exp += b.trainExp;
  ctx.say(
    `문도 ${pupils.length}명이 연무장에서 땀을 흘렸다. 수위 +${b.trainExp}. (금고 ${o.treasury}냥)`,
  );
}

function dispatch(ctx: Ctx, o: OwnSect, index: number): void {
  const mission = ctx.c.missions[index];
  if (!mission) return ctx.say('그런 임무 번호가 아니다. 경영으로 임무를 확인한다.');
  const team = pickMembers(o, mission);
  if (team.length < mission.members)
    return ctx.say(`「${mission.name}」에는 대기 중인 문도 ${mission.members}명이 필요하다.`);
  const id = nextId(
    'ms',
    o.missions.map((x) => x.id),
  );
  for (const m of team) m.missionId = id;
  o.missions.push({
    id,
    missionId: mission.id,
    memberIds: team.map((m) => m.id),
    startDay: ctx.s.day,
    dueDay: ctx.s.day + mission.days,
  });
  ctx.say(
    `${team.map((m) => m.name).join('·')}이(가) 「${mission.name}」에 나섰다. ${mission.days}일 뒤 돌아온다. (성공 ${Math.round(missionOdds(ctx, mission, team) * 100)}%)`,
  );
}

export function manage(ctx: Ctx, action: ManageAction, index?: number): void {
  const o = ctx.s.ownSect;
  if (!o) return ctx.say('이끄는 문파가 없다. 창파 이끌기로 세운다.');
  switch (action) {
    case 'view':
      return view(ctx, o);
    case 'recruit':
      return recruit(ctx, o);
    case 'train':
      return train(ctx, o);
    case 'dispatch':
      return dispatch(ctx, o, index ?? -1);
  }
}
