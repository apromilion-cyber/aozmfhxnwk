/** 혼인과 자녀 (M17.4): `혼인 [번호] [확정]`, 자정의 자녀 출생. */
import type { Ctx } from './context.js';
import { NPC_GRUDGE_THRESHOLD, npcLabel, npcsHere } from './npc.js';
import type { Npc } from './state.js';

type MarryBlock = 'away' | 'married' | 'grudge' | 'affinity' | 'silver';

/** 플레이어(와 나중의 봇)가 함께 쓰는 혼인 판정 */
export function marryBlock(ctx: Ctx, npc: Npc): MarryBlock | null {
  const f = ctx.c.balance.family;
  const p = ctx.s.player;
  if (!npc.alive || npc.x !== p.x || npc.y !== p.y) return 'away';
  // shortcut: 배우자가 죽어도 재혼은 막는다(이혼·재혼은 비목표) — 재혼을 열 때 살아 있는 배우자만 보기
  if (p.spouse) return 'married';
  if (npc.relation <= NPC_GRUDGE_THRESHOLD) return 'grudge';
  if (npc.relation < f.marryRelation) return 'affinity';
  if (p.silver < f.marrySilver) return 'silver';
  return null;
}

function blockText(ctx: Ctx, npc: Npc): string {
  const f = ctx.c.balance.family;
  switch (marryBlock(ctx, npc)) {
    case 'away':
      return '지금 이곳에 없다.';
    case 'married':
      return `이미 ${ctx.s.player.spouse?.name}와(과) 부부다.`;
    case 'grudge':
      return '원한을 품은 인물이다.';
    case 'affinity':
      return `관계 ${npc.relation}/${f.marryRelation}. 아직 그만큼 가깝지 않다.`;
    case 'silver':
      return `예물 ${f.marrySilver}냥이 필요하다.`;
    case null:
      return '혼인을 청할 수 있다.';
  }
}

function terms(ctx: Ctx): string {
  const f = ctx.c.balance.family;
  return `관계 ${f.marryRelation} 이상 · 예물 ${f.marrySilver}냥 · 혼인 뒤 ${f.childEvery}일마다 자녀(최대 ${f.maxChildren}) · 배우자는 착수금·보수 없이 동행한다.`;
}

export function marry(ctx: Ctx, index: number | null, confirm: boolean): void {
  const here = npcsHere(ctx.s);
  if (index === null) {
    ctx.say(terms(ctx), '혼인 [번호]로 조건을 보고 혼인 [번호] 확정으로 청한다.');
    if (!here.length) ctx.say('이곳에 인연을 맺을 인물이 없다.');
    here.forEach((npc, i) => ctx.say(`${i + 1}. ${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`));
    return;
  }
  const npc = here[index];
  if (!npc) return ctx.say('그런 인물 번호가 아니다. 혼인으로 이곳의 인물을 확인한다.');
  if (!confirm || marryBlock(ctx, npc)) {
    ctx.say(`${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`, terms(ctx));
    if (!confirm && !marryBlock(ctx, npc)) ctx.say('되돌릴 수 없다. 혼인 [번호] 확정으로 맺는다.');
    return;
  }
  const p = ctx.s.player;
  p.silver -= ctx.c.balance.family.marrySilver;
  p.spouse = { npcId: npc.id, name: npc.name, sinceDay: ctx.s.day };
  npc.met = true;
  ctx.say(ctx.worldText('married', { name: npc.name }));
}

/** 자정: 배우자가 살아 있으면 childEvery일마다 자녀가 태어난다 (난수 없이 날짜로만 정한다) */
export function dailyFamily(ctx: Ctx): void {
  const p = ctx.s.player;
  const f = ctx.c.balance.family;
  const spouse = p.spouse && ctx.s.npcs.find((n) => n.id === p.spouse?.npcId && n.alive);
  if (!spouse || p.children.length >= f.maxChildren) return;
  const last = p.children.at(-1)?.bornDay ?? p.spouse!.sinceDay;
  if (ctx.s.day - last < f.childEvery) return;
  const family = [...(ctx.s.run.lineage?.family ?? p.name)][0] ?? '';
  // shortcut: 이름은 서술 스트림 템플릿으로 고른다, 형제 이름이 겹칠 수 있음 — 겹침이 보이면 다시 뽑기
  const child = ctx.worldText('childName', { family });
  p.children.push({ name: child, bornDay: ctx.s.day });
  ctx.say(ctx.worldText('childBorn', { child, spouse: spouse.name }));
}
