import type { Content, Gear, MartialArt, Stats } from '../content/schema.js';
import { GEAR_SLOTS, PASSIVE_STYLES } from '../content/schema.js';
import { getArt, getItem, realmFor } from '../content/lookup.js';
import type { Player } from './state.js';

/** 착용 중인 장비의 효과 목록 */
export function wornGear(p: Player, c: Content): Gear[] {
  const out: Gear[] = [];
  for (const slot of GEAR_SLOTS) {
    const id = p.equipment[slot];
    const g = id ? getItem(c, id).gear : undefined;
    if (g) out.push(g);
  }
  return out;
}

const gearSum = (p: Player, c: Content, f: (g: Gear) => number | undefined): number =>
  wornGear(p, c).reduce((sum, g) => sum + (f(g) ?? 0), 0);

/** 경지 보너스와 장비 보정이 반영된 실효 능력치 */
export function effectiveStats(p: Player, c: Content): Stats {
  const bonus = realmFor(c, p.exp).statBonus;
  const s = p.baseStats;
  const g = (k: keyof Stats) => gearSum(p, c, (x) => x.stats?.[k]);
  return {
    str: s.str + bonus + g('str'),
    agi: s.agi + bonus + g('agi'),
    con: s.con + bonus + g('con'),
    wis: s.wis + bonus + g('wis'),
  };
}

/** 무기 보정: 무기 계열과 같은 초식(계열 없는 무기는 모든 초식)에 고정 피해를 더한다 */
export function weaponBonus(p: Player, c: Content, art: MartialArt): number {
  const id = p.equipment.weapon;
  const g = id ? getItem(c, id).gear : undefined;
  if (!g?.damage || art.id === 'bare_hand') return 0;
  return !g.style || g.style === art.style ? g.damage : 0;
}

/** 장비 방어력: 받는 피해에서 뺀다 */
export function armorValue(p: Player, c: Content): number {
  return gearSum(p, c, (g) => g.armor);
}

/**
 * 계열 성취도: 해당 계열 무공의 성(成) 합계. 상승 무공(tier 가 높을수록)일수록 무게가 크다.
 * 신법 → 회피, 내공 → 내력 그릇, 그리고 무공 간 연계(synergy)에 쓰인다.
 */
export function styleScore(p: Player, c: Content, style: MartialArt['style']): number {
  const w = c.balance.passiveTierWeight;
  return p.arts.reduce((sum, a) => {
    const art = getArt(c, a.id);
    return art.style === style ? sum + a.stage * (1 + (art.tier - 1) * w) : sum;
  }, 0);
}

/** 연계 배율: 이 무공과 어우러지는 계열의 성취만큼 위력이 오른다 */
export function synergyMultiplier(p: Player, c: Content, art: MartialArt): number {
  return art.synergy ? 1 + art.synergy.perStage * styleScore(p, c, art.synergy.style) : 1;
}

/** 주 심법과 초식의 궁합 (M15.3) */
export type Affinity = 'match' | 'balanced' | 'clash' | 'none';

/** 운용 중인 주 심법 (익힌 내공 무공이고 성질이 있어야 한다) */
export function heartArt(p: Player, c: Content): MartialArt | null {
  if (!p.heart || !p.arts.some((a) => a.id === p.heart)) return null;
  const art = getArt(c, p.heart);
  return art.style === '내공' && art.nature ? art : null;
}

/** 이 초식이 주 심법과 어떻게 어울리는가 */
export function heartAffinity(p: Player, c: Content, art: MartialArt): Affinity {
  const heart = heartArt(p, c);
  if (!heart?.nature || !art.nature || PASSIVE_STYLES.includes(art.style)) return 'none';
  if (heart.nature === art.nature) return 'match';
  if (heart.nature === '중정' || art.nature === '중정') return 'balanced';
  return 'clash';
}

/** 궁합에 따른 위력 배율 */
export function heartMultiplier(p: Player, c: Content, art: MartialArt): number {
  const h = c.balance.heart;
  const a = heartAffinity(p, c, art);
  return a === 'match'
    ? 1 + h.match
    : a === 'balanced'
      ? 1 + h.balanced
      : a === 'clash'
        ? 1 - h.clash
        : 1;
}

