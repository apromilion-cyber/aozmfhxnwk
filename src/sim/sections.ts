/**
 * 리포트 섹션 등록 (M13.5): 시스템마다 자기 지표를 섹션으로 등록한다.
 * 새 시스템(권역·동료·경영 …)은 `SECTIONS`에 섹션 하나를 더하면 콘솔 요약과
 * `docs/balance-report.md` 양쪽에 나온다. 기존 고정 섹션(요약·생존 곡선 등)은 `aggregate.ts`·`report-format.ts`.
 */
import type { Content } from '../content/schema.js';
import { LATE_DAYS, LONG_RUN_DAYS } from './days.js';
import type { ChainSummary, RunSummary } from './report.js';

export interface SectionInput {
  /** 기본 봇의 첫 생애 */
  runs: readonly RunSummary[];
  chains: readonly ChainSummary[];
  /** 오래 버티는 봇(LONG_BOT)의 첫 생애 — 없으면 빈 배열 */
  long: readonly RunSummary[];
  /** M19.7: 연대기 모드로 잇는 사슬 (chains 와 같은 k) — 없으면 연대기 섹션을 그리지 않는다 */
  chronicles?: readonly ChainSummary[];
  c: Content;
}

export interface Section {
  id: string;
  title: string;
  /** 이 섹션을 그릴 수 있는가 (예: 오래 버티는 봇을 돌리지 않았으면 false) */
  ready?: (input: SectionInput) => boolean;
  /** 콘솔 요약 (한두 줄) */
  console: (input: SectionInput) => string[];
  /** 마크다운 본문 (제목 줄 제외) */
  markdown: (input: SectionInput) => string[];
}

export interface RenderedSection {
  id: string;
  title: string;
  console: string[];
  markdown: string[];
}

const pct = (r: number) => `${(r * 100).toFixed(0)}%`;
const ratio = (n: number, d: number) => n / Math.max(1, d);

/** 후반 곡선의 수치 (테스트와 ROADMAP 기준 기록에 쓴다) */
export interface LateCurve {
  runs: number;
  /** LATE_DAYS 각 날에 살아 있는 비율 */
  alive: number[];
  /** LATE_DAYS 각 날, 살아 있는 판의 경지 분포 [경지 이름, 비율] */
  realms: [string, number][][];
  /** 기본 봇: 60일·100일 생존율 */
  base: { d60: number; d100: number };
}

export function lateCurve(input: SectionInput): LateCurve {
  const { runs, long, c } = input;
  const at = (k: number) => long.filter((r) => (r.realmAt[k] ?? -1) >= 0);
  return {
    runs: long.length,
    alive: LATE_DAYS.map((_, k) => ratio(at(k).length, long.length)),
    realms: LATE_DAYS.map((_, k) => {
      const alive = at(k);
      return c.realms
        .map((rm, i): [string, number] => [
          rm.name,
          ratio(alive.filter((r) => r.realmAt[k] === i).length, alive.length),
        ])
        .filter(([, v]) => v > 0);
    }),
    base: {
      d60: ratio(runs.filter((r) => r.days >= 60).length, runs.length),
      d100: ratio(runs.filter((r) => r.days >= 100).length, runs.length),
    },
  };
}

const realmList = (xs: [string, number][]) =>
  xs.length ? xs.map(([k, v]) => `${k} ${pct(v)}`).join(' · ') : '-';

/** 후반 곡선 (M13.5): 오래 버티는 봇으로 60·100일의 생존과 경지를 본다 */
export const lateCurveSection: Section = {
  id: 'late-curve',
  title: '후반 곡선',
  ready: (input) => input.long.length > 0,
  console: (input) => {
    const l = lateCurve(input);
    return [
      `후반: 오래 버티는 봇 ${l.runs}판 · 생존 ${LATE_DAYS.map((d, k) => `${d}일 ${pct(l.alive[k] ?? 0)}`).join(' · ')} · ${LONG_RUN_DAYS}일 경지 ${realmList(l.realms[LATE_DAYS.length - 1] ?? [])} (기본 봇 60일 ${pct(l.base.d60)} · 100일 ${pct(l.base.d100)})`,
    ];
  },
  markdown: (input) => {
    const l = lateCurve(input);
    return [
      `오래 버티는 봇(\`LONG_BOT\`: 은거·창파를 스스로 고르지 않고, 감당할 수 없는 상대는 늘 피함)이 계승 없는 첫 생애를 ${LONG_RUN_DAYS}일까지 돈 결과 (${l.runs}판).`,
      '3기 확장(M15 경지 확장 등)은 초반 30일을 지키면서 이 곡선을 늘리는 것이 목표다.',
      '',
      '| 날 | 살아 있는 비율 | 살아 있는 판의 경지 |',
      '| --: | --: | --- |',
      ...LATE_DAYS.map(
        (d, k) => `| ${d} | ${pct(l.alive[k] ?? 0)} | ${realmList(l.realms[k] ?? [])} |`,
      ),
      '',
      `- 기본 봇(은거를 고름)의 60일 생존 ${pct(l.base.d60)} · 100일 생존 ${pct(l.base.d100)}`,
    ];
  },
};

