/**
 * 고수 패턴 (M16.5). 정의는 `data/patterns.json`, 진행 상태는 적 참가자의 `pattern`.
 * 기혈이 단계 문턱 아래로 내려가면 쓰는 초식과 위력이 바뀐다. 큰 초식은 한 차례 기를 모아
 * 예고(`charging`)한 뒤에만 펼친다: `takeBig`은 모으지 않은 적에게 부르면 예외를 던진다.
 */
import { getArt } from '../content/lookup.js';
import type { Content, MartialArt, Pattern } from '../content/schema.js';
import { armorValue, attackArts, effectiveStats, evasion, foeWeaponBonus } from './character.js';
import { matchup, maxAttackDamage } from './combat-math.js';
import { fighterLabel } from './combat-participants.js';
import type { Ctx } from './context.js';
import { formationPower } from './formation.js';
import type { CombatState, FighterState, Foe, Player } from './state.js';

export const TELEGRAPH_MARK = '‼ ';
export const RELEASE_MARK = '⚡ ';
const PHASE_MARK = '▶ ';
const GUIDE = '  · 대비: 방어하면 피해가 줄고, 기절시키면 초식이 끊긴다.';
const LETHAL = '  · 막지 않으면 목숨이 위태롭다.';

export function patternOf(c: Content, enemy: FighterState): Pattern | null {
  const id = enemy.snapshot.pattern;
  return id && enemy.pattern ? (c.patterns.find((p) => p.id === id) ?? null) : null;
}

const phaseDef = (c: Content, enemy: FighterState) => {
  const phase = enemy.pattern?.phase ?? 0;
  return phase > 0 ? patternOf(c, enemy)?.phases[phase - 1] : undefined;
};

/** 기혈 비율이 문턱 아래면 더 깊은 단계로 (되돌아가지 않는다) */
export function updatePhase(ctx: Ctx, combat: CombatState, enemy: FighterState): void {
  const def = patternOf(ctx.c, enemy);
  const state = enemy.pattern;
  if (!def || !state) return;
  const ratio = enemy.hp / enemy.snapshot.maxHp;
  const deepest = def.phases.reduce((n, ph, i) => (ratio <= ph.below ? i + 1 : n), 0);
  if (deepest <= state.phase) return;
  state.phase = deepest;
  const enter = def.phases[deepest - 1]!.enter;
  const name = fighterLabel(combat, enemy);
  ctx.say(PHASE_MARK + ctx.pickText(enter, { name }, `p.${def.id}.enter`));
}

/** 단계가 허락한 초식만 남긴 스냅샷 (초식 선택용) */
export function phaseFoe(c: Content, enemy: FighterState): Foe {
  const arts = phaseDef(c, enemy)?.arts;
  return arts ? { ...enemy.snapshot, arts } : enemy.snapshot;
}

export const phasePower = (c: Content, enemy: FighterState): number =>
  phaseDef(c, enemy)?.power ?? 1;

/**
 * 패턴 있는 적의 차례 시작. 모으던 중이면 'release', 지금 모으기 시작하면 'charge'(이번 차례는
 * 공격하지 않는다), 그 밖에는 'normal'.
 */
export function patternTurn(
  ctx: Ctx,
  combat: CombatState,
  enemy: FighterState,
): 'charge' | 'release' | 'normal' {
  const def = patternOf(ctx.c, enemy);
  const state = enemy.pattern;
  if (!def || !state) return 'normal';
  if (state.charging) return 'release';
  const art = getArt(ctx.c, def.big.art);
  const ready =
    state.cooldown === 0 &&
    state.phase >= def.big.minPhase &&
    enemy.internalEnergy >= art.internalCost;
  if (!ready) {
    state.cooldown = Math.max(0, state.cooldown - 1);
    return 'normal';
  }
  state.charging = true;
  const name = fighterLabel(combat, enemy);
  ctx.say(
    TELEGRAPH_MARK + ctx.pickText(def.big.telegraph, { name, art: art.name }, `p.${def.id}.tel`),
    GUIDE,
  );
  // 예고 라운드 끝과 펼침 라운드 끝, 출혈이 두 번 든다
  if (bigIsLethal(ctx.s.player, ctx.c, combat, enemy, 2)) ctx.say(LETHAL);
  return 'charge';
}

/**
 * 큰 초식이 주인공에게 줄 수 있는 최대 피해. 펼치기 전에 주인공이 자세를 바꿀 수 있으므로
 * 지금 자세와 쓸 수 있는 초식의 계열 중 가장 불리한 상성으로 잰다.
 */
export function bigStrikeDamage(
  p: Player,
  c: Content,
  combat: CombatState,
  enemy: FighterState,
  defending = false,
): number {
  const def = patternOf(c, enemy);
  if (!def) return 0;
  const art = getArt(c, def.big.art);
  const stances = [combat.allies[0].stance, ...attackArts(p, c).map((a) => a.art.style)];
  const worst = Math.max(1, ...stances.map((stance) => matchup(c, art.style, stance)));
  return maxAttackDamage(c.balance, {
    attacker: enemy.snapshot.stats,
    defender: effectiveStats(p, c),
    defenderEvasion: evasion(p, c),
    art,
    stage: enemy.snapshot.artStage,
    defending,
    multiplier: worst * formationPower(c, combat) * phasePower(c, enemy) * def.big.power,
    armor: armorValue(p, c),
    bonus: foeWeaponBonus(enemy.snapshot.gear, c, art),
  });
}

/**
 * 펼치면(펼치기 전에 남은 출혈 `ticks`번까지 더해) 주인공이 쓰러질 수 있는가.
 * shortcut: 예고 뒤 다른 적의 타격은 세지 않는다, 무리 전투 경고를 늘릴 때 라운드 끝에 다시 잰다.
 */
export const bigIsLethal = (
  p: Player,
  c: Content,
  combat: CombatState,
  enemy: FighterState,
  ticks = 1,
) => {
  const bleed = combat.allies[0].status;
  return (
    bigStrikeDamage(p, c, combat, enemy) + Math.min(bleed.bleed, ticks) * bleed.bleedDmg >= p.hp
  );
};

/** 큰 초식을 모으는 중인 살아 있는 적 */
export const chargingEnemies = (combat: CombatState): FighterState[] =>
  combat.enemies.filter((e) => e.hp > 0 && e.pattern?.charging);

/** 모은 기를 터뜨린다: 펼칠 초식과 배율. 모으지 않은 적이면 예외 (예고 없는 큰 초식 금지). */
export function takeBig(
  ctx: Ctx,
  combat: CombatState,
  enemy: FighterState,
): { art: MartialArt; power: number } {
  const def = patternOf(ctx.c, enemy);
  const state = enemy.pattern;
  if (!def || !state?.charging) throw new Error('예고 없이 큰 초식을 펼칠 수 없다');
  state.charging = false;
  state.cooldown = def.big.cooldown;
  const art = getArt(ctx.c, def.big.art);
  const vars = { name: fighterLabel(combat, enemy), art: art.name, target: ctx.s.player.name };
  ctx.say(RELEASE_MARK + ctx.pickText(def.big.release, vars, `p.${def.id}.rel`));
  return { art, power: def.big.power };
}

/** 기절로 차례를 잃은 적은 모으던 기세를 잃는다 */
export function breakCharge(ctx: Ctx, combat: CombatState, enemy: FighterState): void {
  if (!enemy.pattern?.charging || !enemy.status.stunned) return;
  enemy.pattern.charging = false;
  ctx.narrate('chargeBroken', { target: fighterLabel(combat, enemy) });
}
