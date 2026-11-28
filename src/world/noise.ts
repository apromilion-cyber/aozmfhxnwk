import type { Rng } from '../core/rng.js';

/**
 * 시드 기반 2D 밸류 노이즈 (옥타브 합성). 결과는 [0, 1] 로 정규화된 격자.
 * 지형의 연속성을 만들기 위해 쓴다.
 */
export function valueNoiseGrid(
  rng: Rng,
  width: number,
  height: number,
  octaves = 3,
  baseCell = 6,
): number[] {
  const out = new Array<number>(width * height).fill(0);
  let amplitude = 1;
  let cell = baseCell;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const gw = Math.ceil(width / cell) + 2;
    const gh = Math.ceil(height / cell) + 2;
    const lattice = Array.from({ length: gw * gh }, () => rng.next());
    const at = (gx: number, gy: number) => lattice[gy * gw + gx] ?? 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const fx = x / cell;
        const fy = y / cell;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = smooth(fx - x0);
        const ty = smooth(fy - y0);
        const top = lerp(at(x0, y0), at(x0 + 1, y0), tx);
        const bottom = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx);
        const i = y * width + x;
        out[i] = (out[i] ?? 0) + lerp(top, bottom, ty) * amplitude;
      }
    }
    total += amplitude;
    amplitude /= 2;
    cell = Math.max(1, cell / 2);
  }
  // 대비를 살리기 위해 실제 최소/최대로 재정규화
  const values = out.map((v) => v / total);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return values.map((v) => (max > min ? (v - min) / (max - min) : 0.5));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
