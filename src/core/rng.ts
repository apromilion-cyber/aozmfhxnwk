/**
 * 결정론적 시드 RNG (mulberry32).
 * - 상태가 단일 uint32 이므로 세이브 파일에 그대로 직렬화 가능.
 * - 게임 로직의 모든 무작위성은 반드시 이 모듈을 거친다. (Math.random 금지)
 */
export interface RngState {
  s: number;
}

export class Rng {
  private s: number;

  constructor(seed: number | RngState) {
    this.s = (typeof seed === 'number' ? seed : seed.s) >>> 0;
  }

  /** 문자열 시드를 32bit 정수로 변환 (FNV-1a) */
  static hashSeed(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /** [0, 1) 실수 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [min, max] 정수 (양끝 포함) */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: 빈 배열');
    return items[this.int(0, items.length - 1)] as T;
  }

  /** 가중치 기반 선택 */
  weighted<T>(entries: readonly { item: T; weight: number }[]): T {
    const total = entries.reduce((sum, e) => sum + e.weight, 0);
    let roll = this.next() * total;
    for (const e of entries) {
      roll -= e.weight;
      if (roll < 0) return e.item;
    }
    const last = entries.at(-1);
    if (!last) throw new Error('Rng.weighted: 빈 배열');
    return last.item;
  }

  /**
   * 하위 스트림 분기. 용도별(월드생성/전투/드랍)로 스트림을 분리해
   * 한 시스템의 변경이 다른 시스템의 결과를 바꾸지 않도록 한다.
   */
  fork(label: string): Rng {
    return new Rng((this.s ^ Rng.hashSeed(label)) >>> 0);
  }

  save(): RngState {
    return { s: this.s };
  }
}
