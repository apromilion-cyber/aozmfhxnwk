import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deserialize, serialize } from '../engine/save.js';
import type { GameState } from '../engine/state.js';
import type { Content } from '../content/schema.js';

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
