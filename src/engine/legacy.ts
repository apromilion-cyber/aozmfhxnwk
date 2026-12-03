import { z } from 'zod';
import { Alignment, type Content } from '../content/schema.js';
import { getEnding, realmFor } from '../content/lookup.js';
import { resolveEnding } from './ending.js';
import { contentFor, foundedSect } from './family.js';
import { lifeHistory } from './chronicle.js';
import { npcRealmIndex } from './npc.js';
import { estranged } from './disciples.js';
import { unlockedContent, type Unlocked } from './legacy-unlock.js';
import {
  CreatedArtSchema,
  FactionStateSchema,
  FoeSchema,
  NpcSchema,
  WorldSchema,
  type GameState,
} from './state.js';

/**
 * 계승(繼承): 생애와 생애 사이에 남는 것.
 * 세이브(한 생애)와 달리 영구 죽음으로 지워지지 않으며, 별도 파일에 저장된다.
 * 이 모듈은 순수 함수만 담는다. 파일 IO 는 ui/storage.ts 가 맡는다.
 */
export const LEGACY_VERSION = 5;

export const LifeRecordSchema = z.object({
  name: z.string(),
  backgroundId: z.string(),
  seed: z.number().int(),
  days: z.number().int().min(0),
  realmId: z.string(),
  exp: z.number().int().min(0),
  endingId: z.string(),
  cause: z.string().nullable(),
  killer: FoeSchema.nullable().default(null), // M10: 다음 생애의 무덤에서 기다리는 원수
  fame: z.number().int().min(0),
  infamy: z.number().int().min(0),
  virtue: z.number().int(),
  kills: z.number().int().min(0),
  silver: z.number().int().min(0),
  bestArt: z.object({ id: z.string(), stage: z.number().int() }).nullable(),
  arts: z.array(z.string()),
  sects: z.array(z.string()), // 몸담았던 문파 (현재 + 파문)
  modifiers: z.array(z.string()),
  lineage: z.object({ family: z.string(), generation: z.number().int() }).nullable(),
  points: z.number().int().min(0),
  /** M11 (v2): 창파로 연 문파. 다음 생애부터 강호에 가문의 문파로 선다 */
  founded: z
    .object({ name: z.string(), alignment: Alignment, realm: z.number().int().min(0) })
    .nullable(),
  /** M17 (v4): 배우자 이름 · 자녀 이름 · 제자 (경지·세력은 생애가 끝날 때, 죽었거나 정리된 인물이면 null) */
  spouse: z.string().nullable(),
  children: z.array(z.string()),
  disciples: z.array(
    z.object({
      name: z.string(),
      artId: z.string(),
      realmId: z.string().nullable(),
      factionId: z.string().nullable(),
      /** 2026-12-03: 스승과 길이 갈린 제자 (갈라진 때만 씀, 계승 기록 v5 그대로) */
      estranged: z.boolean().optional(),
    }),
  ),
});
export type LifeRecord = z.infer<typeof LifeRecordSchema>;

/** M19.1 (v5): 마지막 생애가 끝난 강호 (연대기 모드로 이어 갈 수 있다) */
export const ChronicleSchema = z.object({
  year: z.number().int(), // 그 생애가 끝난 해 (연호 영화)
  snapshot: z.object({
    world: WorldSchema,
    factions: z.array(FactionStateSchema),
    npcs: z.array(NpcSchema), // 살아 있던 인물만
  }),
  /** 강호 연표 (오래된 것부터). M19.3에서 사건을 더한다 */
  timeline: z.array(z.object({ year: z.number().int(), text: z.string() })),
});
export type Chronicle = z.infer<typeof ChronicleSchema>;

export const LegacySchema = z.object({
  version: z.literal(LEGACY_VERSION),
  points: z.number().int().min(0), // 쓰지 않고 남은 계승 포인트
  lives: z.array(LifeRecordSchema), // 오래된 생애부터
  /** M15.5 (v3): 가문이 세운 자창무공의 정의 (오래된 것부터, balance.create.keep 개까지) */
  createdArts: z.array(CreatedArtSchema),
  chronicle: ChronicleSchema.nullable(),
});
export type Legacy = z.infer<typeof LegacySchema>;

export class LegacyError extends Error {}
export class LegacyVersionError extends LegacyError {}

