import { Rng } from '../core/rng.js';
import type { Manual } from '../content/schema.js';
import { getArt, getManual } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { gainArtExp, gainExp, gainInsight } from './growth.js';
import { addInjury } from './injury.js';
import type { Foe, ManualCopy } from './state.js';

/** 비급 단편을 얻는다. 같은 비급을 모으는 중이면 합친다. 위작 단편이 섞이면 사본 전체가 위작이 된다. */
export function giveFragments(ctx: Ctx, manualId: string, count: number, forged: boolean): void {
  const def = getManual(ctx.c, manualId);
  const list = ctx.s.player.manuals;
  let copy = list.find((m) => m.manualId === manualId && m.fragments < def.fragments);
  if (!copy) {
    copy = { manualId, fragments: 0, progress: 0, forged: false, knownForged: false };
    list.push(copy);
  }
  copy.fragments = Math.min(def.fragments, copy.fragments + count);
  copy.forged ||= forged;
  const done = copy.fragments >= def.fragments;
  ctx.say(
    `📜 비급 단편을 얻었다: ${def.name} (${copy.fragments}/${def.fragments})${done ? ' — 모두 모았다! (해독 [번호])' : ''}`,
  );
}

/** 이름 있는 무인을 쓰러뜨리면 그가 익힌 무공의 비급 단편이 나올 때가 있다 */
export function dropFragment(ctx: Ctx, foe: Foe): void {
  const candidates = ctx.c.manuals.filter((m) => foe.arts.includes(m.artId));
  if (candidates.length === 0) return;
  const rng = ctx.rng('combat');
  if (!rng.chance(ctx.c.balance.npcFragmentDropChance)) return;
  ctx.say(`${foe.name}의 품에서 낡은 책장이 떨어진다.`);
  giveFragments(ctx, rng.pick(candidates).id, 1, false);
}

function status(copy: ManualCopy, def: Manual): string {
  if (copy.knownForged) return '위작 판명';
  if (copy.fragments < def.fragments) return `단편 ${copy.fragments}/${def.fragments}`;
  if (copy.progress > 0) return `해독 중 ${Math.floor(copy.progress)}/${def.difficulty}`;
  return '해독 가능';
}

export function manualLines(ctx: Ctx): string[] {
  const list = ctx.s.player.manuals;
  if (list.length === 0) return ['지닌 비급이 없다.'];
  return [
    '지닌 비급 (해독 [번호] · 마을에서 감정 [번호])',
    ...list.map((m, i) => {
      const def = getManual(ctx.c, m.manualId);
      const art = getArt(ctx.c, def.artId);
      return `  ${i + 1}. ${def.name} [${art.style}] — ${status(m, def)}`;
    }),
  ];
}

/**
 * 해독: 시간을 들여 비급을 읽는다. 진척도가 난이도에 이르면 무공을 익힌다.
 * 위작이면 그 순간 기혈이 뒤틀린다(내상). 오성이 높으면 도중에 위작을 간파할 수 있다.
 * 시간이 흘렀으면 true.
 */
export function decode(ctx: Ctx, index: number): boolean {
  const p = ctx.s.player;
  const copy = p.manuals[index];
  if (!copy) {
    ctx.say(...manualLines(ctx));
    return false;
  }
  const def = getManual(ctx.c, copy.manualId);
  if (copy.fragments < def.fragments) {
    ctx.say(`${def.name}의 단편이 모자란다. (${copy.fragments}/${def.fragments})`);
    return false;
  }
  if (copy.knownForged) {
    ctx.say(`${def.name}은(는) 위작이다. 아궁이에 던져 넣었다.`);
    p.manuals.splice(index, 1);
    return false;
  }
  const b = ctx.c.balance;
  const rng = ctx.rng('growth');
  ctx.s.tick += b.trainTicks;
  const wis = p.baseStats.wis;
  if (copy.forged && rng.chance(wis * b.forgeryNoticePerWis)) {
    copy.knownForged = true;
    ctx.say(`${def.name}을(를) 읽어 내려가다 멈칫한다. 구결의 앞뒤가 맞지 않는다... 위작이다!`);
    return true;
  }
  const insightUsed = Math.min(p.insight, 2);
  p.insight -= insightUsed;
  const gain = (b.decodeBaseProgress + wis * b.decodeProgressPerWis) * (0.8 + rng.next() * 0.4);
  copy.progress += gain + insightUsed * b.insightToArtExp;
  if (copy.progress < def.difficulty) {
    ctx.say(
      `${def.name}을(를) 한 줄 한 줄 짚어 간다. (해독 ${Math.floor(copy.progress)}/${def.difficulty})`,
    );
    return true;
  }
  p.manuals.splice(index, 1);
  if (copy.forged) {
    ctx.say(`${def.name}의 구결대로 기를 돌린 순간, 내력이 엉뚱한 곳으로 치닫는다! 위작이었다.`);
    ctx.narrate('qiDeviation');
    addInjury(ctx, b.forgeryInjury, '위작 비급');
    return true;
  }
  learnArt(ctx, def.artId, `${def.name}을(를) 끝까지 해독했다.`);
  const g = ctx.c.balance.insightGain.manualDone;
  if (g > 0) {
    gainInsight(ctx, g, 'manual');
    ctx.say(`구결을 곱씹는 사이 무공 전반의 이치가 조금 트였다. (깨달음 +${g})`);
  }
  return true;
}

