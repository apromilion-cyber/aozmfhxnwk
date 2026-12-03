import { getArt, realmFor } from '../content/lookup.js';
import type { Ctx } from './context.js';
import { NPC_GRUDGE_THRESHOLD, npcRealmIndex, npcsHere } from './npc.js';
import { isHostileFaction } from './reputation.js';
import type { Npc } from './state.js';

const DISABLED = '제자 기능이 꺼져 있다.';

export function canTakeDisciple(ctx: Pick<Ctx, 's' | 'c'>): boolean {
  const { c, s } = ctx;
  const minRealm = c.realms.find((r) => r.id === c.balance.disciples.minRealm);
  return c.balance.disciplesEnabled && !!minRealm && s.player.exp >= minRealm.expRequired;
}

export function discipleBlock(ctx: Ctx, npc: Npc): string | null {
  const { c, s } = ctx;
  const b = c.balance.disciples;
  if (!c.balance.disciplesEnabled) return DISABLED;
  if (!canTakeDisciple(ctx)) {
    const min = c.realms.find((r) => r.id === b.minRealm)?.name;
    return `${min} 경지부터 제자를 들일 수 있다.`;
  }
  if (!npc.alive || npc.x !== s.player.x || npc.y !== s.player.y) return '지금 이곳에 없다.';
  const { disciples, master, exp } = s.player;
  if (disciples.some(({ npcId }) => npcId === npc.id)) return '이미 사제의 연을 맺었다.';
  if (disciples.length >= b.maxDisciples)
    return `한 생애에 제자를 최대 ${b.maxDisciples}명 들일 수 있다.`;
  if (master?.npcId === npc.id) return '내가 모시는 사부다.';
  if (isHostileFaction(ctx, npc.factionId)) return '적대 세력에 속해 있다.';
  if (npcRealmIndex(npc, c) >= c.realms.indexOf(realmFor(c, exp)))
    return '나보다 낮은 경지여야 한다.';
  if (npc.relation < b.minRelation)
    return `호감 ${npc.relation}/${b.minRelation}. 대화로 친분을 쌓을 수 있다.`;
  return null;
}

export function discipleRoster(ctx: Ctx): string[] {
  const { s, c } = ctx;
  return s.player.disciples.map((disciple, i) => {
    const npc = s.npcs.find(({ id }) => id === disciple.npcId);
    const where = npc?.alive ? `(${npc.x}, ${npc.y})` : '세상을 떠났다';
    const arts = disciple.artIds.map(
      (id) => c.martialArts.find((art) => art.id === id)?.name ?? id,
    );
    return `  ${i + 1}. ${disciple.name} · ${where} · 전수 ${arts.join('·') || '없음'}`;
  });
}

export function takeDisciple(ctx: Ctx, index: number | null, confirm: boolean): void {
  const { s, c } = ctx;
  if (index === null) {
    const roster = discipleRoster(ctx);
    ctx.say(...(roster.length ? ['문하의 제자', ...roster] : ['아직 들인 제자가 없다.']));
    if (!c.balance.disciplesEnabled) return ctx.say(DISABLED);
    ctx.say(
      '제자 [인물 번호]로 조건을 보고 제자 [인물 번호] 확정으로 들인다.',
      '전수 [제자 번호]로 가르칠 무공을 확인한다.',
    );
    return;
  }
  const npc = npcsHere(s)[index];
  if (!npc) return ctx.say('그런 인물 번호가 아니다. 보기로 이곳의 인물을 확인한다.');
  const block = discipleBlock(ctx, npc);
  if (block) return ctx.say(`${npc.name} · ${block}`);
  if (!confirm)
    return ctx.say(`${npc.name} · 호감 ${npc.relation}. 제자 [인물 번호] 확정으로 들인다.`);
  s.player.disciples.push({ npcId: npc.id, name: npc.name, acceptedTick: s.tick, artIds: [] });
  npc.met = true;
  s.tick += c.balance.disciples.actionTicks;
  ctx.say(
    ctx.worldText('discipleAccepted', { name: npc.name }),
    '전수 [제자 번호]로 무공을 확인한다.',
  );
}

export function teachingArts(ctx: Ctx) {
  return ctx.s.player.arts
    .filter(({ stage }) => stage >= ctx.c.balance.disciples.minArtStage)
    .map(({ id }) => getArt(ctx.c, id))
    .filter(({ power, id }) => power > 0 && id !== 'bare_hand');
}

export function teachingBlock(ctx: Ctx, index: number): string | null {
  const { s, c } = ctx;
  if (!c.balance.disciplesEnabled) return DISABLED;
  const disciple = s.player.disciples[index];
  if (!disciple) return '그런 제자 번호가 아니다. 제자 명령으로 문하의 인물을 확인한다.';
  const npc = s.npcs.find(({ id }) => id === disciple.npcId);
  if (!npc?.alive) return `${disciple.name}은(는) 세상을 떠났다.`;
  if (npc.x !== s.player.x || npc.y !== s.player.y)
    return '제자와 같은 곳에 있어야 전수할 수 있다.';
  if (npc.relation <= NPC_GRUDGE_THRESHOLD || isHostileFaction(ctx, npc.factionId))
    return '제자가 등을 돌려 무공을 전수할 수 없다.';
  if (disciple.artIds.length >= c.balance.disciples.maxArts)
    return `한 제자에게 무공을 최대 ${c.balance.disciples.maxArts}종 전수할 수 있다.`;
  return null;
}

export function teach(ctx: Ctx, index: number | null, artIndex: number | null): void {
  if (index === null) return ctx.say('전수 [제자 번호] [무공 번호]', ...discipleRoster(ctx));
  const block = teachingBlock(ctx, index);
  if (block) return ctx.say(block);
  const { s, c } = ctx;
  const disciple = s.player.disciples[index];
  const npc = s.npcs.find(({ id }) => id === disciple?.npcId);
  if (!disciple || !npc) return;
  const arts = teachingArts(ctx);
  if (artIndex === null) {
    if (!arts.length)
      return ctx.say(`${c.balance.disciples.minArtStage}성 이상 익힌 초식 무공이 필요하다.`);
    return ctx.say(
      `${disciple.name}에게 전수할 무공`,
      ...arts.map(
        ({ id, name }, i) =>
          `  ${i + 1}. ${name}${disciple.artIds.includes(id) ? ' · 이미 전수함' : ''}`,
      ),
      '전수 [제자 번호] [무공 번호]로 가르친다.',
    );
  }
  const art = arts[artIndex];
  if (!art) return ctx.say('전수할 수 없는 무공 번호다. 전수 [제자 번호]로 무공을 확인한다.');
  if (disciple.artIds.includes(art.id)) return ctx.say(`이미 ${art.name}을(를) 전수했다.`);
  disciple.artIds.push(art.id);
  npc.artId = art.id;
  npc.taughtArts = [...new Set([...(npc.taughtArts ?? []), art.id])];
  s.tick += c.balance.disciples.actionTicks;
  ctx.say(ctx.worldText('discipleTaught', { name: npc.name, art: art.name }));
}
