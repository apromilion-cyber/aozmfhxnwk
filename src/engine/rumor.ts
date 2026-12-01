import type { Ctx } from './context.js';

/** 소문 중요도: 1 잡담(비무·사사로운 죽음) · 2 세력 다툼·이름난 일 · 3 강호의 큰 사건 */
export type RumorWeight = 1 | 2 | 3;

/**
 * 소문을 기록한다. 하루에 남는 소문은 `balance.rumorDailyCap` 건까지이며,
 * 넘치면 그날 소문 중 가장 가벼운 것을 더 무거운 새 소문이 밀어낸다 (같거나 가벼우면 버린다).
 * 오래된 소문은 `maxRumors` 를 넘으면 버린다.
 */
export function addRumor(ctx: Ctx, text: string, weight: RumorWeight = 1): boolean {
  const s = ctx.s;
  const today = s.rumors.filter((r) => r.day === s.day);
  if (today.length >= ctx.c.balance.rumorDailyCap) {
    const lightest = [...today].sort((a, b) => a.weight - b.weight || a.id - b.id)[0];
    if (!lightest || lightest.weight >= weight) return false;
    s.rumors = s.rumors.filter((r) => r !== lightest);
  }
  s.rumorSeq += 1;
  s.rumors.push({ id: s.rumorSeq, day: s.day, text, weight });
  const max = ctx.c.balance.maxRumors;
  if (s.rumors.length > max) s.rumors.splice(0, s.rumors.length - max);
  return true;
}

/** 아직 듣지 못한 소문 중 중요한 것부터 n 건 (같은 중요도면 최근 것), 날짜 순으로 */
export function freshRumors(ctx: Ctx, n: number) {
  return ctx.s.rumors
    .filter((r) => r.id > ctx.s.player.rumorCursor)
    .sort((a, b) => b.weight - a.weight || b.id - a.id)
    .slice(0, n)
    .sort((a, b) => a.id - b.id);
}
