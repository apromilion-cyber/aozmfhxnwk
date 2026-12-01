import { steps } from '../world/generate.js';
import { clockText } from './clock.js';
import { isCompanion } from './companions.js';
import type { Ctx } from './context.js';
import { addRumor } from './rumor.js';
import type { Npc, Quest, RelationshipMemory } from './state.js';

const SOURCES = {
  delivery: { kind: 'favor', label: '서신 전달', strength: 'deliveryStrength' },
  npc_slain: { kind: 'grudge', label: '인물 처치', strength: 'slayingStrength' },
} as const;

type Source = keyof typeof SOURCES;

const compareNear = (origin: { x: number; y: number }) => (a: Npc, b: Npc) =>
  steps(origin, a) - steps(origin, b) || a.id.localeCompare(b.id);

function remember(ctx: Ctx, npc: Npc, sourceId: Source): void {
  if (
    ctx.s.relationships.some(
      (memory) =>
        memory.from.kind === 'npc' &&
        memory.from.npcId === npc.id &&
        memory.toward.kind === 'player' &&
        memory.sourceId === sourceId &&
        !memory.heardFromNpcId,
    )
  )
    return;
  const source = SOURCES[sourceId];
  ctx.s.relationships.push({
    from: { kind: 'npc', npcId: npc.id },
    toward: { kind: 'player' },
    kind: source.kind,
    strength: ctx.c.balance.relationships[source.strength],
    sourceId,
    tick: ctx.s.tick,
    heardFromNpcId: null,
  });
}

/** 서신을 부탁한 인물이나 도착지 가까이에 있는 의뢰 세력의 인물이 기억한다. */
export function rememberDelivery(ctx: Ctx, quest: Quest): void {
  if (!ctx.c.balance.relationshipsEnabled || quest.kind !== 'delivery' || quest.eventId !== null)
    return;
  if (quest.requesterNpcId) {
    const requester = ctx.s.npcs.find((npc) => npc.id === quest.requesterNpcId && npc.alive);
    if (requester) remember(ctx, requester, 'delivery');
    return;
  }
  const p = ctx.s.player;
  const { deliveryRange } = ctx.c.balance.relationships;
  const recipient = ctx.s.npcs
    .filter(
      (npc) =>
        npc.alive && npc.factionId === quest.rewardFactionId && steps(p, npc) <= deliveryRange,
    )
    .sort(compareNear(p))[0];
  if (recipient) remember(ctx, recipient, 'delivery');
}

export function rememberSlaying(ctx: Ctx, npc: Npc): void {
  if (ctx.c.balance.relationshipsEnabled) remember(ctx, npc, 'npc_slain');
}

function socialPeers(ctx: Ctx, origin: Npc): Npc[] {
  const { master } = ctx.s.player;
  return ctx.s.npcs
    .filter(
      (npc) =>
        npc.alive &&
        npc.id !== origin.id &&
        npc.id !== master?.npcId &&
        !isCompanion(ctx, npc.id) &&
        npc.factionId === origin.factionId &&
        (origin.factionId !== null ||
          (origin.goalSiteId !== null && npc.goalSiteId === origin.goalSiteId)),
    )
    .sort(compareNear(origin));
}

/** 같은 세력이나 거처의 지인 한 명에게 일의 전말이 전해진다. 죽은 이는 지인이 대신 전한다. */
export function spreadRelationships(ctx: Ctx): void {
  const { s, c } = ctx;
  if (!c.balance.relationshipsEnabled || s.relationships.length === 0) return;
  const { rumorDelayDays } = c.balance.relationships;
  const passed = new Set(
    s.relationships.flatMap((memory) =>
      memory.originNpcId
        ? [JSON.stringify([memory.originNpcId, memory.sourceId, memory.tick])]
        : [],
    ),
  );
  for (const memory of s.relationships) {
    if (memory.heardFromNpcId || memory.from.kind !== 'npc' || memory.toward.kind !== 'player')
      continue;
    if (s.day - Math.floor(memory.tick / c.balance.ticksPerDay) < rumorDelayDays) continue;
    const originId = memory.from.npcId;
    const key = JSON.stringify([originId, memory.sourceId, memory.tick]);
    if (passed.has(key)) continue;
    const origin = s.npcs.find((npc) => npc.id === originId);
    if (!origin) continue;
    const [first, second] = socialPeers(ctx, origin);
    const speaker = origin.alive ? origin : first;
    const visitor = origin.alive ? first : second;
    if (!speaker || !visitor) continue;
    const rumor = memory.kind === 'favor' ? 'relationshipFavorRumor' : 'relationshipGrudgeRumor';
    if (
      !addRumor(
        ctx,
        ctx.worldText(rumor, {
          name: s.player.name,
          speaker: speaker.name,
          visitor: visitor.name,
          origin: origin.name,
        }),
        2,
      )
    )
      continue;
    s.relationships.push({
      ...memory,
      from: { kind: 'npc', npcId: visitor.id },
      heardFromNpcId: speaker.id,
      originNpcId: origin.id,
    });
    passed.add(key);
  }
}

function sourceLabel(sourceId: string): string {
  for (const [id, source] of Object.entries(SOURCES)) {
    if (id === sourceId) return source.label;
  }
  return sourceId;
}

export function relationshipJournalLines(ctx: Ctx): string[] {
  const memories = ctx.s.relationships.filter(
    ({ from, toward }) => from.kind === 'player' || toward.kind === 'player',
  );
  if (!memories.length) return [];
  const npcName = (id: string) => ctx.s.npcs.find((npc) => npc.id === id)?.name ?? id;
  const personName = (person: RelationshipMemory['from']) =>
    person.kind === 'npc' ? npcName(person.npcId) : ctx.s.player.name;
  return [
    '은원 기록',
    ...memories.map((memory) => {
      const kind = memory.kind === 'favor' ? '은혜' : '원한';
      const origin = memory.originNpcId ? ` · 당사자 ${npcName(memory.originNpcId)}` : '';
      const speaker = memory.heardFromNpcId ? ` · 전한 인물 ${npcName(memory.heardFromNpcId)}` : '';
      const visit = memory.visited ? ' · 찾아옴' : '';
      return `  · ${kind} ${memory.strength} · ${personName(memory.from)} → ${personName(memory.toward)} · ${clockText(memory.tick, ctx.c)} ${sourceLabel(memory.sourceId)}${origin}${speaker}${visit}`;
    }),
  ];
}
