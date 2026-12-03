import { isCompanion } from './companions.js';
import { getFaction } from '../content/lookup.js';
import type { Ctx } from './context.js';
import { factionLeaderName } from './npc.js';
import { activeWars, postWarQuests } from './quests.js';
import type { FactionState, WorldEvent } from './state.js';
import {
  announce,
  blank,
  fname,
  newEvent,
  relation,
  setRelation,
  siteName,
} from './events-util.js';
import { currentTournament, tournamentTick } from './tournament.js';

/**
 * 강호의 사건 (M9): 전쟁·동맹·장문인 교체·멸문·무림대회.
 * 세력값·관계로 `world` 스트림에서 일어나고, 일어나면 플레이어에게 "강호 소식"으로 알린다.
 * 빈도·규모는 data/balance.json.
 */

/** 전쟁은 한 번에 하나만 (판이 읽히도록) */
const MAX_WARS = 1;
/** 멸문한 세력은 이 기간 동안 다시 전쟁에 휘말리지 않는다 */
const FALL_TRUCE_DAYS = 10;

export function dailyEvents(ctx: Ctx): void {
  progressWars(ctx);
  maybeStartWar(ctx);
  maybeSuccession(ctx);
  tournamentTick(ctx);
  // 끝난 사건은 최근 것만 남긴다 (진행 중인 것은 언제나 남긴다)
  const keep = ctx.c.balance.eventKeep;
  const done = ctx.s.events.filter((e) => e.done);
  if (done.length > keep) {
    const drop = new Set(done.slice(0, done.length - keep));
    ctx.s.events = ctx.s.events.filter((e) => !drop.has(e));
  }
}

// ─── 전쟁·동맹·멸문 ───────────────────────────────────────────

function recentlyFallen(ctx: Ctx, id: string): boolean {
  return ctx.s.events.some(
    (e) => e.kind === 'fall' && e.factions[0] === id && ctx.s.day - e.startDay < FALL_TRUCE_DAYS,
  );
}

function maybeStartWar(ctx: Ctx): void {
  if (activeWars(ctx).length >= MAX_WARS) return;
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  const fs = ctx.s.factions;
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const fa = fs[i];
      const fb = fs[j];
      if (!fa || !fb || relation(fa, fb) > b.warRelation) continue;
      if (recentlyFallen(ctx, fa.id) || recentlyFallen(ctx, fb.id)) continue;
      const ga = getFaction(ctx.c, fa.id);
      const gb = getFaction(ctx.c, fb.id);
      if (!rng.chance(b.warChance * Math.max(ga.aggression, gb.aggression))) continue;
      // 더 호전적인 쪽이 먼저 칼을 뽑는다
      const aFirst =
        ga.aggression > gb.aggression || (ga.aggression === gb.aggression && fa.power >= fb.power);
      const [att, def] = aFirst ? [fa, fb] : [fb, fa];
      startWar(ctx, att, def);
      return;
    }
  }
}

export function startWar(ctx: Ctx, att: FactionState, def: FactionState): WorldEvent {
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  const war = newEvent(ctx, {
    ...blank(ctx),
    kind: 'war',
    factions: [att.id, def.id],
    endDay: ctx.s.day + rng.int(b.warDays[0], b.warDays[1]),
    done: false,
  });
  announce(ctx, ctx.worldText('warStart', { a: fname(ctx, att.id), b: fname(ctx, def.id) }));
  // 한쪽과 가깝고 다른 쪽과 사이가 나쁜 세력이 원군을 보낸다 (한 전쟁에 한 세력까지)
  for (const third of ctx.s.factions) {
    if (third.id === att.id || third.id === def.id) continue;
    const pick = [
      [def, att],
      [att, def],
    ].find(
      ([side, enemy]) =>
        side && enemy && relation(third, side) >= b.allyRelation && relation(third, enemy) <= -30,
    );
    if (!pick || !rng.chance(0.5)) continue;
    const [side, enemy] = pick as [FactionState, FactionState];
    newEvent(ctx, {
      ...blank(ctx),
      kind: 'alliance',
      factions: [third.id, side.id, enemy.id],
      endDay: war.endDay,
      done: false,
    });
    setRelation(third, side, relation(third, side) + 15);
    setRelation(third, enemy, relation(third, enemy) - 10);
    announce(
      ctx,
      ctx.worldText('alliance', {
        ally: fname(ctx, third.id),
        side: fname(ctx, side.id),
        enemy: fname(ctx, enemy.id),
      }),
    );
    break;
  }
  postWarQuests(ctx, war);
  return war;
}

