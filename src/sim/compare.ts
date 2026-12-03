/**
 * 켜고 끈 비교 (M13.5): `npm run simulate -- 2000 --compare 키=값`.
 * `data/balance.json`의 값 하나를 바꾼 콘텐츠로 같은 시드를 다시 돌려, 주요 지표를 나란히 본다.
 * 3기의 큰 시스템(동료·경영·연대기 등)은 balance 플래그로 끌 수 있게 만들고 이 비교로 영향을 잰다.
 */
import type { Content } from '../content/schema.js';
import type { Report } from './aggregate.js';
import { combatStats } from './combat-stats.js';
import { LATE_DAYS } from './days.js';
import { lateCurve, type SectionInput } from './sections.js';
import { relationCount, relationshipStats } from './relationship-stats.js';

export interface Override {
  key: string;
  value: unknown;
}

/** "키=값" (값은 JSON. 따옴표 없는 글자는 문자열로) */
export function parseOverride(text: string): Override {
  const i = text.indexOf('=');
  if (i <= 0) throw new Error(`--compare 는 "키=값" 형식입니다: ${text}`);
  const key = text.slice(0, i).trim();
  const raw = text.slice(i + 1).trim();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }
  return { key, value };
}

/** balance 값 하나를 바꾼 콘텐츠 (원본은 그대로). 없는 키·다른 타입이면 오류. */
export function applyOverride(c: Content, o: Override | null | undefined): Content {
  if (!o) return c;
  const balance = c.balance as Record<string, unknown>;
  if (!(o.key in balance)) throw new Error(`balance 에 '${o.key}' 가 없습니다`);
  const before = balance[o.key];
  const kind = (v: unknown) => (Array.isArray(v) ? 'array' : typeof v);
  if (kind(before) !== kind(o.value))
    throw new Error(
      `balance.${o.key} 는 ${kind(before)} 입니다 (받은 값: ${JSON.stringify(o.value)})`,
    );
  return { ...c, balance: { ...c.balance, [o.key]: o.value } as Content['balance'] };
}

const fmt = (v: number, unit: string) =>
  unit === '%' ? `${(v * 100).toFixed(1)}%` : `${v.toFixed(1)}${unit}`;

/** 비교 지표: [이름, 값 뽑기, 단위] */
const METRICS: [string, (r: Report, c: Content) => number, string][] = [
  ['생존 중앙값', (r) => r.days.p50, '일'],
  ['생존 평균', (r) => r.days.mean, '일'],
  ['3일 내 사망', (r) => r.early / Math.max(1, r.runs), '%'],
  ['30일째 수위 중앙값', (r) => r.growth.find((g) => g.day === 30)?.medianExp ?? 0, ''],
  ['생애 포인트 평균', (r) => r.points.mean, ''],
  [
    '객사 엔딩',
    (r) => (r.endings.find(([k]) => k === '객사')?.[1] ?? 0) / Math.max(1, r.runs),
    '%',
  ],
];

/** 두 리포트의 주요 지표 비교 (콘솔용) */
export function compareLines(a: Report, b: Report, label: string, c: Content): string[] {
  const out = [`비교: 기준 ↔ ${label}`];
  for (const [name, get, unit] of METRICS) {
    const x = get(a, c);
    const y = get(b, c);
    const diff = y - x;
    const sign = diff > 0 ? '+' : '';
    out.push(`  ${name}: ${fmt(x, unit)} → ${fmt(y, unit)} (${sign}${fmt(diff, unit)})`);
  }
  return out;
}

/** 오래 버티는 봇까지 돌렸으면 후반 생존도 비교한다 */
export function compareLateLines(a: SectionInput, b: SectionInput): string[] {
  const la = lateCurve(a);
  const lb = lateCurve(b);
  if (!la.runs || !lb.runs) return [];
  return LATE_DAYS.map(
    (d, k) => `  후반 ${d}일 생존: ${fmt(la.alive[k] ?? 0, '%')} → ${fmt(lb.alive[k] ?? 0, '%')}`,
  );
}

type SimulationReport = { report: Report; input: SectionInput };

