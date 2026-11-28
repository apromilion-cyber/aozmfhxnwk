import type { Content } from '../content/schema.js';

/** 게임 내 시각. 1 tick = 1 시진, 하루 = ticksPerDay 시진. */
export const dayOf = (tick: number, c: Content) => Math.floor(tick / c.balance.ticksPerDay) + 1;

export const hourName = (tick: number, c: Content) =>
  c.worldText.hours[tick % c.balance.ticksPerDay] ?? '';

/** "3일째 묘시" */
export const clockText = (tick: number, c: Content) => `${dayOf(tick, c)}일째 ${hourName(tick, c)}`;
