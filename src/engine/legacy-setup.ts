/** 새 생애 준비: 전생 기억·후손·선택 비용·`buildSetup`. `legacy.ts`에서 분리. */
import { LegacyError, type Chronicle, type Legacy } from './legacy.js';
import { unlockedContent } from './legacy-unlock.js';
import { type Content, type Stats, type Start } from '../content/schema.js';
import { expCap, getEnding, realmIndex } from '../content/lookup.js';
import { FAMILY_SECT_ID, withCreatedArts } from './family.js';
import { type CreatedArt, type FamilySect, type Foe } from './state.js';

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
export function rememberedArts(legacy: Legacy, raw: Content, heir = false): Memory[] {
  const c = withCreatedArts(raw, legacy.createdArts);
  const inherited = heir ? (heirOption(legacy, c)?.arts ?? []) : [];
  const out: Memory[] = [];
  for (const life of [...legacy.lives].reverse()) {
    // 가장 깊이 익힌 무공, 그리고 그 생애가 세운 자창무공(M15.5)
    const ids = [life.bestArt?.id, ...life.arts.filter((x) => x.startsWith('created_'))];
    for (const id of ids) {
      if (!id || inherited.includes(id) || out.some((m) => m.artId === id)) continue;
      const art = c.martialArts.find((a) => a.id === id);
      if (!art) continue; // 콘텐츠에서 사라진 무공
      out.push({ artId: id, cost: art.tier * c.balance.rememberCostPerTier, from: life.name });
      if (out.length >= c.balance.rememberMaxArts) return out;
    }
  }
  return out;
}

export interface Heir {
  family: string;
  generation: number;
  silver: number;
  fame: number;
  arts: string[]; // 가전(家傳) 무공
  /** M17.4: 직전 생애의 맏이 (자녀가 없으면 null) */
  child: string | null;
}

/** 직전 생애가 살아서 끝났거나(은거·창파·군림) 자녀를 남겼다면(M17.4) 그 후손으로 태어날 수 있다 */
export function heirOption(legacy: Legacy, raw: Content): Heir | null {
  const c = withCreatedArts(raw, legacy.createdArts);
  const last = legacy.lives.at(-1);
  if (!last) return null;
  const child = last.children[0] ?? null;
  if (getEnding(c, last.endingId).trigger === 'death' && !child) return null;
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
    child,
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
  /** M19.1: 마지막 생애의 강호를 gapYears 뒤로 이어 간다 (false = 새 강호) */
  chronicle: boolean;
}

