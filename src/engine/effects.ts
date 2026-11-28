import type { Effects } from '../content/schema.js';
import { clampVitals } from './character.js';
import type { Ctx } from './context.js';

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** 효과 적용. 은자가 모자라면 적용하지 않고 false. */
export function applyEffects(ctx: Ctx, fx: Effects): boolean {
  const p = ctx.s.player;
  if (fx.silver !== undefined && fx.silver < 0 && p.silver < -fx.silver) {
    ctx.say('...하지만 가진 은자가 모자라 그냥 지나쳤다.');
    return false;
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
  return true;
}
