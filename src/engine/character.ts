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

function stageSum(p: Player, c: Content, style: MartialArt['style']): number {
  return p.arts.filter((a) => getArt(c, a.id).style === style).reduce((sum, a) => sum + a.stage, 0);
}

export function maxHp(p: Player, c: Content): number {
  const b = c.balance;
  return Math.round(b.baseHp + effectiveStats(p, c).con * b.hpPerCon);
}

export function maxInternal(p: Player, c: Content): number {
  const b = c.balance;
  return Math.round(
    b.baseInternal +
      effectiveStats(p, c).wis * b.internalPerWis +
      stageSum(p, c, '내공') * b.internalPerArtStage,
  );
}

/** 신법 성취에 따른 회피 보정 */
export function evasion(p: Player, c: Content): number {
  return stageSum(p, c, '신법') * c.balance.evasionPerAgilityArtStage;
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
