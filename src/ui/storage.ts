import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { lock } from 'proper-lockfile';
import { z } from 'zod';
import { DATA_DIR } from './paths.js';
import { deserialize, SaveError, SaveVersionError, serialize } from '../engine/save.js';
import type { GameState } from '../engine/state.js';
import { dayOf } from '../engine/clock.js';
import type { Content } from '../content/schema.js';
import { parseMode, type DisplayMode } from './display.js';
import {
  decodeLegacy,
  emptyLegacy,
  LegacyError,
  LegacyVersionError,
  parseLegacy,
  type Legacy,
} from '../engine/legacy.js';

/** 칸의 세이브. 로그라이트 규칙: 사망 시 삭제(영구 죽음). 2칸부터는 칸 폴더(`slotDir`) 안의 같은 이름. */
const SAVE_FILE = 'slot1.json';
const LEGACY_FILE = 'legacy.json';
const LIFE_CHANGE_FILE = 'life-change.json';
export const SAVE_PATH = join(DATA_DIR, SAVE_FILE);

/** 칸 폴더(`slotDir`)의 세이브·계승 기록 경로 */
export const savePath = (dir: string) => join(dir, SAVE_FILE);
export const legacyPath = (dir: string) => join(dir, LEGACY_FILE);

export function hasSave(path = SAVE_PATH): boolean {
  return existsSync(path);
}

export function writeSave(state: GameState, path = SAVE_PATH): void {
  replaceFile(path, serialize(state));
}

export function readSave(content: Content, path = SAVE_PATH): GameState {
  return deserialize(readFileSync(path, 'utf8'), content);
}

export function deleteSave(path = SAVE_PATH): void {
  rmSync(path, { force: true });
}

/** 계승 기록: 생애를 넘어 남는 유일한 파일. 영구 죽음으로 지워지지 않는다. */
export const LEGACY_PATH = join(DATA_DIR, LEGACY_FILE);

/**
 * 계승 기록을 읽는다. 없으면 빈 기록.
 * 손상됐으면 .bak 으로 옮겨 두고 빈 기록으로 시작한다 (warning 에 사유).
 */
export function readLegacy(
  path = LEGACY_PATH,
  { backupCorrupt = true } = {},
): { legacy: Legacy; warning: string | null } {
  try {
    return { legacy: parseLegacy(readFileSync(path, 'utf8')), warning: null };
  } catch (err) {
    if (hasErrorCode(err, 'ENOENT')) return { legacy: emptyLegacy(), warning: null };
    if (!(err instanceof LegacyError) || err instanceof LegacyVersionError) throw err;
    if (!backupCorrupt) return { legacy: emptyLegacy(), warning: err.message };
    renameSync(path, `${path}.bak`);
    return {
      legacy: emptyLegacy(),
      warning: `${err.message} 손상된 파일은 ${path}.bak 으로 옮겼다.`,
    };
  }
}

export function writeLegacy(legacy: Legacy, path = LEGACY_PATH): void {
  replaceFile(path, JSON.stringify(legacy, null, 2));
}

function replaceFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text, { encoding: 'utf8', flush: true });
  renameSync(tmp, path); // 읽는 쪽에서는 완성된 파일만 보인다
}

const LifeChangeSchema = z.object({
  version: z.literal(1),
  legacy: z.record(z.string(), z.unknown()),
  save: z.record(z.string(), z.unknown()).nullable(),
});

/** 새 생애의 세이브와 지출, 또는 결산과 슬롯 삭제를 함께 확정한다. */
export function persistLifeChange(legacy: Legacy, save: GameState | null, dir = DATA_DIR): void {
  const pending = join(dir, LIFE_CHANGE_FILE);
  if (existsSync(pending)) throw new Error('중단된 생애 기록을 먼저 복구해야 합니다.');
  replaceFile(pending, JSON.stringify({ version: 1, legacy, save }));
  applyLifeChange(legacy, save, dir, pending);
}

