import { z } from 'zod';

/** 무공 계열 */
export const MartialStyle = z.enum(['검법', '도법', '권장', '창법', '암기', '신법', '내공']);

/** 정/사/마 성향 */
export const Alignment = z.enum(['정파', '사파', '마교', '중립']);

export const MartialArtSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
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
  id: z.string().regex(/^[a-z0-9_]+$/),
  name: z.string().min(1),
  danger: z.number().int().min(0).max(10),
  terrain: z.enum(['평야', '산악', '강호', '사막', '밀림', '설원', '도시']),
  weight: z.number().positive(),
  description: z.string(),
});
export type Region = z.infer<typeof RegionSchema>;

export const ContentSchema = z.object({
  martialArts: z.array(MartialArtSchema),
  regions: z.array(RegionSchema),
});
export type Content = z.infer<typeof ContentSchema>;
