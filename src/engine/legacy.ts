import { z } from 'zod';
import {
  Alignment,
  type Background,
  type Content,
  type Modifier,
  type Perk,
  type Stats,
  type Start,
  type Unlock,
} from '../content/schema.js';
import { getArt, getEnding, realmFor, realmIndex } from '../content/lookup.js';
import { resolveEnding } from './ending.js';
import { foundedSect } from './family.js';
import { FoeSchema, type FamilySect, type Foe, type GameState } from './state.js';

/**
 * 계승(繼承): 생애와 생애 사이에 남는 것.
 * 세이브(한 생애)와 달리 영구 죽음으로 지워지지 않으며, 별도 파일에 저장된다.
 * 이 모듈은 순수 함수만 담는다. 파일 IO 는 ui/storage.ts 가 맡는다.
 */
export const LEGACY_VERSION = 2;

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
});
export type LifeRecord = z.infer<typeof LifeRecordSchema>;

export const LegacySchema = z.object({
  version: z.literal(LEGACY_VERSION),
  points: z.number().int().min(0), // 쓰지 않고 남은 계승 포인트
  lives: z.array(LifeRecordSchema), // 오래된 생애부터
});
export type Legacy = z.infer<typeof LegacySchema>;

export class LegacyError extends Error {}
export class LegacyVersionError extends LegacyError {}

export const emptyLegacy = (): Legacy => ({ version: LEGACY_VERSION, points: 0, lives: [] });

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
    founded: endingId === 'sect_founder' ? foundedSect(s, c) : null,
  };
}

export interface Unlocked {
  backgrounds: Background[];
  perks: Perk[];
  modifiers: Modifier[];
  starts: Start[];
}

