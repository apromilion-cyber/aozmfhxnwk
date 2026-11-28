/**
 * 성능 벤치 (M13.6): 지금 크기와 3기 확장 크기(면적 4배·마을 3배·인물 3배)의 합성 강호에서
 * 일일 틱과 step() 1회의 시간을 잰다. 예산: 틱 < 16ms, step() < 5ms (docs/RULES.md).
 *
 * 사용법: npm run bench [-- --days N] [--steps N]
 */
import { loadContent } from '../src/content/load.js';
import { benchWorld, SCALES } from '../src/sim/bench.js';

const args = process.argv.slice(2);
const opt = (name: string, def: number) => {
  const i = args.indexOf(name);
  return i < 0 ? def : Number(args[i + 1] ?? def);
};
const days = opt('--days', 60);
const steps = opt('--steps', 600);
const c = loadContent();
console.log('크기 | 지도 | 마을 | 인물(살아 있음) | 생성 ms | 틱 평균·최대 ms | step 평균·p99 ms');
for (const scale of SCALES) {
  const r = benchWorld(c, scale, { days, steps, now: () => performance.now() });
  console.log(
    `${scale.name} | ${r.width}×${r.height} | ${r.towns} | ${r.npcs} | ${r.generateMs.toFixed(0)} | ` +
      `${r.tick.mean.toFixed(2)}·${r.tick.max.toFixed(2)} | ${r.step.mean.toFixed(3)}·${r.step.p99.toFixed(3)}`,
  );
}
