/** 문파 경영 (M18.2): `경영` 화면·모집·수련·파견, 자정의 임무 결과와 주 정산. */
import { realmFor } from '../content/lookup.js';
import type { Facility, FacilityEffect, Mission } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import { siteAt } from '../world/generate.js';
import type { ManageAction } from './commands.js';
import type { Ctx } from './context.js';
import { remember } from './bonds.js';
import { createNpc, nextNpcId, npcName, rollNpcGear } from './npc.js';
import {
  declare,
  deploy,
  duel,
  dailySectWar,
  sectAlignment,
  sectWarLines,
  WAR_ID,
} from './sect-war.js';
import type { OwnSect } from './state.js';

type Member = OwnSect['members'][number];

const atHq = (ctx: Ctx, o: OwnSect) =>
  siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.id === o.siteId;
/** 부상 중인가 (injuredUntil이 오늘보다 뒤) */
export const injured = (m: Member, day: number) => (m.injuredUntil ?? 0) > day;
/** 쉬는 문도: 임무·배치가 없고 다치지 않고 동행 중이 아님. 파견·수련·배치가 쓴다 */
export const readyMembers = (
  o: OwnSect,
  day: number,
  companions: readonly { npcId: string }[] = [],
) =>
  o.members.filter(
    (m) => m.missionId === null && !injured(m, day) && !companions.some((c) => c.npcId === m.npcId),
  );
const ready = (ctx: Ctx, o: OwnSect) => readyMembers(o, ctx.s.day, ctx.s.player.companions);
const trainFlag = (ctx: Ctx) => `sect-train:${ctx.s.day}`;

/** 보낼 문도: 대기 중인 문도를 수위 높은 순(같으면 id 순)으로 */
function pickMembers(ctx: Ctx, o: OwnSect, mission: Mission): Member[] {
  return ready(ctx, o)
    .sort((a, b) => b.exp - a.exp || a.id.localeCompare(b.id))
    .slice(0, mission.members);
}

/** 지은 시설들의 효과 합. 데이터에 없는 id는 효과 없음 */
// shortcut: 데이터에서 사라진 시설 id는 조용히 무시 — 시설 id는 지우지 않는 규칙이라 생기지 않음
export function facilityBonus(ctx: Ctx, o: OwnSect, key: FacilityEffect): number {
  return o.facilities.reduce(
    (t, id) => t + (ctx.c.facilities.find((f) => f.id === id)?.effects[key] ?? 0),
    0,
  );
}
const maxMembers = (ctx: Ctx, o: OwnSect) =>
  ctx.c.balance.sectManage.maxMembers + facilityBonus(ctx, o, 'maxMembers');
const trainExp = (ctx: Ctx, o: OwnSect) =>
  ctx.c.balance.sectManage.trainExp + facilityBonus(ctx, o, 'trainExp');

/** 성공률: 기본 + 평균 수위 × oddsPerExp + 시설, 최대 0.95 */
export function missionOdds(ctx: Ctx, mission: Mission, members: readonly Member[]): number {
  const avg = members.length ? members.reduce((t, m) => t + m.exp, 0) / members.length : 0;
  const o = ctx.s.ownSect;
  const bonus = o ? facilityBonus(ctx, o, 'missionOdds') : 0;
  return Math.min(0.95, mission.odds + avg * ctx.c.balance.sectManage.oddsPerExp + bonus);
}

export function weeklyIncome(ctx: Ctx, o: OwnSect): number {
  const total = o.influence.reduce((t, x) => t + x.amount, 0);
  return (
    Math.floor(total * ctx.c.balance.sectManage.incomePerInfluence) +
    facilityBonus(ctx, o, 'income')
  );
}
export const weeklyWage = (ctx: Ctx, o: OwnSect) =>
  o.members.length * Math.max(0, ctx.c.balance.sectManage.wage - facilityBonus(ctx, o, 'wage'));

/** 모집을 막는 까닭 (봇도 쓴다) */
export function recruitBlock(ctx: Ctx): string | null {
  const o = ctx.s.ownSect;
  const b = ctx.c.balance.sectManage;
  if (!o) return '이끄는 문파가 없다.';
  if (!atHq(ctx, o)) return '문도는 본산에서 모은다.';
  if (o.members.length >= maxMembers(ctx, o)) return `문도가 이미 ${maxMembers(ctx, o)}명이다.`;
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
  if (!ready(ctx, o).length) return '수련할 문도가 없다.';
  if (o.treasury < b.trainCost) return `금고에 수련비 ${b.trainCost}냥이 없다.`;
  return null;
}

