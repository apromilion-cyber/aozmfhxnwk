/**
 * 밸런스 리포트 (M6): 봇 한 판·계승 사슬 하나를 요약하고, 요약 묶음을 통계로 모은다.
 * 순수 함수만 있다. 병렬 실행·파일 쓰기는 scripts/simulate.ts 가 맡는다.
 */
import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { realmFor } from '../content/lookup.js';
import { resolveEnding } from '../engine/ending.js';
import {
  buildSetup,
  emptyLegacy,
  recordLife,
  spend,
  unlockedContent,
  type Legacy,
} from '../engine/legacy.js';
import { FAMILY_SECT_ID } from '../engine/family.js';
import { newGame } from '../engine/newgame.js';
import type { GameState } from '../engine/state.js';
import { botChoices, heuristicCommand, LONG_BOT, simulateRun } from './bot.js';

import { CHECKPOINT_DAYS, LATE_DAYS, LONG_RUN_DAYS } from './days.js';

export { CHECKPOINT_DAYS, LATE_DAYS, LONG_RUN_DAYS } from './days.js';

export interface RunSummary {
  background: string;
  days: number;
  steps: number;
  capped: boolean; // 스텝 상한까지 살아남음
  realm: number; // 최종 경지 인덱스
  cause: string | null; // 사인 분류 (살아남았거나 엔딩이면 null)
  ending: string;
  points: number;
  kills: number;
  learned: number;
  fortune: boolean;
  sect: boolean;
  expelled: boolean;
  injury: number;
  manuals: number;
  /** 경지 인덱스별 처음 도달한 날 (도달 못 하면 -1) */
  reach: number[];
  /** CHECKPOINT_DAYS 각 날의 무공 수위 (그 전에 끝났으면 -1) */
  expAt: number[];
  /** LATE_DAYS 각 날의 경지 인덱스 (그 전에 끝났으면 -1) */
  realmAt: number[];
  /** M9: 생애 동안 알려진 강호의 큰 사건 수 (모두 "강호 소식"으로 플레이어에게 전해진다) */
  events: number;
  eventKinds: Record<string, number>;
  /** 무림대회에서 이긴 판 수의 최댓값 (-1: 출전 안 함) */
  tourney: number;
  rumorsPerDay: number;
  fame: number;
  infamy: number;
  /** M10: 사사(사부를 모신 적이 있는가) · 가르침 횟수 · 사부의 원수를 갚았는가 */
  master: boolean;
  lessons: number;
  masterAvenged: boolean;
  /** 장비를 얻은 경로별 횟수 */
  gear: Record<string, number>;
  /** M14: 넓은 강호 — 밟은 권역·먼 길·비경·명승·길 위의 사건 */
  wide: WideSummary;
  /** M15.4: 깨달음 출처별 획득량 */
  insight: Record<string, number>;
  /** M15.7: 후반 성장 — 돌파 시도·실패·돌파하다 죽었는가 · 끝에 운용한 심법 · 이번 생애에 만든 자창무공 수 */
  growth: LateGrowth;
  /** M16.7: 동료와 전투 */
  party: PartySummary;
  /** M17.7: 인연 */
  bonds: BondsSummary;
  /** M18.7: 문파와 세력 */
  factions: FactionSummary;
}

export interface FactionSummary {
  /** 창파했는가(엔딩이든 이끌기든) · 문파를 이끌었는가 · 이끈 날 수 */
  founded: boolean;
  led: boolean;
  ledDays: number;
  /** 문도 수 최댓값 · 끝난 지휘 전쟁 수 · 그중 이긴 수 */
  peakMembers: number;
  wars: number;
  warsWon: number;
  /** 결전을 연 횟수 · 그중 이긴 수 (결전 전투에서 벗어난 걸음에 처치가 늘고 살아 있으면 승리) */
  duels: number;
  duelsWon: number;
  /** 가장 강한 세력이 바뀐 횟수 (날마다 본다) */
  topChanges: number;
}

