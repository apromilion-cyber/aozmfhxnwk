import type { Effects } from '../content/schema.js';
import { getRegion } from '../content/lookup.js';
import { tileAt } from '../world/generate.js';
import { clampVitals } from './character.js';
import { startCombat } from './combat.js';
import type { Ctx } from './context.js';

export function currentDanger(ctx: Ctx): number {
  const tile = tileAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  return tile ? getRegion(ctx.c, tile.regionId).danger : 0;
}

/**
 * 확률 chance 로 현재 지역 위험도에 맞는 인카운터를 발생시킨다.
 * @param combatOnly 휴식·수련 중 기습처럼 전투만 허용할 때
 * @returns 인카운터 발생 여부
 */
export function rollEncounter(ctx: Ctx, chance: number, combatOnly = false): boolean {
  const rng = ctx.rng('encounter');
  if (!rng.chance(chance)) return false;
  const danger = currentDanger(ctx);
  const candidates = ctx.c.encounters.filter(
    (e) => danger >= e.minDanger && danger <= e.maxDanger && (!combatOnly || e.kind === 'combat'),
  );
  if (candidates.length === 0) return false;
  const enc = rng.weighted(candidates.map((e) => ({ item: e, weight: e.weight })));
  ctx.s.record.encounters += 1;
  ctx.say('', ctx.pickText(enc.text));
  if (enc.kind === 'combat') startCombat(ctx, enc.enemyId);
  else applyEffects(ctx, enc.effects);
  return true;
}

export function applyEffects(ctx: Ctx, fx: Effects): void {
  const p = ctx.s.player;
  if (fx.silver !== undefined && fx.silver < 0 && p.silver < -fx.silver) {
    ctx.say('...하지만 가진 은자가 모자라 그냥 지나쳤다.');
    return;
  }
  const parts: string[] = [];
  if (fx.hp) {
    p.hp += fx.hp;
    parts.push(`기혈 ${signed(fx.hp)}`);
  }
  if (fx.internalEnergy) {
    p.internalEnergy += fx.internalEnergy;
    parts.push(`내력 ${signed(fx.internalEnergy)}`);
  }
  if (fx.silver) {
    p.silver += fx.silver;
    parts.push(`은자 ${signed(fx.silver)}`);
  }
  if (fx.insight) {
    p.insight += fx.insight;
    parts.push(`깨달음 ${signed(fx.insight)}`);
  }
  clampVitals(p, ctx.c);
  if (parts.length) ctx.say(`(${parts.join(', ')})`);
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
