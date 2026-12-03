/** 상태 스키마 — 전투 (상대 스냅샷·상태 이상·진행 중인 전투). `state.ts`에서 분리. */
import { z } from 'zod';
import { MartialStyle, StatsSchema } from '../content/schema.js';
import { MAX_COMPANIONS } from './state-player.js';

/** 전투 참가자 스냅샷. 적(데이터)과 강호의 인물에 같은 형태를 쓴다. */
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
  /** 고수 패턴 id (M16.5) */
  pattern: z.string().optional(),
});
export type Foe = z.infer<typeof FoeSchema>;

export const StatusSchema = z.object({
  bleed: z.number().int().min(0), // 남은 출혈 라운드
  bleedDmg: z.number().int().min(0),
  stunned: z.boolean(), // 다음 행동을 잃는다
});
export type CombatStatus = z.infer<typeof StatusSchema>;

export const noStatus = (): CombatStatus => ({ bleed: 0, bleedDmg: 0, stunned: false });

const TurnState = {
  stance: MartialStyle.nullable(), // 마지막으로 펼친 초식의 계열 = 현재 자세
  status: StatusSchema,
};

const PlayerCombatantSchema = z.object({ kind: z.literal('player'), ...TurnState });

const CombatantSchema = z.object({
  snapshot: FoeSchema,
  hp: z.number().int(),
  internalEnergy: z.number().int(),
  ...TurnState,
  /** M16.5 고수 패턴 진행: 단계, 큰 초식을 모으는 중인지, 다시 모으기까지 남은 차례 */
  pattern: z
    .object({
      phase: z.number().int().min(0),
      charging: z.boolean(),
      cooldown: z.number().int().min(0),
    })
    .optional(),
});

export type FighterState = z.infer<typeof CombatantSchema>;

const AllyCombatantSchema = CombatantSchema.extend({
  snapshot: FoeSchema.extend({ npcId: z.string().min(1) }),
});

export const CombatSchema = z.object({
  /** 첫 자리는 주인공이다. 주인공의 기혈과 내력은 player에만 둔다. */
  allies: z
    .tuple([PlayerCombatantSchema])
    .rest(AllyCombatantSchema)
    .refine((allies) => allies.length <= 1 + MAX_COMPANIONS),
  enemies: z.tuple([CombatantSchema]).rest(CombatantSchema),
  /**
   * M16.4 적 진법: 진법 id, 진안(적 번호), 차륜진에서 이번 라운드에 나선 적 번호.
   * 진이 깨지면 지운다. 선택 필드라 v12 세이브를 그대로 읽는다.
   */
  formation: z
    .object({
      id: z.string(),
      eye: z.number().int().min(0),
      front: z.number().int().min(0),
    })
    .optional(),
  /** 무리 전투에서 주인공의 출혈을 일으킨 적의 번호(배열 인덱스). */
  playerBleedFrom: z.number().int().min(0).optional(),
  round: z.number().int().min(1),
  /** 무림대회 비무: 지면 죽지 않고 탈락한다 */
  bout: z.object({ eventId: z.number().int(), round: z.number().int().min(0) }).nullable(),
  /** 전생 무덤의 원수와의 싸움: 이기면 그 무덤(legends 인덱스)의 한을 푼다 */
  revenge: z.number().int().min(0).nullable(),
  /** M18.5 문파 전쟁의 결전: 이기면 형세가 기운다. 선택 필드 */
  sectWar: z.literal(true).optional(),
  /** 상단 습격: 이기면 이 털기 청부(의뢰 id)를 마친다. 선택 필드 */
  raidQuestId: z.string().optional(),
});
export type CombatState = z.infer<typeof CombatSchema>;
