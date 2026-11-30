import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { SLOT_COUNT } from './flow.js';

/**
 * 세이브·계승 기록·설정·크래시 로그를 두는 폴더.
 *
 * 1. 환경 변수 `MURIM_HOME` 이 있으면 그곳
 * 2. 설치본(npm 전역·npx 의 node_modules 안, 단일 실행 파일)이면 `~/.murim-rogue`
 * 3. 저장소에서 개발 중이면 현재 폴더의 `saves/` (git 이 무시한다)
 */
export function resolveDataDir(
  env: NodeJS.ProcessEnv = process.env,
  moduleUrl: string = import.meta.url,
  cwd: string = process.cwd(),
  home: string = homedir(),
): string {
  const custom = env.MURIM_HOME?.trim();
  if (custom) return isAbsolute(custom) ? custom : resolve(cwd, custom);
  const installed = /[\\/]node_modules[\\/]/.test(decodeURI(moduleUrl)) || isSingleExecutable();
  return installed ? join(home, '.murim-rogue') : join(cwd, 'saves');
}

/** Node SEA 로 묶인 실행 파일인가 (node:sea 가 없는 환경에서는 false) */
function isSingleExecutable(): boolean {
  return (globalThis as { __MURIM_SEA__?: boolean }).__MURIM_SEA__ === true;
}

export const DATA_DIR = resolveDataDir();

/** 세이브 칸 수 (M20.3). 칸마다 세이브·계승 기록·생애 저장 복구가 따로다. */
export { SLOT_COUNT };

/** 칸의 폴더: 1칸은 저장 폴더 그대로(옛 세이브가 1칸), 2칸부터 `slot{n}/` */
export function slotDir(n: number, dataDir: string = DATA_DIR): string {
  return n === 1 ? dataDir : join(dataDir, `slot${n}`);
}

/** 실행 인자 `--slot N` (1~SLOT_COUNT). 없거나 틀리면 null */
export function parseSlot(args: readonly string[]): number | null {
  const i = args.indexOf('--slot');
  const n = i < 0 ? NaN : Number(args[i + 1]);
  return Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT ? n : null;
}
