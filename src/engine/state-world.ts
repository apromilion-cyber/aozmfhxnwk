/** 상태 스키마 — 강호 (지도·세력·인물·전설·소문·사건). `state.ts`에서 분리. */
import { Pos } from './state-player.js';
import { FoeSchema } from './state-combat.js';
import { z } from 'zod';
import { Terrain } from '../content/schema.js';
import { SITE_KINDS } from '../world/generate.js';

export const TileSchema = z.object({
  ...Pos,
  terrain: Terrain,
  regionId: z.string(),
  road: z.boolean(),
  siteId: z.string().nullable(),
});

export const SiteSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(SITE_KINDS),
  ...Pos,
  factionId: z.string().nullable(),
  /** 명승·비경의 콘텐츠 id, 관문이면 바깥 권역 id */
  refId: z.string().nullable(),
});

/** 권역의 자리 (M14). 콘텐츠의 권역 정의(`data/zones.json`)를 강호가 생길 때의 모양 그대로 남긴다. */
export const ZonePlacementSchema = z.object({
  id: z.string(),
  ...Pos,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type ZonePlacement = z.infer<typeof ZonePlacementSchema>;

export const WorldSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  tiles: z.array(TileSchema),
  sites: z.array(SiteSchema),
  start: z.object(Pos),
  zones: z.array(ZonePlacementSchema).min(1),
});

export const FactionStateSchema = z.object({
  id: z.string(),
  power: z.number(),
  relations: z.record(z.string(), z.number()),
  playerRep: z.number().int().min(-100).max(100),
  leader: z.string(), // 장문인(수장)
});
export type FactionState = z.infer<typeof FactionStateSchema>;

export const NPC_MEMORY_MAX = 5;
export const NpcMemorySchema = z.object({
  day: z.number().int().min(0),
  kind: z.enum(['favor', 'grudge']),
  amount: z.number().int().min(1).max(100),
  cause: z.string(), // 일지에 보이는 출처 문장
});
export type NpcMemory = z.infer<typeof NpcMemorySchema>;
export const NpcTieSchema = z.object({
  npcId: z.string(),
  bond: z.enum(['kin', 'friend', 'enemy']),
});
export type NpcTie = z.infer<typeof NpcTieSchema>;

export const NpcSchema = z.object({
  id: z.string(),
  name: z.string(),
  factionId: z.string().nullable(), // null = 낭인
  ...Pos,
  exp: z.number().int().min(0),
  artId: z.string(),
  alive: z.boolean(),
  /** 전사한 동료의 id는 NPC 정리 뒤에도 다시 발급하지 않는다. */
  fellAsCompanion: z.literal(true).optional(),
  honor: z.number().min(-1).max(1), // 협의(+) / 악랄(-)
  temper: z.number().min(0).max(1), // 호전성
  goalKind: z.enum(['travel', 'train']),
  goalSiteId: z.string().nullable(),
  goalDays: z.number().int().min(0),
  relation: z.number().int().min(-100).max(100), // 플레이어에 대한 감정
  met: z.boolean(),
  gear: z.array(z.string()), // 차고 다니는 장비 (아이템 id, 자리마다 하나)
  /** M17: 플레이어에게 받은 은혜·원한과 그 출처 (오래된 것부터, 최대 NPC_MEMORY_MAX개) */
  memory: z.array(NpcMemorySchema).max(NPC_MEMORY_MAX),
  /** M17: 다른 인물과의 관계 (혈육·벗·원수) — 은원이 이 줄을 따라 번진다 */
  ties: z.array(NpcTieSchema),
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

/** weight: 중요도 1(잡담)~3(강호의 큰 사건). 하루치 소문은 중요한 것부터 남는다. */
export const RumorSchema = z.object({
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