/** 두 파일의 최종 상태를 다시 적용하므로 반복 실행해도 포인트는 한 번만 바뀐다. */
export function recoverLifeChange(content: Content, dir = DATA_DIR): boolean {
  const pending = join(dir, LIFE_CHANGE_FILE);
  if (!existsSync(pending)) return false;
  const parsed = LifeChangeSchema.safeParse(JSON.parse(readFileSync(pending, 'utf8')));
  if (!parsed.success) throw new Error('중단된 생애 기록의 형식을 읽을 수 없습니다.');
  const legacy = decodeLegacy(parsed.data.legacy);
  const save =
    parsed.data.save === null ? null : deserialize(JSON.stringify(parsed.data.save), content);
  readLegacy(join(dir, LEGACY_FILE), { backupCorrupt: false });
  try {
    readSave(content, join(dir, SAVE_FILE));
  } catch (err) {
    if (err instanceof SaveVersionError) throw err;
    if (!(err instanceof SaveError) && !hasErrorCode(err, 'ENOENT')) throw err;
  }
  applyLifeChange(legacy, save, dir, pending);
  return true;
}

function applyLifeChange(
  legacy: Legacy,
  save: GameState | null,
  dir: string,
  pending: string,
): void {
  writeLegacy(legacy, join(dir, LEGACY_FILE));
  const path = join(dir, SAVE_FILE);
  if (save) writeSave(save, path);
  else deleteSave(path);
  rmSync(pending);
}

/** 칸 고르기 화면의 한 줄: 비었음 / 생애 N번 · 진행 중 이름 N일째 */
export function slotSummary(dir: string, content: Content): string {
  const parts: string[] = [];
  try {
    const { legacy } = readLegacy(legacyPath(dir), { backupCorrupt: false });
    if (legacy.lives.length) parts.push(`생애 ${legacy.lives.length}번`);
    if (hasSave(savePath(dir))) {
      const s = readSave(content, savePath(dir));
      parts.push(`진행 중 ${s.player.name} ${dayOf(s.tick, content)}일째`);
    }
  } catch {
    parts.push('읽을 수 없음'); // 고른 뒤 평소 경로가 사유를 알린다
  }
  return parts.join(' · ') || '비었음';
}

export class SaveInUseError extends Error {}

/** 같은 저장 폴더를 쓰는 터미널 게임은 한 번에 하나만 실행한다. */
export async function lockProfile(dir = DATA_DIR): Promise<() => Promise<void>> {
  mkdirSync(dir, { recursive: true });
  try {
    return await lock(dir, { lockfilePath: join(dir, '.play.lock') });
  } catch (err) {
    if (hasErrorCode(err, 'ELOCKED')) {
      throw new SaveInUseError('저장 폴더가 사용 중입니다. 잠시 뒤 다시 실행하세요.');
    }
    throw err;
  }
}

function hasErrorCode(err: unknown, code: string): boolean {
  return err instanceof Error && 'code' in err && err.code === code;
}

// ── M5: 화면 설정·입력 히스토리 (게임 상태와 무관한 사용자 환경) ──

export const SETTINGS_PATH = join(DATA_DIR, 'settings.json');
export const HISTORY_PATH = join(DATA_DIR, 'history.txt');
export const HISTORY_SIZE = 200;

export interface Settings {
  mode: DisplayMode | null; // null: 실행 환경에 맞춰 자동
}

/** 설정을 읽는다. 없거나 깨졌으면 기본값 (설정 파일은 날아가도 괜찮다) */
export function readSettings(path = SETTINGS_PATH): Settings {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const mode =
      raw && typeof raw === 'object' && 'mode' in raw && typeof raw.mode === 'string'
        ? parseMode(raw.mode)
        : null;
    return { mode };
  } catch {
    return { mode: null };
  }
}

export function writeSettings(settings: Settings, path = SETTINGS_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings, null, 2), 'utf8');
}

/** 히스토리: 한 줄에 명령 하나, 최근 것이 위 (readline 의 history 순서) */
export function readHistory(path = HISTORY_PATH): string[] {
  try {
    return readFileSync(path, 'utf8').split('\n').filter(Boolean).slice(0, HISTORY_SIZE);
  } catch {
    return [];
  }
}

export function writeHistory(lines: readonly string[], path = HISTORY_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.slice(0, HISTORY_SIZE).join('\n') + '\n', 'utf8');
}