/** 전쟁의 한쪽 힘: 세력값 + 원군 세력값의 절반 */
function sideStrength(ctx: Ctx, war: WorldEvent, side: string): number {
  const power = (id: string) => ctx.s.factions.find((f) => f.id === id)?.power ?? 0;
  const allies = ctx.s.events.filter(
    (e) => e.kind === 'alliance' && !e.done && e.factions[1] === side && e.endDay === war.endDay,
  );
  return power(side) + allies.reduce((sum, e) => sum + power(e.factions[0] ?? '') * 0.5, 0);
}

function progressWars(ctx: Ctx): void {
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  for (const war of activeWars(ctx)) {
    const [aId, dId] = war.factions as [string, string];
    const fa = ctx.s.factions.find((f) => f.id === aId);
    const fd = ctx.s.factions.find((f) => f.id === dId);
    if (!fa || !fd) {
      war.done = true;
      continue;
    }
    const sa = sideStrength(ctx, war, aId);
    const sd = sideStrength(ctx, war, dId);
    war.score += ((sa - sd) / Math.max(1, sa + sd)) * 10 + rng.int(-5, 5);
    for (const f of [fa, fd]) f.power = Math.max(b.factionMinPower, f.power - b.warAttrition);
    if (ctx.s.day >= war.endDay) endWar(ctx, war, fa, fd);
  }
}

function endWar(ctx: Ctx, war: WorldEvent, fa: FactionState, fd: FactionState): void {
  const b = ctx.c.balance;
  const [winner, loser] = war.score >= 0 ? [fa, fd] : [fd, fa];
  winner.power = Math.min(b.factionMaxPower, winner.power + b.warWinGain);
  loser.power = Math.max(b.factionMinPower, loser.power - b.warLoss);
  war.done = true;
  war.winner = winner.id;
  for (const e of ctx.s.events) if (e.kind === 'alliance' && e.endDay === war.endDay) e.done = true;
  announce(
    ctx,
    ctx.worldText('warEnd', {
      winner: fname(ctx, winner.id),
      loser: fname(ctx, loser.id),
      days: war.endDay - war.startDay,
    }),
  );
  const sect = ctx.s.player.sect;
  if (sect?.factionId === winner.id) {
    sect.merit += 5;
    ctx.say(`사문 ${fname(ctx, winner.id)}이(가) 이겼다. 문도로서 공적 +5.`);
  }
  const kind = getFaction(ctx.c, loser.id).kind;
  if (loser.power <= b.fallPower && kind !== 'government') fall(ctx, loser);
  else if (ctx.rng('world').chance(0.5)) succession(ctx, loser);
}

/** 멸문: 세력값이 바닥나고 문도 절반이 죽는다. 본거지는 남아 서서히 다시 일어선다. */
export function fall(ctx: Ctx, f: FactionState): void {
  const b = ctx.c.balance;
  const rng = ctx.rng('world');
  f.power = b.factionMinPower;
  const members = ctx.s.npcs.filter(
    (n) => n.alive && n.factionId === f.id && !isCompanion(ctx, n.id),
  );
  const dead = Math.floor(members.length * b.fallMemberLoss);
  const pool = [...members];
  for (let k = 0; k < dead && pool.length; k++) {
    const [n] = pool.splice(rng.int(0, pool.length - 1), 1);
    if (n) n.alive = false;
  }
  newEvent(ctx, { ...blank(ctx), kind: 'fall', factions: [f.id] });
  announce(ctx, ctx.worldText('fall', { faction: fname(ctx, f.id) }));
  if (ctx.s.player.sect?.factionId === f.id)
    ctx.say('사문이 멸문지화를 입었다. 살아남은 사형제들의 얼굴이 떠오른다.');
  succession(ctx, f);
}

