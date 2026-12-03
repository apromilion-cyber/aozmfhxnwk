import type { Content } from '../content/schema.js';
import { getFaction } from '../content/lookup.js';
import { startCombat } from './combat.js';
import { isCompanion } from './companions.js';
import { gainInsight } from './growth.js';
import type { Ctx } from './context.js';
import { dialogueMenu, dialogueTopics, discuss } from './dialogue.js';
import { formerDiscipleTitle } from './former-disciples.js';
import {
  NPC_GRUDGE_THRESHOLD,
  npcFoe,
  npcLabel,
  npcRealmIndex,
  npcsHere,
  npcWeapon,
} from './npc.js';
import { isHostileFaction, repLabel } from './reputation.js';
import type { GameState } from './state.js';

export function npcListLines(s: GameState, c: Content): string[] {
  const here = npcsHere(s);
  if (here.length === 0) return [];
  const actions = c.balance.companionsEnabled ? ' · 동행 [번호]' : '';
  const marriage = c.balance.kinshipEnabled && !s.player.kinship.spouse ? ' · 혼인 [번호]' : '';
  return [
    `이곳의 인물 (대화 [번호] [화제 선택] · 도전 [번호] · 사사 [번호]${actions}${marriage})`,
    ...here.flatMap((n, i) => {
      if (i >= 8 && !n.formerDisciple) return [];
      const realm = c.realms[npcRealmIndex(n, c)]?.name ?? '';
      const weapon = npcWeapon(n, c);
      const master = s.player.master?.npcId === n.id ? ' · 나의 사부' : '';
      const spouse = s.player.kinship.spouse?.npcId === n.id ? ' · 배우자' : '';
      const disciple = s.player.disciples.some(({ npcId }) => npcId === n.id) ? ' · 나의 제자' : '';
      const former = formerDiscipleTitle(s, n);
      const ally =
        c.balance.companionsEnabled && s.player.companions.some((member) => member.npcId === n.id)
          ? ' · 동행 중'
          : '';
      return [
        `  ${i + 1}. ${npcLabel(n, c)} · ${realm}${weapon ? ` · ${weapon}` : ''}${master}${ally}${spouse}${disciple}${former ? ` · ${former}` : ''}${n.met ? ` · 관계 ${repLabel(n.relation)}` : ''}`,
      ];
    }),
  ];
}

const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/** 대화: 관계를 쌓고 소문을 듣는다. 관계가 깊어지면 한 수 가르침을 받는다. */
export function talk(ctx: Ctx, index: number, topicIndex?: number): void {
  const npc = npcsHere(ctx.s)[index];
  if (!npc) return ctx.say('그런 사람은 없다.');
  const topics = dialogueTopics(npc, ctx.c);
  const topic = topicIndex === undefined ? undefined : topics[topicIndex];
  if (topicIndex !== undefined && !topic)
    return ctx.say('그런 화제는 없다.', ...dialogueMenu(topics));
  npc.met = true;
  const factionRep = ctx.s.factions.find((f) => f.id === npc.factionId)?.playerRep ?? 0;
  const mood = npc.relation + factionRep / 2 + ctx.s.player.virtue * npc.honor * 0.3;

  if (
    !isCompanion(ctx, npc.id) &&
    (isHostileFaction(ctx, npc.factionId) || npc.relation <= NPC_GRUDGE_THRESHOLD)
  ) {
    ctx.say(ctx.worldText('greetHostile', { name: npc.name }));
    if (npc.temper > 0.4) startCombat(ctx, npcFoe(npc, ctx.c));
    return;
  }
  if (topic) return discuss(ctx, npc, topic);
  ctx.say(ctx.worldText(mood >= 20 ? 'greetFriendly' : 'greetNeutral', { name: npc.name }));

  const before = npc.relation;
  npc.relation = clamp(npc.relation + (npc.relation < 30 ? 6 : 2));
  // 소문 하나
  const rumor = ctx.s.rumors.at(
    -1 - ctx.rng('narration').int(0, Math.min(4, ctx.s.rumors.length - 1)),
  );
  if (rumor) ctx.say(`  "${rumor.text}"`);
  // 관계가 처음으로 깊어지면, 경지가 높고 협의 있는 이는 한 수 가르쳐 준다
  const mentor = npcRealmIndex(npc, ctx.c) >= 2 && npc.honor > 0;
  if (before < 30 && npc.relation >= 30 && mentor) {
    gainInsight(ctx, 4, 'talk');
    ctx.say(`${npc.name}이(가) 무리(武理) 한 자락을 일러 준다. (깨달음 +4)`);
  }
  ctx.say(...dialogueMenu(topics));
  ctx.s.tick += 1;
}

/** 도전: 생사를 건 결투를 청한다 */
export function challenge(ctx: Ctx, index: number): void {
  const npc = npcsHere(ctx.s)[index];
  if (!npc) return ctx.say('그런 사람은 없다.');
  if (isCompanion(ctx, npc.id)) return ctx.say('동행 중인 인물이다. 작별한 뒤 도전할 수 있다.');
  npc.met = true;
  npc.relation = -100;
  const side = npc.factionId ? ` ${getFaction(ctx.c, npc.factionId).name}의 이름을 걸고` : '';
  ctx.say(`${npc.name}에게 도전장을 내민다.${side} 상대가 무기를 뽑는다!`);
  startCombat(ctx, npcFoe(npc, ctx.c));
}
