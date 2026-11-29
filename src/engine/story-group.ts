/**
 * 서사 무리 전투 (◆B 결정). 무리 전투는 무작위로 나오지 않고 네 장면에서만 일어난다:
 * 문파 원수의 복수(revenge) · 세력 전쟁(war) · 산적의 습격(raid) · 패싸움(brawl).
 * 장면용 무리는 인카운터의 `triggers`로 표시하며, 무작위 굴림(`rollEncounter`)에서 빠진다.
 */
import { getEnemy, getFaction } from '../content/lookup.js';
import type { CombatEncounter, StoryTrigger } from '../content/schema.js';
import { siteAt, tileAt } from '../world/generate.js';
import { enemyFoe, startCombat } from './combat.js';
import { isCompanion } from './companions.js';
import type { Ctx } from './context.js';
import { currentDanger } from './encounter.js';
import { npcFoe, npcsHere } from './npc.js';
import { isHostileFaction } from './reputation.js';
import type { Foe, Npc } from './state.js';

/** 장면 알림 문장의 키 (`data/world-text.json`) */
export type GroupText =
  'groupRevenge' | 'groupWarGuard' | 'groupWarPatrol' | 'groupRaid' | 'groupBrawl';

/** 장면에 맞는 무리 하나 (태그·위험도·지형·세력). 꺼져 있거나 없으면 null */
export function storyGroup(
  ctx: Ctx,
  trigger: StoryTrigger,
  factionId?: string | null,
): CombatEncounter | null {
  if (!ctx.c.balance.storyGroups.enabled) return null;
  const danger = currentDanger(ctx);
  const { x, y } = ctx.s.player;
  const terrain = tileAt(ctx.s.world, x, y)?.terrain;
  const options = ctx.c.encounters.filter(
    (e): e is CombatEncounter =>
      e.kind === 'combat' &&
      !!e.triggers?.includes(trigger) &&
      danger >= e.minDanger &&
      danger <= e.maxDanger &&
      (!e.terrains || (terrain !== undefined && e.terrains.includes(terrain))) &&
      (factionId === undefined || e.faction === factionId),
  );
  if (!options.length) return null;
  return ctx.rng('encounter').weighted(options.map((e) => ({ item: e, weight: e.weight })));
}

/** 무리의 구성원 (첫 적 + 증원) */
export const groupMembers = (ctx: Ctx, enc: CombatEncounter): Foe[] =>
  [enc.enemyId, ...(enc.reinforcements ?? [])].map((id) => enemyFoe(getEnemy(ctx.c, id)));

/** 이유를 알리고 무리를 그대로(진법 포함) 불러 싸운다 */
export function startGroup(
  ctx: Ctx,
  enc: CombatEncounter,
  announce: GroupText,
  vars: Record<string, string> = {},
): void {
  ctx.s.record.encounters += 1;
  ctx.say(
    '',
    ctx.worldText(announce, vars),
    ctx.pickText(enc.text, { name: ctx.s.player.name }, `enc.${enc.id}`),
  );
  const [lead, ...reinforcements] = groupMembers(ctx, enc);
  if (!lead) return;
  startCombat(ctx, lead, {
    reinforcements: reinforcements.slice(0, ctx.c.balance.storyGroups.maxFoes - 1),
    ...(enc.formation ? { formation: enc.formation } : {}),
  });
}

/** 지금 칸이 마을인가 */
export const inTown = (ctx: Ctx): boolean =>
  siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y)?.kind === 'town';

/** 인물과의 싸움이 어떻게 시작됐는가: 습격 · 시비(패싸움) · 생사결투(늘 1:1) */
export type NpcFightScene = 'ambush' | 'brawl' | 'duel';

/** 같은 칸의 같은 세력 인물 (본인·동료 제외) */
function factionMates(ctx: Ctx, npc: Npc): Npc[] {
  if (!npc.factionId) return [];
  return npcsHere(ctx.s).filter(
    (n) => n.id !== npc.id && n.factionId === npc.factionId && !isCompanion(ctx, n.id),
  );
}

const membersOf = (ctx: Ctx, enc: CombatEncounter | null): Foe[] =>
  enc ? groupMembers(ctx, enc) : [];

/**
 * 인물과 싸움을 시작한다. 적대 세력의 습격은 그 세력이 무리로(복수), 시비는 같은 세력 인물이
 * 가세한다(패싸움). 전쟁 암살 표적은 호위가 붙는다. 개인 원한의 습격과 생사결투는 1:1이다.
 */
export function startNpcFight(ctx: Ctx, npc: Npc, scene: NpcFightScene): void {
  const rule = ctx.c.balance.storyGroups;
  let extra: Foe[] = [];
  let announce: GroupText | null = null;
  const warTarget = ctx.s.player.quests.some(
    (q) => q.kind === 'bounty' && q.targetNpcId === npc.id && q.eventId !== null,
  );
  if (rule.enabled && warTarget) {
    // 전쟁 중인 세력의 고수는 호위를 데리고 다닌다 (생사결투여도)
    extra = membersOf(ctx, storyGroup(ctx, 'war', npc.factionId));
    announce = 'groupWarGuard';
  } else if (rule.enabled && scene === 'ambush' && isHostileFaction(ctx, npc.factionId)) {
    const mates = factionMates(ctx, npc).map((n) => npcFoe(n, ctx.c));
    extra = [...mates, ...membersOf(ctx, storyGroup(ctx, 'revenge', npc.factionId))];
    announce = 'groupRevenge';
  } else if (rule.enabled && scene === 'brawl') {
    const mates = factionMates(ctx, npc).map((n) => npcFoe(n, ctx.c));
    // 세력 없는 건달은 마을의 패거리를 부른다
    extra =
      mates.length || npc.factionId || !inTown(ctx)
        ? mates
        : membersOf(ctx, storyGroup(ctx, 'brawl'));
    announce = 'groupBrawl';
  }
  extra = extra.slice(0, rule.maxFoes - 1);
  if (extra.length && announce) {
    const faction = npc.factionId ? getFaction(ctx.c, npc.factionId).name : '';
    ctx.say(ctx.worldText(announce, { faction, name: npc.name }));
  }
  startCombat(ctx, npcFoe(npc, ctx.c), { reinforcements: extra });
}
