import { getArt } from '../content/lookup.js';
import type { Content, DialogueTopic } from '../content/schema.js';
import { siteAt, steps, zoneAt } from '../world/generate.js';
import type { Vars, Variant } from '../core/template.js';
import type { Ctx } from './context.js';
import { acceptedQuestLine, takeQuest } from './quests.js';
import type { Npc } from './state.js';

export function dialogueTopics(npc: Npc, c: Content): DialogueTopic[] {
  return c.dialogue.filter(
    (topic) =>
      !topic.factions || (npc.factionId !== null && topic.factions.includes(npc.factionId)),
  );
}

export function dialogueMenu(topics: readonly DialogueTopic[]): string[] {
  if (!topics.length) return [];
  return [
    '화제 (대화 [인물 번호] [화제 번호])',
    `  ${topics.map((topic, i) => `${i + 1}. ${topic.name}`).join(' · ')}`,
  ];
}

type Reply = (key: string, text: readonly Variant[], vars?: Vars) => void;

function deliveryRequest(
  ctx: Ctx,
  npc: Npc,
  topic: Extract<DialogueTopic, { kind: 'request' }>,
  reply: Reply,
): void {
  const { request } = topic;
  if (npc.requestedTopics?.includes(topic.id)) return reply('repeated', request.repeated);
  const { world } = ctx.s;
  const origin = siteAt(world, npc.x, npc.y);
  const zone = zoneAt(world, npc.x, npc.y);
  const dest =
    origin &&
    world.sites
      .filter(
        (site) =>
          site.kind === 'town' &&
          site.id !== origin.id &&
          zoneAt(world, site.x, site.y) === zone &&
          steps(origin, site) <= request.range,
      )
      .sort((a, b) => steps(a, origin) - steps(b, origin) || a.id.localeCompare(b.id))[0];
  if (!origin || !dest) return reply('unavailable', request.unavailable);

  const taken = takeQuest(ctx, {
    kind: 'delivery',
    siteId: origin.id,
    title: `[부탁] ${npc.name}의 ${request.title} — ${dest.name}`,
    targetNpcId: null,
    destSiteId: dest.id,
    requesterNpcId: npc.id,
    deadlineDay: null,
    rewardSilver: request.silver,
    rewardFame: request.fame,
    rewardFactionId: null,
    rewardRep: 0,
    rewardInfamy: 0,
    enemyFactionId: null,
    eventId: null,
  });
  if (!taken) return;
  (npc.requestedTopics ??= []).push(topic.id);
  reply('reply', topic.reply, { destination: dest.name });
  ctx.say(
    acceptedQuestLine(taken),
    `목적지 (${dest.x}, ${dest.y}) · 보수 은자 ${taken.rewardSilver}냥 · 명성 +${taken.rewardFame}`,
  );
}

/** 인사와 별도로 화제에 답한다. 화제 선택은 친분을 올리지 않는다. */
export function discuss(ctx: Ctx, npc: Npc, topic: DialogueTopic): void {
  const base = { name: npc.name, honor: npc.honor, relation: npc.relation };
  const reply: Reply = (key, text, vars) =>
    ctx.say(ctx.pickText(text, { ...base, ...vars }, `dialogue.${topic.id}.${key}`));
  if (
    npc.relation < topic.minRelation ||
    (topic.minHonor !== undefined && npc.honor < topic.minHonor)
  ) {
    reply('guarded', topic.guarded);
  } else if (topic.kind === 'request') {
    deliveryRequest(ctx, npc, topic, reply);
  } else if (topic.kind === 'rumor') {
    const rumor = ctx.s.rumors.at(-1);
    reply('reply', topic.reply, { hasRumor: !!rumor });
    if (rumor) ctx.say(`  "${rumor.text}"`);
  } else {
    reply('reply', topic.reply, {
      art: getArt(ctx.c, npc.artId).name,
      destination: ctx.s.world.sites.find((site) => site.id === npc.goalSiteId)?.name ?? '',
    });
  }
  ctx.s.tick += 1;
}