export const emptyLegacy = (): Legacy => ({
  version: LEGACY_VERSION,
  points: 0,
  lives: [],
  createdArts: [],
  chronicle: null,
});

type Raw = Record<string, unknown>;
const asObj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});

/**
 * 계승 기록 마이그레이션: 키 N 은 vN → vN+1. 세이브 마이그레이션(migrations.ts)과 같은 원칙으로,
 * 한 번 배포된 변환은 고치지 않는다.
 */
export const LEGACY_MIGRATIONS: Record<number, (old: Raw) => Raw> = {
  // v1 → v2 (M11): 생애 기록에 창파한 문파(founded). 옛 기록에는 이름이 남아 있지 않아
  // 문파 창설 엔딩도 null 이다 — 그 문파는 강호에 서지 않는다.
  1: (old) => ({
    ...old,
    version: 2,
    lives: (Array.isArray(old.lives) ? old.lives : []).map((l) => ({ ...asObj(l), founded: null })),
  }),
  // v2 → v3 (M15.5): 자창무공. 옛 생애들은 자기 무공을 세우지 않았다.
  2: (old) => ({ ...old, version: 3, createdArts: [] }),
  // v3 → v4 (M17): 혼인·자녀·제자. 옛 생애들은 가정을 꾸리거나 제자를 받지 않았다.
  3: (old) => ({
    ...old,
    version: 4,
    lives: (Array.isArray(old.lives) ? old.lives : []).map((l) => ({
      ...asObj(l),
      spouse: null,
      children: [],
      disciples: [],
    })),
  }),
  // v4 → v5 (M19.1): 연대기. 옛 기록에는 강호가 남아 있지 않다 (다음 생애가 끝나야 이을 수 있다).
  4: (old) => ({ ...old, version: 5, chronicle: null }),
};

export function migrateLegacy(raw: unknown): unknown {
  let cur = asObj(raw);
  for (;;) {
    const v = cur.version;
    if (typeof v !== 'number' || v === LEGACY_VERSION) return cur;
    if (v > LEGACY_VERSION)
      throw new LegacyVersionError(`더 새 버전(v${v})의 계승 기록입니다. 게임을 업데이트하세요.`);
    const fn = LEGACY_MIGRATIONS[v];
    if (!fn) throw new LegacyError(`계승 기록 v${v}를 변환할 수 없습니다.`);
    if (v === 1 && !Array.isArray(cur.lives)) {
      throw new LegacyError('계승 기록 검증 실패: 생애 목록이 올바르지 않습니다.');
    }
    cur = fn(cur);
  }
}

export function parseLegacy(text: string): Legacy {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new LegacyError('계승 기록이 손상되었습니다 (JSON 파싱 실패).');
  }
  return decodeLegacy(raw);
}

/** 이미 JSON으로 읽은 계승 기록을 최신 버전으로 검증한다. */
export function decodeLegacy(raw: unknown): Legacy {
  const parsed = LegacySchema.safeParse(migrateLegacy(raw));
  if (!parsed.success) throw new LegacyError(`계승 기록 검증 실패: ${parsed.error.message}`);
  return parsed.data;
}

// ───────────────────────── 생애 결산 ─────────────────────────

export const daysLived = (s: GameState, c: Content) => Math.floor(s.tick / c.balance.ticksPerDay);

function bestArt(s: GameState) {
  const best = [...s.player.arts]
    .filter((a) => a.id !== 'bare_hand')
    .sort((a, b) => b.stage - a.stage || a.id.localeCompare(b.id))[0];
  return best ? { id: best.id, stage: best.stage } : null;
}

/** 생애 결산 포인트. 같은 기록 → 같은 포인트. */
export function lifePoints(s: GameState, c: Content, endingId: string): number {
  const b = c.balance;
  const p = s.player;
  const ending = getEnding(c, endingId);
  const realm = c.realms.indexOf(realmFor(c, p.exp));
  const base =
    daysLived(s, c) * b.legacyPerDay +
    realm * b.legacyPerRealm +
    (p.fame + p.infamy) * b.legacyPerFame +
    s.record.kills * b.legacyPerKill +
    ending.bonus;
  const start = c.legacy.starts.find((x) => x.id === s.run.startId)?.pointMultiplier ?? 1;
  const mods = s.run.modifiers.reduce(
    (m, id) => m * (c.legacy.modifiers.find((x) => x.id === id)?.pointMultiplier ?? 1),
    start,
  );
  return Math.floor(base * ending.multiplier * mods);
}