/** M13 까지(한 장짜리 강호)의 하루당 사건 수: 인카운터 + 기연. 기본 봇 400판, M13.7 커밋에서 잰 값 */
export const MVP_HAPPENINGS_PER_DAY = 1.31;

/** 넓은 강호의 수치 (M14.8) */
export interface WideStats {
  runs: number;
  zoneVisit: [string, number][];
  /** 권역 k개 이상을 밟은 판의 비율 (k = 1..권역 수) */
  zonesAtLeast: number[];
  travelUse: number;
  travelsPerRun: number;
  delveEntry: number;
  delveDeathOfEntered: number;
  delveCleared: number;
  landmarkVisit: number;
  happeningsPerDay: number;
}

export function wideStats(runs: readonly RunSummary[], c: Content): WideStats {
  const n = Math.max(1, runs.length);
  const days = runs.reduce((a, r) => a + r.days, 0);
  const entered = runs.filter((r) => r.wide.delveEntries > 0);
  return {
    runs: runs.length,
    zoneVisit: c.zones.map((z) => [
      z.name,
      runs.filter((r) => r.wide.zones.includes(z.id)).length / n,
    ]),
    zonesAtLeast: c.zones.map(
      (_, k) => runs.filter((r) => r.wide.zones.length >= k + 1).length / n,
    ),
    travelUse: runs.filter((r) => r.wide.travels > 0).length / n,
    travelsPerRun: runs.reduce((a, r) => a + r.wide.travels, 0) / n,
    delveEntry: entered.length / n,
    delveDeathOfEntered:
      entered.filter((r) => r.wide.delveDeath).length / Math.max(1, entered.length),
    delveCleared: runs.filter((r) => r.wide.delvesCleared > 0).length / n,
    landmarkVisit: runs.filter((r) => r.wide.landmarks > 0).length / n,
    happeningsPerDay: runs.reduce((a, r) => a + r.wide.happenings, 0) / Math.max(1, days),
  };
}

/** 넓은 강호 (M14.8): 권역 방문·먼 길·비경·명승·길 위의 사건 */
export const wideSection: Section = {
  id: 'wide-world',
  title: '넓은 강호',
  ready: (input) => input.runs.length > 0,
  console: ({ runs, c }) => {
    const w = wideStats(runs, c);
    return [
      `넓은 강호: 권역 3곳+ ${pct(w.zonesAtLeast[2] ?? 0)} · 먼 길 ${pct(w.travelUse)} · 비경 진입 ${pct(w.delveEntry)}(그 안 사망 ${pct(w.delveDeathOfEntered)}) · 명승 ${pct(w.landmarkVisit)} · 하루 사건 ${w.happeningsPerDay.toFixed(2)}건 (MVP ${MVP_HAPPENINGS_PER_DAY} 대비 ${pct(w.happeningsPerDay / MVP_HAPPENINGS_PER_DAY)})`,
    ];
  },
  markdown: ({ runs, c }) => {
    const w = wideStats(runs, c);
    return [
      `기본 봇 ${w.runs}판의 첫 생애. M14 완료 기준: 권역 3곳 이상 방문 30% 이상 · 하루 사건 수가 MVP(${MVP_HAPPENINGS_PER_DAY}건)의 80% 이상.`,
      '',
      '| 권역 | 밟은 판 |',
      '| --- | --: |',
      ...w.zoneVisit.map(([name, v]) => `| ${name} | ${pct(v)} |`),
      '',
      `- 권역 k곳 이상: ${w.zonesAtLeast.map((v, k) => `${k + 1}곳 ${pct(v)}`).join(' · ')}`,
      `- 먼 길(역참·나루)을 쓴 판 ${pct(w.travelUse)} · 판당 ${w.travelsPerRun.toFixed(2)}번`,
      `- 비경에 들어간 판 ${pct(w.delveEntry)} · 들어간 판 중 비경 안에서 죽은 판 ${pct(w.delveDeathOfEntered)} · 비경을 정복한 판 ${pct(w.delveCleared)}`,
      `- 명승을 밟은 판 ${pct(w.landmarkVisit)}`,
      `- 하루당 사건(인카운터·인물의 습격·기연) ${w.happeningsPerDay.toFixed(2)}건 — MVP 대비 ${pct(w.happeningsPerDay / MVP_HAPPENINGS_PER_DAY)}`,
    ];
  },
};

/** 깨달음 출처의 이름 (M15.4, `growth.ts`의 InsightSource) */
const INSIGHT_SOURCE: Record<string, string> = {
  combat: '버거운 상대를 이김',
  fortune: '기연',
  landmark: '명승',
  manual: '비급 해독',
  master: '사부의 가르침',
  talk: '인물의 한 수',
  event: '인카운터',
  delve: '비경',
  item: '물건',
  legacy: '전생',
};

