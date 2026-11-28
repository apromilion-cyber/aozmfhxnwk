import { z } from 'zod';
import { Rng } from '../core/rng.js';
import { StatsSchema, type Content } from '../content/schema.js';
import { getArt, getBackground } from '../content/lookup.js';
import { generateWorld } from '../world/generate.js';
import { maxHp, maxInternal } from './character.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 save.ts 에 마이그레이션을 추가한다. */
export const SAVE_VERSION = 1;

/** 용도별 RNG 스트림. 한 시스템의 변경이 다른 시스템의 난수열을 흔들지 않게 분리한다. */
export const RNG_STREAMS = ['encounter', 'combat', 'growth', 'narration'] as const;
export type RngStream = (typeof RNG_STREAMS)[number];

const RngStateSchema = z.object({ s: z.number().int() });

const LearnedArtSchema = z.object({
  id: z.string(),
  stage: z.number().int().min(1),
  exp: z.number().min(0),
});
export type LearnedArt = z.infer<typeof LearnedArtSchema>;

const PlayerSchema = z.object({
  name: z.string(),
  backgroundId: z.string(),
  baseStats: StatsSchema,
  x: z.number().int(),
  y: z.number().int(),
  hp: z.number().int(),
  internalEnergy: z.number().int(), // 내력
  exp: z.number().int().min(0), // 무공 수위 경험
  silver: z.number().int().min(0), // 은자
  insight: z.number().int().min(0), // 깨달음
  arts: z.array(LearnedArtSchema),
});
export type Player = z.infer<typeof PlayerSchema>;

const CombatSchema = z.object({
  enemyId: z.string(),
  hp: z.number().int(),
  internalEnergy: z.number().int(),
  round: z.number().int().min(1),
});
export type CombatState = z.infer<typeof CombatSchema>;

const RecordSchema = z.object({
  kills: z.number().int().min(0),
  encounters: z.number().int().min(0),
  steps: z.number().int().min(0),
  causeOfDeath: z.string().nullable(),
});
export type RunRecord = z.infer<typeof RecordSchema>;

const WorldSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  tiles: z.array(z.object({ x: z.number().int(), y: z.number().int(), regionId: z.string() })),
});

/** 게임 전체 상태. 순수 데이터(JSON 직렬화 가능)만 담는다. 세이브 검증에도 쓰인다. */
export const GameStateSchema = z.object({
  version: z.literal(SAVE_VERSION),
  seed: z.number().int(),
  rngs: z.object({
    encounter: RngStateSchema,
    combat: RngStateSchema,
    growth: RngStateSchema,
    narration: RngStateSchema,
  }),
  tick: z.number().int().min(0), // 1 tick = 1 시진(2시간)
  status: z.enum(['exploring', 'combat', 'dead']),
  world: WorldSchema,
  player: PlayerSchema,
  combat: CombatSchema.nullable(),
  record: RecordSchema,
});
export type GameState = z.infer<typeof GameStateSchema>;

/** 시드로 출신 자질을 굴린다. UI가 캐릭터 생성 화면에서 미리보기로 쓸 수 있도록 분리. */
export function rollStats(seed: number, backgroundId: string, content: Content) {
  const rng = new Rng(seed).fork('character');
  const { min, max } = content.balance.statRoll;
  const bonus = getBackground(content, backgroundId).statBonus;
  return {
    str: rng.int(min, max) + bonus.str,
    agi: rng.int(min, max) + bonus.agi,
    con: rng.int(min, max) + bonus.con,
    wis: rng.int(min, max) + bonus.wis,
  };
}

export function newGame(
  seed: number,
  playerName: string,
  backgroundId: string,
  content: Content,
): GameState {
  const root = new Rng(seed);
  const world = generateWorld(root.fork('world'), content.regions);
  const background = getBackground(content, backgroundId);
  const player: Player = {
    name: playerName,
    backgroundId,
    baseStats: rollStats(seed, backgroundId, content),
    x: Math.floor(world.width / 2),
    y: Math.floor(world.height / 2),
    hp: 0,
    internalEnergy: 0,
    exp: 0,
    silver: background.silver,
    insight: 0,
    arts: background.startingArts.map((id) => {
      getArt(content, id); // 존재 검증
      return { id, stage: 1, exp: 0 };
    }),
  };
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rngs: {
      encounter: root.fork('encounter').save(),
      combat: root.fork('combat').save(),
      growth: root.fork('growth').save(),
      narration: root.fork('narration').save(),
    },
    tick: 0,
    status: 'exploring',
    world,
    player,
    combat: null,
    record: { kills: 0, encounters: 0, steps: 0, causeOfDeath: null },
  };
  player.hp = maxHp(player, content);
  player.internalEnergy = maxInternal(player, content);
  return state;
}
