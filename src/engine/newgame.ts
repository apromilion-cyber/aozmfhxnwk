import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { generateWorld } from '../world/generate.js';
import { Ctx } from './context.js';
import { generateNpcs } from './npc.js';
import { refreshBoards } from './quests.js';
import { newPlayer, SAVE_VERSION, type GameState } from './state.js';
import { computeTerritory } from './territory.js';
import { revealAround } from './explore.js';

/** 새 생애 시작. 같은 시드 + 같은 콘텐츠 → 같은 강호. */
export function newGame(
  seed: number,
  playerName: string,
  backgroundId: string,
  content: Content,
): GameState {
  const root = new Rng(seed);
  const world = generateWorld(root.fork('world'), content);
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rngs: {
      encounter: root.fork('encounter').save(),
      combat: root.fork('combat').save(),
      growth: root.fork('growth').save(),
      narration: root.fork('narration').save(),
      world: root.fork('worldsim').save(),
    },
    tick: 0,
    day: 0,
    status: 'exploring',
    world,
    explored: world.tiles.map(() => false),
    territory: [],
    factions: content.factions.map((f) => ({
      id: f.id,
      power: f.power,
      relations: { ...f.relations },
      playerRep: 0,
    })),
    npcs: generateNpcs(root.fork('npcs'), world, content),
    rumors: [],
    rumorSeq: 0,
    questBoard: [],
    questSeq: 0,
    player: newPlayer(seed, playerName, backgroundId, world.start, content),
    combat: null,
    event: null,
    record: { kills: 0, encounters: 0, steps: 0, questsDone: 0, causeOfDeath: null },
  };
  state.territory = computeTerritory(state, content);
  const ctx = new Ctx(state, content);
  refreshBoards(ctx);
  revealAround(ctx, 2);
  // 마을 위치는 누구나 안다
  for (const site of world.sites) {
    if (site.kind === 'town') ctx.s.explored[site.y * world.width + site.x] = true;
  }
  return ctx.commit();
}