/** 출처별 판당 깨달음 (많은 순) */
export function insightBySource(runs: readonly RunSummary[]): [string, number][] {
  const sum: Record<string, number> = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.insight)) sum[k] = (sum[k] ?? 0) + v;
  return Object.entries(sum)
    .map(([k, v]): [string, number] => [k, ratio(v, runs.length)])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

const insightLine = (runs: readonly RunSummary[]) =>
  insightBySource(runs)
    .map(([k, v]) => `${INSIGHT_SOURCE[k] ?? k} ${v.toFixed(1)}`)
    .join(' · ');

/** 깨달음 (M15.4): 출처별 획득량 */
export const insightSection: Section = {
  id: 'insight',
  title: '깨달음',
  ready: (input) => input.runs.length > 0,
  console: ({ runs, long }) => [
    `깨달음(판당): ${insightLine(runs) || '없음'}${long.length ? ` | 오래 버티는 봇: ${insightLine(long) || '없음'}` : ''}`,
  ],
  markdown: ({ runs, long }) => {
    const total = (xs: readonly RunSummary[]) => insightBySource(xs).reduce((a, [, v]) => a + v, 0);
    const perDay = (xs: readonly RunSummary[]) =>
      ratio(
        xs.reduce((a, r) => a + Object.values(r.insight).reduce((x, y) => x + y, 0), 0),
        xs.reduce((a, r) => a + r.days, 0),
      );
    const rows = (xs: readonly RunSummary[]) =>
      insightBySource(xs).map(([k, v]) => `| ${INSIGHT_SOURCE[k] ?? k} | ${v.toFixed(2)} |`);
    return [
      `깨달음은 수련(무공 숙련)과 돌파(성공률)에 쓴다. 출처별로 한 판에 얻은 양의 평균 (기본 봇 ${runs.length}판 · 판당 ${total(runs).toFixed(1)} · 하루 ${perDay(runs).toFixed(2)}).`,
      '',
      '| 출처 | 판당 |',
      '| --- | --: |',
      ...rows(runs),
      ...(long.length
        ? [
            '',
            `오래 버티는 봇 ${long.length}판 (판당 ${total(long).toFixed(1)} · 하루 ${perDay(long).toFixed(2)}):`,
            '',
            '| 출처 | 판당 |',
            '| --- | --: |',
            ...rows(long),
          ]
        : []),
    ];
  },
};

/** 후반 성장의 수치 (M15.7, 테스트와 ROADMAP 완료 기준에 쓴다) */
export interface LateGrowthStats {
  /** 오래 버티는 봇: 60·100일 생존자 가운데 절정 이상 · 초절정 이상의 비율 */
  peakAt: { day: number; alive: number; peakUp: number; superUp: number }[];
  /** 오래 버티는 봇: 생애 중 한 번이라도 초절정 이상에 닿은 판 */
  superReached: number;
  /** 모든 판(기본 + 오래 버티는 봇): 돌파 시도 · 실패 · 돌파하다 죽은 수 */
  tried: number;
  failed: number;
  deaths: number;
  /** 기연으로 넘은 벽 (= 넘은 벽 − 폐관 성공) */
  fortunePassed: number;
  /** 끝에 심법을 운용한 판의 비율과 심법별 비율 */
  heartUse: number;
  hearts: [string, number][];
  /** 자창무공을 하나라도 만든 판 */
  created: number;
  /** 계승 사슬에서 닿은 최고 경지별 사슬 수 */
  chainTop: [string, number][];
}

export function lateGrowthStats(input: SectionInput): LateGrowthStats {
  const { runs, long, chains, c } = input;
  const peak = c.realms.findIndex((r) => r.id === 'peak');
  const sup = c.realms.findIndex((r) => r.trial);
  const all = [...runs, ...long];
  const peakAt = LATE_DAYS.map((day, k) => {
    const alive = long.filter((r) => (r.realmAt[k] ?? -1) >= 0);
    return {
      day,
      alive: alive.length,
      peakUp: ratio(alive.filter((r) => (r.realmAt[k] ?? -1) >= peak).length, alive.length),
      superUp: ratio(alive.filter((r) => (r.realmAt[k] ?? -1) >= sup).length, alive.length),
    };
  }).filter((x) => x.day >= 60);
  const hearts: Record<string, number> = {};
  for (const r of all)
    if (r.growth.heart) hearts[r.growth.heart] = (hearts[r.growth.heart] ?? 0) + 1;
  const tops: Record<string, number> = {};
  for (const ch of chains) {
    const name = c.realms[ch.maxRealm]?.name ?? '?';
    tops[name] = (tops[name] ?? 0) + 1;
  }
  return {
    peakAt,
    superReached: ratio(
      long.filter((r) => r.realm >= sup || (r.reach[sup] ?? -1) >= 0).length,
      long.length,
    ),
    tried: all.reduce((a, r) => a + r.growth.tried, 0),
    failed: all.reduce((a, r) => a + r.growth.failed, 0),
    deaths: all.filter((r) => r.growth.trialDeath).length,
    fortunePassed: all.reduce(
      (a, r) => a + r.growth.passed.length - (r.growth.tried - r.growth.failed),
      0,
    ),
    heartUse: ratio(all.filter((r) => r.growth.heart).length, all.length),
    hearts: Object.entries(hearts)
      .map(([id, n]): [string, number] => [
        c.martialArts.find((a) => a.id === id)?.name ?? id,
        ratio(n, all.length),
      ])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    created: ratio(all.filter((r) => r.growth.created > 0).length, all.length),
    chainTop: c.realms
      .map((r): [string, number] => [r.name, ratio(tops[r.name] ?? 0, chains.length)])
      .filter(([, v]) => v > 0),
  };
}

