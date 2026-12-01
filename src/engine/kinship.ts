import { Rng } from '../core/rng.js';
import { clockText } from './clock.js';
import type { Ctx } from './context.js';
import { npcName, npcsHere } from './npc.js';
import { isHostileFaction } from './reputation.js';
import type { Npc } from './state.js';

const DISABLED = '혼인과 자녀 기능이 꺼져 있다.';

export function marriageBlock(ctx: Ctx, npc: Npc): string | null {
  const { s, c } = ctx;
  if (!c.balance.kinshipEnabled) return DISABLED;
  if (s.player.kinship.spouse) return '이미 혼인했다.';
  if (!npc.alive || npc.x !== s.player.x || npc.y !== s.player.y) return '지금 이곳에 없다.';
  if (isHostileFaction(ctx, npc.factionId)) return '적대 세력에 속해 있다.';
  const min = c.balance.kinship.marriageRelation;
  if (npc.relation < min) return `호감 ${npc.relation}/${min}. 대화로 친분을 쌓을 수 있다.`;
  return null;
}

export function marry(ctx: Ctx, index: number | null, confirm: boolean): void {
  if (!ctx.c.balance.kinshipEnabled) return ctx.say(DISABLED);
  const { s, c } = ctx;
  const spouse = s.player.kinship.spouse;
  if (spouse) return ctx.say(`배우자: ${spouse.name}. 자녀 명령으로 가문을 확인한다.`);
  const here = npcsHere(s);
  if (index === null) {
    ctx.say(`혼인에는 호감 ${c.balance.kinship.marriageRelation} 이상이 필요하다.`);
    ctx.say('혼인 [번호]로 조건을 보고 혼인 [번호] 확정으로 청한다.');
    if (!here.length) ctx.say('이곳에 혼인을 청할 인물이 없다.');
    here.forEach((npc, i) =>
      ctx.say(`${i + 1}. ${npc.name} · ${marriageBlock(ctx, npc) ?? '혼인을 청할 수 있다.'}`),
    );
    return;
  }
  const npc = here[index];
  if (!npc) return ctx.say('그런 인물 번호가 아니다. 혼인으로 이곳의 인물을 확인한다.');
  const block = marriageBlock(ctx, npc);
  if (block) return ctx.say(`${npc.name} · ${block}`);
  if (!confirm) return ctx.say(`${npc.name} · 호감 ${npc.relation}. 혼인 [번호] 확정으로 청한다.`);

  s.player.kinship.spouse = { npcId: npc.id, name: npc.name, marriedTick: s.tick };
  npc.met = true;
  s.tick += 1;
  ctx.say(ctx.worldText('marriage', { name: npc.name }), '자녀 명령으로 배우자와 자녀를 확인한다.');
}

export function childBlock(ctx: Ctx): string | null {
  const { s, c } = ctx;
  const { spouse, children } = s.player.kinship;
  const { maxChildren, childWaitDays } = c.balance.kinship;
  if (!c.balance.kinshipEnabled) return DISABLED;
  if (children.length >= maxChildren) return `자녀는 최대 ${maxChildren}명까지 맞이할 수 있다.`;
  if (!spouse) return '자녀를 맞이하려면 먼저 혼인해야 한다.';
  const partner = s.npcs.find((npc) => npc.id === spouse.npcId);
  if (!partner?.alive) return '배우자가 세상을 떠났다.';
  const since = Math.max(spouse.marriedTick, children.at(-1)?.bornTick ?? 0);
  const ready = since + childWaitDays * c.balance.ticksPerDay;
  if (s.tick < ready) return `자녀는 ${clockText(ready, c)}부터 맞이할 수 있다.`;
  if (partner.x !== s.player.x || partner.y !== s.player.y)
    return '배우자와 같은 곳에 있어야 한다.';
  return null;
}

export function showKinship(ctx: Ctx): void {
  const { spouse, children } = ctx.s.player.kinship;
  ctx.say(
    spouse
      ? `배우자: ${spouse.name} · ${clockText(spouse.marriedTick, ctx.c)}에 혼인`
      : '배우자가 없다.',
    children.length ? `자녀: ${children.map(({ name }) => name).join(' · ')}` : '자녀가 없다.',
    childBlock(ctx) ?? '자녀 확정으로 자녀를 맞이한다. 자녀는 다음 생애의 후손 후보가 된다.',
  );
}

export function welcomeChild(ctx: Ctx): void {
  const { s, c } = ctx;
  const block = childBlock(ctx);
  if (block) return ctx.say(block);
  const { spouse, children } = s.player.kinship;
  if (!spouse) return;
  let number = children.length + 1;
  while (children.some(({ id }) => id === `child_${number}`)) number += 1;
  const id = `child_${number}`;
  const rng = new Rng(Rng.hashSeed(`${s.seed}:kinship:${spouse.npcId}:${id}`));
  const name = npcName(rng, c);
  children.push({ id, name, bornTick: s.tick });
  s.tick += 1;
  ctx.say(ctx.worldText('childBorn', { name, spouse: spouse.name }));
}
