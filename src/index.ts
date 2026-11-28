#!/usr/bin/env node
import { loadContent } from './content/load.js';
import { writeCrashReport } from './ui/crash.js';
import { pickMode } from './ui/display.js';
import { DATA_DIR } from './ui/paths.js';
import { runTerminal } from './ui/terminal.js';

// 사용법: murim-rogue [시드] [--plain | --reader | --color] [--version] [--where]
const args = process.argv.slice(2);

/** 처리하지 못한 오류: 로컬 크래시 기록을 남기고 종료한다 (세이브는 마지막 저장 시점 그대로) */
function fatal(err: unknown): never {
  const path = writeCrashReport({ kind: 'fatal', error: err });
  console.error(
    '\n⚠ 예기치 못한 오류로 게임을 종료합니다. 세이브는 마지막으로 저장한 시점에 남아 있습니다.',
  );
  console.error(
    path ? `  오류 기록: ${path}` : `  ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
process.on('uncaughtException', fatal);
process.on('unhandledRejection', fatal);

async function main(): Promise<void> {
  if (args.includes('--version') || args.includes('-v')) {
    const { GAME_VERSION } = await import('./ui/crash.js');
    console.log(`murim-rogue ${GAME_VERSION}`);
    return;
  }
  if (args.includes('--where')) {
    console.log(`세이브·설정·오류 기록 폴더: ${DATA_DIR}`);
    return;
  }
  const seed = args.find((a) => !a.startsWith('-'));
  const mode = pickMode(args, process.env, !!process.stdout.isTTY);
  const modeForced = args.some((a) =>
    ['--plain', '--no-color', '--reader', '--screen-reader', '--color'].includes(a),
  );
  if (mode !== 'reader') console.log('=== 무림 로그 ===');
  else console.log('무림 로그. 화면낭독기 모드로 시작합니다.');
  await runTerminal(loadContent(), { seed, mode, modeForced });
}

main().catch(fatal);
