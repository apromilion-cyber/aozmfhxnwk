/**
 * 베타 집계: 테스터가 보낸 제보 묶음(beta-report-*.json) 또는 legacy.json 을 모아
 * 사람의 생존 곡선을 내고, 같은 버전의 봇 시뮬레이션과 견준다 (docs/BETA.md 판단 기준).
 *
 * 사용법: npm run beta:stats -- <파일 또는 폴더...> [--bot N]
 *  --bot N   봇 N판을 돌려 비교한다 (기본 400, 0 이면 생략)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadContent } from '../src/content/load.js';
import type { LifeRecord } from '../src/engine/legacy.js';
import { formatHumanStats, humanStats, livesFrom } from '../src/sim/beta.js';
import { quantile, summarizeRun } from '../src/sim/report.js';

const args = process.argv.slice(2);
const botIdx = args.indexOf('--bot');
const botRuns = botIdx >= 0 ? Number(args[botIdx + 1] ?? 0) : 400;
const inputs = args.filter((a, i) => !a.startsWith('--') && !(botIdx >= 0 && i === botIdx + 1));

const files = inputs.flatMap((p) =>
  statSync(p).isDirectory()
    ? readdirSync(p)
        .filter((f) => f.endsWith('.json'))
        .map((f) => join(p, f))
    : [p],
);
if (files.length === 0) {
  console.error('사용법: npm run beta:stats -- <파일 또는 폴더...> [--bot N]');
  process.exit(1);
}

const players: LifeRecord[][] = [];
for (const f of files) {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    console.warn(`건너뜀 (JSON 아님): ${f}`);
    continue;
  }
  const lives = livesFrom(raw);
  if (!lives) console.warn(`건너뜀 (계승 기록 없음): ${f}`);
  else if (lives.length) players.push(lives);
}

const c = loadContent();
let bot = null;
if (botRuns > 0) {
  console.log(`봇 ${botRuns}판 시뮬레이션 중…`);
  const runs = Array.from({ length: botRuns }, (_, i) => summarizeRun(i, c));
  bot = {
    medianDays: quantile(
      runs.map((r) => r.days),
      0.5,
    ),
    earlyDeath: runs.filter((r) => r.cause !== null && r.days <= 3).length / runs.length,
  };
}
console.log(formatHumanStats(humanStats(players, c), bot).join('\n'));
