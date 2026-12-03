import type { GameState } from '../engine/state.js';
import type { ChainSummary, RunSummary } from './report.js';
import type { Section } from './sections.js';

const VISIT_DAYS = 30;
const POINTS_LIFE = 10;
const UNLOCK_LIVES = 15;

export interface RelationshipRunSummary {
  favors: number;
  grudges: number;
  married: boolean;
  parent: boolean;
}

export function summarizeRelationships(s: GameState): RelationshipRunSummary {
  let favors = 0;
  let grudges = 0;
  for (const memory of s.relationships) {
    // 방문을 개시할 때만 표시되며, 그 뒤에 결투나 거절로 끝나도 기록에 남는다.
    if (!memory.visited) continue;
    if (memory.kind === 'favor') favors++;
    else grudges++;
  }
  return {
    favors,
    grudges,
    married: s.player.kinship.spouse !== null,
    parent: s.player.kinship.children.length > 0,
  };
}

export function relationshipStats(runs: readonly RunSummary[], chains: readonly ChainSummary[]) {
  const longLived = runs.filter(({ days }) => days >= VISIT_DAYS);
  const withVisit = ({ relationships: { favors, grudges } }: RunSummary) => favors + grudges > 0;
  const points = chains.filter((ch) => ch.points.length >= POINTS_LIFE);
  const totalAt = (i: number) => points.reduce((n, ch) => n + (ch.points[i] ?? 0), 0);
  const completed = chains.filter((ch) => ch.days.length >= UNLOCK_LIVES);
  const firstPoints = totalAt(0);
  const tenthPoints = totalAt(POINTS_LIFE - 1);
  return {
    lives: runs.length,
    visits: runs.filter(withVisit).length,
    favors: runs.reduce((n, r) => n + r.relationships.favors, 0),
    grudges: runs.reduce((n, r) => n + r.relationships.grudges, 0),
    longLived: longLived.length,
    longWithVisit: longLived.filter(withVisit).length,
    marriages: runs.filter((r) => r.relationships.married).length,
    parents: runs.filter((r) => r.relationships.parent).length,
    chainLives: chains.reduce((n, ch) => n + ch.days.length, 0),
    childHeirs: chains.reduce((n, ch) => n + ch.childHeirLives, 0),
    completed: completed.length,
    allUnlocked: completed.filter((ch) => ch.allUnlocked > 0 && ch.allUnlocked <= UNLOCK_LIVES)
      .length,
    pointsChains: points.length,
    firstMean: firstPoints / Math.max(1, points.length),
    tenthMean: tenthPoints / Math.max(1, points.length),
    pointsRatio: firstPoints > 0 ? tenthPoints / firstPoints : null,
  };
}

export const relationCount = (n: number, d: number) =>
  d ? `${n}/${d} (${((n * 100) / d).toFixed(2)}%)` : '-';

export const relationshipSection: Section = {
  id: 'relationships',
  title: '인연',
  ready: ({ runs, chains }) => runs.length > 0 || chains.length > 0,
  console: ({ runs, chains }) => {
    const s = relationshipStats(runs, chains);
    const points = s.pointsRatio === null ? '-' : `${s.pointsRatio.toFixed(2)}배`;
    return [
      `인연: ${VISIT_DAYS}일 이상 생애의 은원 방문 ${relationCount(s.longWithVisit, s.longLived)} · 혼인 ${relationCount(s.marriages, s.lives)} · 자녀 후손 ${relationCount(s.childHeirs, s.chainLives)} · 10생/1생 포인트 ${points}`,
    ];
  },
  markdown: ({ runs, chains }) => {
    const s = relationshipStats(runs, chains);
    const points = s.pointsRatio === null ? '-' : `${s.pointsRatio.toFixed(2)}배`;
    const verdict = (pass: boolean) => (pass ? '충족' : '미달');
    return [
      `은원 방문·혼인·자녀는 기본 봇의 첫 생애 ${runs.length}판을 센다. 은원 방문은 소문을 들은 인물이 찾아와 기연을 열었을 때 센다. 자녀 후손은 계승 사슬 ${chains.length}개의 전체 생애에서 실제 자녀로 태어난 경우를 센다.`,
      '',
      '| 지표 | 결과 | M17 기준 | 판정 |',
      '| --- | --- | --- | --- |',
      `| 은원 방문이 한 번 이상 열린 생애 | ${relationCount(s.visits, s.lives)} | | |`,
      `| 방문 사건 수 | 보은 ${s.favors}건 · 원한 ${s.grudges}건 | | |`,
      `| ${VISIT_DAYS}일 이상 산 생애 중 은원 방문 경험 | ${relationCount(s.longWithVisit, s.longLived)} | 50% 이상 | ${s.longLived ? verdict(s.longWithVisit * 2 >= s.longLived) : '-'} |`,
      `| 혼인한 생애 | ${relationCount(s.marriages, s.lives)} | | |`,
      `| 자녀를 맞이한 생애 | ${relationCount(s.parents, s.lives)} | | |`,
      `| 자녀 후손으로 태어난 사슬 생애 | ${relationCount(s.childHeirs, s.chainLives)} | 10% 이상 | ${s.chainLives ? verdict(s.childHeirs * 10 >= s.chainLives) : '-'} |`,
      `| ${UNLOCK_LIVES}생 안에 모든 해금이 열린 사슬 | ${relationCount(s.allUnlocked, s.completed)} | | |`,
      `| ${POINTS_LIFE}생째 / 첫 생애 포인트 평균 | ${points} | 2배 이하 | ${s.pointsRatio === null ? '-' : verdict(s.pointsRatio <= 2)} |`,
      '',
      ...(s.pointsChains
        ? [
            `- ${POINTS_LIFE}생 이상 진행한 사슬 ${s.pointsChains}개에서 첫 생애 평균 ${s.firstMean.toFixed(1)}점, ${POINTS_LIFE}생째 평균 ${s.tenthMean.toFixed(1)}점을 받았다.`,
          ]
        : []),
    ];
  },
};
