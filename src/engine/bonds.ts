import { applyJosa } from '../core/korean.js';
import { realmFor } from '../content/lookup.js';
import type { BondEvent } from '../content/schema.js';
import { zoneAt } from '../world/generate.js';
import { maxHp } from './character.js';
import { isCompanion } from './companions.js';
import type { Ctx } from './context.js';
import { gainInsight } from './growth.js';
import { NPC_GRUDGE_THRESHOLD, npcRealmIndex } from './npc.js';
import { NPC_MEMORY_MAX, type Npc, type NpcMemory } from './state.js';
import { startNpcFight } from './story-group.js';

const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/**
 * M17.2: 인물이 플레이어에게 받은 은혜·원한을 기억한다. 넘치면 가장 오래된 기억을 버린다.
 * 은혜는 관계를 절반만큼 올리고, 원한은 그만큼 내린다. 단 원한 기억만으로는 기존 원한 습격 문턱
 * (`NPC_GRUDGE_THRESHOLD`)을 넘지 않는다: 그 습격은 경지를 가리지 않으므로 복수는 방문으로만 한다.
 */
export function remember(
  ctx: Ctx,
  npc: Npc,
  kind: NpcMemory['kind'],
  amount: number,
  cause: string,
): void {
  const a = Math.max(1, Math.min(100, Math.round(amount)));
  npc.memory.push({ day: ctx.s.day, kind, amount: a, cause: applyJosa(cause) });
  if (npc.memory.length > NPC_MEMORY_MAX) npc.memory.splice(0, npc.memory.length - NPC_MEMORY_MAX);
  if (kind === 'favor') npc.relation = clamp(npc.relation + a / 2);
  else
    npc.relation = Math.min(
      npc.relation,
      Math.max(NPC_GRUDGE_THRESHOLD + 1, clamp(npc.relation - a)),
    );
}

/**
 * 플레이어가 죽인 인물의 관계를 따라 한 다리 번진다: 혈육·벗은 원한, 원수는 은혜.
 * 살아 있는 인물만 받고, 받은 인물 수를 `record.bonds.spread`에 센다.
 */
export function spreadFromSlain(ctx: Ctx, victim: Npc, cause: string): void {
  const b = ctx.c.balance.bonds;
  for (const t of victim.ties) {
    const other = ctx.s.npcs.find((n) => n.id === t.npcId);
    if (!other?.alive) continue;
    const kind = t.bond === 'enemy' ? 'favor' : 'grudge';
    remember(ctx, other, kind, b.killBase * b[t.bond], cause);
    ctx.s.record.bonds.spread += 1;
  }
}

const sumOf = (npc: Npc, kind: NpcMemory['kind']) =>
  npc.memory.reduce((sum, m) => sum + (m.kind === kind ? m.amount : 0), 0);

const honorFits = (e: BondEvent, npc: Npc) =>
  !e.honor || (npc.honor >= e.honor[0] && npc.honor <= e.honor[1]);

/**
 * 이동할 때: 같은 권역에서 기억이 깊은 인물이 찾아온다 (보은·복수). 원수는 플레이어보다 경지가 낮고 플레이어 기혈이 70% 이상일 때만 와서 1:1로 맞선다.
 * 후보가 없으면 난수를 쓰지 않는다. 방문하면 그 종류의 기억을 지운다.
 */
export function checkBondVisit(ctx: Ctx): boolean {
  const s = ctx.s;
  const events = ctx.c.bondEvents;
  const zone = zoneAt(s.world, s.player.x, s.player.y);
  const playerRealm = ctx.c.realms.indexOf(realmFor(ctx.c, s.player.exp));
  // shortcut: 70%는 상수, 복수 빈도는 M17.7에서 balance로 옮길 때 함께
  const fit = s.player.hp >= maxHp(s.player, ctx.c) * 0.7;
  let best: { npc: Npc; kind: BondEvent['kind']; amount: number; options: BondEvent[] } | null =
    null;
  for (const npc of s.npcs) {
    if (!npc.alive || npc.memory.length === 0) continue;
    if (isCompanion(ctx, npc.id) || s.player.master?.npcId === npc.id) continue;
    const favor = sumOf(npc, 'favor');
    const grudge = sumOf(npc, 'grudge');
    const kind = grudge >= favor ? 'revenge' : 'repay';
    const amount = Math.max(favor, grudge);
    if (best && (amount < best.amount || (amount === best.amount && npc.id > best.npc.id)))
      continue;
    if (kind === 'revenge' && (!fit || npcRealmIndex(npc, ctx.c) >= playerRealm)) continue;
    if (zoneAt(s.world, npc.x, npc.y) !== zone) continue;
    const options = events.filter(
      (e) => e.kind === kind && e.minAmount <= amount && honorFits(e, npc),
    );
    if (options.length) best = { npc, kind, amount, options };
  }
  if (!best) return false;
  const rng = ctx.rng('encounter');
  if (!rng.chance(ctx.c.balance.bonds.visitChance)) return false;
  const { npc, kind, options } = best;
  const ev = options[rng.int(0, options.length - 1)] as BondEvent;
  const memKind = kind === 'repay' ? 'favor' : 'grudge';
  const cause = npc.memory.filter((m) => m.kind === memKind).at(-1)?.cause ?? '';
  npc.x = s.player.x;
  npc.y = s.player.y;
  npc.met = true;
  npc.memory = npc.memory.filter((m) => m.kind !== memKind);
  s.record.encounters += 1;
  ctx.say(
    '',
    ctx.pickText(ev.text, { name: npc.name, player: s.player.name, cause }, `bond.${ev.id}`),
  );
  if (kind === 'revenge') {
    s.record.bonds.avenged += 1;
    startNpcFight(ctx, npc, 'duel');
    return true;
  }
  const silver = ev.silver ? rng.int(ev.silver[0], Math.max(ev.silver[0], ev.silver[1])) : 0;
  s.player.silver += silver;
  if (ev.insight) gainInsight(ctx, ev.insight, 'bond');
  const gains = [silver ? `은자 +${silver}냥` : '', ev.insight ? `깨달음 +${ev.insight}` : ''];
  if (gains.some(Boolean)) ctx.say(`(${gains.filter(Boolean).join(' · ')})`);
  npc.relation = clamp(npc.relation + 10);
  s.record.bonds.repaid += 1;
  return true;
}

/** `일지`의 은원: 기억을 품은 살아 있는 인물, 최근 기억 순으로 6명까지 */
export function bondJournalLines(ctx: Ctx): string[] {
  const rows = ctx.s.npcs
    .filter((n) => n.alive && n.memory.length > 0)
    .map((n) => ({ n, m: n.memory[n.memory.length - 1] as NpcMemory }))
    .sort((a, b) => b.m.day - a.m.day || a.n.id.localeCompare(b.n.id))
    .slice(0, 6);
  if (rows.length === 0) return [];
  return [
    '은원',
    ...rows.map(
      ({ n, m }) =>
        `  · ${n.name} — ${m.kind === 'favor' ? '은혜' : '원한'} ${m.amount}: ${m.cause} (${m.day + 1}일째)`,
    ),
  ];
}
