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
import { botChoices, simulateRun } from './bot.js';

const EVENT_NAME: Record<string, string> = {
  war: '전쟁',
  alliance: '동맹',
  succession: '수장 교체',
  fall: '멸문',
  tournament: '무림대회',
};

/** 성장 곡선을 재는 날 */
export const CHECKPOINT_DAYS = [1, 3, 5, 10, 15, 20, 30, 40, 50] as const;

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

/** 계승 없는 첫 생애 한 판 */
export function summarizeRun(i: number, c: Content, maxSteps = 3000): RunSummary {
  const bg = c.backgrounds[i % c.backgrounds.length] ?? c.backgrounds[0];
  if (!bg) throw new Error('출신이 없습니다');
  const reach: number[] = c.realms.map((_, k) => (k === 0 ? 0 : -1));
  const expAtInit: number[] = CHECKPOINT_DAYS.map(() => -1);
  const expAt = expAtInit;
  const observe = (s: GameState) => {
    const d = dayOf(s, c);
    const r = c.realms.indexOf(realmFor(c, s.player.exp));
    for (let k = 1; k <= r; k++) if (reach[k] === -1) reach[k] = d;
    CHECKPOINT_DAYS.forEach((cd, k) => {
      if (expAt[k] === -1 && d >= cd) expAt[k] = s.player.exp;
    });
  };
  const start = newGame(i + 1, 'bot', bg.id, c);
  const { state, steps } = simulateRun(start, c, i + 1000, maxSteps, undefined, observe);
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
  maxGeneration: number;
}

/** 해금 조건이 있는 콘텐츠의 수 (출신·계승 특성·수정자·시작 지점) */
export function unlockableCount(c: Content): number {
  return [...c.backgrounds, ...c.legacy.perks, ...c.legacy.modifiers, ...c.legacy.starts].filter(
    (x) => x.unlock,
  ).length;
}

/** 계승 사슬의 기본 생애 수 (M11 완료 기준: 10생째까지 본다) */
export const CHAIN_LIVES = 15;

/** 같은 계승 기록으로 lives 번의 생애를 잇는다 */
export function summarizeChain(
  k: number,
  c: Content,
  lives = CHAIN_LIVES,
  maxSteps = 3000,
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
    maxGeneration: 1,
  };
  const total = unlockableCount(c);
  let opened = 0;
  for (let life = 0; life < lives; life++) {
    const bg = rng.pick(unlockedContent(legacy, c).backgrounds);
    const { setup, cost } = buildSetup(legacy, botChoices(legacy, c, rng), c);
    legacy = spend(legacy, cost);
    const seed = 50000 + k * 100 + life;
    const { state } = simulateRun(newGame(seed, `봇${life}`, bg.id, c, setup), c, seed, maxSteps);
    if (state.legends.some((l) => l.killer && l.x !== null)) out.graveFoes += 1;
    if (state.legends.some((l) => l.avenged)) out.revenges += 1;
    const res = recordLife(legacy, finished(state), c);
    legacy = res.legacy;
    const d = dayOf(state, c);
    out.days.push(d);
    out.points.push(res.record.points);
    if (state.familySect) out.familyLives += 1;
    if (res.record.sects.includes(FAMILY_SECT_ID)) out.familyJoined += 1;
    if (setup.lineage) out.heirLives += 1;
    out.maxGeneration = Math.max(out.maxGeneration, setup.lineage?.generation ?? 1);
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

// ── 집계 ──

export const mean = (xs: readonly number[]) =>
  xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function quantile(xs: readonly number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(q * (s.length - 1))] ?? 0;
}

