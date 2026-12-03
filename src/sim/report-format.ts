/** 밸런스 리포트 — 출력: 콘솔 요약과 `docs/balance-report.md` 마크다운. `report.ts`에서 분리. */
import type { Report } from './aggregate.js';
/**
 * 밸런스 리포트 (M6): 봇 한 판·계승 사슬 하나를 요약하고, 요약 묶음을 통계로 모은다.
 * 순수 함수만 있다. 병렬 실행·파일 쓰기는 scripts/simulate.ts 가 맡는다.
 */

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
  for (const sec of r.sections) out.push(...sec.console);
  return out;
}

const bar = (ratio: number, width = 30) => '█'.repeat(Math.round(ratio * width));

/** docs/balance-report.md 용 마크다운 */
export function formatMarkdown(
  r: Report,
  meta: {
    contentStats: string[];
    companionComparison?: readonly string[];
    relationshipComparison?: readonly string[];
  },
): string {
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
    '## 사제와 장비',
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
  for (const sec of r.sections) L.push(`## ${sec.title}`, '', ...sec.markdown, '');
  if (meta.companionComparison?.length)
    L.push('## 동료 켬·끔 비교', '', ...meta.companionComparison, '');
  if (meta.relationshipComparison?.length)
    L.push('## 은원 켬·끔 비교', '', ...meta.relationshipComparison, '');
  return L.join('\n');
}
