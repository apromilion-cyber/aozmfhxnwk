import type { Effects } from '../content/schema.js';
import { clampVitals } from './character.js';
import type { Ctx } from './context.js';
import { gainExp, gainInsight, type InsightSource } from './growth.js';
import { addInjury, healInjury } from './injury.js';
import { changeVirtue } from './reputation.js';

const STAT_NAME = { str: '근력', agi: '민첩', con: '체질', wis: '오성' } as const;

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** 효과 적용. 은자가 모자라면 적용하지 않고 false. source: 깨달음이 어디서 왔는지 (M15.4) */
export function applyEffects(ctx: Ctx, fx: Effects, source: InsightSource): boolean {
  const p = ctx.s.player;
  if (fx.silver !== undefined && fx.silver < 0 && p.silver < -fx.silver) {
    ctx.say('...하지만 가진 은자가 모자라 그냥 지나쳤다.');
    return false;
  }
  const parts: string[] = [];
  if (fx.hp) {
    // 사건으로 입는 피해는 쓰러뜨릴 뿐 죽이지는 않는다 (예고 없는 즉사 금지, RULES 5.3)
    p.hp = Math.max(1, p.hp + fx.hp);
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
  if (fx.insight && fx.insight > 0) {
    gainInsight(ctx, fx.insight, source);
    parts.push(`깨달음 ${signed(fx.insight)}`);
  } else if (fx.insight) {
    p.insight = Math.max(0, p.insight + fx.insight);
    parts.push(`깨달음 ${signed(fx.insight)}`);
  }
  if (fx.fame) {
    p.fame = Math.max(0, p.fame + fx.fame);
    parts.push(`명성 ${signed(fx.fame)}`);
  }
  if (fx.virtue) {
    changeVirtue(p, fx.virtue);
    parts.push(`성향 ${signed(fx.virtue)}`);
  }
  if (fx.stats) {
    for (const key of ['str', 'agi', 'con', 'wis'] as const) {
      const d = fx.stats[key];
      if (!d) continue;
      p.baseStats[key] += d;
      parts.push(`${STAT_NAME[key]} ${signed(d)}`);
    }
  }
  if (fx.injury && fx.injury < 0) {
    const healed = healInjury(ctx, -fx.injury);
    if (healed > 0) parts.push(`내상 -${healed}`);
  }
  if (fx.injury && fx.injury > 0) parts.push(`내상 +${fx.injury}`);
  clampVitals(p, ctx.c);
  if (parts.length) ctx.say(`(${parts.join(', ')})`);
  if (fx.exp) gainExp(ctx, fx.exp);
  if (fx.injury && fx.injury > 0) addInjury(ctx, fx.injury, '내상');
  return true;
}
