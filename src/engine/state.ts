import { z } from 'zod';
import { Alignment } from '../content/schema.js';
import { CombatSchema, FoeSchema } from './state-combat.js';
import { PlayerSchema, QuestSchema } from './state-player.js';
import {
  FactionStateSchema,
  LegendSchema,
  NpcSchema,
  RumorSchema,
  WorldEventSchema,
  WorldSchema,
} from './state-world.js';

/** 세이브 포맷 버전. 구조 변경 시 반드시 올리고 migrations.ts 에 마이그레이션을 추가한다. */
export const SAVE_VERSION = 15;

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
  /** M17: 은원 사건 — 보은·복수·소문으로 번진 횟수 */
  bonds: z.object({
    repaid: z.number().int().min(0),
    avenged: z.number().int().min(0),
    spread: z.number().int().min(0),
  }),
});
export type RunRecord = z.infer<typeof RecordSchema>;

/** 이번 생애의 계승 설정 */
export const RunSchema = z.object({
  modifiers: z.array(z.string()),
  startId: z.string(), // 시작 지점 (계승 포인트 배율)
  lineage: z.object({ family: z.string(), generation: z.number().int().min(2) }).nullable(),
});
export type RunConfig = z.infer<typeof RunSchema>;

export const TutorialSchema = z.object({ on: z.boolean(), seen: z.array(z.string()) });
export type Tutorial = z.infer<typeof TutorialSchema>;

/** 게임 전체 상태. 순수 데이터(JSON 직렬화 가능)만 담는다. 세이브 검증에도 쓰인다. */
const Int0 = z.number().int().min(0);
const Pct = Int0.max(100);
/** M18.1 플레이어 문파: 문도·금고·시설·영향권·임무 (규칙은 M18.2~) */
const OwnSectSchema = z.object({
  name: z.string(),
  siteId: z.string(),
  foundedDay: Int0,
  treasury: Int0,
  members: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      exp: Int0,
      loyalty: Pct,
      joinedDay: Int0,
      missionId: z.string().nullable(),
      /** 임무 실패로 다쳐 이 날까지 쉰다 (선택 필드, 세이브 v15 그대로) */
      injuredUntil: Int0.optional(),
      /** 수제자로 지명해 강호 인물이 된 문도의 인물 id (선택 필드, 세이브 v15 그대로) */
      npcId: z.string().optional(),
    }),
  ),
  facilities: z.array(z.string()),
  influence: z.array(z.object({ siteId: z.string(), amount: Pct })),
  missions: z.array(
    z.object({
      id: z.string(),
      missionId: z.string(),
      memberIds: z.array(z.string()),
      startDay: Int0,
      dueDay: Int0,
    }),
  ),
  lastSettleDay: Int0,
  /**
   * M18.5 지휘 전쟁 (sect-war.ts): 세력이 영향권 마을 siteId를 넘본다. 배치 문도는 missionId 'war'.
   * 끝난 전쟁도 쿨다운용으로 남는다. 선택 필드라 세이브 버전 그대로
   */
  war: z
    .object({
      factionId: z.string(),
      siteId: z.string(),
      startDay: Int0,
      endDay: Int0,
      score: z.number(),
      done: z.boolean(),
      won: z.boolean().nullable(),
      duel: z.boolean(),
    })
    .optional(),
});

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
  /** M18: 이 생애에 세워 이끄는 문파 (창파 이끌기). 문도는 강호 인물이 아닌 가벼운 기록 */
  ownSect: OwnSectSchema.nullable(),
  /** M19.1: 이 생애의 해(연호 영화)와 전생의 강호를 이어 왔는지 (연대기 모드) */
  era: z.object({
    year: z.number().int(),
    chronicle: z.boolean(),
    /** M19.2: 이 강호로 이어지기까지의 세월 (압축 시뮬의 연표 줄, 선택 필드라 v15 그대로) */
    history: z.array(z.object({ year: z.number().int(), text: z.string() })).optional(),
  }),
  /** M18.3: 끊긴 상단 길 (길 목록은 지도에서 정해진다, trade.ts). 선택 필드라 세이브 버전 그대로 */
  tradeCuts: z
    .array(z.object({ routeId: z.string(), untilDay: z.number().int(), byPlayer: z.boolean() }))
    .optional(),
  /** 판매가 하락(2026-12-02): 마을·교역품마다 몰아 판 양과 그날 (goods.ts). 선택 필드라 세이브 버전 그대로 */
  goodsSold: z
    .array(
      z.object({
        siteId: z.string(),
        goodId: z.string(),
        qty: z.number().min(0),
        day: z.number().int(),
      }),
    )
    .optional(),
  /** M18.4: 장기 사건 아크 진행 (arcs.ts). winner = 이긴 성향. 선택 필드라 세이브 버전 그대로 */
  arcs: z
    .array(
      z.object({
        id: z.string(),
        stage: z.number().int().min(0),
        stageDay: z.number().int().min(0),
        done: z.boolean(),
        winner: z.string().nullable(),
        ending: z.string().optional(), // M19.4: 플레이어 깃발로 고른 결말 id
      }),
    )
    .optional(),
});
export type GameState = z.infer<typeof GameStateSchema>;
export type FamilySect = NonNullable<GameState['familySect']>;
export type OwnSect = NonNullable<GameState['ownSect']>;

export * from './state-combat.js';
export * from './state-player.js';
export * from './state-world.js';