/** 끝난 생애(사망·엔딩)를 기록으로 */
export function lifeRecord(s: GameState, c: Content): LifeRecord {
  if (s.status !== 'dead' && s.status !== 'ended') {
    throw new LegacyError('아직 끝나지 않은 생애는 기록할 수 없습니다.');
  }
  const p = s.player;
  const endingId = resolveEnding(s, c);
  const sects = [...(p.sect ? [p.sect.factionId] : []), ...p.formerSects];
  return {
    name: p.name,
    backgroundId: p.backgroundId,
    seed: s.seed,
    days: daysLived(s, c),
    realmId: realmFor(c, p.exp).id,
    exp: p.exp,
    endingId,
    cause: s.record.causeOfDeath,
    killer: s.status === 'dead' ? s.record.killer : null,
    fame: p.fame,
    infamy: p.infamy,
    virtue: p.virtue,
    kills: s.record.kills,
    silver: p.silver,
    bestArt: bestArt(s),
    arts: p.arts.map((a) => a.id).filter((id) => id !== 'bare_hand'),
    sects: [...new Set(sects)],
    modifiers: [...s.run.modifiers],
    lineage: s.run.lineage,
    points: lifePoints(s, c, endingId),
    founded: foundedSect(s, c), // 창파 엔딩이든, 문파를 이끌다 끝났든 (M18.1)
    spouse: p.spouse?.name ?? null,
    children: p.children.map((x) => x.name),
    disciples: p.disciples.map((d) => {
      const npc = s.npcs.find((n) => n.id === d.npcId && n.alive); // 죽은 제자는 다음 생애에 남지 않는다
      return {
        name: d.name,
        artId: d.artId,
        realmId: npc ? c.realms[npcRealmIndex(npc, c)]!.id : null,
        factionId: npc?.factionId ?? null,
        ...(npc && estranged(npc, p.virtue, c) ? { estranged: true } : {}),
      };
    }),
  };
}

/** 끝난 생애의 강호: 지도·세력·살아 있는 인물을 복사하고 연표에 한 줄 (이어 온 강호면 이어 붙임) */
function chronicleOf(legacy: Legacy, s: GameState, c: Content, record: LifeRecord): Chronicle {
  // M19.3: era.history 는 이 생애 앞의 연표 전부. 없으면(구 v15 생애) 계승 기록의 연표
  const prev = s.era.chronicle ? (s.era.history ?? legacy.chronicle?.timeline ?? []) : [];
  const line = { year: s.era.year, text: `${record.name} — ${getEnding(c, record.endingId).name}` };
  return {
    year: s.era.year,
    snapshot: structuredClone({
      world: s.world,
      factions: s.factions,
      npcs: s.npcs.filter((n) => n.alive),
    }),
    timeline: [...prev, ...lifeHistory(s, contentFor(s, c)), line],
  };
}

/** 생애를 계승 기록에 더한다. 새로 열린 것들을 함께 돌려준다. */
export function recordLife(
  legacy: Legacy,
  s: GameState,
  c: Content,
): { legacy: Legacy; record: LifeRecord; newlyUnlocked: Unlocked } {
  const record = lifeRecord(s, c);
  const known = new Set(legacy.createdArts.map((a) => a.id));
  const created = [
    ...legacy.createdArts,
    ...s.player.createdArts.filter((a) => !known.has(a.id)),
  ].slice(-c.balance.create.keep);
  const next: Legacy = {
    ...legacy,
    points: legacy.points + record.points,
    lives: [...legacy.lives, record],
    createdArts: created,
    chronicle: chronicleOf(legacy, s, c, record),
  };
  const before = unlockedContent(legacy, c);
  const after = unlockedContent(next, c);
  const fresh = <T extends { id: string }>(a: T[], b: T[]) =>
    b.filter((x) => !a.some((y) => y.id === x.id));
  return {
    legacy: next,
    record,
    newlyUnlocked: {
      backgrounds: fresh(before.backgrounds, after.backgrounds),
      perks: fresh(before.perks, after.perks),
      modifiers: fresh(before.modifiers, after.modifiers),
      starts: fresh(before.starts, after.starts),
    },
  };
}

export * from './legacy-unlock.js';
export * from './legacy-setup.js';
export * from './legacy-view.js';