/** 후반 성장 (M15.7): 60·100일 경지 분포, 돌파 시도와 실패 사망률, 심법 사용률, 자창무공 비율 */
export const lateGrowthSection: Section = {
  id: 'late-growth',
  title: '후반 성장',
  ready: (input) => input.long.length > 0,
  console: (input) => {
    const g = lateGrowthStats(input);
    const at = g.peakAt.map(
      (x) => `${x.day}일 생존자 절정+ ${pct(x.peakUp)}·초절정+ ${pct(x.superUp)}`,
    );
    return [
      `후반 성장: ${at.join(' · ')} · 초절정 도달 ${pct(g.superReached)} · 돌파 ${g.tried}번(실패 ${pct(ratio(g.failed, g.tried))}, 실패 사망 ${pct(ratio(g.deaths, g.tried))}) · 기연 돌파 ${g.fortunePassed}번 · 심법 ${pct(g.heartUse)} · 자창무공 ${pct(g.created)}`,
    ];
  },
  markdown: (input) => {
    const g = lateGrowthStats(input);
    return [
      `오래 버티는 봇 ${input.long.length}판(경지 분포)과 기본 봇 ${input.runs.length}판을 합친 판(돌파·심법·자창무공), 계승 사슬 ${input.chains.length}개.`,
      'M15 완료 기준: 100일 생존자의 절반 이상이 절정 이상 · 초절정 이상 5% 이상 · 돌파 실패 사망은 시도의 15% 이하 · 생사경은 계승을 거듭한 생애에서 드물게.',
      '',
      '| 날 | 생존 판 | 절정 이상 | 초절정 이상 |',
      '| --: | --: | --: | --: |',
      ...g.peakAt.map((x) => `| ${x.day} | ${x.alive} | ${pct(x.peakUp)} | ${pct(x.superUp)} |`),
      '',
      `- 생애 중 초절정 이상에 닿은 판(오래 버티는 봇): ${pct(g.superReached)}`,
      `- 돌파 시도 ${g.tried}번 · 실패 ${g.failed}번(${pct(ratio(g.failed, g.tried))}) · 돌파하다 죽은 판 ${g.deaths}(시도의 ${pct(ratio(g.deaths, g.tried))}) · 기연으로 넘은 벽 ${g.fortunePassed}번`,
      `- 끝에 심법을 운용한 판 ${pct(g.heartUse)}: ${g.hearts.map(([n, v]) => `${n} ${pct(v)}`).join(' · ') || '없음'}`,
      `- 자창무공을 만든 판 ${pct(g.created)}`,
      `- 계승 사슬의 최고 경지: ${g.chainTop.map(([n, v]) => `${n} ${pct(v)}`).join(' · ') || '없음'}`,
    ];
  },
};

/** MVP(M13.7 커밋, 1:1 전투)의 전투 한 번 평균 명령 수. 기본 봇 400판, M16.7에서 잰 값 */
export const MVP_COMMANDS_PER_COMBAT = 3.5;

/** 동료와 전투의 수치 (M16.7) */
export interface PartyStats {
  runs: number;
  hired: number;
  /** 모든 판의 생존일 가운데 동료와 함께한 날의 비율 */
  companionDayShare: number;
  groupShare: number;
  commandsPerCombat: number;
  vsMvp: number;
  deaths: number;
  combatDeathShare: number;
  groupDeathShare: number;
}

export function partyStats(runs: readonly RunSummary[]): PartyStats {
  const sum = (f: (r: RunSummary) => number) => runs.reduce((a, r) => a + f(r), 0);
  const dead = runs.filter((r) => r.cause !== null);
  const combats = sum((r) => r.party.combats);
  const perCombat = ratio(
    sum((r) => r.party.combatCommands),
    combats,
  );
  return {
    runs: runs.length,
    hired: ratio(runs.filter((r) => r.party.hired).length, runs.length),
    companionDayShare: ratio(
      sum((r) => r.party.companionDays),
      sum((r) => r.days),
    ),
    groupShare: ratio(
      sum((r) => r.party.groupCombats),
      combats,
    ),
    commandsPerCombat: perCombat,
    vsMvp: perCombat / MVP_COMMANDS_PER_COMBAT,
    deaths: dead.length,
    combatDeathShare: ratio(dead.filter((r) => r.party.combatDeath).length, dead.length),
    groupDeathShare: ratio(dead.filter((r) => r.party.groupDeath).length, dead.length),
  };
}

