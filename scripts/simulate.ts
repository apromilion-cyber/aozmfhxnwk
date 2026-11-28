/**
 * 밸런스 시뮬레이션: 휴리스틱 봇으로 N판을 돌려 생존·성장 통계를 출력한다.
 * 사용법: npm run simulate -- [판수=200]
 */
import { loadContent } from '../src/content/load.js';
import { realmFor } from '../src/content/lookup.js';
import { newGame } from '../src/engine/newgame.js';
import { simulateRun } from '../src/sim/bot.js';

const runs = Number(process.argv[2] ?? 200);
const c = loadContent();
const days: number[] = [];
const stepsList: number[] = [];
const causes = new Map<string, number>();
const realms = new Map<string, number>();
const byBackground = new Map<string, number[]>();
let survived = 0;
const early = new Map<string, number>();
const enemyNames = new Set(c.enemies.map((e) => e.name));
const category = (cause: string) => (enemyNames.has(cause) ? cause : 'NPC 무인');

for (let i = 0; i < runs; i++) {
  const bg = c.backgrounds[i % c.backgrounds.length];
  if (!bg) continue;
  const { state, steps } = simulateRun(newGame(i + 1, 'bot', bg.id, c), c, i + 1000);
  const d = state.tick / c.balance.ticksPerDay;
  days.push(d);
  stepsList.push(steps);
  byBackground.set(bg.name, [...(byBackground.get(bg.name) ?? []), d]);
  const realm = realmFor(c, state.player.exp).name;
  realms.set(realm, (realms.get(realm) ?? 0) + 1);
  if (state.status === 'dead') {
    const cause = category(state.record.causeOfDeath ?? '?');
    causes.set(cause, (causes.get(cause) ?? 0) + 1);
    if (d <= 3) early.set(cause, (early.get(cause) ?? 0) + 1);
  } else survived++;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sorted = [...days].sort((a, b) => a - b);
const pct = (q: number) => sorted[Math.floor(q * (sorted.length - 1))]?.toFixed(1);
const fmt = (m: Map<string, number>) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${((v / runs) * 100).toFixed(0)}%`)
    .join(', ');

console.log(`시뮬레이션 ${runs}판`);
console.log(
  `생존 일수 평균 ${avg(days).toFixed(1)} · p10 ${pct(0.1)} · 중앙 ${pct(0.5)} · p90 ${pct(0.9)}`,
);
console.log(`평균 명령 수 ${avg(stepsList).toFixed(0)}`);
console.log(`스텝 상한까지 생존: ${survived}판`);
console.log(`최종 경지: ${fmt(realms)}`);
console.log(`사인: ${fmt(causes)}`);
console.log(`3일 내 사망 ${[...early.values()].reduce((a, b) => a + b, 0)}판: ${fmt(early)}`);
for (const [k, v] of byBackground) console.log(`  ${k}: 평균 ${avg(v).toFixed(1)}일`);
