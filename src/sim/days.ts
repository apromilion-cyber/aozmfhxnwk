/** 시뮬 리포트가 재는 날들 */

/** 성장 곡선을 재는 날 */
export const CHECKPOINT_DAYS = [1, 3, 5, 10, 15, 20, 30, 40, 50] as const;
/** 후반 곡선을 재는 날 (M13.5) */
export const LATE_DAYS = [30, 60, 100] as const;
/** 오래 버티는 봇이 멈추는 날 (그날까지 살아남으면 "완주") */
export const LONG_RUN_DAYS = 100;