/** 동료와 전투 (M16.7): 동료 동행, 무리 전투 비율과 사망, 전투 한 번의 명령 수 */
export const partySection: Section = {
  id: 'party',
  title: '동료와 전투',
  ready: (input) => input.runs.length > 0,
  console: ({ runs }) => {
    const p = partyStats(runs);
    return [
      `동료와 전투: 동료를 들인 판 ${pct(p.hired)} · 동행한 날 ${pct(p.companionDayShare)} · 무리 전투 ${pct(p.groupShare)} · 무리 전투 사망 ${pct(p.groupDeathShare)}(전체 사망 대비) · 전투당 명령 ${p.commandsPerCombat.toFixed(2)}(MVP ${MVP_COMMANDS_PER_COMBAT} 대비 ${pct(p.vsMvp)})`,
    ];
  },
  markdown: ({ runs }) => {
    const p = partyStats(runs);
    return [
      `기본 봇 ${p.runs}판의 첫 생애. M16 완료 기준: 동료를 켠 판과 끈 판의 생존 중앙값 차 20% 이내(\`--compare companionsEnabled=false\`) · 무리 전투 사망이 전체 사망의 30% 이하 · 전투 한 번의 평균 명령 수가 MVP(${MVP_COMMANDS_PER_COMBAT})의 1.5배 이하.`,
      '',
      `- 동료를 한 번이라도 들인 판 ${pct(p.hired)} · 모든 판의 생존일 가운데 동료와 함께한 날 ${pct(p.companionDayShare)}`,
      `- 전투 가운데 무리 전투(적 둘 이상) ${pct(p.groupShare)}`,
      `- 사망 ${p.deaths}판 · 전투 중 사망 ${pct(p.combatDeathShare)} · 무리 전투 사망 ${pct(p.groupDeathShare)}`,
      `- 전투 한 번의 평균 명령 수 ${p.commandsPerCombat.toFixed(2)} — MVP 대비 ${pct(p.vsMvp)}`,
    ];
  },
};

/** 인연의 수치 (M17.7) */
export interface BondsStats {
  /** 30일 이상 산 판 수 · 그 가운데 은원 사건(보은·복수 방문)을 한 번 이상 겪은 비율 */
  long: number;
  visitedLong: number;
  visitsPerRun: number;
  married: number;
  children: number;
  disciples: number;
  lessonsPerDisciple: number;
  secrets: number;
  master: number;
  /** 사슬 생애 가운데 자녀 후손 생애 비율 · 10생째 / 1생째 계승 포인트 */
  childHeir: number;
  pointsRatio: number;
}

export function bondsStats(
  runs: readonly RunSummary[],
  chains: readonly ChainSummary[],
): BondsStats {
  const share = (f: (r: RunSummary) => boolean) => ratio(runs.filter(f).length, runs.length);
  const long = runs.filter((r) => r.days >= 30);
  const taught = runs.filter((r) => r.bonds.disciples > 0);
  const lives = chains.reduce((a, ch) => a + ch.days.length, 0);
  const meanAt = (k: number) => {
    const xs = chains.map((ch) => ch.points[k]).filter((v): v is number => v !== undefined);
    return ratio(
      xs.reduce((a, v) => a + v, 0),
      xs.length,
    );
  };
  return {
    long: long.length,
    visitedLong: ratio(long.filter((r) => r.bonds.visits > 0).length, long.length),
    visitsPerRun: ratio(
      runs.reduce((a, r) => a + r.bonds.visits, 0),
      runs.length,
    ),
    married: share((r) => r.bonds.married),
    children: share((r) => r.bonds.children > 0),
    disciples: share((r) => r.bonds.disciples > 0),
    lessonsPerDisciple: ratio(
      taught.reduce((a, r) => a + r.bonds.lessons, 0),
      taught.reduce((a, r) => a + r.bonds.disciples, 0),
    ),
    secrets: share((r) => r.bonds.secrets > 0),
    master: share((r) => r.master),
    childHeir: ratio(
      chains.reduce((a, ch) => a + ch.childHeirLives, 0),
      lives,
    ),
    pointsRatio: meanAt(9) / Math.max(1e-9, meanAt(0)),
  };
}

