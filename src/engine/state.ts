import { z } from 'zod';
import { Rng } from '../core/rng.js';
import { StatsSchema, Terrain, type Content } from '../content/schema.js';
import { getArt, getBackground } from '../content/lookup.js';
import { maxHp, maxInternal } from './character.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 save.ts 에 마이그레이션을 추가한다. */
export const SAVE_VERSION = 2;

/** 용도별 RNG 스트림. 한 시스템의 변경이 다른 시스템의 난수열을 흔들지 않게 분리한다. */
export const RNG_STREAMS = ['encounter', 'combat', 'growth', 'narration', 'world'] as const;
export type RngStream = (typeof RNG_STREAMS)[number];

const RngStateSchema = z.object({ s: z.number().int() });
const Pos = { x: z.number().int(), y: z.number().int() };

const LearnedArtSchema = z.object({
  id: z.string(),
  stage: z.number().int().min(1),
  exp: z.number().min(0),
});
export type LearnedArt = z.infer<typeof LearnedArtSchema>;

export const QuestSchema = z.object({
  id: z.string(),
  kind: z.enum(['bounty', 'delivery']),
  siteId: z.string(), // 의뢰를 건 마을
  title: z.string(),
  targetNpcId: z.string().nullable(), // bounty
  destSiteId: z.string().nullable(), // delivery
  deadlineDay: z.number().int().nullable(),
  rewardSilver: z.number().int().min(0),
  rewardFame: z.number().int().min(0),
  rewardFactionId: z.string().nullable(),
  rewardRep: z.number().int(),
});
export type Quest = z.infer<typeof QuestSchema>;

const PlayerSchema = z.object({
  name: z.string(),
  backgroundId: z.string(),
  baseStats: StatsSchema,
  ...Pos,
  hp: z.number().int(),
  internalEnergy: z.number().int(), // 내력
  exp: z.number().int().min(0), // 무공 수위 경험
  silver: z.number().int().min(0), // 은자
  insight: z.number().int().min(0), // 깨달음
  arts: z.array(LearnedArtSchema),
  fame: z.number().int().min(0), // 명성
  infamy: z.number().int().min(0), // 악명
  virtue: z.number().int().min(-100).max(100), // 정(+) / 사(-)
  inventory: z.array(z.object({ id: z.string(), qty: z.number().int().min(1) })),
  quests: z.array(QuestSchema),
  rumorCursor: z.number().int().min(0), // 이미 들은 소문 id
});
export type Player = z.infer<typeof PlayerSchema>;

/** 전투 상대 스냅샷. 적(데이터) 이든 NPC 든 같은 형태로 다룬다. */
export const FoeSchema = z.object({
  name: z.string(),
  description: z.string(),
  stats: StatsSchema,
  maxHp: z.number().int().positive(),
  internalEnergy: z.number().int().min(0),
  arts: z.array(z.string()).min(1),
  artStage: z.number().int().min(1),
  exp: z.number().int().min(0),
  silver: z.tuple([z.number().int(), z.number().int()]),
  factionId: z.string().nullable(),
  npcId: z.string().nullable(),
});
export type Foe = z.infer<typeof FoeSchema>;

const CombatSchema = z.object({
  foe: FoeSchema,
  hp: z.number().int(),
  internalEnergy: z.number().int(),
  round: z.number().int().min(1),
});
export type CombatState = z.infer<typeof CombatSchema>;

const RecordSchema = z.object({
  kills: z.number().int().min(0),
  encounters: z.number().int().min(0),
  steps: z.number().int().min(0),
  questsDone: z.number().int().min(0),
  causeOfDeath: z.string().nullable(),
});
export type RunRecord = z.infer<typeof RecordSchema>;

const TileSchema = z.object({
  ...Pos,
  terrain: Terrain,
  regionId: z.string(),
  road: z.boolean(),
  siteId: z.string().nullable(),
});

const SiteSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['town', 'hq']),
  ...Pos,
  factionId: z.string().nullable(),
});

const WorldSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  tiles: z.array(TileSchema),
  sites: z.array(SiteSchema),
  start: z.object(Pos),
});

const FactionStateSchema = z.object({
  id: z.string(),
  power: z.number(),
  relations: z.record(z.string(), z.number()),
  playerRep: z.number().int().min(-100).max(100),
});
export type FactionState = z.infer<typeof FactionStateSchema>;

export const NpcSchema = z.object({
  id: z.string(),
  name: z.string(),
  factionId: z.string().nullable(), // null = 낭인
  ...Pos,
  exp: z.number().int().min(0),
  artId: z.string(),
  alive: z.boolean(),
  honor: z.number().min(-1).max(1), // 협의(+) / 악랄(-)
  temper: z.number().min(0).max(1), // 호전성
  goalKind: z.enum(['travel', 'train']),
  goalSiteId: z.string().nullable(),
  goalDays: z.number().int().min(0),
  relation: z.number().int().min(-100).max(100), // 플레이어에 대한 감정
  met: z.boolean(),
});
export type Npc = z.infer<typeof NpcSchema>;

const RumorSchema = z.object({ id: z.number().int(), day: z.number().int(), text: z.string() });
export type Rumor = z.infer<typeof RumorSchema>;

/** 게임 전체 상태. 순수 데이터(JSON 직렬화 가능)만 담는다. 세이브 검증에도 쓰인다. */
export const GameStateSchema = z.object({
  version: z.literal(SAVE_VERSION),
  seed: z.number().int(),
  rngs: z.object({
    encounter: RngStateSchema,
    combat: RngStateSchema,
    growth: RngStateSchema,
    narration: RngStateSchema,
    world: RngStateSchema,
  }),
  tick: z.number().int().min(0), // 1 tick = 1 시진(2시간)
  day: z.number().int().min(0), // 월드 시뮬레이션이 처리한 마지막 날
  status: z.enum(['exploring', 'combat', 'dead']),
  world: WorldSchema,
  explored: z.array(z.boolean()),
  territory: z.array(z.string()), // 타일별 지배 세력 id ('' = 무주지)
  factions: z.array(FactionStateSchema),
  npcs: z.array(NpcSchema),
  rumors: z.array(RumorSchema),
  rumorSeq: z.number().int().min(0),
  questBoard: z.array(QuestSchema),
  questSeq: z.number().int().min(0),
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

export function newPlayer(
  seed: number,
  name: string,
  backgroundId: string,
  start: { x: number; y: number },
  content: Content,
): Player {
  const background = getBackground(content, backgroundId);
  const player: Player = {
    name,
    backgroundId,
    baseStats: rollStats(seed, backgroundId, content),
    x: start.x,
    y: start.y,
    hp: 0,
    internalEnergy: 0,
    exp: 0,
    silver: background.silver,
    insight: 0,
    arts: background.startingArts.map((id) => {
      getArt(content, id); // 존재 검증
      return { id, stage: 1, exp: 0 };
    }),
    fame: 0,
    infamy: 0,
    virtue: 0,
    inventory: [],
    quests: [],
    rumorCursor: 0,
  };
  player.hp = maxHp(player, content);
  player.internalEnergy = maxInternal(player, content);
  return player;
}
