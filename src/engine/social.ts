import type { Content, Topic } from '../content/schema.js';
import type { TalkTopic } from './commands.js';
import { postRequest } from './quests.js';
import { getFaction } from '../content/lookup.js';
import { startNpcFight } from './story-group.js';
import { isCompanion } from './companions.js';
import { gainInsight } from './growth.js';
import { remember } from './bonds.js';
import type { Ctx } from './context.js';
import {
  NPC_GRUDGE_THRESHOLD,
  npcArchetype,
  npcLabel,
  npcRealmIndex,
  npcsHere,
  npcWeapon,
} from './npc.js';
import { isHostileFaction, repLabel } from './reputation.js';
import type { GameState, Npc } from './state.js';

export function npcListLines(s: GameState, c: Content): string[] {
  const here = npcsHere(s);
  if (here.length === 0) return [];
  const actions = c.balance.companionsEnabled ? ' · 동행 [번호]' : '';
  return [
    `이곳의 인물 (대화 [번호] · 도전 [번호] · 사사 [번호]${actions})`,
    ...here.slice(0, 8).map((n, i) => {
      const realm = c.realms[npcRealmIndex(n, c)]?.name ?? '';
      const weapon = npcWeapon(n, c);
      const master = s.player.master?.npcId === n.id ? ' · 나의 사부' : '';
      const ally =
        c.balance.companionsEnabled && s.player.companions.some((member) => member.npcId === n.id)
          ? ' · 동행 중'
          : '';
      const kind = npcArchetype(s.seed, n, c);
      return `  ${i + 1}. ${npcLabel(n, c)}${kind ? ` · ${kind.name}` : ''} · ${realm}${weapon ? ` · ${weapon}` : ''}${master}${ally}${n.met ? ` · 관계 ${repLabel(n.relation)}` : ''}`;
    }),
  ];
}

const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/** 대화: 관계를 쌓고 소문을 듣는다. 관계가 깊어지면 한 수 가르침을 받는다. 화제(M17.3)를 고르면 소문·부탁·비밀 */
export function talk(ctx: Ctx, index: number, topic?: TalkTopic): void {
  const npc = npcsHere(ctx.s)[index];
  if (!npc) return ctx.say('그런 사람은 없다.');
  npc.met = true;
  const factionRep = ctx.s.factions.find((f) => f.id === npc.factionId)?.playerRep ?? 0;
  const mood = npc.relation + factionRep / 2 + ctx.s.player.virtue * npc.honor * 0.3;

  if (
    !isCompanion(ctx, npc.id) &&
    (isHostileFaction(ctx, npc.factionId) || npc.relation <= NPC_GRUDGE_THRESHOLD)
  ) {
    ctx.say(ctx.worldText('greetHostile', { name: npc.name }));
    if (npc.temper > 0.4) startNpcFight(ctx, npc, 'brawl');
    return;
  }
  const kind = npcArchetype(ctx.s.seed, npc, ctx.c);
  const greet = mood >= 20 ? 'greetFriendly' : 'greetNeutral';
  ctx.say(
    kind
      ? ctx.pickText(kind[greet], { name: npc.name }, `archetype.${kind.id}.${greet}`)
      : ctx.worldText(greet, { name: npc.name }),
  );

  const before = npc.relation;
  npc.relation = clamp(npc.relation + (npc.relation < 30 ? 6 : 2));
  if (topic === 'request' || topic === 'secret') askTopic(ctx, npc, index, topic);
  else {
    if (topic === 'rumor' && ctx.s.rumors.length === 0)
      ctx.say(`${npc.name}도 아직 들은 소문이 없다고 한다.`);
    else if (topic === 'rumor') ctx.say(topicLine(ctx, npc, pickTopic(ctx, npc, 'rumor')));
    // 소문 하나
    const rumor = ctx.s.rumors.at(
      -1 - ctx.rng('narration').int(0, Math.min(4, ctx.s.rumors.length - 1)),
    );
    if (rumor) ctx.say(`  "${rumor.text}"`);
    // M19.3: 이어 온 강호의 인물은 연표의 옛일도 꺼낸다 (새 강호는 연표가 없어 난수를 쓰지 않는다)
    const past = (ctx.s.era.history ?? []).filter((h) => h.year < ctx.s.era.year); // 올해 일은 옛일이 아니다
    if (topic === 'rumor' && past.length) {
      const h = ctx.rng('narration').pick(past);
      ctx.say(
        ctx.worldText('chronicleTalk', {
          name: npc.name,
          year: String(h.year),
          ago: String(ctx.s.era.year - h.year),
          text: h.text,
        }),
      );
    }
    if (!topic) ctx.say(`(화제: 대화 ${index + 1} 소문 · 부탁 · 비밀)`);
  }
  // 관계가 처음으로 깊어지면, 경지가 높고 협의 있는 이는 한 수 가르쳐 준다
  const mentor = npcRealmIndex(npc, ctx.c) >= 2 && npc.honor > 0;
  if (before < 30 && npc.relation >= 30)
    remember(ctx, npc, 'favor', ctx.c.balance.bonds.talkFavor, '말벗이 되어 주었다');
  if (before < 30 && npc.relation >= 30 && mentor) {
    gainInsight(ctx, 4, 'talk');
    ctx.say(`${npc.name}이(가) 무리(武理) 한 자락을 일러 준다. (깨달음 +4)`);
  }
  ctx.s.tick += 1;
}

