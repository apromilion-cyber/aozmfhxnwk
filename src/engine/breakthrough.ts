/**
 * 경지 돌파 (M15.2): 돌파 시련 경지(`realm.trial`)의 문턱에 막힌 수위를 넘는다.
 * 시련 정의는 경지 데이터의 `breakthrough`다. 표본은 폐관수련(마을 객잔·사문 본산에서 문을 걸어 잠근다).
 * 돌파 전에 성공률과 실패했을 때의 결과(내상, 목숨이 걸렸는지)를 글로 알리고, 확정해야 시도한다(RULES 5.3).
 */
import type { Realm } from '../content/schema.js';
import { openWalls, realmWall } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import { clampVitals, maxHp, maxInternal } from './character.js';
import type { Ctx } from './context.js';
import { addInjury } from './injury.js';

export type Breakthrough = NonNullable<Realm['breakthrough']>;

/** 돌파 시도의 조건 판단 결과 */
export interface TrialOdds {
  realm: Realm;
  def: Breakthrough;
  chance: number;
  insight: number; // 이번 시도에 쓸 깨달음
  fatal: boolean; // 실패하면 내상이 한계에 닿을 수 있는가
  failInjury: readonly [number, number];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** 지금 막힌 벽과 그 벽의 시련 정의 */
export function currentWall(ctx: Ctx): { realm: Realm; def: Breakthrough | undefined } | null {
  const realm = realmWall(ctx.c, ctx.s.player.exp, openWalls(ctx.s.player.flags));
  return realm ? { realm, def: realm.breakthrough } : null;
}

/** 성공률: 기본 + 깨달음 + 오성 + 거듭한 실패 − 내상 (5%~95%) */
export function trialOdds(ctx: Ctx): TrialOdds | null {
  const wall = currentWall(ctx);
  if (!wall?.def) return null;
  const { realm, def } = wall;
  const p = ctx.s.player;
  const insight = Math.min(p.insight, def.maxInsight);
  const attempts = p.trial?.realmId === realm.id ? p.trial.attempts : 0;
  const raw =
    def.baseChance +
    insight * def.perInsight +
    (p.baseStats.wis - 10) * def.perWis +
    attempts * def.retryBonus -
    p.injury * def.injuryPenalty;
  const chance = Math.max(0.05, Math.min(0.95, raw));
  return {
    realm,
    def,
    chance,
    insight,
    fatal: p.injury + def.failInjury[1] >= ctx.c.balance.injuryMax,
    failInjury: def.failInjury,
  };
}

/** 폐관할 수 있는 곳: 마을(객잔)이나 본산 */
function secluded(ctx: Ctx): boolean {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  return site?.kind === 'town' || site?.kind === 'hq';
}

/** 돌파 안내 (확정 전) */
export function trialLines(ctx: Ctx): string[] {
  const wall = currentWall(ctx);
  if (!wall) {
    const open = openWalls(ctx.s.player.flags)
      .map((id) => ctx.c.realms.find((r) => r.id === id)?.name)
      .filter((n): n is string => !!n);
    const family = open.length ? ` (가문이 이미 넘은 벽: ${open.join(', ')})` : '';
    return [`지금은 넘어야 할 벽이 없다. 수위를 더 쌓아라.${family}`];
  }
  const { realm, def } = wall;
  if (!def) return [`【${realm.name}】의 벽을 넘는 길은 아직 강호에 알려지지 않았다.`];
  const odds = trialOdds(ctx);
  if (!odds) return [];
  const p = ctx.s.player;
  const wait = p.trial && p.trial.realmId === realm.id && p.trial.nextDay > ctx.s.day;
  const lines = [
    `【${def.name}】 ${def.description}`,
    `성공 가능성: ${pct(odds.chance)} (깨달음 ${odds.insight} 사용${p.injury > 0 ? ` · 내상이 방해한다` : ''})`,
    `실패하면: 내상 ${odds.failInjury[0]}~${odds.failInjury[1]}, ${def.cooldownDays}일 동안 다시 시도할 수 없다`,
    `시간: ${def.ticks}시진 동안 폐관한다 (마을이나 본산에서만)`,
  ];
  if (ctx.c.fortunes.some((f) => f.wall === realm.id))
    lines.push('(폐관만이 길은 아니다. 강호 어딘가에 이 벽을 넘게 해 줄 기연이 있다고 한다)');
  if (odds.fatal)
    lines.push('⚠ 지금 내상으로는 실패하면 목숨을 잃을 수 있다. 내상을 먼저 다스려라.');
  if (wait)
    lines.push(`(지난 실패의 여파가 남았다. ${p.trial?.nextDay}일부터 다시 시도할 수 있다)`);
  else lines.push('시도하려면: 돌파 확정');
  return lines;
}

/** 벽을 넘는다: 수위를 문턱으로, 시련 진행을 비우고 기혈·내력을 채운다 (폐관 성공·기연의 `breakWall`) */
export function passWall(ctx: Ctx, realm: Realm): void {
  const p = ctx.s.player;
  p.exp = Math.max(p.exp, realm.expRequired);
  p.trial = null;
  ctx.s.record.trials.passed.push(realm.id);
  p.hp = maxHp(p, ctx.c);
  p.internalEnergy = maxInternal(p, ctx.c);
  clampVitals(p, ctx.c);
  ctx.say(`☆ 벽을 깨뜨렸다! 경지가 【${realm.name}】에 올랐다.`);
}

/** 돌파 시도 */
export function breakthrough(ctx: Ctx, confirm: boolean): void {
  if (!confirm) {
    ctx.say(...trialLines(ctx));
    return;
  }
  const odds = trialOdds(ctx);
  if (!odds) {
    ctx.say(...trialLines(ctx));
    return;
  }
  const p = ctx.s.player;
  const { realm, def } = odds;
  if (p.trial?.realmId === realm.id && p.trial.nextDay > ctx.s.day) {
    ctx.say(`지난 실패의 여파가 남았다. ${p.trial.nextDay}일부터 다시 시도할 수 있다.`);
    return;
  }
  if (!secluded(ctx)) {
    ctx.say('폐관할 곳이 없다. 마을 객잔이나 본산에서 문을 걸어 잠가야 한다.');
    return;
  }
  const trial =
    p.trial?.realmId === realm.id ? p.trial : { realmId: realm.id, attempts: 0, nextDay: 0 };
  p.trial = trial;
  p.insight -= odds.insight;
  ctx.s.tick += def.ticks;
  ctx.s.record.trials.tried += 1;
  trial.attempts += 1;
  ctx.say(ctx.pickText(def.start, { name: p.name, realm: realm.name }, `bt.${realm.id}.start`));
  if (ctx.rng('growth').chance(odds.chance)) {
    ctx.say(
      ctx.pickText(def.success, { name: p.name, realm: realm.name }, `bt.${realm.id}.success`),
    );
    passWall(ctx, realm);
    return;
  }
  ctx.s.record.trials.failed += 1;
  trial.nextDay = ctx.s.day + def.cooldownDays;
  ctx.say(ctx.pickText(def.failure, { name: p.name, realm: realm.name }, `bt.${realm.id}.failure`));
  const [lo, hi] = def.failInjury;
  const amount = ctx.rng('growth').int(lo, hi);
  ctx.say(`(내상 +${amount})`);
  addInjury(ctx, amount, `${realm.name} 돌파 실패`);
}
