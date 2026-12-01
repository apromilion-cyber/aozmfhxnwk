/** 상태 스키마 — 주인공 (무공·의뢰·비급·문파·장비·사부), 새 주인공 만들기. `state.ts`에서 분리. */
import { z } from 'zod';
import { Rng } from '../core/rng.js';
import { MartialArtSchema, StatsSchema, type Content } from '../content/schema.js';
import { getArt, getBackground } from '../content/lookup.js';
import { maxHp, maxInternal } from './character.js';

export const Pos = { x: z.number().int(), y: z.number().int() };

export const LearnedArtSchema = z.object({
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
  fromNpcId: z.string().optional(), // M17.3 인물의 부탁: 완수하면 그 인물이 은혜로 기억 (선택 필드라 세이브 버전 그대로)
  routeId: z.string().optional(), // M18.3 교역 의뢰: 지키면 길이 열리고, 털면(악명) 끊긴다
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

export const SectSchema = z.object({
  factionId: z.string(),
  rank: z.number().int().min(0),
  merit: z.number().int().min(0), // 공적
  task: SectTaskSchema.nullable(),
  joinedDay: z.number().int().min(0),
});
export type SectMembership = z.infer<typeof SectSchema>;

export const EquipmentSchema = z.object({
  weapon: z.string().nullable(),
  armor: z.string().nullable(),
  trinket: z.string().nullable(),
});
export type Equipment = z.infer<typeof EquipmentSchema>;

/** 사사(師事): 문파 밖의 사제 관계 */
export const MasterSchema = z.object({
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

export const MAX_COMPANIONS = 2;

/** 동행 인물은 강호의 NPC를 가리킨다. 호감은 그 인물의 relation을 쓴다. */
const CompanionsSchema = z
  .array(
    z.object({
      npcId: z.string().min(1),
      loyalty: z.number().int().min(0).max(100),
    }),
  )
  .max(MAX_COMPANIONS)
  .refine((companions) => new Set(companions.map((c) => c.npcId)).size === companions.length);

/**
 * 돌파 시련 (M15.2): 수위가 시련 경지의 문턱에 막혔을 때의 진행. 실패하면 nextDay 까지 다시 시도할 수 없다.
 */
export const TrialSchema = z.object({
  realmId: z.string(), // 넘으려는 경지
  attempts: z.number().int().min(0),
  nextDay: z.number().int().min(0), // 다시 시도할 수 있는 날
});
export type Trial = z.infer<typeof TrialSchema>;

/**
 * 자창무공 (M15.5): 숙련을 다 채운 무공 둘을 합쳐 만든 자기 무공. 무공 정의와 같은 꼴로 저장해
 * 콘텐츠에 덧붙여 쓴다(가문 문파처럼). id 는 `created:` 로 시작한다.
 */
export const CreatedArtSchema = MartialArtSchema.extend({
  from: z.tuple([z.string(), z.string()]), // 합친 두 무공
  creator: z.string(),
  day: z.number().int().min(0),
});
export type CreatedArt = z.infer<typeof CreatedArtSchema>;

export const PlayerSchema = z.object({
  name: z.string(),
  backgroundId: z.string(),
  baseStats: StatsSchema,
  ...Pos,
  hp: z.number().int(),
  internalEnergy: z.number().int(), // 내력
  exp: z.number().int().min(0), // 무공 수위 경험
  silver: z.number().int().min(0), // 은자
  insight: z.number().int().min(0), // 깨달음(悟): 돌파·수련에 쓴다 (출처별 누계는 record.insightGained)
  arts: z.array(LearnedArtSchema),
  fame: z.number().int().min(0), // 명성
  infamy: z.number().int().min(0), // 악명
  virtue: z.number().int().min(-100).max(100), // 정(+) / 사(-)
  inventory: z.array(z.object({ id: z.string(), qty: z.number().int().min(1) })),
  /** 교역품 짐(2026-12, 선택 필드라 세이브 v15 그대로) */
  cargo: z.array(z.object({ id: z.string(), qty: z.number().int().min(1) })).optional(),
  equipment: EquipmentSchema, // 착용 중인 장비 (소지품과 별개)
  quests: z.array(QuestSchema),
  rumorCursor: z.number().int().min(0), // 이미 들은 소문 id
  injury: z.number().int().min(0), // 내상
  manuals: z.array(ManualCopySchema),
  flags: z.array(z.string()), // 기연 진행 기록 등
  sect: SectSchema.nullable(),
  formerSects: z.array(z.string()), // 파문당한 문파 (재입문 불가)
  master: MasterSchema.nullable(), // 문파 밖 사부 (M10)
  companions: CompanionsSchema,
  heart: z.string().nullable(), // M15.3: 운용하는 주 심법 (익힌 내공 무공 id)
  trial: TrialSchema.nullable(), // M15.2: 진행 중인 돌파 시련
  createdArts: z.array(CreatedArtSchema), // M15.5: 스스로 만든 무공
  /** M17: 배우자 (인물 id·이름·혼인한 날) */
  spouse: z.object({ npcId: z.string(), name: z.string(), sinceDay: z.number().int() }).nullable(),
  /** M17: 자녀 — 다음 생애의 계승 후보 */
  children: z.array(z.object({ name: z.string(), bornDay: z.number().int() })),
  /** M17: 받은 제자 (가르친 무공·횟수) */
  disciples: z.array(
    z.object({
      npcId: z.string(),
      name: z.string(),
      sinceDay: z.number().int(),
      artId: z.string(),
      lessons: z.number().int().min(0),
    }),
  ),
});
export type Player = z.infer<typeof PlayerSchema>;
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
    companions: [],
    heart: null,
    trial: null,
    createdArts: [],
    spouse: null,
    children: [],
    disciples: [],
  };
  player.hp = maxHp(player, content);
  player.internalEnergy = maxInternal(player, content);
  return player;
}
