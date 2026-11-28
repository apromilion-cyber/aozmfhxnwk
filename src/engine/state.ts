import { z } from 'zod';
import { Rng } from '../core/rng.js';
import { Alignment, MartialStyle, StatsSchema, Terrain, type Content } from '../content/schema.js';
import { getArt, getBackground } from '../content/lookup.js';
import { maxHp, maxInternal } from './character.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 save.ts 에 마이그레이션을 추가한다. */
export const SAVE_VERSION = 9;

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
  rewardInfamy: z.number().int().min(0), // 흑도 청부·사파 편 전쟁 의뢰
  enemyFactionId: z.string().nullable(), // 전쟁 의뢰: 적 세력 (완수하면 평판 하락)
  eventId: z.number().int().nullable(), // 전쟁 의뢰: 어느 사건의 의뢰인지
});
export type Quest = z.infer<typeof QuestSchema>;

/** 소지한 비급 사본 (단편을 모으는 중이거나 해독 중) */
export const ManualCopySchema = z.object({
  manualId: z.string(),
  fragments: z.number().int().min(0),
  progress: z.number().min(0), // 해독 진척도
  forged: z.boolean(), // 위작 여부 (플레이어에게는 숨겨진 정보)
  knownForged: z.boolean(), // 감정·간파로 위작임을 알았는지
});
export type ManualCopy = z.infer<typeof ManualCopySchema>;

export const SectTaskSchema = z.object({
  kind: z.enum(['hunt', 'train']),
  title: z.string(),
  targetNpcId: z.string().nullable(), // hunt
  artId: z.string().nullable(), // train
  stage: z.number().int().nullable(), // train: 도달해야 할 성
  deadlineDay: z.number().int(),
  done: z.boolean(),
});
export type SectTask = z.infer<typeof SectTaskSchema>;

const SectSchema = z.object({
  factionId: z.string(),
  rank: z.number().int().min(0),
  merit: z.number().int().min(0), // 공적
  task: SectTaskSchema.nullable(),
  joinedDay: z.number().int().min(0),
});
export type SectMembership = z.infer<typeof SectSchema>;

const EquipmentSchema = z.object({
  weapon: z.string().nullable(),
  armor: z.string().nullable(),
  trinket: z.string().nullable(),
});
export type Equipment = z.infer<typeof EquipmentSchema>;

/** 사사(師事): 문파 밖의 사제 관계 */
const MasterSchema = z.object({
  npcId: z.string(),
  name: z.string(), // 사부가 죽어 목록에서 정리돼도 이름은 남는다
  sinceDay: z.number().int().min(0),
  lessonDay: z.number().int(), // 마지막으로 가르침을 받은 날 (-1 = 아직)
  lessons: z.number().int().min(0),
  enemyNpcId: z.string().nullable(), // 사부의 원수
  avenged: z.boolean(),
  secretTaught: z.boolean(), // 원수를 갚고 비전을 받았는지
});
export type Master = z.infer<typeof MasterSchema>;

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
  equipment: EquipmentSchema, // 착용 중인 장비 (소지품과 별개)
  quests: z.array(QuestSchema),
  rumorCursor: z.number().int().min(0), // 이미 들은 소문 id
  injury: z.number().int().min(0), // 내상
  manuals: z.array(ManualCopySchema),
  flags: z.array(z.string()), // 기연 진행 기록 등
  sect: SectSchema.nullable(),
  formerSects: z.array(z.string()), // 파문당한 문파 (재입문 불가)
  master: MasterSchema.nullable(), // 문파 밖 사부 (M10)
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
  /** 차고 있는 장비 (아이템 id). 이름난 NPC 는 실제 장비를 들고 싸우고, 쓰러지면 남긴다. */
  gear: z.array(z.string()),
});
export type Foe = z.infer<typeof FoeSchema>;

const StatusSchema = z.object({
  bleed: z.number().int().min(0), // 남은 출혈 라운드
  bleedDmg: z.number().int().min(0),
  stunned: z.boolean(), // 다음 행동을 잃는다
});
export type CombatStatus = z.infer<typeof StatusSchema>;

export const noStatus = (): CombatStatus => ({ bleed: 0, bleedDmg: 0, stunned: false });

const CombatSchema = z.object({
  foe: FoeSchema,
  hp: z.number().int(),
  internalEnergy: z.number().int(),
  round: z.number().int().min(1),
  playerStance: MartialStyle.nullable(), // 마지막으로 펼친 초식의 계열 = 현재 자세
  foeStance: MartialStyle.nullable(),
  playerStatus: StatusSchema,
  foeStatus: StatusSchema,
  /** 무림대회 비무: 지면 죽지 않고 탈락한다 */
  bout: z.object({ eventId: z.number().int(), round: z.number().int().min(0) }).nullable(),
  /** 전생 무덤의 원수와의 싸움: 이기면 그 무덤(legends 인덱스)의 한을 푼다 */
  revenge: z.number().int().min(0).nullable(),
});
export type CombatState = z.infer<typeof CombatSchema>;

