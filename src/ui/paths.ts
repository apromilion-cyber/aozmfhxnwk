import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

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
