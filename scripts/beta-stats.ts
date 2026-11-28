/** 베타 제보와 설문을 집계한다. 사용법과 검토 파일 형식은 docs/BETA.md 참고. */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { loadContent } from '../src/content/load.js';
import type { LifeRecord } from '../src/engine/legacy.js';
import { BetaReviewSchema, formatBetaReview } from '../src/sim/beta-review.js';
import { botBaseline, formatHumanStats, humanStats, livesFrom } from '../src/sim/beta.js';
import { summarizeRun } from '../src/sim/report.js';
import { BUNDLE_KIND } from '../src/ui/bundle.js';

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readReports(inputs: string[]): LifeRecord[][] {
  const files = inputs.flatMap((p) =>
    statSync(p).isDirectory()
      ? readdirSync(p)
          .filter((f) => f.endsWith('.json'))
          .map((f) => join(p, f))
      : [p],
  );
  if (files.length === 0) throw new Error('집계할 제보 파일이 없습니다.');

  const players: LifeRecord[][] = [];
  for (const file of files) {
    let raw: unknown;
    try {
      raw = readJson(file);
    } catch {
      console.warn(`건너뜀 (JSON을 읽을 수 없음): ${file}`);
      continue;
    }
    const lives = livesFrom(raw);
    if (!lives) console.warn(`건너뜀 (계승 기록 없음): ${file}`);
    else if (lives.length) players.push(lives);
  }
  return players;
}

function readReview(path: string) {
  const review = BetaReviewSchema.parse(readJson(path));
  if (review.gameVersion !== pkg.version) {
    throw new Error(
      `검토 대상 버전은 ${review.gameVersion}입니다. 현재 버전은 ${pkg.version}입니다.`,
    );
  }
  const players: LifeRecord[][] = [];
  const firsts: LifeRecord[] = [];
  const usedReports = new Set<string>();
  for (const { id, report, priorLives } of review.testers) {
    if (report === undefined) continue;
    const file = realpathSync(resolve(dirname(path), report));
    if (usedReports.has(file))
      throw new Error(`여러 참가자가 같은 제보 파일을 참조합니다: ${report}`);
    usedReports.add(file);
    const raw = readJson(file);
    const bundle =
      raw && typeof raw === 'object' && 'kind' in raw && raw.kind === BUNDLE_KIND ? raw : null;
    if (bundle && (!('gameVersion' in bundle) || bundle.gameVersion !== review.gameVersion)) {
      throw new Error(`${id} 참가자의 제보 묶음 버전이 검토 대상과 다릅니다: ${report}`);
    }
    const noLives =
      bundle &&
      'legacy' in bundle &&
      bundle.legacy === null &&
      'legacyError' in bundle &&
      bundle.legacyError === null;
    const lives = noLives ? [] : livesFrom(raw);
    if (!lives) throw new Error(`${id} 참가자의 계승 기록을 읽을 수 없습니다: ${report}`);
    if (priorLives > lives.length)
      throw new Error(`${id} 참가자의 이전 생애 수가 전체보다 많습니다.`);
    const current = lives.slice(priorLives);
    if (current.length) players.push(current);
    if (priorLives === 0 && current[0]) firsts.push(current[0]);
  }
  return { review, players, firsts };
}

function main(): void {
  const { values, positionals } = parseArgs({
    options: { bot: { type: 'string', default: '400' }, review: { type: 'string' } },
    allowPositionals: true,
  });
  const botRuns = Number(values.bot);
  if (!/^\d+$/.test(values.bot) || !Number.isSafeInteger(botRuns)) {
    throw new Error('--bot에는 0 이상의 정수를 입력하세요.');
  }
  if (values.review !== undefined ? positionals.length > 0 : positionals.length === 0) {
    throw new Error(
      '사용법: npm run beta:stats -- <파일 또는 폴더...> [--bot N]\n' +
        '        npm run beta:stats -- --review <검토 파일> [--bot N]',
    );
  }

  const c = loadContent();
  const reviewed = values.review === undefined ? null : readReview(values.review);
  const human = humanStats(reviewed?.players ?? readReports(positionals), c, reviewed?.firsts);
  const lines = reviewed ? [...formatBetaReview(reviewed.review), ''] : [];
  let bot = null;
  if (botRuns > 0 && human.firstLives > 0) {
    console.log(`봇 ${botRuns}판 시뮬레이션 중…`);
    bot = botBaseline(Array.from({ length: botRuns }, (_, i) => summarizeRun(i, c)));
  }
  lines.push(...formatHumanStats(human, bot));
  if (!bot && (reviewed || botRuns > 0)) {
    const reason = human.firstLives === 0 ? '첫 생애 기록 부족' : '봇 비교 생략';
    lines.push(`생존 곡선: 확인 대기 (${reason})`);
  }
  console.log(lines.join('\n'));
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
