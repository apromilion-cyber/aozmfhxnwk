import type { Content } from '../content/schema.js';

/** 게임 내 시각. 1 tick = 1 시진, 하루 = ticksPerDay 시진. */
export const dayOf = (tick: number, c: Content) => Math.floor(tick / c.balance.ticksPerDay) + 1;

export const hourName = (tick: number, c: Content) =>
  c.worldText.hours[tick % c.balance.ticksPerDay] ?? '';

/** "3일째 묘시" */
export const clockText = (tick: number, c: Content) => `${dayOf(tick, c)}일째 ${hourName(tick, c)}`;

const SEASONS = ['봄', '여름', '가을', '겨울'] as const;

/** 계절: 출도한 날부터 `balance.seasonDays` 일마다 바뀐다 (봄부터) */
export const seasonName = (tick: number, c: Content): string =>
  SEASONS[Math.floor(tick / c.balance.ticksPerDay / c.balance.seasonDays) % SEASONS.length] ?? '봄';
