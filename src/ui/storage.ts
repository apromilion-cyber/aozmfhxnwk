import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deserialize, serialize } from '../engine/save.js';
import type { GameState } from '../engine/state.js';
import type { Content } from '../content/schema.js';
import { parseMode, type DisplayMode } from './display.js';
import { emptyLegacy, LegacyError, parseLegacy, type Legacy } from '../engine/legacy.js';

/** 단일 슬롯 세이브. 로그라이트 규칙: 사망 시 삭제(영구 죽음). */
export const SAVE_PATH = join(process.cwd(), 'saves', 'slot1.json');

export function hasSave(path = SAVE_PATH): boolean {
  return existsSync(path);
}

export function writeSave(state: GameState, path = SAVE_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, serialize(state), 'utf8');
  renameSync(tmp, path); // 원자적 교체로 저장 중 크래시 시 세이브 손상 방지
}

export function readSave(content: Content, path = SAVE_PATH): GameState {
  return deserialize(readFileSync(path, 'utf8'), content);
}

export function deleteSave(path = SAVE_PATH): void {
  rmSync(path, { force: true });
}

/** 계승 기록: 생애를 넘어 남는 유일한 파일. 영구 죽음으로 지워지지 않는다. */
export const LEGACY_PATH = join(process.cwd(), 'saves', 'legacy.json');

/**
 * 계승 기록을 읽는다. 없으면 빈 기록.
 * 손상됐으면 .bak 으로 옮겨 두고 빈 기록으로 시작한다 (warning 에 사유).
 */
export function readLegacy(path = LEGACY_PATH): { legacy: Legacy; warning: string | null } {
  if (!existsSync(path)) return { legacy: emptyLegacy(), warning: null };
  try {
    return { legacy: parseLegacy(readFileSync(path, 'utf8')), warning: null };
  } catch (err) {
    renameSync(path, `${path}.bak`);
    const msg = err instanceof LegacyError ? err.message : String(err);
    return { legacy: emptyLegacy(), warning: `${msg} 손상된 파일은 ${path}.bak 으로 옮겼다.` };
  }
}

export function writeLegacy(legacy: Legacy, path = LEGACY_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(legacy, null, 2), 'utf8');
  renameSync(tmp, path);
}

// ── M5: 화면 설정·입력 히스토리 (게임 상태와 무관한 사용자 환경) ──

export const SETTINGS_PATH = join(process.cwd(), 'saves', 'settings.json');
export const HISTORY_PATH = join(process.cwd(), 'saves', 'history.txt');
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
