/** 상태 스키마 — 전투 (상대 스냅샷·상태 이상·진행 중인 전투). `state.ts`에서 분리. */
import { z } from 'zod';
import {
  EnemyPhasesSchema,
  FormationSchema,
  MartialStyle,
  StatsSchema,
} from '../content/schema.js';
import { MAX_COMPANIONS } from './state-player.js';

/** 전투 참가자 스냅샷. 적(데이터)과 강호의 인물에 같은 형태를 쓴다. */
export const FoeSchema = z.object({
  name: z.string(),
  description: z.string(),
  stats: StatsSchema,
  maxHp: z.number().int().positive(),
  internalEnergy: z.number().int().min(0),
  arts: z.array(z.string()).min(1),
  phases: EnemyPhasesSchema.optional(),
  artStage: z.number().int().min(1),
  exp: z.number().int().min(0),
  silver: z.tuple([z.number().int(), z.number().int()]),
  factionId: z.string().nullable(),
  npcId: z.string().nullable(),
  /** 차고 있는 장비 (아이템 id). 이름난 NPC 는 실제 장비를 들고 싸우고, 쓰러지면 남긴다. */
  gear: z.array(z.string()),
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
  /** 마지막 예고 단계와 큰 초식을 펼칠 라운드. 취소·실행 뒤에는 라운드만 지운다. */
  special: z
    .object({ phaseIndex: z.number().int().min(0), round: z.number().int().positive().optional() })
    .optional(),
  ...TurnState,
});

export type FighterState = z.infer<typeof CombatantSchema>;

const AllyCombatantSchema = CombatantSchema.extend({
  snapshot: FoeSchema.extend({ npcId: z.string().min(1) }),
});

export const CombatSchema = z
  .object({
    /** 첫 자리는 주인공이다. 주인공의 기혈과 내력은 player에만 둔다. */
    allies: z
      .tuple([PlayerCombatantSchema])
      .rest(AllyCombatantSchema)
      .refine((allies) => allies.length <= 1 + MAX_COMPANIONS),
    enemies: z.tuple([CombatantSchema]).rest(CombatantSchema),
    /** 활성 진법을 전투 시작 때 담는다. 진이 깨지면 제거한다. */
    formation: FormationSchema.optional(),
    /** 무리 전투에서 주인공의 출혈을 일으킨 적의 번호(배열 인덱스). */
    playerBleedFrom: z.number().int().min(0).optional(),
    round: z.number().int().min(1),
    /** 무림대회 비무: 지면 죽지 않고 탈락한다 */
    bout: z.object({ eventId: z.number().int(), round: z.number().int().min(0) }).nullable(),
    /** 전생 무덤의 원수와의 싸움: 이기면 그 무덤(legends 인덱스)의 한을 푼다 */
    revenge: z.number().int().min(0).nullable(),
  })
  .refine(
    ({ formation, enemies }) => {
      if (!formation) return true;
      const anchor = enemies[formation.anchor - 1];
      return (
        !!anchor &&
        anchor.hp > 0 &&
        !anchor.status.stunned &&
        enemies.filter((enemy) => enemy.hp > 0).length >= 2
      );
    },
    {
      path: ['formation'],
      message: '진법에는 살아 있고 기절하지 않은 중심과 적 두 명 이상이 필요합니다.',
    },
  )
  .refine(
    ({ enemies, round }) =>
      enemies.every(
        ({ special, snapshot, hp }) =>
          !special ||
          (!!snapshot.phases?.[special.phaseIndex]?.special &&
            (special.round === undefined || (round > 1 && special.round === round && hp > 0))),
      ),
    { path: ['enemies'], message: '큰 초식의 예고 단계와 라운드가 맞지 않습니다.' },
  );
export type CombatState = z.infer<typeof CombatSchema>;
