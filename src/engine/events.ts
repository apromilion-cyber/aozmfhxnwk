import { getFaction } from '../content/lookup.js';
import { steps } from '../world/generate.js';
import { startCombat } from './combat.js';
import type { Ctx } from './context.js';
import { directionWord } from './explore.js';
import { factionLeaderName, npcFoe, npcLabel } from './npc.js';
import { activeWars, postWarQuests } from './quests.js';
import { addRumor } from './rumor.js';
import type { FactionState, Foe, WorldEvent } from './state.js';

/**
 * 강호의 사건 (M9): 전쟁·동맹·장문인 교체·멸문·무림대회.
 * 세력값·관계로 `world` 스트림에서 일어나고, 일어나면 플레이어에게 "강호 소식"으로 알린다.
 * 빈도·규모는 data/balance.json.
 */

/** 전쟁은 한 번에 하나만 (판이 읽히도록) */
const MAX_WARS = 1;
/** 무림대회 출전자를 뽑는 서열 위치 (살아 있는 무인 중 상위 몇 % 자리) */
const FIELD_RANKS = [0, 0.02, 0.05, 0.1, 0.18, 0.28, 0.4, 0.55] as const;
/** 멸문한 세력은 이 기간 동안 다시 전쟁에 휘말리지 않는다 */
const FALL_TRUCE_DAYS = 10;

const clampRel = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/** 두 세력의 관계 (어느 한쪽에만 적혀 있어도 읽는다. 둘 다 있으면 더 나쁜 쪽) */
export function relation(a: FactionState, b: FactionState): number {
  const x = a.relations[b.id];
  const y = b.relations[a.id];
  if (x === undefined) return y ?? 0;
  if (y === undefined) return x;
  return Math.min(x, y);
}

function setRelation(a: FactionState, b: FactionState, v: number): void {
  a.relations[b.id] = clampRel(v);
  b.relations[a.id] = clampRel(v);
}

const fname = (ctx: Ctx, id: string) => getFaction(ctx.c, id).name;
const today = (ctx: Ctx) => Math.floor(ctx.s.tick / ctx.c.balance.ticksPerDay);

/** 큰 사건을 소문(중요도 3)으로 남기고 플레이어에게도 바로 알린다 */
function announce(ctx: Ctx, text: string): void {
  addRumor(ctx, text, 3);
  ctx.say(`⚑ 강호 소식 — ${text}`);
}

function newEvent(ctx: Ctx, e: Omit<WorldEvent, 'id'>): WorldEvent {
  ctx.s.eventSeq += 1;
  const ev = { ...e, id: ctx.s.eventSeq };
  ctx.s.events.push(ev);
  return ev;
}

const blank = (ctx: Ctx) => ({
  siteId: null,
  startDay: ctx.s.day,
  endDay: ctx.s.day,
  done: true,
  score: 0,
  winner: null,
  field: [],
  playerRound: 0,
});

/** 하루치 사건 진행. worldsim 의 dailyTick 에서 부른다. */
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
  const members = ctx.s.npcs.filter((n) => n.alive && n.factionId === f.id);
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
    if (rng.chance(ctx.c.balance.successionChance)) return succession(ctx, f);
  }
}

/** 새 수장이 서면 다른 세력과의 관계가 흔들린다 */
export function succession(ctx: Ctx, f: FactionState): void {
  const rng = ctx.rng('world');
  const shift = ctx.c.balance.successionShift;
  const old = f.leader;
  f.leader = factionLeaderName(ctx.s.seed, f.id, ctx.s.eventSeq + 1, ctx.c);
  if (f.leader === old) f.leader = `${old}의 제자 ${f.leader}`;
  for (const other of ctx.s.factions) {
    if (other.id === f.id) continue;
    setRelation(f, other, relation(f, other) + rng.int(-shift, shift));
  }
  newEvent(ctx, { ...blank(ctx), kind: 'succession', factions: [f.id], winner: f.leader });
  announce(ctx, ctx.worldText('succession', { faction: fname(ctx, f.id), leader: f.leader, old }));
}

// ─── 무림대회 ───────────────────────────────────────────────

const rounds = (ctx: Ctx) => ctx.c.balance.tournamentFame.length;

