import { z } from 'zod';
import { Alignment } from '../content/schema.js';
import { CombatSchema, FoeSchema } from './state-combat.js';
import { PlayerSchema, QuestSchema } from './state-player.js';
import { RelationshipMemorySchema } from './state-relationships.js';
import {
  FactionStateSchema,
  LegendSchema,
  NpcSchema,
  RumorSchema,
  WorldEventSchema,
  WorldSchema,
} from './state-world.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 migrations.ts 에 마이그레이션을 추가한다. */
export const SAVE_VERSION = 13;

/** 용도별 RNG 스트림. 한 시스템의 변경이 다른 시스템의 난수열을 흔들지 않게 분리한다. */
export const RNG_STREAMS = ['encounter', 'combat', 'growth', 'narration', 'world'] as const;
export type RngStream = (typeof RNG_STREAMS)[number];

const RngStateSchema = z.object({ s: z.number().int() });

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
  /** M14: 발을 디딘 권역 id (처음 디딘 순) */
  zones: z.array(z.string()),
  /** M14: 역참·나루로 떠난 먼 길 횟수 */
  travels: z.number().int().min(0),
  /** M14: 들른 명승 id */
  landmarks: z.array(z.string()),
  /** M14: 비경에서 끝낸 방 ("비경id:방id" — 연 보물·쓰러뜨린 수호자·지난 함정). 다시 들어가도 남는다 */
  delveRooms: z.array(z.string()),
  /** M15: 깨달음을 얻은 출처별 누계 (combat · fortune · landmark · manual · train …) */
  insightGained: z.record(z.string(), z.number().int().min(0)),
  /** M15: 돌파 시련 — 시도·실패 횟수와 넘어선 경지 id */
  trials: z.object({
    tried: z.number().int().min(0),
    failed: z.number().int().min(0),
    passed: z.array(z.string()),
  }),
});
export type RunRecord = z.infer<typeof RecordSchema>;

/** 이번 생애의 계승 설정 */
export const RunSchema = z.object({
  modifiers: z.array(z.string()),
  startId: z.string(), // 시작 지점 (계승 포인트 배율)
  lineage: z
    .object({
      family: z.string(),
      generation: z.number().int().min(2),
      childId: z.string().min(1).optional(),
    })
    .nullable(),
});
export type RunConfig = z.infer<typeof RunSchema>;

export const TutorialSchema = z.object({ on: z.boolean(), seen: z.array(z.string()) });
export type Tutorial = z.infer<typeof TutorialSchema>;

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
  /** delve: 비경 안 (M14.4). 비경 안의 싸움은 combat, 끝나면 delve 로 돌아온다 */
  status: z.enum(['exploring', 'combat', 'event', 'delve', 'dead', 'ended']),
  world: WorldSchema,
  explored: z.array(z.boolean()),
  territory: z.array(z.string()), // 타일별 지배 세력 id ('' = 무주지)
  factions: z.array(FactionStateSchema),
  npcs: z.array(NpcSchema),
  relationships: z.array(RelationshipMemorySchema),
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
    .object({
      fortuneId: z.string(),
      node: z.string(),
      afterWin: z.string().nullable(),
      relationship: z.object({ visitorNpcId: z.string(), originNpcId: z.string() }).optional(),
    })
    .nullable(),
  /** 들어가 있는 비경 (M14.4). from: 직전 방 (수호자에게서 물러날 곳) */
  delve: z
    .object({
      id: z.string(),
      siteId: z.string(),
      room: z.string(),
      from: z.string().nullable(),
      visited: z.array(z.string()),
    })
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

export * from './state-combat.js';
export * from './state-player.js';
export * from './state-relationships.js';
export * from './state-world.js';
