import type { Content, MartialArt } from '../content/schema.js';
import { clampVitals } from './character.js';
import type { Ctx } from './context.js';
import type { Player } from './state.js';

/** 내상 정도를 말로 */
export function injuryLabel(injury: number, c: Content): string {
  const r = injury / c.balance.injuryMax;
  if (injury <= 0) return '없음';
  if (r < 0.25) return '경미';
  if (r < 0.5) return '중함';
  if (r < 0.75) return '위중';
  return '빈사';
}

function die(ctx: Ctx, cause: string): void {
  ctx.say('경맥이 끊어지는 소리가 들린다. 눈앞이 캄캄해진다...');
  ctx.s.status = 'dead';
  ctx.s.combat = null;
  ctx.s.event = null;
  ctx.s.player.hp = 0;
  ctx.s.record.causeOfDeath = cause;
}

/**
 * 내상을 입힌다. 최대치에 이르면 죽는다. 죽으면 true.
 * 공정한 죽음(RULES 5.3): 경고선을 넘으면 매번 위험을 알린다.
 */
export function addInjury(ctx: Ctx, amount: number, cause: string): boolean {
  if (amount <= 0) return false;
  const p = ctx.s.player;
  const b = ctx.c.balance;
  p.injury = Math.min(b.injuryMax, p.injury + amount);
  clampVitals(p, ctx.c);
  if (p.injury >= b.injuryMax) {
    die(ctx, cause);
    return true;
  }
  if (p.injury >= b.injuryWarn) {
    ctx.say(
      `⚠ 내상이 ${injuryLabel(p.injury, ctx.c)}하다 (${p.injury}/${b.injuryMax}). 더 악화되면 목숨이 위태롭다. 운기조식·객잔·청심환으로 다스려라.`,
    );
  }
  return false;
}

export function healInjury(ctx: Ctx, amount: number): number {
  const p = ctx.s.player;
  const healed = Math.min(p.injury, Math.max(0, amount));
  p.injury -= healed;
  return healed;
}

/** 내공 수련 중 주화입마 확률. 내상이 깊을수록, 깨달음을 무리하게 쓸수록, 마공일수록 높다. */
export function deviationChance(
  p: Player,
  art: MartialArt,
  insightUsed: number,
  c: Content,
): number {
  if (art.style !== '내공') return 0;
  const b = c.balance;
  return Math.min(
    0.9,
    b.deviationBaseChance +
      p.injury * b.deviationPerInjury +
      insightUsed * b.deviationPerInsight +
      (art.deviationRisk ?? 0),
  );
}

/** 주화입마: 큰 내상을 입는다. 죽으면 true. */
export function qiDeviation(ctx: Ctx): boolean {
  const [lo, hi] = ctx.c.balance.deviationInjury;
  ctx.narrate('qiDeviation');
  const amount = ctx.rng('growth').int(lo, hi);
  ctx.say(`(내상 +${amount})`);
  return addInjury(ctx, amount, '주화입마');
}