/** 인연 (M17.7): 은원 사건 빈도, 혼인·자녀·제자·비밀·사사, 사슬의 자녀 후손 생애와 포인트 */
export const bondsSection: Section = {
  id: 'bonds',
  title: '인연',
  ready: (input) => input.runs.length > 0,
  console: ({ runs, chains }) => {
    const b = bondsStats(runs, chains);
    return [
      `인연: 30일+ 생애 은원 사건 ${pct(b.visitedLong)}(${b.long}판) · 혼인 ${pct(b.married)} · 자녀 ${pct(b.children)} · 제자 ${pct(b.disciples)} · 비밀 ${pct(b.secrets)} · 사사 ${pct(b.master)} · 자녀 후손 생애 ${pct(b.childHeir)} · 10생/1생 포인트 ${b.pointsRatio.toFixed(2)}배`,
    ];
  },
  markdown: ({ runs, chains }) => {
    const b = bondsStats(runs, chains);
    return [
      `기본 봇 ${runs.length}판의 첫 생애와 계승 사슬 ${chains.length}개. M17 완료 기준: 30일 이상 산 생애의 절반 이상에서 은원 사건 1회 이상 · 자녀 후손 생애가 사슬 생애의 10% 이상 · 10생째 계승 포인트가 첫 생애의 2배 이하.`,
      '',
      `- 30일 이상 산 판 ${b.long} · 그 가운데 은원 사건(보은·복수 방문)을 겪은 판 ${pct(b.visitedLong)} · 한 판 평균 ${b.visitsPerRun.toFixed(2)}번`,
      `- 혼인한 판 ${pct(b.married)} · 자녀를 본 판 ${pct(b.children)}`,
      `- 제자를 둔 판 ${pct(b.disciples)} · 제자 한 명당 가르침 ${b.lessonsPerDisciple.toFixed(1)}번`,
      `- 비밀을 들은 판 ${pct(b.secrets)} · 사사한 판 ${pct(b.master)}`,
      `- 사슬 생애 가운데 자녀 후손 생애 ${pct(b.childHeir)} · 10생째 / 1생째 계승 포인트 ${b.pointsRatio.toFixed(2)}배`,
    ];
  },
};

