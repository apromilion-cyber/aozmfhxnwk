/** 무림대회 (M9): 정기 개최, 출전자 선발, 비무 진행. `events.ts`에서 분리. */
import { announce, blank, newEvent, siteName, today } from './events-util.js';
import { steps } from '../world/generate.js';
import { startCombat } from './combat.js';
import type { Ctx } from './context.js';
import { directionWord } from './explore.js';
import { npcFoe, npcLabel } from './npc.js';
import { addRumor } from './rumor.js';
import type { Foe, WorldEvent } from './state.js';

/** 무림대회 출전자를 뽑는 서열 위치 (살아 있는 무인 중 상위 몇 % 자리) */
const FIELD_RANKS = [0, 0.02, 0.05, 0.1, 0.18, 0.28, 0.4, 0.55] as const;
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

export function tournamentTick(ctx: Ctx): void {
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
  startCombat(ctx, npcFoe(npc, ctx.c), { solo: true });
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
