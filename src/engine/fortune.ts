import { noteGear } from './equipment.js';
import type { Choice, Fortune, Outcome } from '../content/schema.js';
import { getEnemy, getFortune, getItem, openWalls, realmWall } from '../content/lookup.js';
import { passWall } from './breakthrough.js';
import { tileAt } from '../world/generate.js';
import { effectiveStats } from './character.js';
import { enemyFoe, startCombat } from './combat.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { giveFragments, learnArt } from './manuals.js';
import { getRegion } from '../content/lookup.js';

const STAT_NAME = { str: '근력', agi: '민첩', con: '체질', wis: '오성' } as const;

const onceFlag = (id: string) => `fortune:${id}`;

/** 지금 막힌 벽 (가문이 연 벽은 빼고) */
function wallNow(ctx: Ctx) {
  return realmWall(ctx.c, ctx.s.player.exp, openWalls(ctx.s.player.flags));
}

/** 벽 기연(`wall`)이면 지금 그 벽에 막혀 있는가 */
export function wallReady(ctx: Ctx, f: Fortune): boolean {
  return !f.wall || wallNow(ctx)?.id === f.wall;
}

/** 지금 이곳에서 일어날 수 있는 기연 */
export function eligibleFortunes(ctx: Ctx): Fortune[] {
  const p = ctx.s.player;
  const tile = tileAt(ctx.s.world, p.x, p.y);
  if (!tile || tile.siteId) return [];
  const region = getRegion(ctx.c, tile.regionId);
  return ctx.c.fortunes.filter(
    (f) =>
      !f.landmark &&
      !f.saga &&
      f.terrains.includes(region.terrain) &&
      region.danger >= f.minDanger &&
      !(f.once && p.flags.includes(onceFlag(f.id))) &&
      (!f.requiresFlag || p.flags.includes(f.requiresFlag)) &&
      !(f.forbidsFlag && p.flags.includes(f.forbidsFlag)) &&
      wallReady(ctx, f),
  );
}

/** 이동 중 기연 판정. 일어나면 true. */
export function rollFortune(ctx: Ctx): boolean {
  const rng = ctx.rng('encounter');
  if (!rng.chance(ctx.c.balance.fortuneChance)) return false;
  const list = eligibleFortunes(ctx);
  if (list.length === 0) return false;
  startFortune(ctx, rng.weighted(list.map((f) => ({ item: f, weight: f.weight }))));
  return true;
}

/**
 * M19.4 사가 기연: 진행 중 아크의 지금 단계에 붙은, 아직 안 겪은 기연을 연다 (난수 없음). 열면 true.
 * shortcut: 그 단계 동안 이동하지 않으면 놓친다, 아쉬우면 대기열.
 */
export function sagaFortune(ctx: Ctx): boolean {
  const arc = (ctx.s.arcs ?? []).find((a) => !a.done);
  const p = ctx.s.player;
  if (!arc || tileAt(ctx.s.world, p.x, p.y)?.siteId) return false; // 길 위에서만 (마을·역참 안은 아님)
  const f = ctx.c.fortunes.find(
    (x) =>
      x.saga?.arc === arc.id && x.saga.stage === arc.stage && !p.flags.includes(onceFlag(x.id)),
  );
  if (!f) return false;
  startFortune(ctx, f);
  return true;
}

export function startFortune(ctx: Ctx, f: Fortune): void {
  if (f.once) ctx.s.player.flags.push(onceFlag(f.id));
  ctx.s.status = 'event';
  ctx.s.event = { fortuneId: f.id, node: f.start, afterWin: null };
  ctx.say(
    '',
    `✧ 기연(奇緣) — ${f.name}`,
    ctx.pickText(f.intro, { name: ctx.s.player.name }, `f.${f.id}`),
  );
  showNode(ctx);
}

/** 현재 노드에서 고를 수 있는 선택지 (조건 미달은 숨긴다) */
export function availableChoices(ctx: Ctx): Choice[] {
  const ev = ctx.s.event;
  if (!ev) return [];
  const node = getFortune(ctx.c, ev.fortuneId).nodes[ev.node];
  const p = ctx.s.player;
  return (node?.choices ?? []).filter((ch) => {
    const r = ch.require;
    if (!r) return true;
    if (r.silver !== undefined && p.silver < r.silver) return false;
    if (r.minVirtue !== undefined && p.virtue < r.minVirtue) return false;
    if (r.maxVirtue !== undefined && p.virtue > r.maxVirtue) return false;
    if (
      r.style &&
      !p.arts.some((a) => ctx.c.martialArts.find((m) => m.id === a.id)?.style === r.style)
    )
      return false;
    return true;
  });
}

export function showNode(ctx: Ctx): void {
  const ev = ctx.s.event;
  if (!ev) return;
  const node = getFortune(ctx.c, ev.fortuneId).nodes[ev.node];
  if (!node) return endEvent(ctx);
  ctx.say(
    node.text,
    ...availableChoices(ctx).map(
      (ch, i) => `  ${i + 1}. ${ch.label}${checkHint(ctx, ch)}${ch.hint ? ` → ${ch.hint}` : ''}`,
    ),
  );
  ctx.say('(번호를 골라 선택 — 예: 1)');
}

