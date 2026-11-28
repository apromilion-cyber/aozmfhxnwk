import { GameStateSchema, SAVE_VERSION, type GameState } from './state.js';

/**
 * 세이브 마이그레이션 테이블. key 버전 → key+1 버전으로 변환.
 * SAVE_VERSION 을 올릴 때 여기에 함수를 추가하고 tests/fixtures 에 구버전 세이브를 남긴다.
 */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {};

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export class SaveError extends Error {}

export function deserialize(text: string): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('세이브 파일이 손상되었습니다 (JSON 파싱 실패).');
  }
  if (typeof raw !== 'object' || raw === null || !('version' in raw)) {
    throw new SaveError('세이브 파일 형식이 아닙니다.');
  }
  let data = raw as Record<string, unknown>;
  let version = Number(data.version);
  if (!Number.isInteger(version)) throw new SaveError('세이브 버전 정보가 올바르지 않습니다.');
  if (version > SAVE_VERSION) {
    throw new SaveError(`더 최신 버전(v${version})의 세이브입니다. 게임을 업데이트하세요.`);
  }
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new SaveError(`v${version} 세이브를 변환할 수 없습니다.`);
    data = { ...migrate(data), version: version + 1 };
    version += 1;
  }
  const parsed = GameStateSchema.safeParse(data);
  if (!parsed.success) throw new SaveError(`세이브 데이터 검증 실패: ${parsed.error.message}`);
  return parsed.data;
}
