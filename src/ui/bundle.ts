import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAVE_VERSION } from '../engine/state.js';
import { GAME_VERSION } from './crash.js';
import { DATA_DIR } from './paths.js';

/**
 * 베타 제보 묶음 (M8). 계승 기록과 크래시 기록을 파일 하나로 모은다.
 * 로컬에 쓰기만 하고 어디로도 보내지 않는다 — 플레이어가 직접 첨부한다.
 * 들어가는 것: 게임·세이브 버전, OS, 계승 기록(생애 기록: 캐릭터 이름·생존일·경지·사인 등), 크래시 기록.
 * 넣지 않는 것: 진행 중 세이브, 입력 히스토리, 설정.
 */
export const BUNDLE_KIND = 'murim-beta-bundle';

export interface BetaBundle {
  kind: typeof BUNDLE_KIND;
  version: 1;
  time: string;
  gameVersion: string;
  saveVersion: number;
  platform: string;
  node: string;
  /** legacy.json 내용 (없거나 손상됐으면 null, 손상은 legacyError 에) */
  legacy: unknown;
  legacyError: string | null;
  /** crash/*.json 내용 (최신 순) */
  crashes: unknown[];
}

export interface BundleInput {
  legacyText: string | null;
  crashTexts: readonly string[];
  now?: Date;
}

const parseOr = (text: string): { ok: true; value: unknown } | { ok: false; error: string } => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
};

export function buildBundle(input: BundleInput): BetaBundle {
  const legacy = input.legacyText === null ? null : parseOr(input.legacyText);
  return {
    kind: BUNDLE_KIND,
    version: 1,
    time: (input.now ?? new Date()).toISOString(),
    gameVersion: GAME_VERSION,
    saveVersion: SAVE_VERSION,
    platform: `${process.platform}-${process.arch}`,
    node: process.version,
    legacy: legacy?.ok ? legacy.value : null,
    legacyError: legacy && !legacy.ok ? legacy.error : null,
    crashes: input.crashTexts.flatMap((t) => {
      const r = parseOr(t);
      return r.ok ? [r.value] : [];
    }),
  };
}

const readIf = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, 'utf8') : null;

/** 저장 폴더의 계승·크래시 기록을 묶어 `beta-report-<시각>.json` 으로 쓰고 경로를 돌려준다 */
export function writeBundle(
  dir: string = DATA_DIR,
  now: Date = new Date(),
  slotFolder: string = dir,
): string {
  const crashDir = join(dir, 'crash'); // CRASH_DIR 과 같은 배치
  const legacyPath = join(slotFolder, 'legacy.json'); // 그 칸의 계승 기록 (storage 의 legacyPath)
  const crashTexts = existsSync(crashDir)
    ? readdirSync(crashDir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .reverse()
        .map((f) => readFileSync(join(crashDir, f), 'utf8'))
    : [];
  const bundle = buildBundle({ legacyText: readIf(legacyPath), crashTexts, now });
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const path = join(dir, `beta-report-${stamp}.json`);
  writeFileSync(path, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
  return path;
}