/** 초식 위력 배율: 연계 × 심법 궁합 */
export function artMultiplier(p: Player, c: Content, art: MartialArt): number {
  return synergyMultiplier(p, c, art) * heartMultiplier(p, c, art);
}

/** 궁합 표시 (글자로도: ◎ 같은 성질 · ○ 중정 · ✕ 상극) */
export const AFFINITY_MARK: Record<Affinity, string> = {
  match: '◎',
  balanced: '○',
  clash: '✕',
  none: '',
};
export const AFFINITY_WORD: Record<Affinity, string> = {
  match: '심법과 같은 성질',
  balanced: '심법과 무난함',
  clash: '심법과 상극',
  none: '',
};

export function maxHp(p: Player, c: Content): number {
  const b = c.balance;
  return Math.round(b.baseHp + effectiveStats(p, c).con * b.hpPerCon);
}

export function maxInternal(p: Player, c: Content): number {
  const b = c.balance;
  const full =
    b.baseInternal +
    effectiveStats(p, c).wis * b.internalPerWis +
    styleScore(p, c, '내공') * b.internalPerArtStage +
    gearSum(p, c, (g) => g.internal);
  // 내상은 내력의 그릇을 좁힌다
  const injuryRatio = Math.min(1, p.injury / b.injuryMax);
  return Math.max(1, Math.round(full * (1 - injuryRatio * b.injuryInternalPenalty)));
}

/** 신법 성취에 따른 회피 보정 */
export function evasion(p: Player, c: Content): number {
  return (
    styleScore(p, c, '신법') * c.balance.evasionPerAgilityArtStage + gearSum(p, c, (g) => g.evasion)
  );
}

/** 전투에서 쓸 수 있는 초식 목록 (보조 계열 제외, 맨손은 항상 마지막) */
export function attackArts(p: Player, c: Content): { art: MartialArt; stage: number }[] {
  const list = p.arts
    .map((a) => ({ art: getArt(c, a.id), stage: a.stage }))
    .filter(({ art }) => !PASSIVE_STYLES.includes(art.style) && art.id !== 'bare_hand');
  list.push({ art: getArt(c, 'bare_hand'), stage: 1 });
  return list;
}

/** hp/내력을 최대치 범위로 보정 */
export function clampVitals(p: Player, c: Content): void {
  p.hp = Math.max(0, Math.min(maxHp(p, c), p.hp));
  p.internalEnergy = Math.max(0, Math.min(maxInternal(p, c), p.internalEnergy));
}

/* ── 전투 상대(Foe)의 장비 (M10: 이름난 인물은 실제 장비를 들고 싸운다) ── */

const foeGear = (ids: readonly string[], c: Content): Gear[] =>
  ids.flatMap((id) => {
    const g = getItem(c, id).gear;
    return g ? [g] : [];
  });

/** 상대 무기 보정: 플레이어와 같은 규칙 (같은 계열 초식, 계열 없는 무기는 모든 초식) */
export function foeWeaponBonus(gear: readonly string[], c: Content, art: MartialArt): number {
  const id = gear.find((x) => getItem(c, x).kind === 'weapon');
  const g = id ? getItem(c, id).gear : undefined;
  if (!g?.damage || art.id === 'bare_hand') return 0;
  return !g.style || g.style === art.style ? g.damage : 0;
}

export const foeArmor = (gear: readonly string[], c: Content): number =>
  foeGear(gear, c).reduce((sum, g) => sum + (g.armor ?? 0), 0);

export const foeEvasion = (gear: readonly string[], c: Content): number =>
  foeGear(gear, c).reduce((sum, g) => sum + (g.evasion ?? 0), 0);

/** 장비가 보태는 자질 (상대 스냅샷을 만들 때 더한다) */
export function gearStats(gear: readonly string[], c: Content): Stats {
  const out: Stats = { str: 0, agi: 0, con: 0, wis: 0 };
  for (const g of foeGear(gear, c))
    for (const k of Object.keys(out) as (keyof Stats)[]) out[k] += g.stats?.[k] ?? 0;
  return out;
}
