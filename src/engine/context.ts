import { applyJosa } from '../core/korean.js';
import { Rng } from '../core/rng.js';
import {
  chooseVariant,
  renderTemplate,
  variantText,
  type Variant,
  type Vars,
} from '../core/template.js';
import type { Content, Narration, WorldText } from '../content/schema.js';
import { hourName, seasonName } from './clock.js';
import { withStateContent } from './family.js';
import type { GameState, RngStream } from './state.js';

/**
 * step() 1회 동안만 쓰이는 작업 컨텍스트.
 * - s 는 입력 상태의 깊은 복사본이므로 자유롭게 수정해도 원본은 보존된다.
 * - RNG 스트림은 지연 생성 후 commit() 시 상태에 되돌려 저장한다.
 */
export class Ctx {
  readonly out: string[] = [];
  private readonly rngs = new Map<RngStream, Rng>();

  /** 이 강호의 콘텐츠: 가문의 문파(M11)·자창무공(M15.5)이 있으면 덧붙는다 */
  c: Content;

  constructor(
    readonly s: GameState,
    private readonly raw: Content,
  ) {
    this.c = withStateContent(raw, s.familySect, s.player.createdArts);
  }

  /** 상태에서 만들어지는 콘텐츠가 바뀌었을 때 (자창무공을 만든 직후) */
  refreshContent(): void {
    this.c = withStateContent(this.raw, this.s.familySect, this.s.player.createdArts);
  }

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

  /**
   * 변주 목록에서 하나를 골라 템플릿을 채운다 (narration 스트림).
   * memoKey 가 있으면 직전에 쓴 변주를 피한다 — 같은 문장이 연달아 나오지 않는다.
   */
  compose(variants: readonly Variant[], vars: Vars = {}, memoKey?: string): string {
    const r = this.rng('narration');
    const avoid = memoKey === undefined ? undefined : this.s.textMemory[memoKey];
    const idx = chooseVariant(variants, vars, r.next(), avoid);
    if (memoKey !== undefined) this.s.textMemory[memoKey] = idx;
    const v = variants[idx];
    if (v === undefined) return '';
    return applyJosa(renderTemplate(variantText(v), vars, (n) => r.int(0, n - 1)));
  }

  /** 서술 템플릿(data/narration.json)을 골라 출력 */
  narrate(key: keyof Narration, vars: Vars = {}): void {
    this.say(this.compose(this.c.narration[key], vars, `n.${key}`));
  }

  /**
   * 월드 서술(소문·NPC 대사) 템플릿을 골라 조사까지 처리한 문자열을 반환.
   * 계절(season)·시진(hour)·가장 강한 세력(top) 변수는 언제나 채워 준다.
   */
  worldText(key: Exclude<keyof WorldText, 'hours'>, vars: Vars = {}): string {
    return this.compose(this.c.worldText[key], { ...this.worldVars(), ...vars }, `w.${key}`);
  }

  /** 강호의 판도·때를 나타내는 공통 서술 변수 */
  worldVars(): Vars {
    const top = [...this.s.factions].sort(
      (a, b) => b.power - a.power || a.id.localeCompare(b.id),
    )[0];
    return {
      season: seasonName(this.s.tick, this.c),
      hour: hourName(this.s.tick, this.c),
      top: this.c.factions.find((f) => f.id === top?.id)?.name ?? '강호',
    };
  }

  /** 데이터에 정의된 변주 중 하나 (memoKey: 반복 방지용 키, 예: 'enc.bandit') */
  pickText(texts: readonly Variant[], vars: Vars = {}, memoKey?: string): string {
    return this.compose(texts, vars, memoKey);
  }

  commit(): GameState {
    for (const [stream, r] of this.rngs) this.s.rngs[stream] = r.save();
    return this.s;
  }
}
