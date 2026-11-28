import { applyJosa } from '../core/korean.js';
import { Rng } from '../core/rng.js';
import type { Content, Narration, WorldText } from '../content/schema.js';
import type { GameState, RngStream } from './state.js';

/**
 * step() 1회 동안만 쓰이는 작업 컨텍스트.
 * - s 는 입력 상태의 깊은 복사본이므로 자유롭게 수정해도 원본은 보존된다.
 * - RNG 스트림은 지연 생성 후 commit() 시 상태에 되돌려 저장한다.
 */
export class Ctx {
  readonly out: string[] = [];
  private readonly rngs = new Map<RngStream, Rng>();

  constructor(
    readonly s: GameState,
    readonly c: Content,
  ) {}

  rng(stream: RngStream): Rng {
    let r = this.rngs.get(stream);
    if (!r) {
      r = new Rng(this.s.rngs[stream]);
      this.rngs.set(stream, r);
    }
    return r;
  }

  say(...lines: string[]): void {
    this.out.push(...lines.map(applyJosa));
  }

  /** 서술 템플릿 중 하나를 골라 변수를 치환해 출력 (narration 스트림 사용) */
  narrate(key: keyof Narration, vars: Record<string, string | number> = {}): void {
    this.say(fill(this.rng('narration').pick(this.c.narration[key]), vars));
  }

  /** 월드 서술(소문·NPC 대사) 템플릿을 골라 조사까지 처리한 문자열을 반환 */
  worldText(key: keyof WorldText, vars: Record<string, string | number> = {}): string {
    return applyJosa(fill(this.rng('narration').pick(this.c.worldText[key]), vars));
  }

  /** 텍스트 배열 중 하나를 고른다 (데이터에 정의된 변주용) */
  pickText(texts: readonly string[]): string {
    return this.rng('narration').pick(texts);
  }

  commit(): GameState {
    for (const [stream, r] of this.rngs) this.s.rngs[stream] = r.save();
    return this.s;
  }
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
}