/** day 이후(당일 포함) 가장 가까운 무림대회 날 */
export function nextTournamentDay(ctx: Ctx, day: number): number {
  const { tournamentFirstDay: first, tournamentInterval: every } = ctx.c.balance;
  if (day <= first) return first;
  return first + Math.ceil((day - first) / every) * every;
}

/** 알려진(아직 끝나지 않은) 무림대회 */
export function currentTournament(ctx: Ctx): WorldEvent | undefined {
  return ctx.s.events.find((e) => e.kind === 'tournament' && !e.done);
}

const siteName = (ctx: Ctx, id: string | null) =>
  ctx.s.world.sites.find((x) => x.id === id)?.name ?? '어딘가';

function tournamentTick(ctx: Ctx): void {
  const s = ctx.s;
  const rng = ctx.rng('world');
  const cur = currentTournament(ctx);
  if (cur && s.day > cur.startDay) finishTournament(ctx, cur);
  else if (cur && s.day === cur.startDay) {
    openTournament(ctx, cur);
    return;
  }
  if (currentTournament(ctx)) return;
  const held = nextTournamentDay(ctx, s.day);
  if (held - s.day > ctx.c.balance.tournamentNotice) return;
  const towns = s.world.sites.filter((x) => x.kind === 'town');
  if (towns.length === 0) return;
  const site = rng.pick(towns);
  const ev = newEvent(ctx, {
    ...blank(ctx),
    kind: 'tournament',
    factions: [],
    siteId: site.id,
    startDay: held,
    endDay: held,
    done: false,
  });
  announce(ctx, ctx.worldText('tourneyNotice', { place: site.name, day: held + 1 }));
  if (s.day === held) openTournament(ctx, ev);
}

/**
 * 대회 날: 출전자를 강호의 서열에서 고르게 뽑는다 (천하제일 고수부터 이름난 중수까지).
 * 첫 판은 가장 약한 출전자, 결승은 가장 강한 자와 붙으므로 사다리를 오르는 대회가 된다.
 */
function openTournament(ctx: Ctx, ev: WorldEvent): void {
  const ranked = ctx.s.npcs
    .filter((n) => n.alive)
    .sort((a, b) => b.exp - a.exp || a.id.localeCompare(b.id));
  const picks = new Set<string>();
  for (const q of FIELD_RANKS) {
    const n = ranked[Math.min(ranked.length - 1, Math.floor(q * ranked.length))];
    if (n) picks.add(n.id);
  }
  ev.field = [...picks];
  const place = siteName(ctx, ev.siteId);
  addRumor(ctx, ctx.worldText('tourneyOpen', { place }), 2);
  ctx.say(`⚑ 강호 소식 — ${ctx.worldText('tourneyOpen', { place })} ('대회'로 참가)`);
}

function finishTournament(ctx: Ctx, ev: WorldEvent): void {
  ev.done = true;
  if (ev.playerRound >= rounds(ctx)) return; // 이미 플레이어가 우승을 알렸다
  const champ = ev.field
    .map((id) => ctx.s.npcs.find((n) => n.id === id))
    .filter((n) => n?.alive)
    .sort((a, b) => (b?.exp ?? 0) - (a?.exp ?? 0))[0];
  if (!champ) return;
  champ.exp += 30;
  ev.winner = npcLabel(champ, ctx.c);
  announce(
    ctx,
    ctx.worldText('tourneyWinner', { winner: ev.winner, place: siteName(ctx, ev.siteId) }),
  );
}

/** 이번 판의 상대: 첫 판은 출전자 중 가장 약한 쪽, 결승은 가장 강한 자 */
function opponent(ctx: Ctx, ev: WorldEvent, round: number) {
  const field = ev.field
    .map((id) => ctx.s.npcs.find((n) => n.id === id))
    .filter((n) => n?.alive)
    .sort((a, b) => (b?.exp ?? 0) - (a?.exp ?? 0) || (a?.id ?? '').localeCompare(b?.id ?? ''));
  if (field.length === 0) return undefined;
  const R = rounds(ctx);
  const idx = R <= 1 ? 0 : Math.round(((R - 1 - round) / (R - 1)) * (field.length - 1));
  return field[idx];
}

