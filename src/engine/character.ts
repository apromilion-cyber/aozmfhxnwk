import type { Content, MartialArt, Stats } from '../content/schema.js';
import { PASSIVE_STYLES } from '../content/schema.js';
import { getArt, realmFor } from '../content/lookup.js';
import type { Player } from './state.js';

/** 경지 보너스가 반영된 실효 능력치 */
export function effectiveStats(p: Player, c: Content): Stats {
  const bonus = realmFor(c, p.exp).statBonus;
  const s = p.baseStats;
  return { str: s.str + bonus, agi: s.agi + bonus, con: s.con + bonus, wis: s.wis + bonus };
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

export function maxHp(p: Player, c: Content): number {
  const b = c.balance;
  return Math.round(b.baseHp + effectiveStats(p, c).con * b.hpPerCon);
}

export function maxInternal(p: Player, c: Content): number {
  const b = c.balance;
  const full =
    b.baseInternal +
    effectiveStats(p, c).wis * b.internalPerWis +
    styleScore(p, c, '내공') * b.internalPerArtStage;
  // 내상은 내력의 그릇을 좁힌다
  const injuryRatio = Math.min(1, p.injury / b.injuryMax);
  return Math.max(1, Math.round(full * (1 - injuryRatio * b.injuryInternalPenalty)));
}

/** 신법 성취에 따른 회피 보정 */
export function evasion(p: Player, c: Content): number {
  return styleScore(p, c, '신법') * c.balance.evasionPerAgilityArtStage;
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
