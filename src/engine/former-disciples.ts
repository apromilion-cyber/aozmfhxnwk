import { getFaction } from '../content/lookup.js';
import { distance, siteAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { factionHome, NPC_GRUDGE_THRESHOLD, rollNpcGear } from './npc.js';
import { addRumor } from './rumor.js';
import type { GameState, Npc } from './state.js';
import type { LegacyDisciple } from './state-relationships.js';

export type DiscipleSeed = LegacyDisciple & { teacher: string; previousLife: number };
type Role = NonNullable<Npc['formerDisciple']>['role'];

const rumorKey = {
  master: 'formerDiscipleMaster',
  rival: 'formerDiscipleRival',
  leader: 'formerDiscipleLeader',
} as const;

/** 직전 생애의 살아 있는 제자가 수련을 이어 간다. 이전 강호의 인물 id는 가져오지 않는다. */
export function seedFormerDisciples(ctx: Ctx, seeds: DiscipleSeed[]): void {
  const { s, c } = ctx;
  if (!c.balance.disciplesEnabled || !seeds.length) return;
  const { world, player } = s;
  const start = siteAt(world, player.x, player.y) ?? world.start;
  const otherTown = world.sites
    .filter((site) => site.kind === 'town' && distance(site, start) > 0)
    .sort((a, b) => distance(a, start) - distance(b, start) || a.id.localeCompare(b.id))[0];
  const usableArts = new Set(c.martialArts.filter((art) => art.power > 0).map((art) => art.id));
  seeds.forEach((seed, i) => {
    const rival = (seed.relation ?? 0) <= NPC_GRUDGE_THRESHOLD;
    const sect = c.factions.find((f) => f.id === seed.factionId && f.kind === 'sect');
    const faction = rival ? undefined : s.factions.find((f) => f.id === sect?.id && !f.leaderNpcId);
    const home = faction ? factionHome(world, faction.id) : undefined;
    const leader = home ? faction : undefined;
    const role: Role = rival ? 'rival' : leader ? 'leader' : 'master';
    const where = home ?? (rival ? (otherTown ?? start) : start);
    const artIds = [...new Set(seed.artIds.filter((id) => usableArts.has(id)))];
    const primary = seed.artId && usableArts.has(seed.artId) ? seed.artId : undefined;
    const npc: Npc = {
      id: `disciple_${seed.previousLife}_${i}`,
      name: seed.name,
      factionId: leader?.id ?? null,
      x: where.x,
      y: where.y,
      exp: c.realms.find((r) => r.id === c.balance.disciples.returnRealms[role])?.expRequired ?? 0,
      artId: primary ?? artIds.at(-1) ?? 'taejo_jangkwon',
      alive: true,
      honor: 0,
      temper: rival ? 1 : 0,
      goalKind: 'train',
      goalSiteId: null,
      goalDays: 0,
      relation: rival
        ? (seed.relation ?? NPC_GRUDGE_THRESHOLD)
        : Math.max(c.balance.masterRelation, seed.relation ?? 0),
      met: false,
      gear: [],
      taughtArts: artIds,
      formerDisciple: { teacher: seed.teacher, role },
    };
    npc.gear = rollNpcGear(s.seed, npc, c);
    s.npcs.push(npc);
    if (leader) {
      leader.leader = npc.name;
      leader.leaderNpcId = npc.id;
    }
    addRumor(
      ctx,
      ctx.worldText(rumorKey[role], {
        teacher: seed.teacher,
        name: npc.name,
        where: siteAt(world, where.x, where.y)?.name ?? `(${where.x}, ${where.y})`,
        sect: sect?.name ?? '',
      }),
      3,
    );
  });
}

export function formerDiscipleTitle(s: GameState, npc: Npc): string {
  switch (npc.formerDisciple?.role) {
    case 'master':
      return '전생의 제자 · 후학을 가르침';
    case 'rival':
      return '전생의 제자 · 원수';
    case 'leader':
      return s.factions.some((f) => f.leaderNpcId === npc.id)
        ? '전생의 제자 · 문파 수장'
        : '전생의 제자 · 전 수장';
    default:
      return '';
  }
}

export function formerDiscipleLines(ctx: Ctx): string[] {
  const { s, c } = ctx;
  return s.npcs.flatMap((npc) => {
    if (!npc.formerDisciple) return [];
    const title = formerDiscipleTitle(s, npc);
    const sect = npc.factionId ? getFaction(c, npc.factionId).name : '';
    const where = npc.alive ? `(${npc.x}, ${npc.y})` : '세상을 떠났다';
    return [
      `  ${npc.name} · ${title}${sect ? ` · ${sect}` : ''} · ${where} · 사부 ${npc.formerDisciple.teacher}`,
    ];
  });
}
