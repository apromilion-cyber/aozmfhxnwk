import type { Content } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import { placeFactionHq, zoneAt } from '../world/generate.js';
import { factionLeaderName } from './npc.js';
import type { GameState } from './state.js';

/**
 * 상태에 없는 데이터 세력(나중에 더한 세력 M18.6, 이어 간 강호의 새 가문 문파 M19.1)의 본거지를 그 권역에 세운다.
 * 자리는 시드·세력 id로 정해져 같은 세이브는 언제 불러도 같다. 인물은 리스폰이 채운다.
 */
export function seatNewFactions(s: GameState, content: Content): void {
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