/** 무공을 새로 익힌다. 이미 익혔다면 숙련도로 돌려받는다. */
export function learnArt(ctx: Ctx, artId: string, prefix: string): void {
  const art = getArt(ctx.c, artId);
  const p = ctx.s.player;
  if (p.arts.some((a) => a.id === artId)) {
    ctx.say(`${prefix} 이미 아는 ${art.name}이지만 새로운 묘리를 깨닫는다.`);
    gainArtExp(ctx, artId, ctx.c.balance.artExpPerStage * 2);
    return;
  }
  p.arts.push({ id: artId, stage: 1, exp: 0 });
  ctx.say(`★ ${prefix} 【${art.name}】(${art.style})을(를) 익혔다!`);
  gainExp(ctx, art.tier * 3);
}

function town(ctx: Ctx) {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (site?.kind !== 'town') {
    ctx.say('마을에서만 할 수 있다.');
    return null;
  }
  return site;
}

/** 감정: 은자를 내고 비급의 진위를 가린다 */
export function appraise(ctx: Ctx, index: number): void {
  if (!town(ctx)) return;
  const p = ctx.s.player;
  const copy = p.manuals[index];
  if (!copy) return ctx.say(...manualLines(ctx));
  const price = ctx.c.balance.appraisePrice;
  if (p.silver < price) return ctx.say(`감정 값이 모자란다. (필요 ${price}냥)`);
  p.silver -= price;
  const def = getManual(ctx.c, copy.manualId);
  if (copy.forged) {
    copy.knownForged = true;
    ctx.say(`서생이 혀를 찬다. "${def.name}? 그럴듯하게 베껴 쓴 가짜요." (-${price}냥)`);
  } else ctx.say(`서생이 고개를 끄덕인다. "${def.name}, 틀림없는 진본이오." (-${price}냥)`);
}

/** 이번 주 이 마을 서책 노점의 물건. 시드·마을·주(週)로 결정되므로 상태에 저장하지 않는다. */
export function bookstallStock(ctx: Ctx, siteId: string): Manual[] {
  const week = Math.floor(ctx.s.day / ctx.c.balance.questRefreshDays);
  const rng = new Rng(ctx.s.seed).fork(`bookstall:${siteId}:${week}`);
  const pool = ctx.c.manuals.filter((m) => m.price > 0);
  const stock: Manual[] = [];
  for (let i = 0; i < ctx.c.balance.bookstallSize && pool.length > 0; i++) {
    const m = rng.pick(pool);
    stock.push(m);
    pool.splice(pool.indexOf(m), 1);
  }
  return stock;
}

export function bookstall(ctx: Ctx): void {
  const site = town(ctx);
  if (!site) return;
  const stock = bookstallStock(ctx, site.id);
  ctx.say(
    '서책 노점 — 진본인지는 장담 못 한다고 노점상이 웃는다. (서책구매 [번호])',
    ...stock.map((m, i) => `  ${i + 1}. ${m.name} 단편 1장 — ${m.price}냥 · ${m.description}`),
  );
}

export function buyBook(ctx: Ctx, index: number): void {
  const site = town(ctx);
  if (!site) return;
  const m = bookstallStock(ctx, site.id)[index];
  if (!m) return bookstall(ctx);
  const p = ctx.s.player;
  if (p.silver < m.price) return ctx.say(`은자가 모자란다. (필요 ${m.price}냥)`);
  p.silver -= m.price;
  ctx.say(`${m.name} 단편을 샀다. (-${m.price}냥)`);
  giveFragments(ctx, m.id, 1, ctx.rng('growth').chance(ctx.c.balance.bookstallForgeryChance));
}