/** 세력값이 가장 큰 세력 (같으면 목록 앞) */
export function topFactionId(s: GameState): string | null {
  let best: GameState['factions'][number] | undefined;
  for (const f of s.factions) if (!best || f.power > best.power) best = f;
  return best?.id ?? null;
}

export interface BondsSummary {
  /** 보은·복수 방문 · 소문으로 번진 은원 */
  visits: number;
  spread: number;
  married: boolean;
  children: number;
  disciples: number;
  lessons: number;
  /** 들은 비밀 수 */
  secrets: number;
}

export interface PartySummary {
  /** 동료를 한 번이라도 들였는가 · 동료와 함께한 날 수 */
  hired: boolean;
  companionDays: number;
  /** 치른 전투 수 · 그중 적이 둘 이상인 전투 · 전투 중에 낸 명령 수 */
  combats: number;
  groupCombats: number;
  combatCommands: number;
  /** 전투 중에 죽었는가 · 무리 전투에서 죽었는가 */
  combatDeath: boolean;
  groupDeath: boolean;
}

export interface LateGrowth {
  tried: number;
  failed: number;
  passed: string[];
  trialDeath: boolean;
  heart: string | null;
  created: number;
}

export interface WideSummary {
  zones: string[];
  travels: number;
  /** 비경에 들어간 횟수 · 비경 안에서 죽었는가 · 정복한 비경 수 */
  delveEntries: number;
  delveDeath: boolean;
  delvesCleared: number;
  landmarks: number;
  /** 인카운터(인물의 습격 포함) + 기연 */
  happenings: number;
}

/** 남아 있는 소문 기록으로 하루 평균 소문 수 (오늘은 아직 끝나지 않았으니 뺀다) */
export function rumorsPerDay(s: GameState): number {
  const past = s.rumors.filter((r) => r.day < s.day);
  const first = past[0]?.day;
  if (first === undefined) return 0;
  return past.length / Math.max(1, s.day - first);
}

const SPECIAL_CAUSES = new Set(['주화입마', '위작 비급', '내상']);

/** 사인을 적 이름·특수 사인·출혈·NPC 무인으로 분류한다 */
export function causeCategory(cause: string, c: Content): string {
  if (SPECIAL_CAUSES.has(cause) || c.enemies.some((e) => e.name === cause)) return cause;
  return cause.endsWith('입은 상처') ? '출혈' : 'NPC 무인';
}

const dayOf = (s: GameState, c: Content) => s.tick / c.balance.ticksPerDay;
const finished = (s: GameState): GameState =>
  s.status === 'dead' || s.status === 'ended' ? s : { ...s, status: 'dead' };

export interface RunOptions {
  maxSteps?: number;
  /** 오래 버티는 봇(LONG_BOT)으로 LONG_RUN_DAYS 까지 (후반 곡선용) */
  long?: boolean;
}

