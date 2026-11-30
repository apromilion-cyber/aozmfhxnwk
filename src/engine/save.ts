import type { Content } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import { placeFactionHq, zoneAt } from '../world/generate.js';
import { MIGRATIONS } from './migrations.js';
import { factionLeaderName } from './npc.js';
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

/**
 * 세이브에 없는 데이터 세력(나중에 더한 세력, M18.6)의 본거지를 그 권역에 세운다.
 * 자리는 시드·세력 id로 정해져 같은 세이브는 언제 불러도 같다. 인물은 리스폰이 채운다.
 */
function seatNewFactions(s: GameState, content: Content): void {
  const w = s.world;
  const startZone = zoneAt(w, w.start.x, w.start.y);
  for (const f of content.factions) {
    if (s.factions.some((x) => x.id === f.id)) continue;
    const zone = w.zones.some((z) => z.id === f.zone) ? f.zone : startZone;
    const inZone = w.tiles.filter((t) => zoneAt(w, t.x, t.y) === zone);
    const rng = new Rng(Rng.hashSeed(`${s.seed}:seat:${f.id}`));
    placeFactionHq(w, f, rng, content, inZone.length ? inZone : w.tiles);
    s.factions.push({
      id: f.id,
      power: f.power,
      relations: { ...f.relations },
      playerRep: 0,
      leader: factionLeaderName(s.seed, f.id, 0, content),
    });
  }
}
