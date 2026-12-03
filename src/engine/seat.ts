import type { Content } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import { placeFactionHq, zoneAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { createNpc, factionLeaderName, nextNpcId, rollNpcGear } from './npc.js';
import { addRumor } from './rumor.js';
import type { GameState } from './state.js';

/**
 * 상태에 없는 데이터 세력(나중에 더한 세력 M18.6, 이어 간 강호의 새 가문 문파 M19.1)의 본거지를 그 권역에 세운다.
 * 자리는 시드·세력 id로 정해져 같은 세이브는 언제 불러도 같다. 인물은 리스폰이 채운다.
 */
export function seatNewFactions(s: GameState, content: Content): void {
  const w = s.world;
  const startZone = zoneAt(w, w.start.x, w.start.y);
  for (const f of content.factions) {
    if (f.dormant || s.factions.some((x) => x.id === f.id)) continue;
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

/**
 * 아크 단계의 `found` (2026-12-03): 잠든 세력을 강호에 세운다. 주인 없는 마을(시작 마을 제외, 세력 권역 우선)을
 * 시드·세력 id 해시로 골라 본거지로 삼고 문도를 그 둘레에 만든다(world 난수 안 씀). 이미 있거나 빈 마을이 없으면 false.
 * shortcut: 본산 장소는 세우지 않는다(플레이 중 타일 불변), 마을 분타로만. 본산이 필요하면 생성 때 자리를 비워 둔다.
 */
export function foundFaction(ctx: Ctx, factionId: string): boolean {
  const s = ctx.s;
  const f = ctx.c.factions.find((x) => x.id === factionId);
  if (!f || s.factions.some((x) => x.id === factionId)) return false;
  const w = s.world;
  const free = w.sites
    .filter(
      (x) => x.kind === 'town' && x.factionId === null && !(x.x === w.start.x && x.y === w.start.y),
    )
    .sort((p, q) => p.id.localeCompare(q.id));
  const home = free.filter((x) => zoneAt(w, x.x, x.y) === f.zone);
  const rng = new Rng(Rng.hashSeed(`${s.seed}:found:${f.id}`));
  if (!free.length) return false;
  const town = rng.pick(home.length ? home : free);
  town.factionId = f.id;
  s.factions.push({
    id: f.id,
    power: f.power,
    relations: { ...f.relations },
    playerRep: 0,
    leader: factionLeaderName(s.seed, f.id, 0, ctx.c),
  });
  for (let i = 0; i < f.members; i++) {
    const npc = createNpc(rng, ctx.c, nextNpcId(s.npcs), f.id, town, w);
    npc.gear = rollNpcGear(s.seed, npc, ctx.c);
    s.npcs.push(npc);
  }
  addRumor(
    ctx,
    `${town.name}이(가) 「${f.name}」의 손에 떨어졌다. ${f.memberTitle}들이 거리를 메운다.`,
    3,
  );
  return true;
}
