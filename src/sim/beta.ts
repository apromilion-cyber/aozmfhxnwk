import type { Content } from '../content/schema.js';
import { decodeLegacy, LegacyError, type LifeRecord } from '../engine/legacy.js';
import { quantile, type RunSummary } from './report.js';

/**
 * 베타 집계 (M8): 테스터들이 보낸 계승 기록에서 사람의 생존 곡선을 뽑아 봇 리포트와 견준다.
 * 순수 함수. 파일 읽기는 scripts/beta-stats.ts 가 한다.
 */
export interface HumanStats {
  players: number;
  lives: number;
  /** 각 테스터의 첫 생애만 (계승 없이 시작한 생애 — 봇의 단판과 견줄 수 있다) */
  firstLives: number;
  medianDays: number;
  firstMedianDays: number;
  /** 3일 내 사망 비율 (첫 생애 기준, 봇과 같은 정의: 객사이고 3일 이하) */
  earlyDeath: number;
  endings: [string, number][];
  realms: [string, number][];
  causes: [string, number][];
}

/** 제보 묶음(beta-report-*.json) 또는 legacy.json 내용에서 생애 기록을 꺼낸다. 알아볼 수 없으면 null */
export function livesFrom(raw: unknown): LifeRecord[] | null {
  const legacy =
    raw && typeof raw === 'object' && 'kind' in raw && 'legacy' in raw
      ? (raw as { legacy: unknown }).legacy
      : raw;
  try {
    return decodeLegacy(legacy).lives;
  } catch (err) {
    if (err instanceof LegacyError) return null;
    throw err;
  }
}

const countBy = (xs: readonly string[]): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

const EARLY_DEATH_DAYS = 3;
const isEarlyDeath = (ending: string, days: number) =>
  ending === 'death' && Math.floor(days) <= EARLY_DEATH_DAYS;

export function humanStats(
  players: readonly LifeRecord[][],
  c: Content,
  firsts: readonly LifeRecord[] = players.flatMap((lives) => (lives[0] ? [lives[0]] : [])),
): HumanStats {
  const all = players.flat();
  const name = (id: string, list: readonly { id: string; name: string }[]) =>
    list.find((x) => x.id === id)?.name ?? id;
  return {
    players: players.length,
    lives: all.length,
    firstLives: firsts.length,
    medianDays: quantile(
      all.map((l) => l.days),
      0.5,
    ),
    firstMedianDays: quantile(
      firsts.map((l) => l.days),
      0.5,
    ),
    earlyDeath:
      firsts.filter((l) => isEarlyDeath(l.endingId, l.days)).length / Math.max(1, firsts.length),
    endings: countBy(all.map((l) => name(l.endingId, c.legacy.endings))),
    realms: countBy(all.map((l) => name(l.realmId, c.realms))),
    causes: countBy(all.flatMap((l) => (l.cause ? [l.cause] : []))),
  };
}

export interface BotBaseline {
  medianDays: number;
  earlyDeath: number;
}

export function botBaseline(
  runs: readonly Pick<RunSummary, 'days' | 'ending' | 'capped'>[],
): BotBaseline {
  return {
    medianDays: quantile(
      runs.map((r) => Math.floor(r.days)),
      0.5,
    ),
    earlyDeath:
      runs.filter((r) => !r.capped && isEarlyDeath(r.ending, r.days)).length /
      Math.max(1, runs.length),
  };
}

/** BETA.md 판단 기준: 사람의 3일 내 사망률이 봇의 2배 이내 */
export const EARLY_DEATH_LIMIT = 2;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const earlyPct = (x: number) => `${(x * 100).toFixed(2)}%`;
const list = (xs: [string, number][], n: number) =>
  xs
    .slice(0, 8)
    .map(([k, v]) => `${k} ${pct(v / Math.max(1, n))}`)
    .join(', ') || '-';

export function formatHumanStats(h: HumanStats, bot: BotBaseline | null): string[] {
  const median = h.lives ? `${h.medianDays}일` : '기록 없음';
  const firstMedian = h.firstLives ? `${h.firstMedianDays}일` : '기록 없음';
  const earlyDeath = h.firstLives ? earlyPct(h.earlyDeath) : '기록 없음';
  const lines = [
    `테스터 ${h.players}명 · 생애 ${h.lives}개 (첫 생애 ${h.firstLives}개)`,
    `생존일 중앙값: 전체 ${median} · 첫 생애 ${firstMedian}`,
    `첫 생애 3일 내 사망: ${earlyDeath}`,
    `엔딩: ${list(h.endings, h.lives)}`,
    `최종 경지: ${list(h.realms, h.lives)}`,
    `사인 상위: ${list(h.causes, h.lives)}`,
  ];
  if (bot && h.firstLives === 0) lines.push('', '봇 비교: 사람의 생애 기록이 없어 견줄 수 없다.');
  else if (bot) {
    const ratio = bot.earlyDeath > 0 ? h.earlyDeath / bot.earlyDeath : Infinity;
    const pass = h.earlyDeath <= bot.earlyDeath * EARLY_DEATH_LIMIT;
    lines.push(
      '',
      `봇 비교: 생존일 중앙값 봇 ${bot.medianDays.toFixed(1)}일 vs 사람 첫 생애 ${h.firstMedianDays}일`,
      `  3일 내 사망 봇 ${earlyPct(bot.earlyDeath)} vs 사람 ${earlyPct(h.earlyDeath)} → ${Number.isFinite(ratio) ? `${ratio.toFixed(2)}배` : '봇 0%'} · 기준(2배 이내) ${pass ? '통과' : '미달'}`,
    );
  }
  return lines;
}
