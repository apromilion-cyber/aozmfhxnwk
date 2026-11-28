/**
 * 심법 (M15.3): 익힌 내공 무공 가운데 성질(양강·음유·중정)이 있는 것을 주 심법으로 운용한다.
 * 초식과의 궁합이 위력(`character.ts`의 `heartMultiplier`)과 상극 초식의 내상 위험을 정한다.
 * 바꾸는 데 시간이 들지 않는다. 궁합은 무공 목록·초식 목록·위협도 설명에 글로 나온다.
 */
import type { Content, MartialArt } from '../content/schema.js';
import { getArt } from '../content/lookup.js';
import { AFFINITY_MARK, AFFINITY_WORD, attackArts, heartArt } from './character.js';
import type { Ctx } from './context.js';
import type { Player } from './state.js';

const NATURE_NOTE = '양강↔음유는 상극, 중정은 어디에나 무난하다';

/** 주 심법으로 운용할 수 있는 무공 (익힌 순서) */
export function heartOptions(p: Player, c: Content): MartialArt[] {
  return p.arts.map((a) => getArt(c, a.id)).filter((a) => a.style === '내공' && !!a.nature);
}

/** 이 심법을 운용하면 초식들이 어떻게 어울리는가 (같은 성질·상극 수) */
function fitSummary(p: Player, c: Content, heart: MartialArt): string {
  let match = 0;
  let clash = 0;
  for (const { art } of attackArts(p, c)) {
    if (!art.nature || !heart.nature) continue;
    if (art.nature === heart.nature) match++;
    else if (art.nature !== '중정' && heart.nature !== '중정') clash++;
  }
  return `초식 ${AFFINITY_MARK.match}${match} · ${AFFINITY_MARK.clash}${clash}`;
}

export function heartLines(ctx: Ctx): string[] {
  const p = ctx.s.player;
  const options = heartOptions(p, ctx.c);
  const cur = heartArt(p, ctx.c);
  if (!options.length)
    return ['운용할 심법이 없다. 성질(양강·음유·중정)이 있는 내공 무공을 익혀야 한다.'];
  return [
    `주 심법: ${cur ? `${cur.name}[${cur.nature}]` : '없음'} (${NATURE_NOTE})`,
    ...options.map(
      (a, i) =>
        `  ${i + 1}. ${a.name}[${a.nature}]${a.id === cur?.id ? ' · 운용 중' : ''} — ${fitSummary(p, ctx.c, a)}`,
    ),
    `(${AFFINITY_MARK.match} ${AFFINITY_WORD.match}: 위력이 오른다 · ${AFFINITY_MARK.clash} ${AFFINITY_WORD.clash}: 위력이 줄고 펼칠 때 내상 위험)`,
    '바꾸려면: 심법 [번호]',
  ];
}

/** 주 심법 운용: 번호로 고른다 (이미 운용 중이면 거둔다) */
export function setHeart(ctx: Ctx, index: number): void {
  const p = ctx.s.player;
  const art = heartOptions(p, ctx.c)[index];
  if (!art) {
    ctx.say(...heartLines(ctx));
    return;
  }
  if (p.heart === art.id) {
    p.heart = null;
    ctx.say(`${art.name}의 운용을 거둔다. 기운이 단전에 고요히 가라앉는다.`);
    return;
  }
  p.heart = art.id;
  ctx.say(
    `${art.name}을(를) 주 심법으로 운용한다. 기운이 ${art.nature}의 결을 따라 돈다.`,
    `  ${fitSummary(p, ctx.c, art)}`,
  );
}
