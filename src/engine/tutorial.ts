import type { TutorialTrigger } from '../content/schema.js';
import { openWalls, realmWall } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import { maxHp } from './character.js';
import { dayOf } from './clock.js';
import type { Ctx } from './context.js';
import { currentDanger } from './encounter.js';

/**
 * 첫 생애 안내: 상황이 처음 벌어졌을 때 짧은 설명을 한 번씩 보여 준다.
 * 안내는 시간을 쓰지 않고 난수도 쓰지 않는다 (게임 결과에 영향 없음).
 * 한 번의 step 에는 안내를 하나만 띄워 화면이 넘치지 않게 한다.
 */

type Check = (ctx: Ctx) => boolean;

const CHECKS: Record<TutorialTrigger, Check> = {
  start: () => true,
  town: (ctx) => siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.kind === 'town',
  hq: (ctx) => siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.kind === 'hq',
  combat: (ctx) => ctx.s.status === 'combat',
  danger: (ctx) => currentDanger(ctx) >= ctx.c.balance.tutorialDanger,
  lowHp: (ctx) => {
    const p = ctx.s.player;
    return p.hp > 0 && p.hp <= maxHp(p, ctx.c) * ctx.c.balance.tutorialLowHp;
  },
  victory: (ctx) => ctx.s.record.kills > 0 && ctx.s.status === 'exploring',
  event: (ctx) => ctx.s.status === 'event',
  injury: (ctx) => ctx.s.player.injury > 0,
  manual: (ctx) => ctx.s.player.manuals.length > 0,
  day5: (ctx) => dayOf(ctx.s.tick, ctx.c) > 5,
  road: (ctx) => {
    const k = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.kind;
    return k === 'gate' || k === 'station' || k === 'ferry';
  },
  group: (ctx) =>
    ctx.s.status === 'combat' && (ctx.s.combat?.enemies.filter((e) => e.hp > 0).length ?? 0) > 1,
  companion: (ctx) => ctx.s.player.companions.length > 0,
  wall: (ctx) => !!realmWall(ctx.c, ctx.s.player.exp, openWalls(ctx.s.player.flags)),
  sect: (ctx) => !!ctx.s.ownSect,
  chronicle: (ctx) => ctx.s.era.chronicle,
};

export const TUTORIAL_PREFIX = '[안내]';

/** step 끝에서 호출: 조건이 맞는 첫 안내 하나를 띄운다 */
export function tutorialHints(ctx: Ctx): void {
  const t = ctx.s.tutorial;
  if (!t.on || ctx.s.status === 'dead' || ctx.s.status === 'ended') return;
  const tip = ctx.c.tutorial.find((x) => !t.seen.includes(x.id) && CHECKS[x.trigger](ctx));
  if (!tip) return;
  t.seen.push(tip.id);
  ctx.say('', ...tip.lines.map((l) => `${TUTORIAL_PREFIX} ${l}`));
}

/** 안내 명령: 켜기/끄기, 인자가 없으면 상태 */
export function tutorialCommand(ctx: Ctx, on: boolean | null): void {
  const t = ctx.s.tutorial;
  const left = ctx.c.tutorial.filter((x) => !t.seen.includes(x.id)).length;
  if (on === null) {
    return ctx.say(
      `안내: ${t.on ? '켜짐' : '꺼짐'} · 아직 보지 않은 안내 ${left}개`,
      '안내 켜기 · 안내 끄기',
    );
  }
  t.on = on;
  ctx.say(on ? `안내를 켰다. (남은 안내 ${left}개)` : '안내를 껐다. 다시 보려면 안내 켜기.');
}
