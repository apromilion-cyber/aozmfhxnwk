import { Rng } from '../core/rng.js';
import type { Content, Faction, MartialArt } from '../content/schema.js';
import { realmFor } from '../content/lookup.js';
import type { CreatedArt, FamilySect, GameState } from './state.js';

/**
 * 가문의 문파 (M11): 전생이 창파로 연 문파가 다음 생애의 강호에 실제 세력으로 선다.
 * 세력 정의는 콘텐츠(data/factions.json)가 아니라 상태(`s.familySect`)에서 만들어지므로,
 * 엔진은 `withFamilySect`로 그 세력을 덧붙인 콘텐츠를 쓴다 (Ctx 가 알아서 한다).
 */
export const FAMILY_SECT_ID = 'family_sect';

/** 문파 이름: 창파한 생애의 시드·이름으로 정한다 (상태 난수와 무관) */
export function sectNameFor(seed: number, founder: string, c: Content): string {
  const rng = new Rng(Rng.hashSeed(`${seed}:sect:${founder}`));
  return rng.pick(c.names.sectPrefix) + rng.pick(c.names.sectSuffix);
}

/** 성향으로 문파의 색 */
export function alignmentOf(virtue: number): Faction['alignment'] {
  if (virtue >= 20) return '정파';
  if (virtue <= -20) return '사파';
  return '중립';
}

/** 창파 직후의 생애 상태에서 문파 정보 (다음 생애로 넘길 것) */
export function foundedSect(s: GameState, c: Content) {
  if (!s.record.sectName) return null;
  return {
    name: s.record.sectName,
    alignment: alignmentOf(s.player.virtue),
    realm: c.realms.indexOf(realmFor(c, s.player.exp)),
  };
}

const RANK_OF_TIER = (tier: number) => (tier <= 2 ? 0 : tier === 3 ? 1 : 2);

/** 상태의 가문 문파를 콘텐츠의 세력 정의로 */
export function familyFaction(fs: FamilySect, c: Content): Faction {
  const known = fs.arts
    .map((id) => c.martialArts.find((a) => a.id === id))
    .filter((a): a is MartialArt => a !== undefined && a.power > 0 && a.id !== 'bare_hand');
  const fallback = c.martialArts.find((a) => a.power > 0 && a.tier === 1 && a.id !== 'bare_hand');
  const arts = known.length ? known : fallback ? [fallback] : [];
  const relations: Record<string, number> = {};
  for (const f of c.factions) {
    if (f.id === FAMILY_SECT_ID) continue;
    if (f.alignment === fs.alignment && fs.alignment !== '중립') relations[f.id] = 40;
    else if (
      (fs.alignment === '정파' && (f.alignment === '사파' || f.alignment === '마교')) ||
      (f.alignment === '정파' && (fs.alignment === '사파' || fs.alignment === '마교'))
    )
      relations[f.id] = -60;
  }
  const b = c.balance;
  return {
    id: FAMILY_SECT_ID,
    name: fs.name,
    alignment: fs.alignment,
    kind: 'sect',
    hqName: `${fs.name} 본당`,
    hqTerrain: ['평야', '산악'],
    hqNear: c.balance.familySectHqNear, // 후손이 찾아갈 수 있도록 시작 마을에서 멀지 않게
    power: b.familySectPower + fs.realm * b.familySectPowerPerRealm,
    aggression: 0.2,
    memberTitle: '문도',
    arts: arts.map((a) => a.id),
    members: b.familySectMembers + fs.realm,
    relations,
    ranks: ['문도', '입실제자', '장문 직전'],
    join: {
      minRep: 0,
      ...(fs.alignment === '정파' ? { minVirtue: -10 } : {}),
      ...(fs.alignment === '사파' ? { maxVirtue: 10 } : {}),
    },
    teachings: [...arts]
      .sort((a, b2) => a.tier - b2.tier || a.id.localeCompare(b2.id))
      .map((a) => ({ artId: a.id, rank: RANK_OF_TIER(a.tier), merit: 5 + a.tier * 8 })),
  };
}

const cache = new WeakMap<Content, Map<string, Content>>();

/** 가문 문파가 있으면 그 세력을 덧붙인 콘텐츠 (같은 입력 → 같은 객체) */
export function withFamilySect(c: Content, fs: FamilySect | null | undefined): Content {
  if (!fs) return c;
  let byKey = cache.get(c);
  if (!byKey) {
    byKey = new Map();
    cache.set(c, byKey);
  }
  const key = JSON.stringify(fs);
  let out = byKey.get(key);
  if (!out) {
    out = { ...c, factions: [...c.factions, familyFaction(fs, c)] };
    byKey.set(key, out);
  }
  return out;
}

const artCache = new WeakMap<Content, Map<string, Content>>();

/**
 * 자창무공(M15.5)을 덧붙인 콘텐츠 (같은 입력 → 같은 객체). 자창무공의 정의는 한 번 만들어지면
 * 바뀌지 않으므로 id 목록이 열쇠다.
 */
export function withCreatedArts(c: Content, arts: readonly CreatedArt[] | undefined): Content {
  const fresh = (arts ?? []).filter((a) => !c.martialArts.some((x) => x.id === a.id));
  if (!fresh.length) return c;
  let byKey = artCache.get(c);
  if (!byKey) {
    byKey = new Map();
    artCache.set(c, byKey);
  }
  const key = fresh.map((a) => a.id).join(',');
  let out = byKey.get(key);
  if (!out) {
    out = { ...c, martialArts: [...c.martialArts, ...fresh] };
    byKey.set(key, out);
  }
  return out;
}

/** 상태에서 만들어지는 콘텐츠를 모두 덧붙인다: 자창무공 → 가문의 문파 (문파가 자창무공을 가르칠 수 있게) */
export function withStateContent(
  c: Content,
  fs: FamilySect | null | undefined,
  arts: readonly CreatedArt[] | undefined,
): Content {
  return withFamilySect(withCreatedArts(c, arts), fs);
}

/** 상태에 맞는 콘텐츠 (엔진 밖 — 봇·UI — 에서 세력·무공을 찾을 때) */
export const contentFor = (
  s: Pick<GameState, 'familySect'> & { player: Pick<GameState['player'], 'createdArts'> },
  c: Content,
): Content => withStateContent(c, s.familySect, s.player.createdArts);
