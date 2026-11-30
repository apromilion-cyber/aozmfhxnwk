/** 밸런스 리포트 — 집계: 판·사슬 요약 묶음을 통계(`Report`)로 모은다. `report.ts`에서 분리. */
import { CHECKPOINT_DAYS } from './days.js';
import type { ChainSummary, RunSummary } from './report.js';
import { renderSections, type RenderedSection } from './sections.js';
/**
 * 밸런스 리포트 (M6): 봇 한 판·계승 사슬 하나를 요약하고, 요약 묶음을 통계로 모은다.
 * 순수 함수만 있다. 병렬 실행·파일 쓰기는 scripts/simulate.ts 가 맡는다.
 */
import type { Content } from '../content/schema.js';
import { realmFor } from '../content/lookup.js';

const EVENT_NAME: Record<string, string> = {
  war: '전쟁',
  alliance: '동맹',
  succession: '수장 교체',
  fall: '멸문',
  tournament: '무림대회',
};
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
  /** 등록된 섹션 (sections.ts) */
  sections: RenderedSection[];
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
  long: readonly RunSummary[] = [],
  chronicles: readonly ChainSummary[] = [],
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
    sections: renderSections({ runs, chains, long, chronicles, c }),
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