/** 생애를 계승 기록에 더한다. 새로 열린 것들을 함께 돌려준다. */
export function recordLife(
  legacy: Legacy,
  s: GameState,
  c: Content,
): { legacy: Legacy; record: LifeRecord; newlyUnlocked: Unlocked } {
  const record = lifeRecord(s, c);
  const next: Legacy = {
    ...legacy,
    points: legacy.points + record.points,
    lives: [...legacy.lives, record],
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

// ───────────────────────── 해금 ─────────────────────────

/** 같은 문파에 몸담은 생애 수가 가장 많은 문파의 생애 수 */
export function maxSectLives(legacy: Legacy): number {
  const n = new Map<string, number>();
  for (const l of legacy.lives) for (const f of l.sects) n.set(f, (n.get(f) ?? 0) + 1);
  return Math.max(0, ...n.values());
}

/** 여러 생애에 걸친 해금 조건의 진척 (M11) */
export function legacyProgress(legacy: Legacy) {
  return {
    lives: legacy.lives.length,
    totalDays: legacy.lives.reduce((sum, l) => sum + l.days, 0),
    endings: new Set(legacy.lives.map((l) => l.endingId)).size,
    generation: Math.max(1, ...legacy.lives.map((l) => l.lineage?.generation ?? 1)),
    sectLives: maxSectLives(legacy),
  };
}

export function isUnlocked(u: Unlock | undefined, legacy: Legacy, c: Content): boolean {
  if (!u) return true;
  if (u.lives !== undefined && legacy.lives.length < u.lives) return false;
  if (
    u.totalDays !== undefined ||
    u.endings !== undefined ||
    u.generation !== undefined ||
    u.sectLives !== undefined
  ) {
    const g = legacyProgress(legacy);
    if (u.totalDays !== undefined && g.totalDays < u.totalDays) return false;
    if (u.endings !== undefined && g.endings < u.endings) return false;
    if (u.generation !== undefined && g.generation < u.generation) return false;
    if (u.sectLives !== undefined && g.sectLives < u.sectLives) return false;
  }
  const perLife = u.realm !== undefined || u.ending !== undefined || u.days !== undefined || u.sect;
  if (!perLife) return true;
  return legacy.lives.some(
    (l) =>
      (u.realm === undefined || realmIndex(c, l.realmId) >= realmIndex(c, u.realm)) &&
      (u.ending === undefined || l.endingId === u.ending) &&
      (u.days === undefined || l.days >= u.days) &&
      (!u.sect || l.sects.length > 0),
  );
}

export function unlockText(u: Unlock | undefined, c: Content): string {
  if (!u) return '';
  const parts: string[] = [];
  if (u.realm) parts.push(`${c.realms.find((r) => r.id === u.realm)?.name ?? u.realm} 경지 도달`);
  if (u.ending) parts.push(`「${getEnding(c, u.ending).name}」 엔딩`);
  if (u.days !== undefined) parts.push(`${u.days}일 생존`);
  if (u.sect) parts.push('문파 입문');
  const one = parts.length ? `한 생애에서 ${parts.join(' · ')}` : '';
  const lives = u.lives !== undefined ? `생애 ${u.lives}회` : '';
  const across = [
    u.totalDays !== undefined ? `모든 생애를 합쳐 ${u.totalDays}일 생존` : '',
    u.endings !== undefined ? `서로 다른 엔딩 ${u.endings}가지` : '',
    u.generation !== undefined ? `가문이 ${u.generation}대까지 이어짐` : '',
    u.sectLives !== undefined ? `같은 문파에 ${u.sectLives}생애 몸담음` : '',
  ];
  return [one, lives, ...across].filter(Boolean).join(', ');
}

export function unlockedContent(legacy: Legacy, c: Content): Unlocked {
  const open = <T extends { unlock?: Unlock | undefined }>(xs: T[]) =>
    xs.filter((x) => isUnlocked(x.unlock, legacy, c));
  return {
    backgrounds: open(c.backgrounds),
    perks: open(c.legacy.perks),
    modifiers: open(c.legacy.modifiers),
    starts: open(c.legacy.starts),
  };
}

// ───────────────────────── 전생 기억 · 후손 ─────────────────────────

export interface Memory {
  artId: string;
  cost: number;
  from: string; // 그 무공을 익혔던 전생의 이름
}

/**
 * 전생에 가장 깊이 익혔던 무공들 (최근 생애부터, 중복 제외).
 * heir 면 가전무공으로 물려받는 것은 뺀다.
 */
export function rememberedArts(legacy: Legacy, c: Content, heir = false): Memory[] {
  const inherited = heir ? (heirOption(legacy, c)?.arts ?? []) : [];
  const out: Memory[] = [];
  for (const life of [...legacy.lives].reverse()) {
    const id = life.bestArt?.id;
    if (!id || inherited.includes(id) || out.some((m) => m.artId === id)) continue;
    const art = c.martialArts.find((a) => a.id === id);
    if (!art) continue; // 콘텐츠에서 사라진 무공
    out.push({ artId: id, cost: art.tier * c.balance.rememberCostPerTier, from: life.name });
    if (out.length >= c.balance.rememberMaxArts) break;
  }
  return out;
}

export interface Heir {
  family: string;
  generation: number;
  silver: number;
  fame: number;
  arts: string[]; // 가전(家傳) 무공
}

/** 직전 생애가 살아서 끝났다면(은거·창파·군림) 그 후손으로 태어날 수 있다 */
export function heirOption(legacy: Legacy, c: Content): Heir | null {
  const last = legacy.lives.at(-1);
  if (!last || getEnding(c, last.endingId).trigger === 'death') return null;
  const b = c.balance;
  const arts = last.bestArt && c.martialArts.some((a) => a.id === last.bestArt?.id);
  const founderBonus = last.endingId === 'sect_founder';
  // 문파를 세웠다면 둘째 무공까지 가전으로 남는다
  const second = founderBonus
    ? last.arts.find((id) => id !== last.bestArt?.id && c.martialArts.some((a) => a.id === id))
    : undefined;
  return {
    family: last.lineage?.family ?? last.name,
    generation: (last.lineage?.generation ?? 1) + 1,
    silver: Math.min(b.heirSilverCap, Math.floor(last.silver * b.heirSilverRatio)),
    fame: Math.floor(last.fame * b.heirFameRatio),
    arts: [...(arts && last.bestArt ? [last.bestArt.id] : []), ...(second ? [second] : [])],
  };
}

// ───────────────────────── 새 생애 준비 ─────────────────────────

/** 캐릭터 생성 시 플레이어가 고르는 계승 선택 */
export interface LifeChoices {
  perks: string[];
  modifiers: string[];
  startId: string;
  /** start.kind === 'hq' 일 때 어느 문파의 산문인지 */
  startFactionId?: string | null;
  memories: string[]; // 전생 기억으로 되살릴 무공 id
  heir: boolean;
}

export const defaultChoices = (c: Content): LifeChoices => ({
  perks: [],
  modifiers: [],
  startId: c.legacy.starts.find((s) => s.kind === 'default' && !s.unlock)?.id ?? '',
  startFactionId: null,
  memories: [],
  heir: false,
});

/** newGame 에 넘기는 생애 설정. 계승 기록 없이도(=기본값) 게임을 시작할 수 있다. */
export interface LifeSetup {
  modifiers: string[];
  statBonus: Stats;
  silver: number; // 추가 은자
  insight: number;
  exp: number;
  fame: number;
  items: string[];
  arts: string[]; // 추가로 익히고 시작하는 무공
  start: { id: string; kind: Start['kind']; factionId: string | null };
  lineage: { family: string; generation: number } | null;
  legends: LegendSeed[];
  /** M11: 전생이 세운 문파 (이번 강호에 실제 세력으로 선다) */
  familySect: FamilySect | null;
  /** 첫 생애 안내(튜토리얼)를 띄울지. UI 가 정한다. */
  tutorial: boolean;
}

/** 지난 생애 중 이번 강호에 전해지는 것 */
export interface LegendSeed {
  name: string;
  endingId: string;
  backgroundId: string;
  realmId: string;
  exp: number;
  artId: string | null;
  /** 그 생애를 쓰러뜨린 원수 (객사가 아니거나 내상으로 죽었으면 null) */
  killer: Foe | null;
  livesAgo: number;
}

export function emptySetup(): LifeSetup {
  return {
    modifiers: [],
    statBonus: { str: 0, agi: 0, con: 0, wis: 0 },
    silver: 0,
    insight: 0,
    exp: 0,
    fame: 0,
    items: [],
    arts: [],
    start: { id: 'hometown', kind: 'default', factionId: null },
    lineage: null,
    legends: [],
    familySect: null,
    tutorial: false,
  };
}

/** 가장 최근에 창파한 생애의 문파 (가문의 문파). 다시 창파하면 새 문파가 대신한다. */
export function familySectSeed(legacy: Legacy, c: Content): FamilySect | null {
  for (let i = legacy.lives.length - 1; i >= 0; i--) {
    const l = legacy.lives[i];
    if (!l?.founded) continue;
    const arts = l.arts.filter((id) => c.martialArts.some((a) => a.id === id));
    const best = l.bestArt?.id;
    const ordered = best && arts.includes(best) ? [best, ...arts.filter((a) => a !== best)] : arts;
    return {
      name: l.founded.name,
      founder: l.name,
      alignment: l.founded.alignment,
      arts: ordered.length ? ordered.slice(0, 6) : ['samjae_geom'],
      realm: l.founded.realm,
      livesAgo: legacy.lives.length - i,
    };
  }
  return null;
}

/** 최근 생애들을 전설로 (가장 최근이 livesAgo 1) */
export function legendSeeds(legacy: Legacy, c: Content): LegendSeed[] {
  const lives = legacy.lives.slice(-c.balance.legendMax).reverse();
  return lives.map((l, i) => ({
    name: l.name,
    endingId: l.endingId,
    backgroundId: l.backgroundId,
    realmId: l.realmId,
    exp: l.exp,
    artId: l.bestArt?.id ?? null,
    killer: l.killer,
    livesAgo: i + 1,
  }));
}

/** 선택의 비용 (계승 포인트) */
export function choicesCost(ch: LifeChoices, legacy: Legacy, c: Content): number {
  const perkCost = ch.perks.reduce(
    (sum, id) => sum + (c.legacy.perks.find((p) => p.id === id)?.cost ?? 0),
    0,
  );
  const memories = rememberedArts(legacy, c, ch.heir); // 메뉴와 같은 목록 (가전무공은 빠지고 그다음 기억이 들어온다)
  const memCost = ch.memories.reduce(
    (sum, id) => sum + (memories.find((m) => m.artId === id)?.cost ?? 0),
    0,
  );
  return perkCost + memCost;
}

/** 선택을 검증하고 생애 설정으로 바꾼다. 잘못된 선택은 LegacyError. */
export function buildSetup(
  legacy: Legacy,
  ch: LifeChoices,
  c: Content,
): { setup: LifeSetup; cost: number } {
  const open = unlockedContent(legacy, c);
  const fail = (msg: string) => {
    throw new LegacyError(msg);
  };
  const unique = (xs: string[]) => new Set(xs).size === xs.length;
  if (!unique(ch.perks) || !unique(ch.modifiers) || !unique(ch.memories)) fail('중복 선택');

  const setup = emptySetup();
  for (const id of ch.perks) {
    const perk = open.perks.find((p) => p.id === id) ?? fail(`고를 수 없는 계승: ${id}`);
    const e = perk.effect;
    if (e.stats)
      for (const k of ['str', 'agi', 'con', 'wis'] as const) setup.statBonus[k] += e.stats[k];
    setup.silver += e.silver ?? 0;
    setup.insight += e.insight ?? 0;
    setup.exp += e.exp ?? 0;
    setup.items.push(...(e.items ?? []));
  }
  for (const id of ch.modifiers) {
    if (!open.modifiers.some((m) => m.id === id)) fail(`고를 수 없는 수정자: ${id}`);
    setup.modifiers.push(id);
  }
  const memories = rememberedArts(legacy, c, ch.heir); // 메뉴와 같은 목록 (가전무공은 빠지고 그다음 기억이 들어온다)
  const inherited = ch.heir ? (heirOption(legacy, c)?.arts ?? []) : [];
  for (const id of ch.memories) {
    if (inherited.includes(id)) fail('가전무공으로 이미 물려받는 무공이다');
    if (!memories.some((m) => m.artId === id)) fail(`기억나지 않는 무공: ${id}`);
    setup.arts.push(id);
  }

  const start =
    open.starts.find((s) => s.id === ch.startId) ?? fail(`고를 수 없는 시작점: ${ch.startId}`);
  if (start.kind === 'hq') {
    const fid = ch.startFactionId ?? null;
    if (!fid || !pastSects(legacy).includes(fid)) fail('전생에 몸담은 문파가 아니다');
    setup.start = { id: start.id, kind: 'hq', factionId: fid };
  } else {
    setup.start = { id: start.id, kind: start.kind, factionId: null };
  }

  if (ch.heir) {
    const heir = heirOption(legacy, c) ?? fail('이을 가문이 없다');
    setup.lineage = { family: heir.family, generation: heir.generation };
    setup.silver += heir.silver;
    setup.fame += heir.fame;
    for (const id of heir.arts) if (!setup.arts.includes(id)) setup.arts.push(id);
  }
  setup.legends = legendSeeds(legacy, c);
  setup.familySect = familySectSeed(legacy, c);

  const cost = choicesCost(ch, legacy, c);
  if (cost > legacy.points) fail(`계승 포인트가 모자란다 (${cost}/${legacy.points})`);
  return { setup, cost };
}

/** 전생에 몸담았던 문파들 (산문 시작점 후보, 최근 순) */
export function pastSects(legacy: Legacy): string[] {
  const out: string[] = [];
  for (const l of [...legacy.lives].reverse())
    for (const f of l.sects) if (!out.includes(f)) out.push(f);
  return out;
}

export function spend(legacy: Legacy, cost: number): Legacy {
  if (cost > legacy.points) throw new LegacyError('계승 포인트가 모자란다');
  return { ...legacy, points: legacy.points - cost };
}

// ───────────────────────── 연대기 ─────────────────────────

export function chronicleLines(legacy: Legacy, c: Content, limit = 10): string[] {
  if (legacy.lives.length === 0) return ['아직 기록된 전생이 없다.'];
  const total = legacy.lives.length;
  return legacy.lives.slice(-limit).map((l, i) => {
    const n = total - Math.min(limit, total) + i + 1;
    const bg = c.backgrounds.find((b) => b.id === l.backgroundId)?.name ?? l.backgroundId;
    const realm = c.realms.find((r) => r.id === l.realmId)?.name ?? l.realmId;
    const ending = c.legacy.endings.find((e) => e.id === l.endingId)?.name ?? l.endingId;
    const art = l.bestArt ? ` · ${artName(c, l.bestArt.id)} ${l.bestArt.stage}성` : '';
    const family = l.lineage ? ` (${l.lineage.family}가 ${l.lineage.generation}대)` : '';
    return `  제${n}생 ${l.name}${family} — ${bg} · ${realm} · ${l.days}일 · 「${ending}」${art} · +${l.points}`;
  });
}

function artName(c: Content, id: string): string {
  try {
    return getArt(c, id).name;
  } catch {
    return id;
  }
}

// ───────────────────────── 가문 계보 (M11) ─────────────────────────

export interface FamilyLine {
  family: string;
  /** 대(代) 순서의 생애 번호(1부터)와 기록 */
  members: { life: number; record: LifeRecord; generation: number }[];
}

/**
 * 대를 이은 생애들을 가문별로 묶는다. 후손은 언제나 직전 생애의 가문을 잇으므로,
 * 후손 기록의 바로 앞 생애가 그 가문의 윗대다 (1대는 lineage 가 없는 개조).
 */
export function familyLines(legacy: Legacy): FamilyLine[] {
  const lines: FamilyLine[] = [];
  legacy.lives.forEach((l, i) => {
    if (!l.lineage) return;
    let line = lines.find((x) => x.family === l.lineage?.family && x.members.at(-1)?.life === i);
    if (!line) {
      const prev = legacy.lives[i - 1];
      line = { family: l.lineage.family, members: [] };
      if (prev)
        line.members.push({ life: i, record: prev, generation: prev.lineage?.generation ?? 1 });
      lines.push(line);
    }
    line.members.push({ life: i + 1, record: l, generation: l.lineage.generation });
  });
  return lines;
}

/**
 * 가문 계보도. 화면낭독기로도 읽히도록 들여쓰기와 "N대" 말머리만 쓰는 목록형이다.
 * 대를 잇지 않은 생애는 마지막에 한 줄로 센다.
 */
export function familyTreeLines(legacy: Legacy, c: Content): string[] {
  if (legacy.lives.length === 0) return ['아직 기록된 전생이 없다.'];
  const lines = familyLines(legacy);
  const out: string[] = [];
  const ending = (id: string) => c.legacy.endings.find((e) => e.id === id)?.name ?? id;
  const realm = (id: string) => c.realms.find((r) => r.id === id)?.name ?? id;
  const inLine = new Set<number>();
  for (const line of lines) {
    const top = Math.max(...line.members.map((m) => m.generation));
    out.push(`【${line.family}가(家)】 ${top}대`);
    for (const m of line.members) {
      inLine.add(m.life);
      const r = m.record;
      const art = r.bestArt ? ` · 가전 ${artName(c, r.bestArt.id)}` : '';
      const founded = r.founded ? ` · 「${r.founded.name}」 개파` : '';
      out.push(
        `${'  '.repeat(m.generation)}${m.generation}대 ${r.name} (제${m.life}생) — ${realm(r.realmId)} · ${r.days}일 · 「${ending(r.endingId)}」${art}${founded}`,
      );
    }
  }
  const alone = legacy.lives.length - inLine.size;
  if (lines.length === 0)
    out.push('아직 대를 이은 가문이 없다. (살아서 생애를 맺으면 후손으로 태어날 수 있다)');
  if (alone > 0) out.push(`대를 잇지 않은 생애 ${alone}번`);
  const sect = familySectSeed(legacy, c);
  if (sect)
    out.push(`가문의 문파: 「${sect.name}」 — 개파조사 ${sect.founder}, ${sect.livesAgo}생 전`);
  return out;
}

/** 아직 잠긴 해금과 여러 생애에 걸친 진척 (환생 화면의 장기 목표) */
export function legacyGoalLines(legacy: Legacy, c: Content): string[] {
  const g = legacyProgress(legacy);
  const progress = (u: Unlock): string => {
    const parts = [
      u.totalDays !== undefined ? `${g.totalDays}/${u.totalDays}일` : '',
      u.endings !== undefined ? `엔딩 ${g.endings}/${u.endings}가지` : '',
      u.generation !== undefined ? `${g.generation}/${u.generation}대` : '',
      u.sectLives !== undefined ? `${g.sectLives}/${u.sectLives}생애` : '',
      u.lives !== undefined ? `생애 ${g.lives}/${u.lives}` : '',
    ].filter(Boolean);
    return parts.length ? ` (${parts.join(' · ')})` : '';
  };
  const groups: [string, { name: string; unlock?: Unlock | undefined }[]][] = [
    ['출신', c.backgrounds],
    ['계승 특성', c.legacy.perks],
    ['수정자', c.legacy.modifiers],
    ['시작 지점', c.legacy.starts],
  ];
  const out: string[] = [];
  for (const [kind, xs] of groups)
    for (const x of xs)
      if (x.unlock && !isUnlocked(x.unlock, legacy, c))
        out.push(`  🔒 ${kind} 「${x.name}」 — ${unlockText(x.unlock, c)}${progress(x.unlock)}`);
  return out;
}