export const defaultChoices = (c: Content): LifeChoices => ({
  perks: [],
  modifiers: [],
  startId: c.legacy.starts.find((s) => s.kind === 'default' && !s.unlock)?.id ?? '',
  startFactionId: null,
  memories: [],
  heir: false,
  chronicle: false,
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
  /** M17.5: 최근 생애들의 살아남은 제자 (이번 강호의 인물로 선다) */
  disciples: DiscipleSeed[];
  /** M11: 전생이 세운 문파 (이번 강호에 실제 세력으로 선다) */
  familySect: FamilySect | null;
  /** M15.5: 가문이 세운 자창무공의 정의 (기억·가전·가문 문파가 가리킬 수 있다) */
  createdArts: CreatedArt[];
  /** 첫 생애 안내(튜토리얼)를 띄울지. UI 가 정한다. */
  tutorial: boolean;
  /** 사슬 길: 가문이 이미 넘은 시련 경지 (이번 생애에 벽이 되지 않는다) */
  openWalls: string[];
  /** M19.1: 이어 가는 강호 (null = 새 강호). year 는 이번 생애의 해 */
  /** timeline: 지난 생애까지의 연표 (M19.3) */
  chronicle: {
    year: number;
    snapshot: Chronicle['snapshot'];
    timeline: Chronicle['timeline'];
  } | null;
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

/** 전생의 제자 (M17.5) */
export interface DiscipleSeed {
  name: string;
  artId: string;
  realmId: string;
  factionId: string | null;
  master: string; // 가르친 전생의 이름
  virtue: number; // 스승의 정사 (제자의 협의가 된다)
  livesAgo: number;
  estranged: boolean; // 스승과 길이 갈려 원한을 품었다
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
    disciples: [],
    familySect: null,
    createdArts: [],
    tutorial: false,
    openWalls: [],
    chronicle: null,
  };
}

/** 가장 최근에 창파한 생애의 문파 (가문의 문파). 다시 창파하면 새 문파가 대신한다. */
export function familySectSeed(legacy: Legacy, raw: Content): FamilySect | null {
  const c = withCreatedArts(raw, legacy.createdArts);
  for (let i = legacy.lives.length - 1; i >= 0; i--) {
    const l = legacy.lives[i];
    if (!l?.founded) continue;
    const arts = l.arts.filter((id) => c.martialArts.some((a) => a.id === id));
    const best = l.bestArt?.id;
    // 개파조사가 세운 자창무공이 맨 앞, 다음은 가장 깊이 익힌 무공 (가문 문파가 가르친다, M15.5)
    const created = arts.filter((a) => a.startsWith('created_'));
    const rest = arts.filter((a) => !created.includes(a));
    const head = [...created, ...(best && rest.includes(best) ? [best] : [])];
    const ordered = [...head, ...rest.filter((a) => !head.includes(a))];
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

/** 최근 생애들의 제자 중 생애가 끝날 때 살아 있던 이 (realmId 가 있는 이) */
export function discipleSeeds(legacy: Legacy, c: Content): DiscipleSeed[] {
  const lives = legacy.lives.slice(-c.balance.legendMax).reverse();
  return lives.flatMap((l, i) =>
    l.disciples.flatMap((d) =>
      d.realmId
        ? [
            {
              name: d.name,
              artId: d.artId,
              realmId: d.realmId,
              factionId: d.factionId,
              master: l.name,
              virtue: l.virtue,
              livesAgo: i + 1,
              estranged: d.estranged ?? false,
            },
          ]
        : [],
    ),
  );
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
  if (ch.chronicle) {
    const past = legacy.chronicle ?? fail('이어 갈 강호가 없다');
    const snapshot = structuredClone(past.snapshot);
    // M20.6: 계승 기록이 비었는데(손상 → 새 기록) 스냅샷에 가문 문파가 남았으면 그 문파는 강호에서 지운다
    if (!setup.familySect) dropFamilySect(snapshot);
    setup.chronicle = {
      year: past.year + c.balance.chronicle.gapYears,
      snapshot,
      timeline: structuredClone(past.timeline),
    };
  }
  // 이어 가는 강호에서는 살아남은 제자가 이미 그 강호의 인물이다
  setup.disciples = ch.chronicle ? [] : discipleSeeds(legacy, c);
  setup.createdArts = [...legacy.createdArts];
  setup.openWalls = familyWalls(legacy, c);
  const last = legacy.lives.at(-1);
  if (last) setup.exp += Math.floor(last.exp * c.balance.legacyExpRatio);

  const cost = choicesCost(ch, legacy, c);
  if (cost > legacy.points) fail(`계승 포인트가 모자란다 (${cost}/${legacy.points})`);
  return { setup, cost };
}

/**
 * 사슬 길: 가문의 생애가 오른 가장 높은 경지까지의 시련 경지 id (오름차순). 데이터에 없는 경지 id 는 무시.
 * shortcut: 칸(계승 기록) 단위라 다른 혈통도 공유한다, 혈통별로 나눌 때 lineage 로 거른다.
 */
export function familyWalls(legacy: Legacy, c: Content): string[] {
  const known = legacy.lives.filter((l) => c.realms.some((r) => r.id === l.realmId));
  const top = Math.max(-1, ...known.map((l) => realmIndex(c, l.realmId)));
  return c.realms.filter((r, i) => r.trial && i <= top).map((r) => r.id);
}

/** 환생 화면 한 줄: 물려받는 수위(실제 상한까지)와 열린 벽. 둘 다 없으면 null */
export function inheritLine(setup: LifeSetup, c: Content): string | null {
  if (setup.exp <= 0 && setup.openWalls.length === 0) return null;
  // shortcut: 상한은 수위 0 기준이라 출신 시작 수위만큼 어긋날 수 있다, 출신 수위가 커지면 newGame 값으로 본다
  const exp = Math.min(setup.exp, expCap(c, 0, setup.openWalls));
  const names = setup.openWalls.map((id) => c.realms.find((r) => r.id === id)?.name ?? id);
  return `선대의 수위 ${exp} · 열린 벽: ${names.length ? names.join(', ') : '없음'}`;
}

/** 정의를 만들 가문 문파가 없을 때 스냅샷에서 그 세력을 걷어 낸다 (본산은 없애고 문도는 낭인으로) */
function dropFamilySect(snap: Chronicle['snapshot']): void {
  snap.factions = snap.factions.filter((f) => f.id !== FAMILY_SECT_ID);
  for (const f of snap.factions) delete f.relations[FAMILY_SECT_ID];
  snap.world.sites = snap.world.sites.filter(
    (x) => !(x.factionId === FAMILY_SECT_ID && x.kind === 'hq'),
  );
  for (const x of snap.world.sites) if (x.factionId === FAMILY_SECT_ID) x.factionId = null;
  for (const n of snap.npcs) if (n.factionId === FAMILY_SECT_ID) n.factionId = null;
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
