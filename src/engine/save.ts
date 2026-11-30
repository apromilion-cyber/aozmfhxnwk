import type { Content } from '../content/schema.js';
import { MIGRATIONS } from './migrations.js';
import { seatNewFactions } from './seat.js';
import { GameStateSchema, SAVE_VERSION, type GameState } from './state.js';

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export class SaveError extends Error {}
export class SaveVersionError extends SaveError {}

/** 세이브 문자열 → 검증된 최신 버전 GameState. 구버전은 마이그레이션한다. */
export function deserialize(text: string, content: Content): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('세이브 파일이 손상되었습니다 (JSON 파싱 실패).');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || !('version' in raw)) {
    throw new SaveError('세이브 파일 형식이 아닙니다.');
  }
  let data = raw as Record<string, unknown>;
  let version = Number(data.version);
  if (!Number.isInteger(version)) throw new SaveError('세이브 버전 정보가 올바르지 않습니다.');
  if (version > SAVE_VERSION) {
    throw new SaveVersionError(`더 최신 버전(v${version})의 세이브입니다. 게임을 업데이트하세요.`);
  }
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new SaveError(`v${version} 세이브를 변환할 수 없습니다.`);
    try {
      data = { ...migrate(data, content), version: version + 1 };
    } catch (err) {
      throw new SaveError(`v${version} 세이브 변환 실패: ${(err as Error).message}`);
    }
    version += 1;
  }
  const parsed = GameStateSchema.safeParse(data);
  if (!parsed.success) throw new SaveError(`세이브 데이터 검증 실패: ${parsed.error.message}`);
  seatNewFactions(parsed.data, content);
  return parsed.data;
}
