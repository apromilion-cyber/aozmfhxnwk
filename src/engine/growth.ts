import { artStageCap, expCap, getArt, openWalls, realmFor } from '../content/lookup.js';
import { clampVitals, maxHp, maxInternal } from './character.js';
import type { Ctx } from './context.js';
import { deviationChance, qiDeviation } from './injury.js';

/** 무공 숙련도 획득. 단계(성) 상승 시 메시지 출력. */
export function gainArtExp(ctx: Ctx, artId: string, amount: number): void {
  const learned = ctx.s.player.arts.find((a) => a.id === artId);
  if (!learned) return;
  const art = getArt(ctx.c, artId);
  const top = artStageCap(ctx.c, art, ctx.s.player.exp);
  if (learned.stage >= top) return;
  learned.exp += amount;
  const per = ctx.c.balance.artExpPerStage;
  while (learned.stage < top && learned.exp >= learned.stage * per) {
    learned.exp -= learned.stage * per;
    learned.stage += 1;
    ctx.say(`★ ${art.name}이(가) ${learned.stage}성의 경지에 이르렀다!`);
  }
  if (learned.stage >= top) {
    learned.exp = 0;
    ctx.say(
      top > art.maxStage
        ? `★ ${art.name}을(를) 경지의 힘으로 ${top}성까지 끌어올렸다!`
        : `★ ${art.name}을(를) 대성(大成)했다!`,
    );
  }
}

/**
 * 깨달음(悟) 출처 (M15.4). 리포트가 출처별 획득량을 본다 (`record.insightGained`).
 * combat: 버거운 상대를 이김 · fortune: 기연 · landmark: 명승 · manual: 비급 해독을 마침 ·
 * master: 사부의 가르침 · talk: 인물의 한 수 · event: 인카운터 · delve: 비경 · item: 물건 · legacy: 전생 ·
 * bond: 은혜를 갚으러 온 인물(M17.2) · teach: 제자를 가르침(M17.5)
 */
export type InsightSource =
  | 'combat'
  | 'fortune'
  | 'landmark'
  | 'manual'
  | 'master'
  | 'talk'
  | 'event'
  | 'delve'
  | 'item'
  | 'bond'
  | 'teach'
  | 'legacy';

/** 깨달음을 얻는다 (모든 획득은 여기를 거친다) */
export function gainInsight(ctx: Ctx, amount: number, source: InsightSource): void {
  if (amount <= 0) return;
  ctx.s.player.insight += amount;
  const rec = ctx.s.record.insightGained;
  rec[source] = (rec[source] ?? 0) + amount;
}

/** 무공 수위 경험 획득. 경지 상승 시 기혈·내력이 차오른다. */
export function gainExp(ctx: Ctx, amount: number): void {
  const p = ctx.s.player;
  const before = realmFor(ctx.c, p.exp);
  const cap = expCap(ctx.c, p.exp, openWalls(p.flags));
  const wasBelow = p.exp < cap;
  p.exp = Math.min(p.exp + amount, cap);
  const after = realmFor(ctx.c, p.exp);
  if (wasBelow && p.exp === cap) {
    const wall = ctx.c.realms.find((r) => r.expRequired === cap + 1);
    ctx.say(
      `☆ 수위가 벽에 막혔다. 【${wall?.name ?? ''}】의 문턱은 쌓은 수위만으로 넘을 수 없다 — 돌파 시련을 거쳐야 한다. (돌파: 마을·본산에서 폐관)`,
    );
  }
  if (after.id !== before.id) {
    p.hp = maxHp(p, ctx.c);
    p.internalEnergy = maxInternal(p, ctx.c);
    ctx.say(`☆ 벽을 넘었다! 경지가 【${after.name}】에 올랐다. 온몸에 기운이 차오른다.`);
  }
  clampVitals(p, ctx.c);
}

/** 수련: 시간을 소모해 지정한 무공의 숙련도를 올린다. 깨달음을 소모해 효율을 높인다. */
export function train(ctx: Ctx, index: number): boolean {
  const p = ctx.s.player;
  const learned = p.arts[index];
  if (!learned) {
    ctx.say('그런 무공은 익히지 않았다. (무공 목록: m)');
    return false;
  }
  const art = getArt(ctx.c, learned.id);
  if (learned.stage >= artStageCap(ctx.c, art, p.exp)) {
    ctx.say(`${art.name}은(는) 이미 더 익힐 것이 없다.`);
    return false;
  }
  const b = ctx.c.balance;
  const wis = p.baseStats.wis;
  const insightUsed = Math.min(p.insight, 3);
  const risk = deviationChance(p, art, insightUsed, ctx.c);
  if (risk >= 0.05) {
    ctx.say(
      `⚠ 기혈이 불안하다. 이대로 운공하면 주화입마의 위험이 있다. (약 ${Math.round(risk * 100)}%)`,
    );
  }
  p.insight -= insightUsed;
  ctx.s.tick += b.trainTicks;
  if (ctx.rng('growth').chance(risk)) {
    qiDeviation(ctx);
    return true;
  }
  // 내상이 깊으면 수련 효율이 떨어진다
  const injuryFactor = 1 - (p.injury / b.injuryMax) * 0.5;
  const base = b.trainBaseExp + wis * b.trainExpPerWis + insightUsed * b.insightToArtExp;
  const amount = Math.max(
    1,
    Math.round(base * injuryFactor * (0.8 + ctx.rng('growth').next() * 0.4)),
  );
  ctx.say(
    insightUsed > 0
      ? `${art.name}을(를) 수련한다. 지난 깨달음이 초식 사이로 스며든다. (+${amount})`
      : `${art.name}을(를) 수련한다. 땀이 비 오듯 흐른다. (+${amount})`,
  );
  gainArtExp(ctx, learned.id, amount);
  gainExp(ctx, b.trainRealmExp);
  return true;
}