/** 문파와 세력의 수치 (M18.7) */
export interface FactionStats {
  runs: number;
  /** 창파한 판 수 · 그중 문파를 이끈 비율 */
  founded: number;
  ledShare: number;
  /** 이끈 판: 존속 일수 중앙값 · 문도 최대 평균 · 판당 끝난 전쟁 · 전쟁 승률 */
  ledDays: number;
  peakMembers: number;
  warsPerLed: number;
  warWinRate: number;
  /** 이끈 판: 판당 결전 · 결전 승률 */
  duelsPerLed: number;
  duelWinRate: number;
  /** 가장 강한 세력이 1회 이상 바뀐 판 비율(`minDays` 이상 산 판에서) · 판당 교체 횟수 */
  changedShare: number;
  changesPerRun: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function factionStats(runs: readonly RunSummary[], minDays = 0): FactionStats {
  const founded = runs.filter((r) => r.factions.founded);
  const led = runs.filter((r) => r.factions.led);
  const sum = (xs: readonly RunSummary[], f: (r: RunSummary) => number) =>
    xs.reduce((a, r) => a + f(r), 0);
  const wars = sum(led, (r) => r.factions.wars);
  const lived = runs.filter((r) => r.days >= minDays);
  return {
    runs: runs.length,
    founded: founded.length,
    ledShare: ratio(led.length, founded.length),
    ledDays: median(led.map((r) => r.factions.ledDays)),
    peakMembers: ratio(
      sum(led, (r) => r.factions.peakMembers),
      led.length,
    ),
    warsPerLed: ratio(wars, led.length),
    warWinRate: ratio(
      sum(led, (r) => r.factions.warsWon),
      wars,
    ),
    duelsPerLed: ratio(
      sum(led, (r) => r.factions.duels),
      led.length,
    ),
    duelWinRate: ratio(
      sum(led, (r) => r.factions.duelsWon),
      sum(led, (r) => r.factions.duels),
    ),
    changedShare: ratio(lived.filter((r) => r.factions.topChanges > 0).length, lived.length),
    changesPerRun: ratio(
      sum(runs, (r) => r.factions.topChanges),
      runs.length,
    ),
  };
}

const factionLines = (label: string, f: FactionStats, lived: string): string[] => [
  `- ${label} ${f.runs}판: 창파한 판 ${f.founded} · 그중 경영을 고른 비율 ${pct(f.ledShare)}`,
  `- 이끈 판: 문파 존속 일수 중앙값 ${f.ledDays.toFixed(1)}일 · 문도 최대 평균 ${f.peakMembers.toFixed(1)}명 · 판당 지휘 전쟁 ${f.warsPerLed.toFixed(2)}번 · 승률 ${pct(f.warWinRate)} · 판당 결전 ${f.duelsPerLed.toFixed(2)}번 · 결전 승률 ${pct(f.duelWinRate)}`,
  `- 가장 강한 세력이 1회 이상 바뀐 판 ${pct(f.changedShare)}(${lived}) · 판당 교체 ${f.changesPerRun.toFixed(2)}번`,
];

/** 문파와 세력 (M18.7): 경영을 고른 비율, 문파 존속 일수, 세력 판도 다양성 */
export const factionsSection: Section = {
  id: 'factions',
  title: '문파와 세력',
  ready: (input) => input.runs.length > 0,
  console: ({ runs, long }) => {
    const b = factionStats(runs);
    const l = factionStats(long, LONG_RUN_DAYS);
    const tail = long.length
      ? ` · 오래 버티는 봇: 창파 ${l.founded}판 · 존속 중앙값 ${l.ledDays.toFixed(0)}일 · 판당 전쟁 ${l.warsPerLed.toFixed(2)} · ${LONG_RUN_DAYS}일 판 판도 교체 ${pct(l.changedShare)}`
      : '';
    return [
      `문파와 세력: 창파 ${b.founded}판 중 경영 ${pct(b.ledShare)} · 판도 교체 ${pct(b.changedShare)}${tail}`,
    ];
  },
  markdown: ({ runs, long }) => {
    const out = [
      `M18 완료 기준: 창파한 생애 중 30% 이상이 경영을 고름 · ${LONG_RUN_DAYS}일 판에서 가장 강한 세력이 1회 이상 바뀌는 비율 30% 이상 · 확장 크기에서 틱 < 16ms(틱은 \`npm run bench\`로 잰다, 시뮬은 시간을 보지 않음).`,
      '',
      ...factionLines('기본 봇', factionStats(runs), '모든 판'),
    ];
    if (long.length)
      out.push(
        ...factionLines(
          '오래 버티는 봇',
          factionStats(long, LONG_RUN_DAYS),
          `${LONG_RUN_DAYS}일까지 산 판`,
        ),
      );
    return out;
  },
};

/** 연대기의 수치 (M19.7): 새 강호 사슬과 같은 k의 연대기 사슬을 견준다 */
export interface ChronicleStats {
  chains: number;
  /** 2생 이후 생존 중앙값: 새 강호 · 연대기 · 비 (완료 기준 ±20%) */
  plainMedian: number;
  chronicleMedian: number;
  medianRatio: number;
  /** M20.1 기준 1: 2생 이후 사망한 생애 비율 · 사망한 생애의 생존 중앙값 (새 강호 · 연대기 · 비, ±20%) */
  plainDeathRate: number;
  chronicleDeathRate: number;
  deathRateRatio: number;
  plainDeathMedian: number;
  chronicleDeathMedian: number;
  deathMedianRatio: number;
  /** 연대기 2생 이후, 시작할 때 가장 강한 세력이 직전 생애와 다른 비율 (기준 30%) */
  topChanged: number;
  /** 마지막 생애 시작의 세력 수·인물 수 / 2생째 (기준 80%) */
  factionsRatio: number;
  npcsRatio: number;
  /** 두 모드 사슬 생애의 엔딩 [이름, 비율] · 종 수 (기준 7) */
  endings: [string, number][];
  endingKinds: number;
  /** 마지막 생애 시작의 연표 줄 수 평균 */
  timeline: number;
}

const later = (xs: readonly ChainSummary[]) => xs.flatMap((x) => x.days.slice(1));
const laterDied = (xs: readonly ChainSummary[]) => xs.flatMap((x) => x.died.slice(1));
const deadDays = (xs: readonly ChainSummary[]) =>
  xs.flatMap((x) => x.days.slice(1).filter((_, i) => x.died[i + 1]));
const deathRate = (xs: readonly ChainSummary[]) => {
  const d = laterDied(xs);
  return ratio(d.filter(Boolean).length, d.length);
};
const div = (a: number, b: number) => (b > 0 ? a / b : 0);
const avg = (xs: number[]) =>
  ratio(
    xs.reduce((a, b) => a + b, 0),
    xs.length,
  );

export function chronicleStats(
  chains: readonly ChainSummary[],
  chronicles: readonly ChainSummary[],
  c?: Content,
): ChronicleStats {
  const plainMedian = median(later(chains));
  const chronicleMedian = median(later(chronicles));
  const plainDeathRate = deathRate(chains);
  const chronicleDeathRate = deathRate(chronicles);
  const plainDeathMedian = median(deadDays(chains));
  const chronicleDeathMedian = median(deadDays(chronicles));
  const pairs = chronicles.flatMap((x) => x.tops.slice(1).map((t, i) => t !== x.tops[i]));
  const second = (xs: (x: ChainSummary) => number[]) =>
    avg(chronicles.filter((x) => xs(x).length > 1).map((x) => xs(x)[1]!));
  const last = (xs: (x: ChainSummary) => number[]) =>
    avg(chronicles.filter((x) => xs(x).length > 1).map((x) => xs(x).at(-1)!));
  const all = [...chains, ...chronicles].flatMap((x) => x.endings);
  const counts = new Map<string, number>();
  for (const e of all) counts.set(e, (counts.get(e) ?? 0) + 1);
  const name = (id: string) => c?.legacy.endings.find((e) => e.id === id)?.name ?? id;
  return {
    chains: chronicles.length,
    plainMedian,
    chronicleMedian,
    medianRatio: div(chronicleMedian, plainMedian),
    plainDeathRate,
    chronicleDeathRate,
    deathRateRatio: div(chronicleDeathRate, plainDeathRate),
    plainDeathMedian,
    chronicleDeathMedian,
    deathMedianRatio: div(chronicleDeathMedian, plainDeathMedian),
    topChanged: ratio(pairs.filter(Boolean).length, pairs.length),
    factionsRatio: ratio(
      last((x) => x.factionCounts),
      second((x) => x.factionCounts),
    ),
    npcsRatio: ratio(
      last((x) => x.npcCounts),
      second((x) => x.npcCounts),
    ),
    endings: [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([id, n]): [string, number] => [name(id), n / all.length]),
    endingKinds: counts.size,
    timeline: avg(chronicles.map((x) => x.timeline)),
  };
}

/** 연대기 (M19.7): 연대기 모드 사슬의 세계 변화·후대 강호의 난이도·사슬 엔딩 분포 */
export const chronicleSection: Section = {
  id: 'chronicle',
  title: '연대기',
  ready: (input) => (input.chronicles?.length ?? 0) > 0,
  console: ({ chains, chronicles = [], c }) => {
    const s = chronicleStats(chains, chronicles, c);
    return [
      `연대기: 2생+ 사망 ${pct(s.plainDeathRate)} · ${pct(s.chronicleDeathRate)}(×${s.deathRateRatio.toFixed(2)}) · 사망 생애 중앙값 ${s.plainDeathMedian.toFixed(1)}일 · ${s.chronicleDeathMedian.toFixed(1)}일(×${s.deathMedianRatio.toFixed(2)}) · 판도 교체 ${pct(s.topChanged)} · 세력 ${pct(s.factionsRatio)} · 인물 ${pct(s.npcsRatio)} · 사슬 엔딩 ${s.endingKinds}종`,
    ];
  },
  markdown: ({ chains, chronicles = [], c }) => {
    const s = chronicleStats(chains, chronicles, c);
    return [
      'M19 완료 기준(M19.7에서 정함, 기준 1은 M20.1에서 고침): 연대기 사슬 2생 이후 사망한 생애 비율과 사망한 생애의 생존 중앙값이 같은 시드의 새 강호 사슬과 각각 ±20% 안 · 시작 판도가 직전 생애와 다른 생애 30% 이상 · 마지막 생애 시작의 세력·인물 수가 2생째의 80% 이상 · 사슬 생애 엔딩 7종 이상.',
      '',
      `- 연대기 사슬 ${s.chains}개(같은 k의 새 강호 사슬과 짝), 2생 이후 — 사망한 생애 새 강호 ${pct(s.plainDeathRate)} · 연대기 ${pct(s.chronicleDeathRate)} · 비 ×${s.deathRateRatio.toFixed(2)} / 사망한 생애의 생존 중앙값 ${s.plainDeathMedian.toFixed(1)}일 · ${s.chronicleDeathMedian.toFixed(1)}일 · 비 ×${s.deathMedianRatio.toFixed(2)}`,
      `- 참고(옛 기준 1): 전체 생존 중앙값 ${s.plainMedian.toFixed(1)}일 · ${s.chronicleMedian.toFixed(1)}일 · 비 ×${s.medianRatio.toFixed(2)} — 사망(약 20일)과 엔딩(약 50일) 두 무더기가 반반이라 엔딩 구성에 크게 흔들림`,
      `- 세계 변화: 시작할 때 가장 강한 세력이 직전 생애와 다른 생애 ${pct(s.topChanged)} · 마지막 생애 연표 평균 ${s.timeline.toFixed(1)}줄`,
      `- 손상: 마지막 생애 시작 / 2생째 — 세력 수 ${pct(s.factionsRatio)} · 살아 있는 인물 ${pct(s.npcsRatio)}`,
      `- 사슬 생애 엔딩(두 모드) ${s.endingKinds}종: ${s.endings.map(([k, v]) => `${k} ${pct(v)}`).join(' · ') || '-'}`,
    ];
  },
};

/** 등록된 섹션 (순서대로 출력) */
export const SECTIONS: readonly Section[] = [
  lateCurveSection,
  wideSection,
  insightSection,
  lateGrowthSection,
  partySection,
  bondsSection,
  factionsSection,
  chronicleSection,
];

export function renderSections(
  input: SectionInput,
  sections: readonly Section[] = SECTIONS,
): RenderedSection[] {
  return sections
    .filter((s) => s.ready?.(input) ?? true)
    .map((s) => ({
      id: s.id,
      title: s.title,
      console: s.console(input),
      markdown: s.markdown(input),
    }));
}