/** index번 시설 건설을 막는 까닭 (봇도 쓴다) */
export function buildBlock(ctx: Ctx, index: number): string | null {
  const o = ctx.s.ownSect;
  const f = ctx.c.facilities[index];
  if (!o) return '이끄는 문파가 없다.';
  if (!f) return '그런 시설 번호가 아니다. 경영으로 시설을 확인한다.';
  if (o.facilities.includes(f.id)) return `「${f.name}」은(는) 이미 지었다.`;
  if (!atHq(ctx, o)) return '시설은 본산에 짓는다.';
  if (o.treasury < f.cost) return `금고에 「${f.name}」 지을 ${f.cost}냥이 없다.`;
  return null;
}

/** 효과를 글자로: "수련 +15 · 임무 +5%" */
function effectText(f: Facility): string {
  const e = f.effects;
  return [
    e.trainExp && `수련 +${e.trainExp}`,
    e.missionOdds && `임무 +${Math.round(e.missionOdds * 100)}%`,
    e.income && `주 수입 +${e.income}냥`,
    e.wage && `녹봉 −${e.wage}냥`,
    e.maxMembers && `정원 +${e.maxMembers}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 지금 보낼 수 있는 임무 번호들 (봇도 쓴다) */
export function dispatchable(ctx: Ctx): number[] {
  const o = ctx.s.ownSect;
  if (!o) return [];
  const free = ready(ctx, o).length;
  return ctx.c.missions.flatMap((m, i) => (m.members <= free ? [i] : []));
}

/** 비어 있는 가장 작은 `<prefix><k>` */
function nextId(prefix: string, used: readonly string[]): string {
  let k = 1;
  while (used.includes(`${prefix}${k}`)) k += 1;
  return `${prefix}${k}`;
}

/** 마을 영향력 +amount (최대 100). 오른 뒤 값을 돌려준다 */
export function gainInfluence(o: OwnSect, siteId: string, amount: number): number {
  const at = o.influence.find((x) => x.siteId === siteId);
  if (at) at.amount = Math.min(100, at.amount + amount);
  else if (amount) o.influence.push({ siteId, amount: Math.min(100, amount) });
  return o.influence.find((x) => x.siteId === siteId)?.amount ?? 0;
}

/** M18.3: 이끄는 동안 의뢰를 마치면 의뢰를 건 마을에 이름이 퍼진다 (길 지키기는 더) */
export function questInfluence(ctx: Ctx, siteId: string, guard: boolean): void {
  const o = ctx.s.ownSect;
  const b = ctx.c.balance.trade;
  if (!o) return;
  const now = gainInfluence(o, siteId, guard ? b.guardInfluence : b.questInfluence);
  const town = ctx.s.world.sites.find((x) => x.id === siteId)?.name ?? '?';
  ctx.say(`「${o.name}」의 이름이 ${town}에 퍼졌다. (영향력 ${now})`);
}

function view(ctx: Ctx, o: OwnSect): void {
  const b = ctx.c.balance.sectManage;
  const hq = ctx.s.world.sites.find((x) => x.id === o.siteId)?.name ?? '?';
  const nextSettle = Math.max(0, o.lastSettleDay + b.settleEvery - ctx.s.day);
  ctx.say(
    `문파 「${o.name}」 (${sectAlignment(ctx)}) — 본산 ${hq} · 금고 ${o.treasury}냥`,
    `다음 정산 ${nextSettle}일 뒤 · 주 수입 ${weeklyIncome(ctx, o)}냥 · 주 녹봉 ${weeklyWage(ctx, o)}냥`,
    `영향권: ${o.influence.map((x) => `${ctx.s.world.sites.find((t) => t.id === x.siteId)?.name ?? '?'} ${x.amount}`).join(' · ') || '없음'}`,
    ...sectWarLines(ctx, o),
    `문도 ${o.members.length}/${maxMembers(ctx, o)}명`,
  );
  o.members.forEach((m, i) => {
    const job = o.missions.find((x) => x.id === m.missionId);
    const doing = ctx.s.player.companions.some((c) => c.npcId === m.npcId)
      ? '동행 중'
      : m.missionId === null && injured(m, ctx.s.day)
        ? `부상 ${(m.injuredUntil ?? 0) - ctx.s.day}일`
        : m.missionId === WAR_ID
          ? '전쟁 배치'
          : job
            ? `임무 「${ctx.c.missions.find((x) => x.id === job.missionId)?.name ?? '?'}」 ${Math.max(0, job.dueDay - ctx.s.day)}일 남음`
            : '대기';
    const chief = m.npcId ? ' · 수제자' : '';
    ctx.say(
      `  ${i + 1}. ${m.name}${chief} · ${realmFor(ctx.c, m.exp).name} · 충성 ${m.loyalty} · ${doing}`,
    );
  });
  ctx.say('임무');
  ctx.c.missions.forEach((m, i) => {
    const odds = Math.round(missionOdds(ctx, m, pickMembers(ctx, o, m)) * 100);
    const gain = m.influence ? ` · 영향력 +${m.influence}` : '';
    const risk = m.risk ? ` · 실패 시 사망 ${Math.round(m.risk * 100)}%` : '';
    ctx.say(
      `  ${i + 1}. 「${m.name}」 문도 ${m.members}명 · ${m.days}일 · 성공 ${odds}% · 보상 ${m.silver}냥${gain}${risk}`,
    );
  });
  ctx.say('시설');
  ctx.c.facilities.forEach((f, i) => {
    const state = o.facilities.includes(f.id) ? ' (지음)' : ` · ${f.cost}냥`;
    ctx.say(`  ${i + 1}. ${f.name}${state} · ${effectText(f)}`);
  });
  ctx.say(
    `명령: 경영 모집(${b.recruitCost}냥, 본산) · 경영 수련(${b.trainCost}냥, 본산, 하루 한 번) · 경영 파견 [임무 번호] [문도 번호…] · 경영 건설 [시설 번호](본산) · 경영 헌납·인출 [냥](본산, 인출은 충성 −${b.withdrawLoyalty}) · 경영 수제자 [문도 번호](본산, ${b.maxChiefs}명까지) · 경영 선전포고(남의 마을, ${ctx.c.balance.sectWar.declareCost}냥)${o.war && !o.war.done ? ' · 경영 배치 · 경영 결전(다툼 마을)' : ''}`,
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
  const pupils = ready(ctx, o);
  const gain = trainExp(ctx, o);
  for (const m of pupils) m.exp += gain;
  syncChiefs(ctx, o);
  ctx.say(
    `문도 ${pupils.length}명이 연무장에서 땀을 흘렸다. 수위 +${gain}. (금고 ${o.treasury}냥)`,
  );
}

/** 고른 문도 번호(0부터) → 문도. 틀리면 까닭 */
function chosenTeam(ctx: Ctx, o: OwnSect, mission: Mission, picks: readonly number[]) {
  if (picks.length !== mission.members)
    return `「${mission.name}」에는 문도 ${mission.members}명을 고른다.`;
  if (new Set(picks).size !== picks.length) return '같은 문도를 두 번 골랐다.';
  const team = picks.map((i) => o.members[i]);
  if (team.some((m) => !m)) return '그런 문도 번호가 아니다. 경영으로 문도를 확인한다.';
  const free = ready(ctx, o);
  const busy = team.find((m) => !free.includes(m!));
  if (busy) return `${busy.name}은(는) 대기 중이 아니다.`;
  return team as Member[];
}

function dispatch(ctx: Ctx, o: OwnSect, index: number, picks?: readonly number[]): void {
  const mission = ctx.c.missions[index];
  if (!mission) return ctx.say('그런 임무 번호가 아니다. 경영으로 임무를 확인한다.');
  const chosen = picks ? chosenTeam(ctx, o, mission, picks) : pickMembers(ctx, o, mission);
  if (typeof chosen === 'string') return ctx.say(chosen);
  const team = chosen;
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

function build(ctx: Ctx, o: OwnSect, index: number): void {
  const why = buildBlock(ctx, index);
  if (why) return ctx.say(why);
  const f = ctx.c.facilities[index]!;
  o.treasury -= f.cost;
  o.facilities.push(f.id);
  ctx.say(`본산에 「${f.name}」을(를) 지었다. ${effectText(f)}. (금고 ${o.treasury}냥)`);
}

/** 헌납(주인공 → 금고)·인출(금고 → 주인공, 문도 충성 −withdrawLoyalty). 본산에서만 */
function moveSilver(ctx: Ctx, o: OwnSect, amount: number, out: boolean): void {
  if (!atHq(ctx, o)) return ctx.say('금고는 본산에 있다.');
  const p = ctx.s.player;
  if (out ? o.treasury < amount : p.silver < amount)
    return ctx.say(out ? `금고에 ${amount}냥이 없다.` : `가진 은자가 ${amount}냥이 안 된다.`);
  o.treasury += out ? -amount : amount;
  p.silver += out ? amount : -amount;
  if (!out)
    return ctx.say(`은자 ${amount}냥을 「${o.name}」의 금고에 넣었다. (금고 ${o.treasury}냥)`);
  const loss = ctx.c.balance.sectManage.withdrawLoyalty;
  for (const m of o.members) m.loyalty = Math.max(0, m.loyalty - loss);
  ctx.say(
    `금고에서 ${amount}냥을 꺼냈다. 문도들이 수군댄다. 충성 −${loss}. (금고 ${o.treasury}냥)`,
  );
}

export function manage(
  ctx: Ctx,
  action: ManageAction,
  index?: number,
  members?: readonly number[],
  amount = 0,
): void {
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
      return dispatch(ctx, o, index ?? -1, members);
    case 'deploy':
      return deploy(ctx, o);
    case 'duel':
      return duel(ctx, o);
    case 'build':
      return build(ctx, o, index ?? -1);
    case 'donate':
    case 'withdraw':
      return moveSilver(ctx, o, amount, action === 'withdraw');
    case 'chief':
      return appoint(ctx, o, index ?? -1);
    case 'declare':
      return declare(ctx, o);
  }
}

/** 문도의 강호 인물 (수제자가 아니면 undefined) */
const chiefOf = (ctx: Ctx, m: Member) =>
  m.npcId ? ctx.s.npcs.find((n) => n.id === m.npcId) : undefined;

/** 죽은 문도가 수제자였으면 그 인물도 죽는다 */
export function fallChiefs(ctx: Ctx, dead: readonly Member[]): void {
  for (const m of dead) {
    const n = chiefOf(ctx, m);
    if (n) n.alive = false;
  }
}

/** `경영 수제자 N`: 본산에서 문도 하나를 강호 인물로 (시드·문파·문도 id 해시, world 난수 안 씀) */
function appoint(ctx: Ctx, o: OwnSect, index: number): void {
  const b = ctx.c.balance.sectManage;
  const m = o.members[index];
  if (!m) return ctx.say('그런 문도 번호가 아니다. 경영으로 문도를 확인한다.');
  if (m.npcId) return ctx.say(`${m.name}은(는) 이미 수제자다.`);
  if (!atHq(ctx, o)) return ctx.say('수제자는 본산에서 정한다.');
  if (o.members.filter((x) => x.npcId).length >= b.maxChiefs)
    return ctx.say(`수제자는 ${b.maxChiefs}명까지다.`);
  const rng = new Rng(Rng.hashSeed(`${ctx.s.seed}:chief:${o.name}:${m.id}`));
  const id = nextNpcId(ctx.s.npcs);
  const p = ctx.s.player;
  const npc = createNpc(rng, ctx.c, id, null, p, ctx.s.world);
  Object.assign(npc, {
    name: m.name,
    x: p.x,
    y: p.y,
    exp: m.exp,
    honor: Math.max(-1, Math.min(1, p.virtue / 100)),
    relation: m.loyalty,
    met: true,
    goalKind: 'train',
    goalSiteId: null,
    goalDays: 0,
  });
  npc.gear = rollNpcGear(ctx.s.seed, npc, ctx.c);
  ctx.s.npcs.push(npc);
  m.npcId = id;
  ctx.say(
    `${m.name}을(를) 「${o.name}」의 수제자로 세웠다. 이제 강호에 이름이 오른다. (대화·제자·동행 가능)`,
  );
}

/** 자정·수련 뒤: 수제자의 문도·인물 수위를 큰 쪽으로 맞추고, 죽은 인물은 문도에서 뺀다 */
function syncChiefs(ctx: Ctx, o: OwnSect): void {
  const lost: Member[] = [];
  for (const m of o.members) {
    const n = chiefOf(ctx, m);
    if (!n) continue;
    if (!n.alive) {
      lost.push(m);
      continue;
    }
    m.exp = n.exp = Math.max(m.exp, n.exp);
  }
  if (lost.length) removeMembers(o, lost);
  for (const m of lost) ctx.say(`수제자 ${m.name}을(를) 잃었다.`);
}

/** 문도를 명단과 임무에서 뺀다 */
function removeMembers(o: OwnSect, gone: readonly Member[]): void {
  const ids = new Set(gone.map((m) => m.id));
  o.members = o.members.filter((m) => !ids.has(m.id));
  for (const job of o.missions) job.memberIds = job.memberIds.filter((id) => !ids.has(id));
  o.missions = o.missions.filter((job) => job.memberIds.length > 0);
}

/** 자정 1: 기한이 된 임무를 판정한다 (임무가 있을 때만 world 난수를 쓴다) */
function resolveMissions(ctx: Ctx, o: OwnSect): void {
  const b = ctx.c.balance.sectManage;
  for (const job of o.missions.filter((x) => x.dueDay <= ctx.s.day)) {
    const mission = ctx.c.missions.find((x) => x.id === job.missionId);
    const team = o.members.filter((m) => job.memberIds.includes(m.id));
    for (const m of team) m.missionId = null;
    // shortcut: 데이터에서 사라진 임무는 결과 없이 돌아온다 — 임무 id는 지우지 않는 규칙이라 생기지 않음
    if (!mission) continue;
    const won = ctx.rng('world').chance(missionOdds(ctx, mission, team));
    const names = team.map((m) => m.name).join('·');
    if (won) {
      o.treasury += mission.silver;
      gainInfluence(o, o.siteId, mission.influence);
      for (const m of team) {
        m.exp += mission.exp;
        m.loyalty = Math.min(100, m.loyalty + b.successLoyalty);
      }
      ctx.say(`⚑ 「${mission.name}」 성공 — ${names}이(가) 돌아왔다. 금고 +${mission.silver}냥.`);
    } else {
      for (const m of team) m.loyalty = Math.max(0, m.loyalty - b.failLoyalty);
      ctx.say(
        `⚑ 「${mission.name}」 실패 — ${names}이(가) 빈손으로 돌아왔다. 충성 −${b.failLoyalty}.`,
      );
      failToll(ctx, o, mission, team);
    }
  }
  o.missions = o.missions.filter((x) => x.dueDay > ctx.s.day);
}

/** 실패한 임무의 대가: 문도마다 risk로 죽고, 살면 injuryChance로 다친다 (world 난수) */
function failToll(ctx: Ctx, o: OwnSect, mission: Mission, team: readonly Member[]): void {
  const b = ctx.c.balance.sectManage;
  const rng = ctx.rng('world');
  for (const m of team) {
    if (mission.risk && rng.chance(mission.risk)) {
      o.members = o.members.filter((x) => x !== m);
      fallChiefs(ctx, [m]);
      ctx.say(`${m.name}이(가) 「${mission.name}」에서 목숨을 잃었다.`);
    } else if (rng.chance(b.injuryChance)) {
      m.injuredUntil = ctx.s.day + b.injuryDays;
      ctx.say(`${m.name}이(가) 다쳤다. ${b.injuryDays}일 쉰다.`);
    }
  }
}

/** 자정 2: settleEvery일마다 영향력 수입을 받고 녹봉을 준다. 충성 0인 문도는 떠난다. */
function settle(ctx: Ctx, o: OwnSect): void {
  const b = ctx.c.balance.sectManage;
  if (ctx.s.day - o.lastSettleDay < b.settleEvery) return;
  o.lastSettleDay = ctx.s.day;
  const income = weeklyIncome(ctx, o);
  const wage = weeklyWage(ctx, o);
  const paid = o.treasury + income >= wage;
  o.treasury = Math.max(0, o.treasury + income - wage);
  for (const m of o.members)
    m.loyalty = paid
      ? Math.min(100, m.loyalty + b.paidLoyalty)
      : Math.max(0, m.loyalty - b.unpaidLoyalty);
  ctx.say(
    `⚑ 문파 정산 — 수입 ${income}냥 · 녹봉 ${wage}냥${paid ? '' : ' (체불, 충성 −' + b.unpaidLoyalty + ')'} · 금고 ${o.treasury}냥`,
  );
  const gone = o.members.filter((m) => m.loyalty <= 0);
  if (!gone.length) return;
  removeMembers(o, gone);
  ctx.say(`${gone.map((m) => m.name).join('·')}이(가) 「${o.name}」을(를) 떠났다.`);
  // 떠난 수제자는 원한을 품은 낭인이 된다 (연결이 끊겨 moveNpcs가 움직인다)
  for (const m of gone) {
    const n = chiefOf(ctx, m);
    if (n?.alive) remember(ctx, n, 'grudge', b.chiefGrudge, `「${o.name}」에서 등을 돌리고 떠났다`);
  }
}

/** 자정 (worldsim의 하루 틱 끝): 지휘 전쟁 → 임무 결과 → 주 정산 */
export function dailyOwnSect(ctx: Ctx): void {
  const o = ctx.s.ownSect;
  if (!o) return;
  dailySectWar(ctx);
  resolveMissions(ctx, o);
  settle(ctx, o);
  syncChiefs(ctx, o);
}