/** 인물 협의에 맞는 화제 (없으면 그 종류 전체에서), `encounter` 스트림 */
function pickTopic(ctx: Ctx, npc: Npc, kind: Topic['kind']): Topic {
  const all = ctx.c.topics.filter((t) => t.kind === kind);
  const fit = all.filter((t) => !t.honor || (npc.honor >= t.honor[0] && npc.honor <= t.honor[1]));
  const pool = fit.length ? fit : all;
  return pool[ctx.rng('encounter').int(0, pool.length - 1)] as Topic;
}

const topicLine = (ctx: Ctx, npc: Npc, t: Topic) =>
  ctx.pickText(t.text, { name: npc.name, player: ctx.s.player.name }, `topic.${t.id}`);

/** 부탁·비밀: 관계가 모자라면 거절, 부탁은 의뢰로, 비밀은 인물마다 한 번 */
function askTopic(ctx: Ctx, npc: Npc, index: number, topic: 'request' | 'secret'): void {
  const t = ctx.c.balance.talk;
  const p = ctx.s.player;
  const need = topic === 'request' ? t.requestRelation : t.secretRelation;
  if (npc.relation < need) return ctx.say(ctx.worldText('topicRefuse', { name: npc.name }));
  if (topic === 'request') {
    if (p.quests.some((q) => q.fromNpcId === npc.id))
      return ctx.say(`${npc.name}이(가) 웃는다. "지난번 부탁부터 들어주시오."`);
    if (p.quests.length >= ctx.c.balance.maxActiveQuests)
      return ctx.say(
        `맡은 의뢰가 이미 ${ctx.c.balance.maxActiveQuests}개다. 부탁을 더 받을 수 없다.`,
      );
    const ev = pickTopic(ctx, npc, 'request');
    const q = postRequest(ctx, npc, ev);
    if (!q) return ctx.say(`${npc.name}이(가) 고개를 젓는다. "지금은 부탁할 일이 없소."`);
    p.quests.push(q);
    ctx.say(topicLine(ctx, npc, ev));
    const deadline = q.deadlineDay !== null ? ` (기한 ${q.deadlineDay + 1}일째까지)` : '';
    return ctx.say(`의뢰를 맡았다: ${q.title}${deadline}`);
  }
  const flag = `secret:${npc.id}`;
  if (p.flags.includes(flag))
    return ctx.say(`${npc.name}에게서 더 들을 비밀은 없다. (대화 ${index + 1} 소문)`);
  const ev = pickTopic(ctx, npc, 'secret');
  p.flags.push(flag);
  ctx.say(topicLine(ctx, npc, ev));
  const silver = ev.silver
    ? ctx.rng('encounter').int(ev.silver[0], Math.max(ev.silver[0], ev.silver[1]))
    : 0;
  p.silver += silver;
  if (ev.insight) gainInsight(ctx, ev.insight, 'talk');
  const gains = [silver ? `은자 +${silver}냥` : '', ev.insight ? `깨달음 +${ev.insight}` : ''];
  if (gains.some(Boolean)) ctx.say(`(${gains.filter(Boolean).join(' · ')})`);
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
  startNpcFight(ctx, npc, 'duel');
}
