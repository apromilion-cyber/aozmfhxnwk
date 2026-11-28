import { Rng, type RngState } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { generateWorld, type WorldMap } from '../world/generate.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 마이그레이션을 추가한다. */
export const SAVE_VERSION = 1;

export interface Player {
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  internalEnergy: number; // 내력
  martialArts: { id: string; stage: number }[];
}

/** 게임 전체 상태. 순수 데이터(JSON 직렬화 가능)만 담는다. */
export interface GameState {
  version: typeof SAVE_VERSION;
  seed: number;
  rng: RngState;
  tick: number; // 1 tick = 1 시진(2시간)
  world: WorldMap;
  player: Player;
}

export function newGame(seed: number, playerName: string, content: Content): GameState {
  const root = new Rng(seed);
  const world = generateWorld(root.fork('world'), content.regions);
  return {
    version: SAVE_VERSION,
    seed,
    rng: root.fork('play').save(),
    tick: 0,
    world,
    player: {
      name: playerName,
      x: Math.floor(world.width / 2),
      y: Math.floor(world.height / 2),
      hp: 100,
      maxHp: 100,
      internalEnergy: 10,
      martialArts: [{ id: 'taejo_jangkwon', stage: 1 }],
    },
  };
}