function endEvent(ctx: Ctx): void {
  ctx.s.event = null;
  if (ctx.s.status === 'event') ctx.s.status = 'exploring';
}

/** 자질 판정 성공 확률 */
export function checkChance(ctx: Ctx, stat: keyof typeof STAT_NAME, difficulty: number): number {
  const b = ctx.c.balance;
  const v = effectiveStats(ctx.s.player, ctx.c)[stat];
  return Math.max(0.05, Math.min(0.95, b.checkBase + (v - difficulty) * b.checkPerPoint));
}

/** 판정 난이도: 지금 내 자질로 본 성공 확률을 세 단계 말로 */
export function difficultyWord(chance: number): '쉬움' | '보통' | '어려움' {
  if (chance >= DIFFICULTY_EASY) return '쉬움';
  return chance >= DIFFICULTY_HARD ? '보통' : '어려움';
}
/** 성공 확률 문턱 (표시용 구간이지 판정 수치가 아니다) */
const DIFFICULTY_EASY = 0.7;
const DIFFICULTY_HARD = 0.4;

/** 판정이 걸린 선택지 옆에 붙는 표시: " (오성 판정 · 어려움)" */
function checkHint(ctx: Ctx, ch: Choice): string {
  if (!ch.check || !ch.failure) return '';
  const chance = checkChance(ctx, ch.check.stat, ch.check.difficulty);
  return ` (${STAT_NAME[ch.check.stat]} 판정 · ${difficultyWord(chance)})`;
}

/** 선택지 고르기 */
export function choose(ctx: Ctx, index: number): void {
  const ch = availableChoices(ctx)[index];
  if (!ch) {
    ctx.say('그런 선택지는 없다.');
    return showNode(ctx);
  }
  ctx.say(`▷ ${ch.label}`);
  let outcome: Outcome = ch.success;
  if (ch.check && ch.failure) {
    const ok = ctx.rng('encounter').chance(checkChance(ctx, ch.check.stat, ch.check.difficulty));
    ctx.say(`  (${STAT_NAME[ch.check.stat]} 판정 ${ok ? '성공' : '실패'})`);
    if (!ok) outcome = ch.failure;
  }
  applyOutcome(ctx, outcome);
}

function applyOutcome(ctx: Ctx, o: Outcome): void {
  const ev = ctx.s.event;
  ctx.say(o.text);
  const p = ctx.s.player;
  if (o.effects) applyEffects(ctx, o.effects, 'fortune');
  if (ctx.s.status === 'dead') return;
  if (o.flag && !p.flags.includes(o.flag)) p.flags.push(o.flag);
  if (o.learnArt) learnArt(ctx, o.learnArt, '기연을 얻었다.');
  if (o.manual) giveFragments(ctx, o.manual.id, o.manual.fragments, false);
  if (o.breakWall) {
    const wall = wallNow(ctx);
    if (wall?.id === o.breakWall) passWall(ctx, wall);
  }
  if (o.item) {
    const slot = p.inventory.find((x) => x.id === o.item);
    if (slot) slot.qty += 1;
    else p.inventory.push({ id: o.item, qty: 1 });
    if (getItem(ctx.c, o.item).kind !== 'consumable') noteGear(ctx, 'fortune');
    ctx.say(`${getItem(ctx.c, o.item).name}을(를) 얻었다.`);
  }
  ctx.s.tick += 1;
  if (o.combat && ev) {
    ev.afterWin = o.winGoto ?? null;
    if (!ev.afterWin) ctx.s.event = null;
    startCombat(ctx, enemyFoe(getEnemy(ctx.c, o.combat)));
    return;
  }
  if (o.goto && ev) {
    ev.node = o.goto;
    return showNode(ctx);
  }
  endEvent(ctx);
}

/** 기연 중 벌어진 싸움에서 이겼다면 이야기를 이어 간다 (step 이 전투 종료 후 호출) */
export function resumeAfterCombat(ctx: Ctx): void {
  const ev = ctx.s.event;
  if (!ev || ctx.s.status !== 'exploring') return;
  if (!ev.afterWin) return endEvent(ctx);
  ev.node = ev.afterWin;
  ev.afterWin = null;
  ctx.s.status = 'event';
  ctx.say('');
  showNode(ctx);
}

/** 기연록: 이번 생애에 겪은 단 한 번뿐인 기연과, 아직 남은 수 */
export function fortuneLogLines(ctx: Ctx): string[] {
  const p = ctx.s.player;
  const once = ctx.c.fortunes.filter((f) => f.once);
  const seen = once.filter((f) => p.flags.includes(onceFlag(f.id)));
  if (seen.length === 0)
    return [`아직 겪은 기연이 없다. (단 한 번뿐인 기연 ${once.length}가지가 강호 어딘가에 있다)`];
  return [
    `기연록 — 단 한 번뿐인 기연 ${seen.length}/${once.length}`,
    ...seen.map((f) => `  · ${f.name}`),
  ];
}
