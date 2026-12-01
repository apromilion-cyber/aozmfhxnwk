/** 공격 판정·상성·적 스냅샷: 상태와 무관한 전투 계산 (순수 함수). */
import type {
  Balance,
  Content,
  Enemy,
  MartialArt,
  MartialStyle,
  Stats,
} from '../content/schema.js';
import type { Rng } from '../core/rng.js';
import { getArt } from '../content/lookup.js';
import { type Foe } from './state.js';

export interface AttackInput {
  attacker: Stats;
  defender: Stats;
  defenderEvasion: number;
  art: MartialArt;
  stage: number;
  defending: boolean;
  /** 상성·연계 배율 (기본 1) */
  multiplier?: number;
  /** 무기 고정 피해 (배율 전에 더한다) */
  bonus?: number;
  /** 방어구 고정 감쇄 */
  armor?: number;
}

export interface AttackOutcome {
  hit: boolean;
  crit: boolean;
  damage: number;
}

export interface AttackMove {
  art: MartialArt;
  powerMultiplier: number;
}

export function hitChance(
  b: Balance,
  attacker: Stats,
  defender: Stats,
  defEvasion: number,
): number {
  const p = b.baseHitChance + (attacker.agi - defender.agi) * b.hitPerAgiDiff - defEvasion;
  return Math.max(b.minHitChance, Math.min(b.maxHitChance, p));
}

/** 공격 1회 판정. 순수 함수 (난수는 인자로 받은 rng 에서만). */
export function resolveAttack(b: Balance, rng: Rng, input: AttackInput): AttackOutcome {
  const { attacker, defender } = input;
  if (!rng.chance(hitChance(b, attacker, defender, input.defenderEvasion))) {
    return { hit: false, crit: false, damage: 0 };
  }
  const crit = rng.chance(b.critChance);
  const variance = 1 + (rng.next() * 2 - 1) * b.damageVariance;
  return { hit: true, crit, damage: attackDamage(b, input, crit, variance) };
}

export function maxAttackDamage(b: Balance, input: AttackInput): number {
  return attackDamage(b, input, b.critChance > 0, 1 + b.damageVariance);
}

function attackDamage(b: Balance, input: AttackInput, crit: boolean, variance: number): number {
  const { attacker, defender, art, stage } = input;
  let dmg =
    (art.power * (1 + stage * b.artStageDamageBonus) + attacker.str + (input.bonus ?? 0)) *
    variance;
  dmg *= input.multiplier ?? 1;
  dmg -= defender.con * b.defenseReductionPerCon + (input.armor ?? 0);
  if (crit) dmg *= b.critMultiplier;
  if (input.defending) dmg *= b.defendDamageMultiplier;
  return Math.max(1, Math.round(dmg));
}

/**
 * 계열 상성 배율. 상대의 현재 자세(마지막으로 펼친 계열)를 깨뜨리면 강해지고,
 * 상대 자세가 내 계열을 깨뜨리는 상극이면 약해진다.
 */
export function matchup(c: Content, attack: MartialStyle, stance: MartialStyle | null): number {
  if (!stance) return 1;
  if (c.styleMatchups[attack]?.includes(stance)) return c.balance.counterMultiplier;
  if (c.styleMatchups[stance]?.includes(attack)) return c.balance.counteredMultiplier;
  return 1;
}

/** 데이터 정의 적을 전투 상대 스냅샷으로 */
export function enemyFoe(enemy: Enemy): Foe {
  return {
    name: enemy.name,
    description: enemy.description,
    stats: enemy.stats,
    maxHp: enemy.hp,
    internalEnergy: enemy.internalEnergy,
    arts: enemy.arts,
    ...(enemy.phases ? { phases: structuredClone(enemy.phases) } : {}),
    artStage: enemy.artStage,
    exp: enemy.exp,
    silver: enemy.silver,
    factionId: enemy.factionId ?? null,
    npcId: null,
    gear: [...enemy.gear],
  };
}

/** 적의 초식 선택: 쓸 수 있는 것 중 (위력 × 상성)이 가장 큰 것. 동점이면 id 순. */
export function foeChooseArt(
  arts: readonly string[],
  internal: number,
  playerStance: MartialStyle | null,
  c: Content,
): MartialArt {
  const scored = arts
    .map((id) => getArt(c, id))
    .filter((a) => a.internalCost <= internal && a.power > 0)
    .map((a) => ({ a, score: a.power * matchup(c, a.style, playerStance) }))
    .sort((x, y) => y.score - x.score || x.a.id.localeCompare(y.a.id));
  return scored[0]?.a ?? getArt(c, 'bare_hand');
}
