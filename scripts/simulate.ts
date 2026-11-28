/**
 * 밸런스 시뮬레이션: 휴리스틱 봇으로 N판을 돌려 생존·성장 통계를 출력한다.
 * 사용법: npm run simulate -- [판수=200]
 */
import { loadContent } from '../src/content/load.js';
import { realmFor } from '../src/content/lookup.js';
import { newGame } from '../src/engine/newgame.js';
import { botChoices, simulateRun } from '../src/sim/bot.js';
import { Rng } from '../src/core/rng.js';
import {
  buildSetup,
  emptyLegacy,
  recordLife,
  spend,
  unlockedContent,
  type Legacy,
} from '../src/engine/legacy.js';
import { resolveEnding } from '../src/engine/ending.js';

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
const SPECIAL = new Set(['주화입마', '위작 비급', '내상']);
const category = (cause: string) =>
  enemyNames.has(cause) || SPECIAL.has(cause)
    ? cause
    : cause.endsWith('입은 상처')
      ? '출혈'
      : 'NPC 무인';
const endings = new Map<string, number>();
const points: number[] = [];
const m3 = { learned: 0, fortune: 0, sect: 0, expelled: 0, injury: 0, manualsHeld: 0 };

for (let i = 0; i < runs; i++) {
  const bg = c.backgrounds[i % c.backgrounds.length];
  if (!bg) continue;
  const { state, steps } = simulateRun(newGame(i + 1, 'bot', bg.id, c), c, i + 1000);
  const d = state.tick / c.balance.ticksPerDay;
  days.push(d);
  stepsList.push(steps);
  byBackground.set(bg.name, [...(byBackground.get(bg.name) ?? []), d]);
  const p = state.player;
  const startArts = bg.startingArts.length;
  m3.learned += p.arts.length - startArts;
  if (p.flags.some((f) => f.startsWith('fortune:'))) m3.fortune++;
  if (p.sect || p.formerSects.length) m3.sect++;
  if (p.formerSects.length) m3.expelled++;
  m3.injury += p.injury;
  m3.manualsHeld += p.manuals.length;
  const endingId = resolveEnding(
    state.status === 'dead' || state.status === 'ended' ? state : { ...state, status: 'dead' },
    c,
  );
  endings.set(endingId, (endings.get(endingId) ?? 0) + 1);
  if (state.status === 'dead' || state.status === 'ended')
    points.push(recordLife(emptyLegacy(), state, c).record.points);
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
const per = (n: number) => `${((n / runs) * 100).toFixed(0)}%`;
console.log(
  `M3: 새로 익힌 무공 평균 ${(m3.learned / runs).toFixed(2)}종 · 일회성 기연 경험 ${per(m3.fortune)} · ` +
    `입문 ${per(m3.sect)} (파문 ${per(m3.expelled)}) · 사망 시 내상 평균 ${(m3.injury / runs).toFixed(1)} · ` +
    `미해독 비급 평균 ${(m3.manualsHeld / runs).toFixed(2)}`,
);
console.log(
  `M4: 엔딩 ${fmt(endings)} · 생애 포인트 평균 ${avg(points).toFixed(1)} (중앙 ${[...points].sort((a, b) => a - b)[Math.floor(points.length / 2)] ?? 0})`,
);

// ── 계승 사슬: 같은 계승 기록으로 여러 생애를 이어 본다 ──
const CHAINS = Math.max(4, Math.floor(runs / 20));
const LIVES = 8;
const perLife: number[][] = Array.from({ length: LIVES }, () => []);
const unlockAt = new Map<string, number[]>();
const plain: number[] = []; // 2생 이후, 수정자·험한 시작 없이 계승만 받은 생애
for (let k = 0; k < CHAINS; k++) {
  let legacy: Legacy = emptyLegacy();
  const rng = new Rng(9000 + k);
  for (let life = 0; life < LIVES; life++) {
    const open = unlockedContent(legacy, c);
    const bg = rng.pick(open.backgrounds);
    const { setup, cost } = buildSetup(legacy, botChoices(legacy, c, rng), c);
    legacy = spend(legacy, cost);
    const seed = 50000 + k * 100 + life;
    const { state } = simulateRun(newGame(seed, `봇${life}`, bg.id, c, setup), c, seed);
    const ended =
      state.status === 'dead' || state.status === 'ended'
        ? state
        : { ...state, status: 'dead' as const };
    const res = recordLife(legacy, ended, c);
    legacy = res.legacy;
    perLife[life]?.push(state.tick / c.balance.ticksPerDay);
    if (life > 0 && setup.modifiers.length === 0 && setup.start.kind === 'default')
      plain.push(state.tick / c.balance.ticksPerDay);
    const fresh = [
      ...res.newlyUnlocked.backgrounds,
      ...res.newlyUnlocked.perks,
      ...res.newlyUnlocked.modifiers,
      ...res.newlyUnlocked.starts,
    ];
    for (const u of fresh) unlockAt.set(u.name, [...(unlockAt.get(u.name) ?? []), life + 1]);
  }
}
console.log(
  `계승 사슬 ${CHAINS}개 × ${LIVES}생: 생애별 평균 생존일 ${perLife.map((d) => avg(d).toFixed(0)).join(' → ')}`,
);
console.log(
  `  2생 이후 수정자·험한 시작 없이 계승만 받은 생애: 평균 ${avg(plain).toFixed(1)}일 (${plain.length}판)`,
);
console.log(
  `  해금 (도달 비율 · 평균 생애): ${[...unlockAt]
    .map(([k, v]) => `${k} ${((v.length / CHAINS) * 100).toFixed(0)}%·${avg(v).toFixed(1)}생`)
    .join(', ')}`,
);
