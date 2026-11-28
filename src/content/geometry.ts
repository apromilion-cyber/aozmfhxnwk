/** 권역 직사각형 계산 (M14). 콘텐츠 검증과 월드 생성이 함께 쓴다. */
export type Rect = { x: number; y: number; width: number; height: number };
/** 두 권역이 변을 맞대고 있는가 (맞댄 길이 2칸 이상) */
export function zonesTouch(a: Rect, b: Rect): boolean {
  const overlap = (a0: number, a1: number, b0: number, b1: number) =>
    Math.min(a1, b1) - Math.max(a0, b0);
  const vertical =
    (a.x + a.width === b.x || b.x + b.width === a.x) &&
    overlap(a.y, a.y + a.height, b.y, b.y + b.height) >= 2;
  const horizontal =
    (a.y + a.height === b.y || b.y + b.height === a.y) &&
    overlap(a.x, a.x + a.width, b.x, b.x + b.width) >= 2;
  return vertical || horizontal;
}
