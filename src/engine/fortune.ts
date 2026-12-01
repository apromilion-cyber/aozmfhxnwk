import { noteGear } from './equipment.js';
import type { Choice, Fortune, Outcome } from '../content/schema.js';
import { getEnemy, getFortune, getItem } from '../content/lookup.js';
import { tileAt } from '../world/generate.js';
import { effectiveStats } from './character.js';
import { enemyFoe, startCombat } from './combat.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { giveFragments, learnArt } from './manuals.js';
import { getRegion } from '../content/lookup.js';
import { renderTemplate } from '../core/template.js';
import { npcFoe } from './npc.js';
import type { GameState } from './state.js';

const STAT_NAME = { str: '근력', agi: '민첩', con: '체질', wis: '오성' } as const;

const onceFlag = (id: string) => `fortune:${id}`;

export function canStartFortune(ctx: Ctx, f: Fortune): boolean {
  const { flags } = ctx.s.player;
  return (
    !(f.once && flags.includes(onceFlag(f.id))) &&
    (!f.requiresFlag || flags.includes(f.requiresFlag)) &&
    !(f.forbidsFlag && flags.includes(f.forbidsFlag))
  );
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
      !f.relationship &&
      f.terrains.includes(region.terrain) &&
      region.danger >= f.minDanger &&
      canStartFortune(ctx, f),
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

type EventRelationship = NonNullable<GameState['event']>['relationship'];

function fortuneVars(ctx: Ctx) {
  const relationship = ctx.s.event?.relationship;
  const nameOf = (id: string) => ctx.s.npcs.find((npc) => npc.id === id)?.name ?? '이름 모를 무인';
  return {
    name: ctx.s.player.name,
    ...(relationship && {
      visitor: nameOf(relationship.visitorNpcId),
      origin: nameOf(relationship.originNpcId),
    }),
  };
}

function eventText(ctx: Ctx, text: string): string {
  return ctx.s.event?.relationship ? renderTemplate(text, fortuneVars(ctx), () => 0) : text;
}

export function startFortune(ctx: Ctx, f: Fortune, relationship?: EventRelationship): void {
  if (f.once) ctx.s.player.flags.push(onceFlag(f.id));
  ctx.s.status = 'event';
  ctx.s.event = {
    fortuneId: f.id,
    node: f.start,
    afterWin: null,
    ...(relationship && { relationship }),
  };
  ctx.say('', `✧ 기연(奇緣) — ${f.name}`, ctx.pickText(f.intro, fortuneVars(ctx), `f.${f.id}`));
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
    eventText(ctx, node.text),
    ...availableChoices(ctx).map(
      (ch, i) => `  ${i + 1}. ${eventText(ctx, ch.label)}${checkHint(ctx, ch)}`,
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
  ctx.say(`▷ ${eventText(ctx, ch.label)}`);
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
  const visitor = o.combatVisitor
    ? ctx.s.npcs.find((npc) => npc.id === ev?.relationship?.visitorNpcId && npc.alive)
    : undefined;
  if (o.combatVisitor && !visitor) {
    ctx.say('찾아온 인물은 이미 자리를 떠났다.');
    return endEvent(ctx);
  }
  ctx.say(eventText(ctx, o.text));
  const p = ctx.s.player;
  if (o.effects) applyEffects(ctx, o.effects, 'fortune');
  if (ctx.s.status === 'dead') return;
  if (o.flag && !p.flags.includes(o.flag)) p.flags.push(o.flag);
  if (o.learnArt) learnArt(ctx, o.learnArt, '기연을 얻었다.');
  if (o.manual) giveFragments(ctx, o.manual.id, o.manual.fragments, false);
  if (o.item) {
    const slot = p.inventory.find((x) => x.id === o.item);
    if (slot) slot.qty += 1;
    else p.inventory.push({ id: o.item, qty: 1 });
    if (getItem(ctx.c, o.item).kind !== 'consumable') noteGear(ctx, 'fortune');
    ctx.say(`${getItem(ctx.c, o.item).name}을(를) 얻었다.`);
  }
  ctx.s.tick += 1;
  const foe = o.combat ? enemyFoe(getEnemy(ctx.c, o.combat)) : visitor && npcFoe(visitor, ctx.c);
  if (foe && ev) {
    ev.afterWin = o.winGoto ?? null;
    if (!ev.afterWin) ctx.s.event = null;
    startCombat(ctx, foe);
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
