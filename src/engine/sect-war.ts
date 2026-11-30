/**
 * 지휘 전쟁 (M18.5): 세력이 내 문파의 영향권 마을을 넘본다.
 * 문도를 배치(`경영 배치`)하면 자정마다 형세를 판정하고, 기한에 영향권·문도가 바뀐다.
 * 플레이어는 다툼 마을에서 `경영 결전`으로 적 세력 고수들과 직접 싸울 수 있다(M16 무리 전투).
 */
import { getFaction } from '../content/lookup.js';
import { Rng } from '../core/rng.js';
import { siteAt } from '../world/generate.js';
import { startCombat } from './combat.js';
import type { Ctx } from './context.js';
import { FAMILY_SECT_ID } from './family.js';
import { npcFoe } from './npc.js';
import { gainInfluence } from './sect-manage.js';
import type { FactionState, OwnSect } from './state.js';

type War = NonNullable<OwnSect['war']>;

/** 배치된 문도의 missionId 표지 */
export const WAR_ID = 'war';

const fname = (ctx: Ctx, id: string) => getFaction(ctx.c, id).name;
const siteName = (ctx: Ctx, id: string) => ctx.s.world.sites.find((x) => x.id === id)?.name ?? '?';
const deployed = (o: OwnSect) => o.members.filter((m) => m.missionId === WAR_ID);
const ongoing = (o: OwnSect | null): War | null => (o?.war && !o.war.done ? o.war : null);

/** 다툼 마을: 영향력이 가장 큰 마을 (같으면 앞) */
function contested(o: OwnSect): string {
  let best = o.influence[0];
  for (const x of o.influence) if (best && x.amount > best.amount) best = x;
  return best?.siteId ?? o.siteId;
}

/** 넘보는 세력: 관부·가문 문파·내 사문을 뺀 세력 중 본거지가 그 마을에서 가장 가까운 세력 */
export function warEnemy(ctx: Ctx, siteId: string): FactionState | null {
  const town = ctx.s.world.sites.find((x) => x.id === siteId);
  if (!town) return null;
  const mine = ctx.s.player.sect?.factionId;
  let best: { f: FactionState; d: number } | null = null;
  for (const f of ctx.s.factions) {
    if (f.id === FAMILY_SECT_ID || f.id === mine) continue;
    if (getFaction(ctx.c, f.id).kind === 'government') continue;
    const hq = ctx.s.world.sites.find((x) => x.kind === 'hq' && x.factionId === f.id);
    if (!hq) continue;
    const d = Math.abs(hq.x - town.x) + Math.abs(hq.y - town.y);
    if (!best || d < best.d) best = { f, d };
  }
  return best?.f ?? null;
}

/** 전쟁을 연다 (조건은 부르는 쪽이 본다) */
export function startSectWar(ctx: Ctx): void {
  const o = ctx.s.ownSect;
  if (!o) return;
  const siteId = contested(o);
  const enemy = warEnemy(ctx, siteId);
  if (!enemy) return;
  const b = ctx.c.balance.sectWar;
  o.war = {
    factionId: enemy.id,
    siteId,
    startDay: ctx.s.day,
    endDay: ctx.s.day + b.days,
    score: 0,
    done: false,
    won: null,
    duel: false,
  };
  ctx.say(
    `⚑ ${fname(ctx, enemy.id)}이(가) 「${o.name}」의 영향권 ${siteName(ctx, siteId)}을(를) 넘본다 — ${b.days}일 뒤 승부가 난다. 경영 배치로 문도를 보낸다.`,
  );
}

function shouldStart(ctx: Ctx, o: OwnSect): boolean {
  const b = ctx.c.balance.sectWar;
  if (ctx.s.day - o.foundedDay < b.minDays) return false;
  if (o.war && (!o.war.done || ctx.s.day - o.war.endDay < b.cooldown)) return false;
  const roll = new Rng(Rng.hashSeed(`${ctx.s.seed}:sectwar:${ctx.s.day}`)).next();
  return roll < b.chance;
}

/** 하루 판정 (world 난수): 형세가 기울고, 배치 문도가 전사할 수 있다 */
function progress(ctx: Ctx, o: OwnSect, war: War): void {
  const b = ctx.c.balance.sectWar;
  const rng = ctx.rng('world');
  const foe = ctx.s.factions.find((f) => f.id === war.factionId);
  const ours = deployed(o).reduce((t, m) => t + b.memberBase + m.exp * b.strengthPerExp, 0);
  const theirs = (foe?.power ?? 0) * b.enemyScale;
  war.score += ((ours - theirs) / Math.max(1, ours + theirs)) * 10 + rng.int(-5, 5);
  const fallen = deployed(o).filter(() => rng.chance(b.casualty));
  if (fallen.length) {
    const ids = new Set(fallen.map((m) => m.id));
    o.members = o.members.filter((m) => !ids.has(m.id));
    ctx.say(
      `⚑ ${fallen.map((m) => m.name).join('·')}이(가) ${siteName(ctx, war.siteId)} 싸움에서 전사했다.`,
    );
  }
  if (ctx.s.day >= war.endDay) endSectWar(ctx, o, war, foe);
}