/** 계승 없는 첫 생애 한 판 */
export function summarizeRun(i: number, c: Content, opts: RunOptions = {}): RunSummary {
  const long = opts.long ?? false;
  const maxSteps = opts.maxSteps ?? (long ? 12000 : 3000);
  const bg = c.backgrounds[i % c.backgrounds.length] ?? c.backgrounds[0];
  if (!bg) throw new Error('출신이 없습니다');
  const reach: number[] = c.realms.map((_, k) => (k === 0 ? 0 : -1));
  const expAtInit: number[] = CHECKPOINT_DAYS.map(() => -1);
  const expAt = expAtInit;
  const realmAt: number[] = LATE_DAYS.map(() => -1);
  let prevStatus = 'exploring';
  let inDelve = false;
  let delveEntries = 0;
  let delveDeath = false;
  let fortunes = 0;
  const party: PartySummary = {
    hired: false,
    companionDays: 0,
    combats: 0,
    groupCombats: 0,
    combatCommands: 0,
    combatDeath: false,
    groupDeath: false,
  };
  const withCompanion = new Set<number>();
  let lastGroup = false;
  const factions = {
    peakMembers: 0,
    wars: 0,
    warsWon: 0,
    duels: 0,
    duelsWon: 0,
    topChanges: 0,
  };
  let duelOpen = false;
  let inDuel = false;
  let duelKills = 0;
  let top: string | null | undefined;
  let topDay = -1;
  let warOpen = false;
  const observe = (s: GameState) => {
    if (s.day !== topDay) {
      topDay = s.day;
      const now = topFactionId(s);
      if (top !== undefined && now !== top) factions.topChanges++;
      top = now;
    }
    const o = s.ownSect;
    if (o) {
      factions.peakMembers = Math.max(factions.peakMembers, o.members.length);
      if (o.war?.done && warOpen) {
        factions.wars++;
        if (o.war.won) factions.warsWon++;
      }
      warOpen = !!o.war && !o.war.done;
      const opened = !!o.war?.duel && !o.war.done;
      if (opened && !duelOpen) factions.duels++;
      duelOpen = opened;
    }
    // 결전 전투에서 벗어난 바로 그 걸음에 처치가 늘었으면 마지막 적을 쓰러뜨린 것 (도망은 처치가 없다)
    const duelNow = !!s.combat?.sectWar;
    if (!duelNow && inDuel && s.status !== 'dead' && s.record.kills > duelKills)
      factions.duelsWon++;
    inDuel = duelNow;
    duelKills = s.record.kills;
    if (s.status === 'event' && prevStatus !== 'event') fortunes++;
    // 직전 상태가 전투였으면 이번 명령은 전투 중에 낸 것이다
    if (prevStatus === 'combat') party.combatCommands++;
    if (s.combat && s.status === 'combat') {
      if (prevStatus !== 'combat') {
        lastGroup = s.combat.enemies.length > 1;
        party.combats++;
        if (lastGroup) party.groupCombats++;
      }
    }
    if (s.status === 'dead' && prevStatus === 'combat') {
      party.combatDeath = true;
      party.groupDeath = lastGroup;
    }
    if (s.player.companions.length > 0) {
      party.hired = true;
      withCompanion.add(Math.floor(dayOf(s, c)));
    }
    if (s.delve && !inDelve) delveEntries++;
    if (s.status === 'dead' && inDelve) delveDeath = true;
    inDelve = !!s.delve;
    prevStatus = s.status;
    const d = dayOf(s, c);
    const r = c.realms.indexOf(realmFor(c, s.player.exp));
    for (let k = 1; k <= r; k++) if (reach[k] === -1) reach[k] = d;
    CHECKPOINT_DAYS.forEach((cd, k) => {
      if (expAt[k] === -1 && d >= cd) expAt[k] = s.player.exp;
    });
    LATE_DAYS.forEach((ld, k) => {
      if (realmAt[k] === -1 && d >= ld && s.status !== 'dead') realmAt[k] = r;
    });
  };
  // 오래 버티는 봇은 시드 공간을 따로 쓴다 (기본 판과 같은 강호를 다른 성향으로 걷지 않도록)
  const seed = long ? 70000 + i : i + 1;
  const start = newGame(seed, 'bot', bg.id, c);
  const { state, steps } = long
    ? simulateRun(
        start,
        c,
        seed + 1000,
        maxSteps,
        (s, cc, rng) => heuristicCommand(s, cc, rng, LONG_BOT),
        observe,
        (s) => dayOf(s, c) >= LONG_RUN_DAYS,
      )
    : simulateRun(start, c, i + 1000, maxSteps, undefined, observe);
  const p = state.player;
  const end = finished(state);
  return {
    background: bg.name,
    days: dayOf(state, c),
    steps,
    capped: state.status !== 'dead' && state.status !== 'ended',
    realm: c.realms.indexOf(realmFor(c, p.exp)),
    cause: state.status === 'dead' ? causeCategory(state.record.causeOfDeath ?? '?', c) : null,
    ending: resolveEnding(end, c),
    points: recordLife(emptyLegacy(), end, c).record.points,
    kills: state.record.kills,
    learned: p.arts.length - bg.startingArts.length,
    fortune: p.flags.some((f) => f.startsWith('fortune:')),
    sect: !!p.sect || p.formerSects.length > 0,
    expelled: p.formerSects.length > 0,
    injury: p.injury,
    manuals: p.manuals.length,
    reach,
    expAt,
    realmAt,
    events: state.eventSeq,
    eventKinds: state.events.reduce<Record<string, number>>((m, e) => {
      m[e.kind] = (m[e.kind] ?? 0) + 1;
      return m;
    }, {}),
    tourney: Math.max(
      -1,
      ...state.events
        .filter((e) => e.kind === 'tournament' && e.playerRound !== 0)
        .map((e) => (e.playerRound < 0 ? 0 : e.playerRound)),
    ),
    rumorsPerDay: rumorsPerDay(state),
    fame: p.fame,
    infamy: p.infamy,
    master: !!p.master,
    lessons: p.master?.lessons ?? 0,
    masterAvenged: !!p.master?.avenged,
    gear: { ...state.record.gearGained },
    insight: { ...state.record.insightGained },
    growth: {
      tried: state.record.trials.tried,
      failed: state.record.trials.failed,
      passed: [...state.record.trials.passed],
      trialDeath: state.status === 'dead' && !!state.record.causeOfDeath?.includes('돌파 실패'),
      heart: p.heart,
      created: p.flags.filter((f) => f.startsWith('created:')).length,
    },
    party: { ...party, companionDays: withCompanion.size },
    bonds: {
      visits: state.record.bonds.repaid + state.record.bonds.avenged,
      spread: state.record.bonds.spread,
      married: !!p.spouse,
      children: p.children.length,
      disciples: p.disciples.length,
      lessons: p.disciples.reduce((a, d) => a + d.lessons, 0),
      secrets: p.flags.filter((f) => f.startsWith('secret:')).length,
    },
    factions: {
      ...factions,
      founded: !!state.record.sectName,
      led: !!state.ownSect,
      ledDays: state.ownSect
        ? Math.max(0, Math.floor(dayOf(state, c)) - state.ownSect.foundedDay)
        : 0,
    },
    wide: {
      zones: [...state.record.zones],
      travels: state.record.travels,
      delveEntries,
      delveDeath,
      delvesCleared: c.delves.filter((d) =>
        Object.entries(d.rooms).every(
          ([id, r]) => !r.final || state.record.delveRooms.includes(`${d.id}:${id}`),
        ),
      ).length,
      landmarks: state.record.landmarks.length,
      happenings: state.record.encounters + fortunes,
    },
  };
}