/** 은원 기록·방문을 켜고 끈 첫 생애의 같은 시드 비교. */
export function compareRelationshipLines(a: SimulationReport, b: SimulationReport): string[] {
  if (a.input.c.balance.relationshipsEnabled === b.input.c.balance.relationshipsEnabled) return [];
  const [on, off] = a.input.c.balance.relationshipsEnabled ? [a, b] : [b, a];
  const o = relationshipStats(on.input.runs, []);
  const f = relationshipStats(off.input.runs, []);
  const day30 = (r: Report) => r.growth.find((g) => g.day === 30 && g.alive)?.realm ?? '-';
  const [ol, fl] = [lateCurve(on.input), lateCurve(off.input)];
  const late =
    ol.runs && fl.runs
      ? LATE_DAYS.map(
          (day, i) =>
            `| 오래 버티는 봇 ${day}일 생존 | ${fmt(ol.alive[i] ?? 0, '%')} | ${fmt(fl.alive[i] ?? 0, '%')} |`,
        )
      : [];
  return [
    '| 지표 | 은원 켬 | 은원 끔 |',
    '| --- | --- | --- |',
    `| 30일 이상 산 생애 중 은원 방문 경험 | ${relationCount(o.longWithVisit, o.longLived)} | ${relationCount(f.longWithVisit, f.longLived)} |`,
    `| 방문 사건 수 | 보은 ${o.favors}건 · 원한 ${o.grudges}건 | 보은 ${f.favors}건 · 원한 ${f.grudges}건 |`,
    `| 혼인한 생애 | ${relationCount(o.marriages, o.lives)} | ${relationCount(f.marriages, f.lives)} |`,
    `| 생존 중앙값 | ${fmt(on.report.days.p50, '일')} | ${fmt(off.report.days.p50, '일')} |`,
    `| 3일 내 사망 | ${relationCount(on.report.early, o.lives)} | ${relationCount(off.report.early, f.lives)} |`,
    `| 30일째 경지 | ${day30(on.report)} | ${day30(off.report)} |`,
    ...late,
  ];
}

/** 같은 시드에서 동료만 켜고 끈 경우의 판정 자료. */
export function compareCompanionLines(a: SimulationReport, b: SimulationReport): string[] {
  if (a.input.c.balance.companionsEnabled === b.input.c.balance.companionsEnabled) return [];
  const [on, off] = a.input.c.balance.companionsEnabled ? [a, b] : [b, a];
  const o = combatStats(on.input.runs);
  const f = combatStats(off.input.runs);
  const [ol, fl] = [lateCurve(on.input), lateCurve(off.input)];
  const day30 = (result: Report) =>
    result.growth.find((g) => g.day === 30 && g.alive)?.realm ?? '-';
  const count = (n: number, d: number) => (d ? `${n}/${d} (${((n * 100) / d).toFixed(2)}%)` : '-');
  const medianDelta = off.report.days.p50
    ? fmt(Math.abs(on.report.days.p50 - off.report.days.p50) / off.report.days.p50, '%')
    : '-';
  const lateRows =
    ol.runs && fl.runs
      ? LATE_DAYS.map(
          (day, i) =>
            `| 오래 버티는 봇 ${day}일 생존 | ${count(Math.round((ol.alive[i] ?? 0) * ol.runs), ol.runs)} | ${count(Math.round((fl.alive[i] ?? 0) * fl.runs), fl.runs)} |`,
        )
      : [];
  return [
    '| 지표 | 동료 켬 | 동료 끔 |',
    '| --- | --- | --- |',
    `| 생존 중앙값 | ${fmt(on.report.days.p50, '일')} | ${fmt(off.report.days.p50, '일')} |`,
    `| 3일 내 사망 | ${count(on.report.early, o.runs)} | ${count(off.report.early, f.runs)} |`,
    `| 30일째 경지 | ${day30(on.report)} | ${day30(off.report)} |`,
    `| 한 번이라도 동행한 생애 | ${count(o.accompanied, o.runs)} | ${count(f.accompanied, f.runs)} |`,
    `| 동료가 참가한 전투 | ${count(o.companionFights, o.fights)} | ${count(f.companionFights, f.fights)} |`,
    `| 전체 사망 중 무리 전투 사망 | ${count(o.groupDeaths, o.deaths)} | ${count(f.groupDeaths, f.deaths)} |`,
    `| 전체 전투당 평균 명령 | ${o.commandsPerFight.toFixed(2)}회 | ${f.commandsPerFight.toFixed(2)}회 |`,
    `| 무리 전투당 평균 명령 | ${o.commandsPerGroupFight.toFixed(2)}회 | ${f.commandsPerGroupFight.toFixed(2)}회 |`,
    ...lateRows,
    '',
    `동료 끔을 기준으로 생존 중앙값 차이는 ${medianDelta}다.`,
  ];
}
