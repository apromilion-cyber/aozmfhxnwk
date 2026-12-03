/**
 * 밸런스 시뮬레이션: 휴리스틱 봇으로 N판(+계승 사슬)을 돌려 생존·성장 통계를 낸다.
 *
 * 사용법: npm run simulate -- [판수=200] [--report [경로]] [--workers N] [--chains N] [--long N] [--compare 키=값]
 *  --report    마크다운 리포트를 쓴다 (기본 docs/balance-report.md)
 *  --workers   병렬 워커 수 (기본: CPU 수, 최대 8)
 *  --chains    계승 사슬 수 (기본: 판수/20, 최소 4)
 *  --long      오래 버티는 봇(100일까지)의 판수 — 후반 곡선 (기본: 판수/5, 최소 20)
 *  --compare   balance 값 하나를 바꿔 같은 시드로 다시 돌리고 주요 지표를 비교한다 (예: encounterBaseChance=0.3)
 *
 * 판별 결과는 시드로만 정해지므로 워커 수와 무관하게 같은 리포트가 나온다.
 */
import { availableParallelism } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { format } from 'prettier';
import { loadContent } from '../src/content/load.js';
import {
  applyOverride,
  compareCompanionLines,
  compareLateLines,
  compareLines,
  compareRelationshipLines,
  parseOverride,
  type Override,
} from '../src/sim/compare.js';
import {
  aggregate,
  formatMarkdown,
  formatSummary,
  summarizeChain,
  summarizeRun,
  type ChainSummary,
  type RunSummary,
} from '../src/sim/report.js';

interface Job {
  kind: 'run' | 'chain' | 'long';
  ids: number[];
  override: Override | null;
}

if (!isMainThread) {
  const job = workerData as Job;
  const c = applyOverride(loadContent(), job.override);
  const out = job.ids.map((i) =>
    job.kind === 'chain' ? summarizeChain(i, c) : summarizeRun(i, c, { long: job.kind === 'long' }),
  );
  parentPort?.postMessage(out);
} else {
  await main();
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : (args[i + 1] ?? '');
  };
  const runs = Number(
    args.find((a, i) => /^\d+$/.test(a) && !args[i - 1]?.startsWith('--')) ?? 200,
  );
  const workers = Math.max(1, Math.min(8, Number(opt('--workers') ?? availableParallelism())));
  const chains = Number(opt('--chains') ?? Math.max(4, Math.floor(runs / 20)));
  const longRuns = Number(opt('--long') ?? Math.max(20, Math.floor(runs / 5)));
  const compareArg = opt('--compare');
  const override = compareArg ? parseOverride(compareArg) : null;
  const reportArg = args.includes('--report') ? opt('--report') : undefined;
  const reportPath =
    reportArg === undefined
      ? null
      : reportArg && !reportArg.startsWith('--')
        ? reportArg
        : 'docs/balance-report.md';

  const c = loadContent();
  if (override) applyOverride(c, override); // 잘못된 키·타입이면 워커를 띄우기 전에 멈춘다
  const started = performance.now();
  const runAll = async (o: Override | null) => {
    const runResults = await fanOut<RunSummary>('run', runs, workers, o);
    // 비교에 쓰는 지표는 첫 생애에서 집계한다. 계승 사슬은 기준 리포트에만 담는다.
    const chainResults = await fanOut<ChainSummary>('chain', o ? 0 : chains, workers, o);
    const longResults = await fanOut<RunSummary>('long', longRuns, workers, o);
    const cc = applyOverride(c, o);
    return {
      report: aggregate(runResults, chainResults, cc, longResults),
      input: { runs: runResults, chains: chainResults, long: longResults, c: cc },
    };
  };
  const base = await runAll(null);
  const report = base.report;
  let companionComparison: string[] = [];
  let relationshipComparison: string[] = [];
  for (const line of formatSummary(report)) console.log(line);
  if (override) {
    const label = `${override.key}=${JSON.stringify(override.value)}`;
    const other = await runAll(override);
    console.log('');
    for (const line of compareLines(report, other.report, label, c)) console.log(line);
    for (const line of compareLateLines(base.input, other.input)) console.log(line);
    if (override.key === 'companionsEnabled') {
      companionComparison = compareCompanionLines(base, other);
      if (companionComparison.length) console.log(`\n${companionComparison.join('\n')}`);
    }
    if (override.key === 'relationshipsEnabled') {
      relationshipComparison = compareRelationshipLines(base, other);
      if (relationshipComparison.length) console.log(`\n${relationshipComparison.join('\n')}`);
    }
  }
  console.log(`(${((performance.now() - started) / 1000).toFixed(1)}초, 워커 ${workers}개)`);

  if (reportPath) {
    const events =
      c.encounters.length + c.fortunes.reduce((n, f) => n + Object.keys(f.nodes).length, 0);
    const contentStats = [
      `콘텐츠: 지역 ${c.regions.length} · 무공 ${c.martialArts.length} · 적 ${c.enemies.length} · ` +
        `인카운터 ${c.encounters.length} · 기연 ${c.fortunes.length} (이벤트 합계 ${events}) · 비급 ${c.manuals.length}`,
    ];
    mkdirSync(dirname(reportPath), { recursive: true });
    // 저장소의 포맷 검사(format:check)를 통과하도록 Prettier 로 표를 정렬해 쓴다
    const md = await format(
      formatMarkdown(report, { contentStats, companionComparison, relationshipComparison }),
      {
        parser: 'markdown',
      },
    );
    writeFileSync(reportPath, md, 'utf8');
    console.log(`리포트: ${reportPath}`);
  }
}

/** ids 0..n-1 을 워커들에 나눠 돌리고 원래 순서대로 합친다 */
async function fanOut<T>(
  kind: Job['kind'],
  n: number,
  workers: number,
  override: Override | null,
): Promise<T[]> {
  if (n === 0) return [];
  const groups: number[][] = Array.from({ length: Math.min(workers, n) }, () => []);
  for (let i = 0; i < n; i++) groups[i % groups.length]?.push(i);
  const parts = await Promise.all(
    groups.map(
      (ids) =>
        new Promise<T[]>((resolve, reject) => {
          const w = new Worker(new URL(import.meta.url), {
            workerData: { kind, ids, override } satisfies Job,
            execArgv: ['--import', 'tsx'],
          });
          w.once('message', (m: T[]) => resolve(m));
          w.once('error', reject);
          w.once('exit', (code) => {
            if (code !== 0) reject(new Error(`워커 종료 코드 ${code}`));
          });
        }),
    ),
  );
  const out: T[] = new Array<T>(n);
  groups.forEach((ids, g) => ids.forEach((id, k) => (out[id] = parts[g]?.[k] as T)));
  return out;
}
