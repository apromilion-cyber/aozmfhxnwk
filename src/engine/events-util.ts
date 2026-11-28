/** 강호의 사건(M9)이 함께 쓰는 도구: 관계 읽고 쓰기, 사건 기록, 알림. */
import { getFaction } from '../content/lookup.js';
import type { Ctx } from './context.js';
import { addRumor } from './rumor.js';
import type { FactionState, WorldEvent } from './state.js';

export const clampRel = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/** 두 세력의 관계 (어느 한쪽에만 적혀 있어도 읽는다. 둘 다 있으면 더 나쁜 쪽) */
export function relation(a: FactionState, b: FactionState): number {
  const x = a.relations[b.id];
  const y = b.relations[a.id];
  if (x === undefined) return y ?? 0;
  if (y === undefined) return x;
  return Math.min(x, y);
}

export function setRelation(a: FactionState, b: FactionState, v: number): void {
  a.relations[b.id] = clampRel(v);
  b.relations[a.id] = clampRel(v);
}

export const fname = (ctx: Ctx, id: string) => getFaction(ctx.c, id).name;
export const today = (ctx: Ctx) => Math.floor(ctx.s.tick / ctx.c.balance.ticksPerDay);

/** 큰 사건을 소문(중요도 3)으로 남기고 플레이어에게도 바로 알린다 */
export function announce(ctx: Ctx, text: string): void {
  addRumor(ctx, text, 3);
  ctx.say(`⚑ 강호 소식 — ${text}`);
}

export function newEvent(ctx: Ctx, e: Omit<WorldEvent, 'id'>): WorldEvent {
  ctx.s.eventSeq += 1;
  const ev = { ...e, id: ctx.s.eventSeq };
  ctx.s.events.push(ev);
  return ev;
}

export const blank = (ctx: Ctx) => ({
  siteId: null,
  startDay: ctx.s.day,
  endDay: ctx.s.day,
  done: true,
  score: 0,
  winner: null,
  field: [],
  playerRound: 0,
});

/** 하루치 사건 진행. worldsim 의 dailyTick 에서 부른다. */
export const siteName = (ctx: Ctx, id: string | null) =>
  ctx.s.world.sites.find((x) => x.id === id)?.name ?? '어딘가';
