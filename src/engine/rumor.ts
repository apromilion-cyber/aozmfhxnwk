import type { Ctx } from './context.js';

/** 소문을 기록한다. 오래된 소문은 버린다. */
export function addRumor(ctx: Ctx, text: string): void {
  const s = ctx.s;
  s.rumorSeq += 1;
  s.rumors.push({ id: s.rumorSeq, day: s.day, text });
  const max = ctx.c.balance.maxRumors;
  if (s.rumors.length > max) s.rumors.splice(0, s.rumors.length - max);
}