function endSectWar(ctx: Ctx, o: OwnSect, war: War, foe: FactionState | undefined): void {
  const b = ctx.c.balance.sectWar;
  const sb = ctx.c.balance.sectManage;
  const back = deployed(o);
  for (const m of back) m.missionId = null;
  war.done = true;
  war.won = war.score >= 0;
  const town = siteName(ctx, war.siteId);
  const enemy = fname(ctx, war.factionId);
  if (war.won) {
    const now = gainInfluence(o, war.siteId, b.winInfluence);
    if (foe) foe.power = Math.max(ctx.c.balance.factionMinPower, foe.power - b.powerLoss);
    for (const m of back) {
      m.exp += b.warExp;
      m.loyalty = Math.min(100, m.loyalty + sb.successLoyalty);
    }
    ctx.say(`⚑ 「${o.name}」 승리 — ${enemy}을(를) ${town}에서 몰아냈다. (영향력 ${now})`);
  } else {
    const at = o.influence.find((x) => x.siteId === war.siteId);
    if (at) at.amount = Math.max(0, at.amount - b.loseInfluence);
    for (const m of o.members) m.loyalty = Math.max(0, m.loyalty - sb.failLoyalty);
    ctx.say(
      `⚑ 「${o.name}」 패배 — ${town}이(가) ${enemy}의 손에 넘어갔다. (영향력 ${at?.amount ?? 0}, 충성 −${sb.failLoyalty})`,
    );
  }
}

/** 자정 (`dailyOwnSect` 앞머리): 전쟁 중이면 판정, 아니면 시작 판정(해시) */
export function dailySectWar(ctx: Ctx): void {
  const o = ctx.s.ownSect;
  if (!o) return;
  const war = ongoing(o);
  if (war) return progress(ctx, o, war);
  if (shouldStart(ctx, o)) startSectWar(ctx);
}

/** `경영 배치`: 대기 문도 전부를 전쟁에 */
export function deploy(ctx: Ctx, o: OwnSect): void {
  const war = ongoing(o);
  if (!war) return ctx.say('지금은 전쟁이 없다.');
  // shortcut: 대기 문도 전부만 보낸다(고르기·철수 없음), 손맛이 필요해지면 `경영 배치 [문도…]`
  const free = o.members.filter((m) => m.missionId === null);
  if (!free.length) return ctx.say('배치할 대기 문도가 없다.');
  for (const m of free) m.missionId = WAR_ID;
  ctx.say(
    `${free.map((m) => m.name).join('·')} ${free.length}명이 ${siteName(ctx, war.siteId)}으로 나섰다. (배치 ${deployed(o).length}명)`,
  );
}

/** `경영 결전`: 다툼 마을에서 적 세력 고수들과 무리 전투 (한 전쟁에 한 번) */
export function duel(ctx: Ctx, o: OwnSect): void {
  const war = ongoing(o);
  if (!war) return ctx.say('지금은 전쟁이 없다.');
  if (war.duel) return ctx.say('이번 전쟁의 결전은 이미 치렀다.');
  if (siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.id !== war.siteId)
    return ctx.say(`결전은 다툼 마을 ${siteName(ctx, war.siteId)}에서 벌인다.`);
  const foes = ctx.s.npcs
    .filter((n) => n.alive && n.factionId === war.factionId)
    .sort((a, b) => b.exp - a.exp || a.id.localeCompare(b.id))
    .slice(0, ctx.c.balance.storyGroups.maxFoes)
    .map((n) => npcFoe(n, ctx.c));
  const [lead, ...rest] = foes;
  if (!lead) return ctx.say(`${fname(ctx, war.factionId)}에 맞설 고수가 남아 있지 않다.`);
  war.duel = true;
  ctx.say(
    `⚔ ${fname(ctx, war.factionId)}의 고수들이 ${siteName(ctx, war.siteId)}에 모였다. 결전이다.`,
  );
  startCombat(ctx, lead, { reinforcements: rest });
  if (ctx.s.combat) ctx.s.combat.sectWar = true;
}

/** 결전에서 마지막 적을 쓰러뜨렸다 (`victory`가 부른다) */
export function duelWon(ctx: Ctx): void {
  const war = ongoing(ctx.s.ownSect);
  if (!war) return;
  war.score += ctx.c.balance.sectWar.duelScore;
  ctx.say(`⚑ 결전에서 이겼다. ${siteName(ctx, war.siteId)}의 형세가 크게 기운다.`);
}

/** `경영` 화면의 전쟁 줄 */
export function sectWarLines(ctx: Ctx, o: OwnSect): string[] {
  const war = ongoing(o);
  if (!war) return [];
  const left = Math.max(0, war.endDay - ctx.s.day);
  return [
    `전쟁: ${fname(ctx, war.factionId)} — 영향권 ${siteName(ctx, war.siteId)} · ${left}일 남음 · 형세 ${war.score >= 0 ? '우세' : '열세'} · 배치 ${deployed(o).length}명${war.duel ? ' · 결전 치름' : ''}`,
  ];
}
