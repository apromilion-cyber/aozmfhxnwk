#!/usr/bin/env node
import { loadContent } from './content/load.js';
import { LegacyVersionError } from './engine/legacy.js';
import { SaveVersionError } from './engine/save.js';
import { writeCrashReport } from './ui/crash.js';
import { pickMode } from './ui/display.js';
import { DATA_DIR } from './ui/paths.js';
import { lockProfile, readLegacy, SaveInUseError } from './ui/storage.js';
import { runTerminal } from './ui/terminal.js';

// 사용법: murim-rogue [시드] [--plain | --reader | --color] [--version] [--where] [--bundle] [--family]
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
  if (args.includes('--family')) {
    const { familyTreeLines, legacyProgress } = await import('./engine/legacy.js');
    const { legacy, warning } = readLegacy(undefined, { backupCorrupt: false });
    if (warning) console.log(warning);
    const g = legacyProgress(legacy);
    console.log('가문 계보');
    for (const line of familyTreeLines(legacy, loadContent())) console.log(line);
    console.log(
      `생애 ${g.lives}번 · 모두 합쳐 ${g.totalDays}일 · 맞아 본 엔딩 ${g.endings}가지 · 같은 문파 최다 ${g.sectLives}생애`,
    );
    return;
  }
  if (args.includes('--bundle')) {
    const { writeBundle } = await import('./ui/bundle.js');
    const path = writeBundle();
    console.log(`베타 제보 묶음을 만들었습니다: ${path}`);
    console.log(
      '  들어 있는 것: 게임 버전·OS, 계승 기록(캐릭터 이름·생존일·경지·사인 등 생애 기록), 오류 기록.',
    );
    console.log('  자동으로 보내지 않습니다. 내용을 확인한 뒤 제보에 직접 첨부해 주세요.');
    return;
  }
  const seed = args.find((a) => !a.startsWith('-'));
  const mode = pickMode(args, process.env, !!process.stdout.isTTY);
  const modeForced = args.some((a) =>
    ['--plain', '--no-color', '--reader', '--screen-reader', '--color'].includes(a),
  );
  if (mode !== 'reader') console.log('=== 무림 로그 ===');
  else console.log('무림 로그. 화면낭독기 모드로 시작합니다.');
  const release = await lockProfile();
  try {
    await runTerminal(loadContent(), { seed, mode, modeForced });
  } finally {
    await release();
  }
}

main().catch((err: unknown) => {
  if (
    err instanceof SaveVersionError ||
    err instanceof LegacyVersionError ||
    err instanceof SaveInUseError
  ) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }
  fatal(err);
});
