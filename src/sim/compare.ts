/**
 * 켜고 끈 비교 (M13.5): `npm run simulate -- 2000 --compare 키=값`.
 * `data/balance.json`의 값 하나를 바꾼 콘텐츠로 같은 시드를 다시 돌려, 주요 지표를 나란히 본다.
 * 3기의 큰 시스템(동료·경영·연대기 등)은 balance 플래그로 끌 수 있게 만들고 이 비교로 영향을 잰다.
 */
import type { Content } from '../content/schema.js';
import type { Report } from './aggregate.js';
import { LATE_DAYS } from './days.js';
import { lateCurve, type SectionInput } from './sections.js';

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
