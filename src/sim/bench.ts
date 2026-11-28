/**
 * 성능 벤치 (M13.6): 합성 강호(콘텐츠의 지도·마을·인물 수만 키움)에서 틱과 step() 시간을 잰다.
 * 시간 측정 함수(`now`)는 바깥에서 받는다 — 엔진 레이어는 시계를 직접 쓰지 않는다.
 */
import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { Ctx } from '../engine/context.js';
import { newGame } from '../engine/newgame.js';
import { step } from '../engine/step.js';
import { dailyTick } from '../engine/worldsim.js';
import { heuristicCommand } from './bot.js';
import { worldSize } from '../world/generate.js';

export interface Scale {
  name: string;
  /** 강호 면적 목표(칸 수). 없으면 콘텐츠 그대로. 권역들을 같은 비율로 키우거나 줄인다 */
  area?: number;
  /** 마을 총수 목표 (없으면 그대로) */
  towns?: number;
  /** 인물 수 배율 */
  npcs: number;
}

/** 지금 콘텐츠 그대로, 그리고 M13.6 에서 정한 확장 크기 (48×32 = 1536칸, 마을 18, 인물 3배) */
export const SCALES: readonly Scale[] = [
  { name: '현재', npcs: 1 },
  { name: '확장(1536칸)', area: 48 * 32, towns: 18, npcs: 3 },
];

/** 권역 배치를 같은 비율로 늘이거나 줄인 콘텐츠 (변의 끝점을 반올림해 권역들이 빈틈없이 맞물린다) */
export function scaledContent(c: Content, s: Scale): Content {
  const b = c.balance;
  const size = worldSize(c);
  const k = s.area ? Math.sqrt(s.area / (size.width * size.height)) : 1;
  const townK = s.towns ? s.towns / size.towns : 1;
  const r = (v: number) => Math.round(v * k);
  return {
    ...c,
    zones: c.zones.map((z) => ({
      ...z,
      x: r(z.x),
      y: r(z.y),
      width: r(z.x + z.width) - r(z.x),
      height: r(z.y + z.height) - r(z.y),
      towns: Math.max(1, Math.round(z.towns * townK)),
    })),
    balance: { ...b, npcCount: Math.round(b.npcCount * s.npcs) },
  };
}

export interface BenchResult {
  width: number;
  height: number;
  towns: number;
  npcs: number;
  generateMs: number;
  tick: { mean: number; max: number };
  step: { mean: number; p99: number };
}

const stats = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    mean: xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length),
    max: sorted[sorted.length - 1] ?? 0,
    p99: sorted[Math.floor(0.99 * (sorted.length - 1))] ?? 0,
  };
};

export function benchWorld(
  raw: Content,
  scale: Scale,
  opts: { days: number; steps: number; now: () => number; seed?: number },
): BenchResult {
  const c = scaledContent(raw, scale);
  const seed = opts.seed ?? 7;
  const t0 = opts.now();
  const s = newGame(seed, '벤치', c.backgrounds[0]?.id ?? '', c);
  const generateMs = opts.now() - t0;

  // 일일 틱: 같은 상태에서 days 번
  const ctx = new Ctx(s, c);
  dailyTick(ctx); // 워밍업
  const ticks: number[] = [];
  for (let d = 0; d < opts.days; d++) {
    ctx.s.day += 1;
    const t = opts.now();
    dailyTick(ctx);
    ticks.push(opts.now() - t);
  }

  // step(): 봇이 고르는 명령 그대로 (틱이 끼는 명령 포함). 죽으면 새로 시작한다.
  const rng = new Rng(seed);
  let state = s;
  const steps: number[] = [];
  for (let i = 0; i < opts.steps; i++) {
    if (state.status === 'dead' || state.status === 'ended')
      state = newGame(seed + i, '벤치', c.backgrounds[0]?.id ?? '', c);
    const cmd = heuristicCommand(state, c, rng);
    const t = opts.now();
    state = step(state, cmd, c).state;
    steps.push(opts.now() - t);
  }
  const tk = stats(ticks);
  const st = stats(steps);
  return {
    width: s.world.width,
    height: s.world.height,
    towns: s.world.sites.filter((x) => x.kind === 'town').length,
    npcs: ctx.s.npcs.filter((n) => n.alive).length,
    generateMs,
    tick: { mean: tk.mean, max: tk.max },
    step: { mean: st.mean, p99: st.p99 },
  };
}