export interface ChainSummary {
  days: number[]; // 생애별 생존일
  plain: number[]; // 2생 이후 수정자·험한 시작 없이 계승만 받은 생애의 생존일
  unlocks: [string, number][]; // [해금 이름, 몇 번째 생애에서]
  graveFoes: number; // 원수가 기다리는 무덤이 있던 생애 수
  revenges: number; // 그 원수를 갚은 생애 수
  /** M11: 생애별 계승 포인트 */
  points: number[];
  /** 모든 해금이 열린 생애 (끝내 다 열리지 않았으면 -1) */
  allUnlocked: number;
  familyLives: number; // 가문의 문파가 강호에 서 있던 생애 수
  familyJoined: number; // 그 문파에 입문한 생애 수
  heirLives: number; // 후손으로 태어난 생애 수
  childHeirLives: number; // M17.7: 그 가운데 직전 생애가 자녀를 남긴 생애 수
  maxGeneration: number;
  /** M15.7: 사슬에서 닿은 가장 높은 경지 (인덱스) */
  maxRealm: number;
  /** M19.7: 생애별 엔딩 id · 시작할 때 가장 강한 세력 · 세력 수 · 살아 있는 인물 수 */
  endings: string[];
  tops: (string | null)[];
  factionCounts: number[];
  npcCounts: number[];
  /** 마지막 생애 시작의 연표 줄 수 · 이어 온 강호로 시작한 생애 수 */
  timeline: number;
  chronicled: number;
  /** M20.1: 생애별 사망 여부 (스텝 상한에 걸린 생애는 사망 아님) */
  died: boolean[];
}

