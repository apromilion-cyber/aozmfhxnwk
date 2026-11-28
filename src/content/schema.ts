import { z } from 'zod';

const Id = z.string().regex(/^[a-z0-9_]+$/);
const Texts = z.array(z.string().min(1)).min(3); // 서술은 최소 3개 변주 (RULES 6.3)

/** 무공 계열 */
export const MartialStyle = z.enum(['검법', '도법', '권장', '창법', '암기', '신법', '내공']);
export type MartialStyle = z.infer<typeof MartialStyle>;

/** 공격에 쓰이지 않는 보조 계열 */
export const PASSIVE_STYLES: readonly MartialStyle[] = ['신법', '내공'];

/** 정/사/마 성향 */
export const Alignment = z.enum(['정파', '사파', '마교', '중립']);

export const StatsSchema = z.object({
  str: z.number().int(), // 근력
  agi: z.number().int(), // 민첩
  con: z.number().int(), // 체질
  wis: z.number().int(), // 오성
});
export type Stats = z.infer<typeof StatsSchema>;

export const MartialArtSchema = z.object({
  id: Id,
  name: z.string().min(1),
  style: MartialStyle,
  alignment: Alignment,
  tier: z.number().int().min(1).max(9), // 1(삼류) ~ 9(절세)
  maxStage: z.number().int().min(1).max(12), // 성(成) 단계
  internalCost: z.number().int().min(0),
  power: z.number().int().min(0),
  description: z.string(),
});
export type MartialArt = z.infer<typeof MartialArtSchema>;

export const RegionSchema = z.object({
  id: Id,
  name: z.string().min(1),
  danger: z.number().int().min(0).max(10),
  terrain: z.enum(['평야', '산악', '강호', '사막', '밀림', '설원', '도시']),
  weight: z.number().positive(),
  description: z.string(),
});
export type Region = z.infer<typeof RegionSchema>;

export const BackgroundSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  statBonus: StatsSchema,
  startingArts: z.array(Id).min(1),
  silver: z.number().int().min(0),
});
export type Background = z.infer<typeof BackgroundSchema>;

export const RealmSchema = z.object({
  id: Id,
  name: z.string().min(1),
  expRequired: z.number().int().min(0),
  statBonus: z.number().int().min(0),
});
export type Realm = z.infer<typeof RealmSchema>;

export const EnemySchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  stats: StatsSchema,
  hp: z.number().int().positive(),
  internalEnergy: z.number().int().min(0),
  arts: z.array(Id).min(1),
  artStage: z.number().int().min(1).max(12),
  exp: z.number().int().min(0),
  silver: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
});
export type Enemy = z.infer<typeof EnemySchema>;

export const EffectsSchema = z.object({
  hp: z.number().int().optional(),
  internalEnergy: z.number().int().optional(),
  silver: z.number().int().optional(),
  insight: z.number().int().optional(),
});
export type Effects = z.infer<typeof EffectsSchema>;

const EncounterBase = {
  id: Id,
  minDanger: z.number().int().min(0).max(10),
  maxDanger: z.number().int().min(0).max(10),
  weight: z.number().positive(),
  text: Texts,
};

export const EncounterSchema = z.discriminatedUnion('kind', [
  z.object({ ...EncounterBase, kind: z.literal('combat'), enemyId: Id }),
  z.object({ ...EncounterBase, kind: z.literal('event'), effects: EffectsSchema }),
]);
export type Encounter = z.infer<typeof EncounterSchema>;

export const BalanceSchema = z.object({
  statRoll: z.object({ min: z.number().int(), max: z.number().int() }),
  baseHp: z.number(),
  hpPerCon: z.number(),
  baseInternal: z.number(),
  internalPerWis: z.number(),
  internalPerArtStage: z.number(),
  encounterBaseChance: z.number().min(0).max(1),
  encounterPerDanger: z.number().min(0).max(1),
  ambushPerDangerOnRest: z.number().min(0).max(1),
  restTicks: z.number().int().positive(),
  restHealRatio: z.number().min(0).max(1),
  restInternalRatio: z.number().min(0).max(1),
  trainTicks: z.number().int().positive(),
  trainBaseExp: z.number(),
  trainExpPerWis: z.number(),
  combatArtExp: z.number(),
  artExpPerStage: z.number().positive(),
  insightToArtExp: z.number(),
  baseHitChance: z.number(),
  hitPerAgiDiff: z.number(),
  evasionPerAgilityArtStage: z.number(),
  minHitChance: z.number().min(0).max(1),
  maxHitChance: z.number().min(0).max(1),
  artStageDamageBonus: z.number(),
  damageVariance: z.number().min(0).max(1),
  defenseReductionPerCon: z.number(),
  defendDamageMultiplier: z.number().min(0).max(1),
  defendInternalRegen: z.number().int(),
  fleeBaseChance: z.number(),
  fleePerAgiDiff: z.number(),
  critChance: z.number().min(0).max(1),
  critMultiplier: z.number().min(1),
  ticksPerDay: z.number().int().positive(),
});
export type Balance = z.infer<typeof BalanceSchema>;

export const NarrationSchema = z.object({
  playerHit: Texts,
  playerCrit: Texts,
  playerMiss: Texts,
  enemyHit: Texts,
  enemyCrit: Texts,
  enemyMiss: Texts,
  defend: Texts,
  fleeSuccess: Texts,
  fleeFail: Texts,
  victory: Texts,
  death: Texts,
});
export type Narration = z.infer<typeof NarrationSchema>;

export const ContentSchema = z.object({
  martialArts: z.array(MartialArtSchema),
  regions: z.array(RegionSchema),
  backgrounds: z.array(BackgroundSchema).min(1),
  realms: z.array(RealmSchema).min(1),
  enemies: z.array(EnemySchema),
  encounters: z.array(EncounterSchema),
  balance: BalanceSchema,
  narration: NarrationSchema,
});
export type Content = z.infer<typeof ContentSchema>;