const countBy = <T>(xs: readonly T[], key: (x: T) => string | null) => {
  const m = new Map<string, number>();
  for (const x of xs) {
    const k = key(x);
    if (k !== null) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

export interface Report {
  runs: number;
  days: { mean: number; p10: number; p50: number; p90: number };
  steps: number;
  capped: number;
  early: number; // 3일 내 사망
  earlyCauses: [string, number][];
  causes: [string, number][];
  realms: [string, number][]; // 최종 경지 분포 (경지 순)
  endings: [string, number][];
  points: { mean: number; p50: number };
  /** 그날까지 살아 있는 비율 */
  survival: { day: number; alive: number }[];
  /** 생존일 히스토그램 (5일 단위) */
  histogram: { from: number; count: number }[];
  /** 경지별 도달 비율과 도달일 중앙값 */
  reach: { realm: string; ratio: number; medianDay: number | null }[];
  /** 체크포인트별 수위 중앙값 (그날까지 살아남은 판만) */
  growth: { day: number; alive: number; medianExp: number; realm: string }[];
  backgrounds: { name: string; mean: number; p50: number; early: number; n: number }[];
  m3: {
    learned: number;
    fortune: number;
    sect: number;
    expelled: number;
    injury: number;
    manuals: number;
  };
  chains: { count: number; lives: number; perLife: number[]; plain: number; plainN: number };
  m10: {
    master: number; // 사제 관계가 성립한 판 비율
    lessons: number; // 사사한 판의 평균 가르침 횟수
    avenged: number; // 사사한 판 중 사부의 원수를 갚은 비율
    gear: [string, number][]; // 경로별 장비 획득 비율
    carried: number; // 상대가 실제로 차던 장비(강호 인물 + 적)의 몫
    gearPerRun: number;
    graveFoes: number; // 계승 사슬: 원수가 기다리는 무덤이 있던 생애 비율
    revenges: number; // 그중 원수를 갚은 비율
  };
  m9: {
    events: number;
    twoPlus: number; // 큰 사건을 2건 이상 겪은 판 비율
    kinds: [string, number][]; // 종류별 판당 평균
    rumorsPerDay: number;
    entered: number; // 무림대회 출전 비율
    champion: number;
    fame: { mean: number; p90: number };
    infamy: { mean: number; p90: number };
  };
  unlocks: { name: string; ratio: number; meanLife: number }[];
  m11: {
    /** 모든 해금이 열린 사슬 비율과, 그 사슬들의 평균 생애 */
    allRatio: number;
    allMean: number;
    /** 끝내 열리지 않은 사슬은 (생애 수 + 1)로 쳐서 낸 평균 (하한) */
    allCensored: number;
    points: number[]; // 생애별 평균 포인트
    pointsRatio: number; // 10생째 / 1생째
    familyLives: number; // 가문의 문파가 서 있던 생애 비율
    familyJoined: number; // 그중 입문한 비율
    heirLives: number;
    maxGeneration: number; // 사슬별 최대 대(代)의 평균
  };
}

export function aggregate(
  runs: readonly RunSummary[],
  chains: readonly ChainSummary[],
  c: Content,
) {
  const n = runs.length;
  const days = runs.map((r) => r.days);
  const early = runs.filter((r) => r.cause !== null && r.days <= 3);
  const maxDay = Math.max(50, Math.ceil(quantile(days, 1) / 5) * 5);
  const histogram: Report['histogram'] = [];
  for (let from = 0; from < maxDay; from += 5)
    histogram.push({
      from,
      count: days.filter((d) => d >= from && (d < from + 5 || (from + 5 >= maxDay && d >= from)))
        .length,
    });
  const lives = Math.max(0, ...chains.map((ch) => ch.days.length));
  const unlockMap = new Map<string, number[]>();
  for (const ch of chains)
    for (const [name, life] of ch.unlocks)
      unlockMap.set(name, [...(unlockMap.get(name) ?? []), life]);
  const bgNames = [...new Set(runs.map((r) => r.background))];
  const plain = chains.flatMap((ch) => ch.plain);

  const report: Report = {
    runs: n,
    days: {
      mean: mean(days),
      p10: quantile(days, 0.1),
      p50: quantile(days, 0.5),
      p90: quantile(days, 0.9),
    },
    steps: mean(runs.map((r) => r.steps)),
    capped: runs.filter((r) => r.capped).length,
    early: early.length,
    earlyCauses: countBy(early, (r) => r.cause),
    causes: countBy(runs, (r) => r.cause),
    realms: c.realms
      .map((rm, k): [string, number] => [rm.name, runs.filter((r) => r.realm === k).length])
      .filter(([, v]) => v > 0),
    endings: countBy(
      runs,
      (r) => c.legacy.endings.find((e) => e.id === r.ending)?.name ?? r.ending,
    ),
    points: {
      mean: mean(runs.map((r) => r.points)),
      p50: quantile(
        runs.map((r) => r.points),
        0.5,
      ),
    },
    survival: [1, 3, 5, 10, 15, 20, 30, 40, 50, 60].map((day) => ({
      day,
      alive: days.filter((d) => d >= day).length / Math.max(1, n),
    })),
    histogram,
    reach: c.realms.slice(1).map((rm, k) => {
      const ds = runs.map((r) => r.reach[k + 1] ?? -1).filter((d) => d >= 0);
      return {
        realm: rm.name,
        ratio: ds.length / Math.max(1, n),
        medianDay: ds.length ? quantile(ds, 0.5) : null,
      };
    }),
    growth: CHECKPOINT_DAYS.map((day, k) => {
      const xs = runs.map((r) => r.expAt[k] ?? -1).filter((x) => x >= 0);
      const med = xs.length ? quantile(xs, 0.5) : 0;
      return { day, alive: xs.length, medianExp: med, realm: realmFor(c, med).name };
    }),
    backgrounds: bgNames.map((name) => {
      const rs = runs.filter((r) => r.background === name);
      const ds = rs.map((r) => r.days);
      return {
        name,
        mean: mean(ds),
        p50: quantile(ds, 0.5),
        early: rs.filter((r) => r.cause !== null && r.days <= 3).length / Math.max(1, rs.length),
        n: rs.length,
      };
    }),
    m3: {
      learned: mean(runs.map((r) => r.learned)),
      fortune: runs.filter((r) => r.fortune).length / Math.max(1, n),
      sect: runs.filter((r) => r.sect).length / Math.max(1, n),
      expelled: runs.filter((r) => r.expelled).length / Math.max(1, n),
      injury: mean(runs.map((r) => r.injury)),
      manuals: mean(runs.map((r) => r.manuals)),
    },
    m10: m10Stats(runs, chains),
    m9: {
      events: mean(runs.map((r) => r.events)),
      twoPlus: runs.filter((r) => r.events >= 2).length / Math.max(1, n),
      kinds: ['war', 'alliance', 'succession', 'fall', 'tournament'].map((k): [string, number] => [
        EVENT_NAME[k] ?? k,
        mean(runs.map((r) => r.eventKinds[k] ?? 0)),
      ]),
      rumorsPerDay: mean(runs.map((r) => r.rumorsPerDay)),
      entered: runs.filter((r) => r.tourney >= 0).length / Math.max(1, n),
      champion:
        runs.filter((r) => r.tourney >= c.balance.tournamentFame.length).length / Math.max(1, n),
      fame: {
        mean: mean(runs.map((r) => r.fame)),
        p90: quantile(
          runs.map((r) => r.fame),
          0.9,
        ),
      },
      infamy: {
        mean: mean(runs.map((r) => r.infamy)),
        p90: quantile(
          runs.map((r) => r.infamy),
          0.9,
        ),
      },
    },
    chains: {
      count: chains.length,
      lives,
      perLife: Array.from({ length: lives }, (_, i) => mean(chains.map((ch) => ch.days[i] ?? 0))),
      plain: mean(plain),
      plainN: plain.length,
    },
    unlocks: [...unlockMap].map(([name, ls]) => ({
      name,
      ratio: ls.length / Math.max(1, chains.length),
      meanLife: mean(ls),
    })),
    m11: m11Stats(chains, lives),
  };
  return report;
}

const GEAR_SOURCE: Record<string, string> = {
  npc: '강호 인물의 장비',
  foe: '적이 차던 장비',
  drop: '무작위 전리품',
  shop: '상점',
  fortune: '기연',
};

function m10Stats(runs: readonly RunSummary[], chains: readonly ChainSummary[]): Report['m10'] {
  const masters = runs.filter((r) => r.master);
  const total: Record<string, number> = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.gear)) total[k] = (total[k] ?? 0) + v;
  const all = Object.values(total).reduce((a, b) => a + b, 0);
  const lives = chains.reduce((sum, ch) => sum + ch.days.length, 0);
  const foes = chains.reduce((sum, ch) => sum + ch.graveFoes, 0);
  return {
    master: masters.length / Math.max(1, runs.length),
    lessons: mean(masters.map((r) => r.lessons)),
    avenged: masters.filter((r) => r.masterAvenged).length / Math.max(1, masters.length),
    gear: Object.keys(GEAR_SOURCE).map((k): [string, number] => [
      GEAR_SOURCE[k] ?? k,
      (total[k] ?? 0) / Math.max(1, all),
    ]),
    carried: ((total.npc ?? 0) + (total.foe ?? 0)) / Math.max(1, all),
    gearPerRun: all / Math.max(1, runs.length),
    graveFoes: foes / Math.max(1, lives),
    revenges: chains.reduce((sum, ch) => sum + ch.revenges, 0) / Math.max(1, foes),
  };
}