/** 해금 조건이 있는 콘텐츠의 수 (출신·계승 특성·수정자·시작 지점) */
export function unlockableCount(c: Content): number {
  return [...c.backgrounds, ...c.legacy.perks, ...c.legacy.modifiers, ...c.legacy.starts].filter(
    (x) => x.unlock,
  ).length;
}

/** 계승 사슬의 기본 생애 수 (M11 완료 기준: 10생째까지 본다) */
export const CHAIN_LIVES = 15;

/** 같은 계승 기록으로 lives 번의 생애를 잇는다 (chronicle: 이어 갈 강호가 있으면 늘 잇는다, M19.7) */
export function summarizeChain(
  k: number,
  c: Content,
  lives = CHAIN_LIVES,
  maxSteps = 3000,
  chronicle = false,
): ChainSummary {
  let legacy: Legacy = emptyLegacy();
  const rng = new Rng(9000 + k);
  const out: ChainSummary = {
    days: [],
    plain: [],
    unlocks: [],
    graveFoes: 0,
    revenges: 0,
    points: [],
    allUnlocked: -1,
    familyLives: 0,
    familyJoined: 0,
    heirLives: 0,
    childHeirLives: 0,
    maxGeneration: 1,
    maxRealm: 0,
    endings: [],
    tops: [],
    factionCounts: [],
    npcCounts: [],
    timeline: 0,
    chronicled: 0,
    died: [],
  };
  const total = unlockableCount(c);
  let opened = 0;
  for (let life = 0; life < lives; life++) {
    const bg = rng.pick(unlockedContent(legacy, c).backgrounds);
    const hadChild = (legacy.lives.at(-1)?.children.length ?? 0) > 0;
    const choices = botChoices(legacy, c, rng);
    if (chronicle && legacy.chronicle) choices.chronicle = true;
    const { setup, cost } = buildSetup(legacy, choices, c);
    legacy = spend(legacy, cost);
    const seed = 50000 + k * 100 + life;
    const start = newGame(seed, `봇${life}`, bg.id, c, setup);
    out.tops.push(topFactionId(start));
    out.factionCounts.push(start.factions.length);
    out.npcCounts.push(start.npcs.filter((n) => n.alive).length);
    out.timeline = start.era.history?.length ?? 0;
    if (start.era.chronicle) out.chronicled += 1;
    const { state } = simulateRun(start, c, seed, maxSteps);
    if (state.legends.some((l) => l.killer && l.x !== null)) out.graveFoes += 1;
    if (state.legends.some((l) => l.avenged)) out.revenges += 1;
    const res = recordLife(legacy, finished(state), c);
    legacy = res.legacy;
    const d = dayOf(state, c);
    out.days.push(d);
    out.points.push(res.record.points);
    out.endings.push(res.record.endingId);
    out.died.push(state.status === 'dead');
    if (state.familySect) out.familyLives += 1;
    if (res.record.sects.includes(FAMILY_SECT_ID)) out.familyJoined += 1;
    if (setup.lineage) out.heirLives += 1;
    if (setup.lineage && hadChild) out.childHeirLives += 1;
    out.maxGeneration = Math.max(out.maxGeneration, setup.lineage?.generation ?? 1);
    out.maxRealm = Math.max(
      out.maxRealm,
      c.realms.findIndex((r) => r.id === res.record.realmId),
    );
    if (life > 0 && setup.modifiers.length === 0 && setup.start.kind === 'default')
      out.plain.push(d);
    const n = res.newlyUnlocked;
    for (const u of [...n.backgrounds, ...n.perks, ...n.modifiers, ...n.starts]) {
      out.unlocks.push([u.name, life + 1]);
      opened += 1;
    }
    if (opened >= total && out.allUnlocked < 0) out.allUnlocked = life + 1;
  }
  return out;
}

export * from './aggregate.js';
export * from './report-format.js';