/** '대회' 명령: 대회 안내, 또는 그날 그 마을에 있으면 다음 비무에 나선다 */
export function tournament(ctx: Ctx): void {
  const ev = currentTournament(ctx);
  const now = today(ctx);
  if (!ev) {
    const next = nextTournamentDay(ctx, now + 1);
    return ctx.say(`아직 무림대회 소식이 없다. 다음 대회는 ${next + 1}일째 무렵이라고들 한다.`);
  }
  const site = ctx.s.world.sites.find((x) => x.id === ev.siteId);
  const p = ctx.s.player;
  const here = site && site.x === p.x && site.y === p.y;
  const where = site
    ? here
      ? '바로 이곳'
      : `${site.name}, ${directionWord(site.x - p.x, site.y - p.y)} ${steps(site, p)}걸음`
    : '어딘가';
  if (now < ev.startDay) return ctx.say(`무림대회는 ${ev.startDay + 1}일째 ${where}에서 열린다.`);
  if (!here) return ctx.say(`오늘 무림대회가 열리고 있다! (${where})`);
  if (ev.playerRound < 0) return ctx.say('이미 비무대에서 떨어졌다. 다음 대회를 기약하자.');
  if (ev.playerRound >= rounds(ctx)) return ctx.say('이미 이번 무림대회를 제패했다.');
  if (ev.field.length === 0) openTournament(ctx, ev);
  const round = ev.playerRound;
  const npc = opponent(ctx, ev, round);
  if (!npc) {
    ctx.say('맞설 상대가 나서지 않는다. 부전승이다.');
    return boutWon(ctx, { eventId: ev.id, round }, null);
  }
  const label = round === rounds(ctx) - 1 ? '결승' : `${round + 1}회전`;
  ctx.say(
    `비무대에 오른다. 무림대회 ${label}의 상대는 ${npcLabel(npc, ctx.c)}.`,
    '(비무에서 지면 죽지 않고 탈락한다. 도주는 기권이다.)',
  );
  startCombat(ctx, npcFoe(npc, ctx.c));
  if (ctx.s.combat) ctx.s.combat.bout = { eventId: ev.id, round };
}

type Bout = { eventId: number; round: number };

/** 비무에서 이겼다 (combat.ts 의 victory 가 부른다). 상대는 죽지 않는다. */
export function boutWon(ctx: Ctx, bout: Bout, foe: Foe | null): void {
  const ev = ctx.s.events.find((e) => e.id === bout.eventId);
  if (!ev) return;
  const b = ctx.c.balance;
  const p = ctx.s.player;
  const fame = b.tournamentFame[bout.round] ?? 0;
  const silver = b.tournamentSilver[bout.round] ?? 0;
  p.fame += fame;
  p.silver += silver;
  ev.playerRound = bout.round + 1;
  if (foe?.npcId) ev.field = ev.field.filter((id) => id !== foe.npcId);
  ctx.say(`비무 승리! 명성 +${fame} · 상금 ${silver}냥`);
  if (ev.playerRound >= rounds(ctx)) {
    ev.winner = p.name;
    if (!p.flags.includes('tourney-champion')) p.flags.push('tourney-champion');
    announce(
      ctx,
      ctx.worldText('tourneyPlayer', { player: p.name, place: siteName(ctx, ev.siteId) }),
    );
  } else ctx.say("숨을 고르고 '대회'로 다음 상대와 겨룬다.");
}

/** 비무에서 졌거나 기권했다: 죽지 않고 탈락한다 */
export function boutLost(ctx: Ctx, bout: Bout, forfeit: boolean): void {
  const ev = ctx.s.events.find((e) => e.id === bout.eventId);
  if (ev) ev.playerRound = -1;
  ctx.s.status = 'exploring';
  ctx.s.combat = null;
  ctx.s.player.hp = Math.max(1, ctx.s.player.hp);
  ctx.say(
    forfeit
      ? '손을 들어 기권했다. 관중의 야유가 등 뒤로 쏟아진다.'
      : '비무대 밖으로 나가떨어졌다. 심판이 손을 들어 상대의 승리를 알린다. 탈락이다.',
  );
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