function m11Stats(chains: readonly ChainSummary[], lives: number): Report['m11'] {
  const done = chains.filter((ch) => ch.allUnlocked > 0);
  const allLives = chains.reduce((sum, ch) => sum + ch.days.length, 0);
  const family = chains.reduce((sum, ch) => sum + ch.familyLives, 0);
  const points = Array.from({ length: lives }, (_, i) =>
    mean(chains.map((ch) => ch.points[i] ?? 0)),
  );
  return {
    allRatio: done.length / Math.max(1, chains.length),
    allMean: mean(done.map((ch) => ch.allUnlocked)),
    allCensored: mean(chains.map((ch) => (ch.allUnlocked > 0 ? ch.allUnlocked : lives + 1))),
    points,
    pointsRatio: (points[9] ?? 0) / Math.max(1, points[0] ?? 0),
    familyLives: family / Math.max(1, allLives),
    familyJoined: chains.reduce((sum, ch) => sum + ch.familyJoined, 0) / Math.max(1, family),
    heirLives: chains.reduce((sum, ch) => sum + ch.heirLives, 0) / Math.max(1, allLives),
    maxGeneration: mean(chains.map((ch) => ch.maxGeneration)),
  };
}

// ── 출력 ──

const pctOf = (v: number, n: number) => `${((v / Math.max(1, n)) * 100).toFixed(0)}%`;
const pct = (r: number) => `${(r * 100).toFixed(0)}%`;
const list = (xs: [string, number][], n: number) =>
  xs.map(([k, v]) => `${k} ${pctOf(v, n)}`).join(', ');
