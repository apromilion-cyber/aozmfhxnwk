import { z } from 'zod';

const TesterSchema = z.strictObject({
  id: z.string().trim().min(1),
  report: z.string().trim().min(1).optional(),
  priorLives: z.number().int().nonnegative().default(0),
  understanding: z.number().int().min(1).max(5).nullable().default(null),
  repetition: z.enum(['never', 'sometimes', 'often']).nullable().default(null),
  screenReader: z.boolean().nullable().default(null),
  finishedWithReader: z.boolean().nullable().default(null),
});

export const BetaReviewSchema = z.strictObject({
  gameVersion: z.string().trim().min(1),
  testers: z
    .array(TesterSchema)
    .refine((testers) => new Set(testers.map((t) => t.id)).size === testers.length, {
      message: '참가자 ID는 한 번만 쓸 수 있습니다.',
    }),
  unreproducibleCrashes: z.number().int().nonnegative().nullable().default(null),
  saveDamage: z.number().int().nonnegative().nullable().default(null),
});
export type BetaReview = z.infer<typeof BetaReviewSchema>;

const MIN_UNDERSTANDING = 3.5;
const MAX_OFTEN_REPEATED = 0.3;
const MIN_READER_TESTERS = 2;
const result = (pass: boolean | null) => (pass === null ? '확인 대기' : pass ? '통과' : '미달');

/** 설문은 실제 응답을 기준으로 집계한다. 화면낭독기 기준에는 모든 해당 참가자가 들어간다. */
export function formatBetaReview(review: BetaReview): string[] {
  const { testers, unreproducibleCrashes, saveDamage } = review;
  const ratings = testers.flatMap((t) => (t.understanding === null ? [] : [t.understanding]));
  const repeats = testers.flatMap((t) => (t.repetition === null ? [] : [t.repetition]));
  const often = repeats.filter((entry) => entry === 'often').length;
  const average = ratings.length ? ratings.reduce((sum, n) => sum + n, 0) / ratings.length : null;
  const oftenRate = repeats.length ? often / repeats.length : null;
  const readers = testers.filter((t) => t.screenReader === true);
  const completed = readers.filter((t) => t.finishedWithReader === true).length;
  const readerFailed = readers.some((t) => t.finishedWithReader === false);
  const readerPassed =
    readers.length >= MIN_READER_TESTERS &&
    completed === readers.length &&
    testers.every((t) => t.screenReader !== null);

  const understanding = average === null ? '응답 없음' : `${average.toFixed(2)}/5`;
  const repetition = oftenRate === null ? '응답 없음' : `${(oftenRate * 100).toFixed(1)}%`;
  const understandingStatus = result(average === null ? null : average >= MIN_UNDERSTANDING);
  const repetitionStatus = result(oftenRate === null ? null : oftenRate < MAX_OFTEN_REPEATED);
  const readerStatus = result(readerFailed ? false : readerPassed ? true : null);
  const issueCount = (n: number | null) =>
    n === null ? result(null) : `${n}건 · ${result(n === 0)}`;
  return [
    `베타 검토 ${review.gameVersion} · 참가자 ${testers.length}명`,
    `재현 불가 크래시: ${issueCount(unreproducibleCrashes)}`,
    `알려진 세이브 손상: ${issueCount(saveDamage)}`,
    `첫 판 이해도: ${understanding} (${ratings.length}/${testers.length}명 응답) · ${understandingStatus}`,
    `반복감 ‘자주’: ${repetition} (${often}/${repeats.length}명 응답) · ${repetitionStatus}`,
    `화면낭독기 첫 생애 완주: ${completed}/${readers.length}명 · ${readerStatus}`,
  ];
}