const RecordSchema = z.object({
  kills: z.number().int().min(0),
  encounters: z.number().int().min(0),
  steps: z.number().int().min(0),
  questsDone: z.number().int().min(0),
  causeOfDeath: z.string().nullable(),
  /** 나를 쓰러뜨린 상대 (다음 생애의 무덤에서 기다린다) */
  killer: FoeSchema.nullable(),
  /** 장비를 얻은 경로별 횟수: shop · drop(무작위 전리품) · npc(인물의 장비) · fortune */
  gearGained: z.record(z.string(), z.number().int().min(0)),
  endingId: z.string().nullable(), // 은거·창파로 맺은 엔딩 (사망은 null → death 엔딩)
  /** M11: 창파로 연 문파의 이름 (다음 생애의 강호에 가문의 문파로 선다) */
  sectName: z.string().nullable(),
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
  leader: z.string(), // 장문인(수장)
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
  gear: z.array(z.string()), // 차고 다니는 장비 (아이템 id, 자리마다 하나)
});
export type Npc = z.infer<typeof NpcSchema>;

/** 지난 생애가 이번 강호에 남긴 전설. 객사한 생애는 무덤(x,y)을 남긴다. */
export const LegendSchema = z.object({
  name: z.string(),
  endingId: z.string(),
  backgroundId: z.string(),
  realmId: z.string(),
  artId: z.string().nullable(), // 가장 깊이 익힌 무공
  x: z.number().int().nullable(),
  y: z.number().int().nullable(),
  found: z.boolean(), // 무덤을 이미 찾았는지
  /** 그 생애를 쓰러뜨린 원수. 무덤에서 기다린다. */
  killer: FoeSchema.nullable(),
  avenged: z.boolean(),
  livesAgo: z.number().int().min(1),
});
export type Legend = z.infer<typeof LegendSchema>;

/** 이번 생애의 계승 설정 */
export const RunSchema = z.object({
  modifiers: z.array(z.string()),
  startId: z.string(), // 시작 지점 (계승 포인트 배율)
  lineage: z.object({ family: z.string(), generation: z.number().int().min(2) }).nullable(),
});
export type RunConfig = z.infer<typeof RunSchema>;

export const TutorialSchema = z.object({ on: z.boolean(), seen: z.array(z.string()) });
export type Tutorial = z.infer<typeof TutorialSchema>;

/** weight: 중요도 1(잡담)~3(강호의 큰 사건). 하루치 소문은 중요한 것부터 남는다. */
const RumorSchema = z.object({
  id: z.number().int(),
  day: z.number().int(),
  text: z.string(),
  weight: z.number().int().min(1).max(3),
});
export type Rumor = z.infer<typeof RumorSchema>;

export const EVENT_KINDS = ['war', 'alliance', 'succession', 'fall', 'tournament'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/**
 * 강호의 사건 (M9). 전쟁·무림대회는 여러 날에 걸치고, 나머지는 그날로 끝난다.
 * - war: factions = [공격, 방어], score > 0 이면 공격 측 우세
 * - alliance: factions = [원군, 편든 쪽, 적]
 * - tournament: siteId = 열리는 마을, field = 출전 NPC id, playerRound = 플레이어가 이긴 판 수 (-1 탈락)
 */
export const WorldEventSchema = z.object({
  id: z.number().int(),
  kind: z.enum(EVENT_KINDS),
  factions: z.array(z.string()),
  siteId: z.string().nullable(),
  startDay: z.number().int().min(0),
  endDay: z.number().int().min(0),
  done: z.boolean(),
  score: z.number(),
  winner: z.string().nullable(), // 세력 id 또는 우승자 이름
  field: z.array(z.string()),
  playerRound: z.number().int().min(-1),
});
export type WorldEvent = z.infer<typeof WorldEventSchema>;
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
  status: z.enum(['exploring', 'combat', 'event', 'dead', 'ended']),
  world: WorldSchema,
  explored: z.array(z.boolean()),
  territory: z.array(z.string()), // 타일별 지배 세력 id ('' = 무주지)
  factions: z.array(FactionStateSchema),
  npcs: z.array(NpcSchema),
  rumors: z.array(RumorSchema),
  rumorSeq: z.number().int().min(0),
  /** 강호의 사건 (최근 balance.eventKeep 개) */
  events: z.array(WorldEventSchema),
  eventSeq: z.number().int().min(0),
  questBoard: z.array(QuestSchema),
  questSeq: z.number().int().min(0),
  player: PlayerSchema,
  combat: CombatSchema.nullable(),
  /** 진행 중인 기연. afterWin: 전투에 이기면 이어질 노드 */
  event: z
    .object({ fortuneId: z.string(), node: z.string(), afterWin: z.string().nullable() })
    .nullable(),
  record: RecordSchema,
  run: RunSchema,
  legends: z.array(LegendSchema),
  /** 서술 키별 직전에 고른 변주 인덱스 (같은 문장 반복 방지) */
  textMemory: z.record(z.string(), z.number().int().min(0)),
  /** 첫 생애 안내: 켜져 있는지, 이미 보여 준 안내 id */
  tutorial: TutorialSchema,
  /** M11: 전생이 세운 문파 (이 강호에 실제 세력으로 서 있다). 세력 정의는 family.ts 가 만든다. */
  familySect: z
    .object({
      name: z.string(),
      founder: z.string(),
      alignment: Alignment,
      arts: z.array(z.string()).min(1),
      realm: z.number().int().min(0),
      livesAgo: z.number().int().min(1),
    })
    .nullable(),
});
export type GameState = z.infer<typeof GameStateSchema>;
export type FamilySect = NonNullable<GameState['familySect']>;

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
    equipment: { weapon: null, armor: null, trinket: null },
    quests: [],
    rumorCursor: 0,
    injury: 0,
    manuals: [],
    flags: [],
    sect: null,
    formerSects: [],
    master: null,
  };
  player.hp = maxHp(player, content);
  player.internalEnergy = maxInternal(player, content);
  return player;
}