/** 드문 결과(엔딩·우승)는 소수 첫째 자리까지 */
const pct1 = (r: number) => `${(r * 100).toFixed(1)}%`;
const listFine = (xs: [string, number][], n: number) =>
  xs.map(([k, v]) => `${k} ${pct1(v / Math.max(1, n))}`).join(', ');

/** 콘솔용 요약 (기존 simulate 출력과 같은 항목) */
export function formatSummary(r: Report): string[] {
  const out = [
    `시뮬레이션 ${r.runs}판`,
    `생존 일수 평균 ${r.days.mean.toFixed(1)} · p10 ${r.days.p10.toFixed(1)} · 중앙 ${r.days.p50.toFixed(1)} · p90 ${r.days.p90.toFixed(1)}`,
    `평균 명령 수 ${r.steps.toFixed(0)} · 스텝 상한까지 생존 ${r.capped}판`,
    `최종 경지: ${list(r.realms, r.runs)}`,
    `사인: ${list(r.causes, r.runs)}`,
    `3일 내 사망 ${r.early}판 (${pctOf(r.early, r.runs)}): ${list(r.earlyCauses, r.runs)}`,
    ...r.backgrounds.map(
      (b) => `  ${b.name}: 평균 ${b.mean.toFixed(1)}일 · 3일 내 사망 ${pct(b.early)}`,
    ),
    `M3: 새로 익힌 무공 평균 ${r.m3.learned.toFixed(2)}종 · 일회성 기연 ${pct(r.m3.fortune)} · 입문 ${pct(r.m3.sect)} (파문 ${pct(r.m3.expelled)}) · 사망 시 내상 ${r.m3.injury.toFixed(1)} · 미해독 비급 ${r.m3.manuals.toFixed(2)}`,
    `M10: 사사 ${pct1(r.m10.master)} (가르침 ${r.m10.lessons.toFixed(1)}번 · 원수 갚음 ${pct(r.m10.avenged)}) · 차던 장비 ${pct(r.m10.carried)} (${r.m10.gear.map(([k, v]) => `${k} ${pct(v)}`).join(' · ')}) · 무덤 원수 ${pct(r.m10.graveFoes)} → 갚음 ${pct(r.m10.revenges)}`,
    `M9: 판당 큰 사건 ${r.m9.events.toFixed(1)}건 (2건+ ${pct(r.m9.twoPlus)}) · 소문/일 ${r.m9.rumorsPerDay.toFixed(2)} · 대회 출전 ${pct(r.m9.entered)} 우승 ${pct1(r.m9.champion)} · 명성 평균 ${r.m9.fame.mean.toFixed(0)} · 악명 평균 ${r.m9.infamy.mean.toFixed(0)}`,
    `M4: 엔딩 ${listFine(r.endings, r.runs)} · 생애 포인트 평균 ${r.points.mean.toFixed(1)} (중앙 ${r.points.p50})`,
    `성장: ${r.growth
      .filter((g) => g.alive > 0)
      .map((g) => `${g.day}일 ${g.realm}`)
      .join(' → ')}`,
  ];
  if (r.chains.count > 0)
    out.push(
      `계승 사슬 ${r.chains.count}개 × ${r.chains.lives}생: 생애별 평균 생존일 ${r.chains.perLife.map((d) => d.toFixed(0)).join(' → ')}`,
      `  2생 이후 계승만 받은 생애: 평균 ${r.chains.plain.toFixed(1)}일 (${r.chains.plainN}판)`,
      `  해금: ${r.unlocks.map((u) => `${u.name} ${pct(u.ratio)}·${u.meanLife.toFixed(1)}생`).join(', ')}`,
      `M11: 모든 해금 ${pct(r.m11.allRatio)} 사슬에서 평균 ${r.m11.allMean.toFixed(1)}생 (미완은 ${r.chains.lives + 1}생으로: ${r.m11.allCensored.toFixed(1)}생) · 10생/1생 포인트 ${r.m11.pointsRatio.toFixed(2)}배 · 가문 문파 ${pct(r.m11.familyLives)} (입문 ${pct(r.m11.familyJoined)}) · 후손 ${pct(r.m11.heirLives)} · 최대 ${r.m11.maxGeneration.toFixed(1)}대`,
    );
  return out;
}