// ─── 장문인 교체 ─────────────────────────────────────────────

function maybeSuccession(ctx: Ctx): void {
  const rng = ctx.rng('world');
  for (const f of ctx.s.factions) {
    if (f.leaderNpcId && !ctx.s.npcs.some((n) => n.id === f.leaderNpcId && n.alive))
      succession(ctx, f);
  }
  for (const f of ctx.s.factions) {
    if (rng.chance(ctx.c.balance.successionChance)) return succession(ctx, f);
  }
}

/** 새 수장이 서면 다른 세력과의 관계가 흔들린다 */
export function succession(ctx: Ctx, f: FactionState): void {
  const rng = ctx.rng('world');
  const shift = ctx.c.balance.successionShift;
  const old = f.leader;
  f.leader = factionLeaderName(ctx.s.seed, f.id, ctx.s.eventSeq + 1, ctx.c);
  delete f.leaderNpcId;
  if (f.leader === old) f.leader = `${old}의 제자 ${f.leader}`;
  for (const other of ctx.s.factions) {
    if (other.id === f.id) continue;
    setRelation(f, other, relation(f, other) + rng.int(-shift, shift));
  }
  newEvent(ctx, { ...blank(ctx), kind: 'succession', factions: [f.id], winner: f.leader });
  announce(ctx, ctx.worldText('succession', { faction: fname(ctx, f.id), leader: f.leader, old }));
}

// ─── 정세 ───────────────────────────────────────────────────

/** '정세' 명령: 진행 중인 사건과 최근의 큰일, 세력의 수장 */
export function newsLines(ctx: Ctx): string[] {
  const lines = ['강호 정세'];
  for (const war of activeWars(ctx)) {
    const [a, d] = war.factions as [string, string];
    const lean =
      Math.abs(war.score) < 10 ? '팽팽하다' : `${fname(ctx, war.score > 0 ? a : d)}이(가) 우세하다`;
    const allies = ctx.s.events
      .filter((e) => e.kind === 'alliance' && !e.done && e.endDay === war.endDay)
      .map((e) => `${fname(ctx, e.factions[0] ?? '')}→${fname(ctx, e.factions[1] ?? '')}`);
    lines.push(
      `  ⚔ 전쟁: ${fname(ctx, a)} 대 ${fname(ctx, d)} — ${war.startDay + 1}일째부터, 전황은 ${lean}${allies.length ? ` · 원군 ${allies.join(', ')}` : ''}`,
    );
  }
  const t = currentTournament(ctx);
  if (t)
    lines.push(`  🏆 무림대회: ${t.startDay + 1}일째 ${siteName(ctx, t.siteId)} ('대회'로 안내)`);
  const recent = ctx.s.events
    .filter((e) => e.done)
    .slice(-5)
    .reverse();
  if (recent.length) lines.push('  최근의 큰일');
  for (const e of recent) lines.push(`    · (${e.startDay + 1}일) ${eventSummary(ctx, e)}`);
  if (lines.length === 1) lines.push('  아직 큰일은 없다. 강호가 숨을 고르고 있다.');
  lines.push('  수장: ' + ctx.s.factions.map((f) => `${fname(ctx, f.id)} ${f.leader}`).join(' · '));
  return lines;
}

function eventSummary(ctx: Ctx, e: WorldEvent): string {
  const n = (i: number) => fname(ctx, e.factions[i] ?? '');
  switch (e.kind) {
    case 'war':
      return `${n(0)}과(와) ${n(1)}의 전쟁 — ${e.winner ? fname(ctx, e.winner) : '?'} 승리`;
    case 'alliance':
      return `${n(0)}이(가) ${n(1)}에 원군`;
    case 'fall':
      return `${n(0)} 멸문지화`;
    case 'succession':
      return `${n(0)}의 새 수장 ${e.winner ?? ''}`;
    case 'tournament':
      return `${siteName(ctx, e.siteId)} 무림대회 — 우승 ${e.winner ?? '없음'}`;
  }
}

export { relation } from './events-util.js';
export {
  boutLost,
  boutWon,
  currentTournament,
  nextTournamentDay,
  tournament,
} from './tournament.js';
