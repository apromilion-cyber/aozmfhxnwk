import type { Content } from '../content/schema.js';
import { getFaction } from '../content/lookup.js';
import type { Ctx } from './context.js';
import type { Foe, Player } from './state.js';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

export function changeRep(ctx: Ctx, factionId: string, delta: number, quiet = false): void {
  const f = ctx.s.factions.find((x) => x.id === factionId);
  if (!f || delta === 0) return;
  f.playerRep = clamp(f.playerRep + delta, -100, 100);
  if (!quiet) {
    const name = getFaction(ctx.c, factionId).name;
    ctx.say(`(${name} 평판 ${delta > 0 ? '+' : ''}${delta})`);
  }
}

export function changeVirtue(p: Player, delta: number): void {
  p.virtue = clamp(p.virtue + delta, -100, 100);
}

/**
 * 상대를 쓰러뜨렸을 때의 평판 변화.
 * - 상대 세력: 평판 하락 / 그 세력의 우방: 하락 / 적대 세력: 상승
 * - 선악: 정파를 해치면 사(-), 사파·마교를 해치면 정(+)
 */
export function onFoeDefeated(ctx: Ctx, foe: Foe): void {
  const p = ctx.s.player;
  if (!foe.factionId) {
    // 낭인: 악인을 벌하면 정(+), 협객을 해치면 사(-). 짐승·무명 적은 영향 없음.
    const npc = foe.npcId ? ctx.s.npcs.find((n) => n.id === foe.npcId) : undefined;
    if (!npc) return;
    if (npc.honor < -0.3) {
      changeVirtue(p, 5);
      p.fame += 2;
    } else if (npc.honor > 0.3) {
      changeVirtue(p, -10);
      p.infamy += 5;
    } else p.fame += 1;
    return;
  }
  const faction = getFaction(ctx.c, foe.factionId);
  const weight = foe.npcId ? 1 : 0.3; // 이름 있는 무인을 쓰러뜨린 쪽이 파장이 크다
  changeRep(ctx, faction.id, -25 * weight);
  for (const other of ctx.s.factions) {
    if (other.id === faction.id) continue;
    const rel = other.relations[faction.id] ?? 0;
    if (rel >= 30) changeRep(ctx, other.id, -10 * weight, true);
    else if (rel <= -30) changeRep(ctx, other.id, 10 * weight, true);
  }
  switch (faction.alignment) {
    case '정파':
      changeVirtue(p, -15 * weight);
      p.infamy += Math.round(10 * weight);
      break;
    case '사파':
    case '마교':
      changeVirtue(p, 8 * weight);
      p.fame += Math.round(5 * weight);
      break;
    default:
      if (faction.kind === 'government') p.infamy += Math.round(15 * weight);
      changeVirtue(p, -5 * weight);
  }
}

/** 명성·선악에 따른 강호의 별칭 */
export function title(p: Player): string {
  const known = p.fame + p.infamy;
  if (known < 15) return '무명소졸';
  if (p.virtue >= 30) return p.fame >= 60 ? '대협(大俠)' : '협객';
  if (p.virtue <= -30) return p.infamy >= 60 ? '마두(魔頭)' : '악인';
  return known >= 60 ? '강호의 이름난 고수' : '떠돌이 무인';
}

export function repLabel(rep: number): string {
  if (rep >= 60) return '숭앙';
  if (rep >= 25) return '우호';
  if (rep > -25) return '중립';
  if (rep > -60) return '적대';
  return '원수';
}

export function isHostileFaction(
  ctx: { s: { factions: { id: string; playerRep: number }[] }; c: Content },
  factionId: string | null,
): boolean {
  if (!factionId) return false;
  const f = ctx.s.factions.find((x) => x.id === factionId);
  return !!f && f.playerRep <= ctx.c.balance.npcHostileRepThreshold;
}