const bar = (ratio: number, width = 30) => '█'.repeat(Math.round(ratio * width));

/** docs/balance-report.md 용 마크다운 */
export function formatMarkdown(r: Report, meta: { contentStats: string[] }): string {
  const L: string[] = [];
  const maxHist = Math.max(1, ...r.histogram.map((h) => h.count));
  L.push(
    '# 밸런스 리포트',
    '',
    '`npm run simulate -- <판수> --report` 로 생성한다. 손으로 고치지 않는다.',
    '휴리스틱 봇(`src/sim/bot.ts`)이 계승 없는 첫 생애를 출신별로 고르게 돌린 결과다.',
    '',
    `- 판수: ${r.runs} · 계승 사슬: ${r.chains.count}개 × ${r.chains.lives}생`,
    ...meta.contentStats.map((x) => `- ${x}`),
    '',
    '## 요약',
    '',
    '| 지표 | 값 |',
    '| --- | --- |',
    `| 생존일 평균 | ${r.days.mean.toFixed(1)} |`,
    `| 생존일 p10 · 중앙 · p90 | ${r.days.p10.toFixed(1)} · ${r.days.p50.toFixed(1)} · ${r.days.p90.toFixed(1)} |`,
    `| 3일 내 사망 | ${r.early}판 (${pctOf(r.early, r.runs)}) |`,
    `| 스텝 상한까지 생존 | ${r.capped}판 (${pctOf(r.capped, r.runs)}) |`,
    `| 평균 명령 수 | ${r.steps.toFixed(0)} |`,
    `| 생애 포인트 평균 · 중앙 | ${r.points.mean.toFixed(1)} · ${r.points.p50} |`,
    '',
    '## 생존 곡선',
    '',
    '| 날 | 살아 있는 비율 | |',
    '| --: | --: | --- |',
    ...r.survival.map((s) => `| ${s.day} | ${pct(s.alive)} | ${bar(s.alive)} |`),
    '',
    '## 생존일 분포 (5일 단위)',
    '',
    '| 구간 | 판수 | |',
    '| --- | --: | --- |',
    ...r.histogram.map(
      (h) => `| ${h.from}~${h.from + 5}일 | ${h.count} | ${bar(h.count / maxHist)} |`,
    ),
    '',
    '## 성장 곡선',
    '',
    '그날까지 살아남은 판의 무공 수위 중앙값과 그에 해당하는 경지.',
    '',
    '| 날 | 생존 판 | 수위 중앙값 | 경지 |',
    '| --: | --: | --: | --- |',
    ...r.growth.map(
      (g) => `| ${g.day} | ${g.alive} | ${g.medianExp} | ${g.alive ? g.realm : '-'} |`,
    ),
    '',
    '### 경지 도달',
    '',
    '| 경지 | 도달 비율 | 도달일 중앙값 |',
    '| --- | --: | --: |',
    ...r.reach.map(
      (x) =>
        `| ${x.realm} | ${pct(x.ratio)} | ${x.medianDay === null ? '-' : x.medianDay.toFixed(1)} |`,
    ),
    '',
    '## 출신별',
    '',
    '| 출신 | 판수 | 평균 생존일 | 중앙 | 3일 내 사망 |',
    '| --- | --: | --: | --: | --: |',
    ...r.backgrounds.map(
      (b) =>
        `| ${b.name} | ${b.n} | ${b.mean.toFixed(1)} | ${b.p50.toFixed(1)} | ${pct(b.early)} |`,
    ),
    '',
    '## 사인과 결말',
    '',
    `- 사인: ${list(r.causes, r.runs)}`,
    `- 3일 내 사인: ${list(r.earlyCauses, r.runs) || '없음'}`,
    `- 최종 경지: ${list(r.realms, r.runs)}`,
    `- 엔딩: ${listFine(r.endings, r.runs)}`,
    '',
    '## 시스템 이용률',
    '',
    `- 새로 익힌 무공 평균 ${r.m3.learned.toFixed(2)}종 · 미해독 비급 평균 ${r.m3.manuals.toFixed(2)}권`,
    `- 일회성 기연 경험 ${pct(r.m3.fortune)} · 문파 입문 ${pct(r.m3.sect)} (파문 ${pct(r.m3.expelled)})`,
    `- 사망 시 내상 평균 ${r.m3.injury.toFixed(1)}`,
    '',
    '## 강호의 사건',
    '',
    `- 판당 큰 사건 ${r.m9.events.toFixed(1)}건 · 2건 이상 겪은 판 ${pct(r.m9.twoPlus)}`,
    `- 종류별 판당: ${r.m9.kinds.map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' · ')}`,
    `- 소문 하루 평균 ${r.m9.rumorsPerDay.toFixed(2)}건`,
    `- 무림대회 출전 ${pct(r.m9.entered)} · 우승 ${pct1(r.m9.champion)}`,
    `- 최종 명성 평균 ${r.m9.fame.mean.toFixed(1)} (p90 ${r.m9.fame.p90}) · 악명 평균 ${r.m9.infamy.mean.toFixed(1)} (p90 ${r.m9.infamy.p90})`,
    '',
    '## 인연',
    '',
    `- 사제 관계 성립 ${pct1(r.m10.master)} · 사사한 판의 평균 가르침 ${r.m10.lessons.toFixed(1)}번 · 사부의 원수를 갚음 ${pct(r.m10.avenged)}`,
    `- 장비 획득 판당 ${r.m10.gearPerRun.toFixed(2)}개 · 상대가 차던 장비 ${pct(r.m10.carried)}: ${r.m10.gear.map(([k, v]) => `${k} ${pct(v)}`).join(' · ')}`,
    `- 계승 사슬: 원수가 기다리는 무덤이 있던 생애 ${pct(r.m10.graveFoes)} · 그 원수를 갚은 생애 ${pct(r.m10.revenges)}`,
    '',
    '## 계승 사슬',
    '',
    `생애별 평균 생존일: ${r.chains.perLife.map((d) => d.toFixed(1)).join(' → ')}`,
    '',
    `2생 이후 수정자·험한 시작 없이 계승만 받은 생애: 평균 ${r.chains.plain.toFixed(1)}일 (${r.chains.plainN}판)`,
    '',
    '| 해금 | 도달 비율 | 평균 생애 |',
    '| --- | --: | --: |',
    ...r.unlocks.map((u) => `| ${u.name} | ${pct(u.ratio)} | ${u.meanLife.toFixed(1)} |`),
    '',
    '## 가문과 장기 목표',
    '',
    `- 모든 해금이 열린 사슬 ${pct(r.m11.allRatio)} · 그 사슬의 평균 ${r.m11.allMean.toFixed(1)}생 · 끝내 다 열리지 않은 사슬을 ${r.chains.lives + 1}생으로 친 평균 ${r.m11.allCensored.toFixed(1)}생`,
    `- 생애별 평균 계승 포인트: ${r.m11.points.map((v) => v.toFixed(0)).join(' → ')} (10생째 / 1생째 ${r.m11.pointsRatio.toFixed(2)}배)`,
    `- 가문의 문파가 강호에 서 있던 생애 ${pct(r.m11.familyLives)} · 그 문파에 입문 ${pct(r.m11.familyJoined)}`,
    `- 후손으로 태어난 생애 ${pct(r.m11.heirLives)} · 사슬별 최대 대(代) 평균 ${r.m11.maxGeneration.toFixed(1)}`,
    '',
  );
  return L.join('\n');
}
