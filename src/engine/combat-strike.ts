/** 타격의 부가 효과와 NPC끼리의 공방. 전투 참가자 자신의 상태만 갱신한다. */
import type { MartialArt, MartialStyle } from '../content/schema.js';
import { foeArmor, foeEvasion, foeWeaponBonus } from './character.js';
import {
  foeChooseArt,
  matchup,
  resolveAttack,
  type AttackMove,
  type AttackOutcome,
} from './combat-math.js';
import { fighterLabel } from './combat-participants.js';
import type { Ctx } from './context.js';
import { checkFormation, formationMultiplier } from './formation.js';
import { addInjury } from './injury.js';
import type { CombatState, CombatStatus, FighterState } from './state.js';

export function narrateMatchup(
  ctx: Ctx,
  m: number,
  vars: { art: string; target: string; stance: MartialStyle | null },
): void {
  if (!vars.stance || m === 1) return;
  ctx.narrate(m > 1 ? 'counter' : 'countered', { ...vars, stance: vars.stance });
}

export function narrateGroupStrike(
  ctx: Ctx,
  outcome: AttackOutcome,
  attacker: string,
  target: string,
  art: string,
): void {
  ctx.narrate(outcome.hit ? 'groupHit' : 'groupMiss', {
    attacker,
    target,
    art,
    dmg: outcome.damage,
    critical: outcome.crit,
  });
}

/** 주인공만 영구 내상을 받는다. 다른 참가자의 내상 효과는 해당 전투의 내력을 깎는다. */
export function applyOnHit(
  ctx: Ctx,
  art: MartialArt,
  target: { name: string; status: CombatStatus; fighter?: FighterState },
  attacker?: FighterState,
): boolean {
  const fx = art.onHit;
  if (!fx || !ctx.rng('combat').chance(fx.chance)) return false;
  switch (fx.status) {
    case 'bleed': {
      const combat = ctx.s.combat;
      if (
        !target.fighter &&
        attacker &&
        combat &&
        combat.enemies.length > 1 &&
        fx.power >= target.status.bleedDmg
      )
        combat.playerBleedFrom = combat.enemies.indexOf(attacker);
      target.status.bleed = ctx.c.balance.bleedRounds;
      target.status.bleedDmg = Math.max(target.status.bleedDmg, fx.power);
      return false;
    }
    case 'stun': {
      target.status.stunned = true;
      ctx.narrate('stun', { target: target.name });
      if (target.fighter && ctx.s.combat) checkFormation(ctx, ctx.s.combat);
      return false;
    }
    case 'injury':
      if (target.fighter) {
        const fighter = target.fighter;
        fighter.internalEnergy = Math.max(0, fighter.internalEnergy - fx.power * 2);
        ctx.say(`${target.name}의 내력이 흐트러진다.`);
        return false;
      }
      ctx.narrate('injuryInflicted', { dmg: fx.power });
      return addInjury(ctx, fx.power, attacker?.snapshot.name ?? '내상');
  }
}

export function consumeStun(ctx: Ctx, status: CombatStatus, name: string): boolean {
  if (!status.stunned) return false;
  status.stunned = false;
  ctx.narrate('stunned', { target: name });
  return true;
}

export function npcStrike(
  ctx: Ctx,
  combat: CombatState,
  attacker: FighterState,
  target: FighterState,
  attack?: AttackMove & { followUp?: true },
): void {
  const name = fighterLabel(combat, attacker);
  if (consumeStun(ctx, attacker.status, name)) return;
  const art =
    attack?.art ??
    foeChooseArt(attacker.snapshot.arts, attacker.internalEnergy, target.stance, ctx.c);
  const multiplier = matchup(ctx.c, art.style, target.stance);
  const side = combat.enemies.includes(attacker) ? 'enemy' : 'ally';
  const formationPower = formationMultiplier(combat.formation, side);
  attacker.stance = art.style;
  attacker.internalEnergy -= art.internalCost;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: attacker.snapshot.stats,
    defender: target.snapshot.stats,
    defenderEvasion: foeEvasion(target.snapshot.gear, ctx.c),
    art,
    stage: attacker.snapshot.artStage,
    defending: false,
    multiplier: multiplier * formationPower * (attack?.powerMultiplier ?? 1),
    bonus: foeWeaponBonus(attacker.snapshot.gear, ctx.c, art),
    armor: foeArmor(target.snapshot.gear, ctx.c),
  });
  const targetName = fighterLabel(combat, target);
  if (out.hit)
    narrateMatchup(ctx, multiplier, { art: art.name, target: targetName, stance: target.stance });
  if (out.hit && attack?.followUp)
    ctx.narrate('companionFollowUp', { attacker: name, target: targetName, art: art.name });
  narrateGroupStrike(ctx, out, name, targetName, art.name);
  if (!out.hit) return;
  target.hp = Math.max(0, target.hp - out.damage);
  if (target.hp > 0)
    applyOnHit(ctx, art, { name: targetName, status: target.status, fighter: target });
}
