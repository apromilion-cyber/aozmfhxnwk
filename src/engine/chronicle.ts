import type { Rng } from '../core/rng.js';
import { applyJosa } from '../core/korean.js';
import type { Content } from '../content/schema.js';
import type { Chronicle } from './legacy.js';
import { FAMILY_SECT_ID } from './family.js';
import {
  createNpc,
  factionHome,
  factionLeaderName,
  npcLabel,
  npcRealmIndex,
  rollNpcGear,
} from './npc.js';
import type { FactionState } from './state.js';

type Snapshot = Chronicle['snapshot'];
export type HistoryLine = { year: number; text: string };

/**
 * M19.2 세월 압축: 생애 사이의 해들을 해 단위로 돌린다. 입력 스냅샷은 바꾸지 않는다.
 * 일일 틱의 사건(전쟁·결투·아크)은 재현하지 않는다 — 세력값 출렁임·수장 교체·인물의 죽음과 수련·빈자리 채움.
 * shortcut: 인물 나이 칸 없이 해마다 같은 사망 확률로 늙음을 대신한다, 세대감이 모자라면 나이 칸.
 */
export function compressYears(
  input: Snapshot,
  from: number,
  years: number,
  seed: number,
  rng: Rng,
  c: Content,
): { snapshot: Snapshot; history: HistoryLine[] } {
  const snap = structuredClone(input);
  const b = c.balance;
  const ch = b.chronicle;
  const history: HistoryLine[] = [];
  const say = (year: number, text: string) => history.push({ year, text: applyJosa(text) });
  const capExp = (c.realms[b.npcRealmCap + 1]?.expRequired ?? Infinity) - 1;
  let seq = nextSeq(snap.npcs.map((n) => n.id));
  let top = topFaction(snap.factions);
  for (let year = from + 1; year <= from + years; year++) {
    for (const f of snap.factions) {
      const before = f.power;
      f.power = Math.max(
        b.factionMinPower,
        Math.min(b.factionMaxPower, f.power + rng.int(-ch.powerSwing, ch.powerSwing)),
      );
      if (before > b.factionMinPower && f.power === b.factionMinPower)
        say(year, `${factionName(c, f.id)}이(가) 쇠락했다`);
      if (rng.chance(ch.leaderChance)) f.leader = factionLeaderName(seed, f.id, year, c);
    }
    const now = topFaction(snap.factions);
    if (now && now !== top) say(year, `${factionName(c, now)}이(가) 강호 제일의 세력이 되었다`);
    top = now;
    snap.npcs = snap.npcs.filter((n) => {
      if (rng.chance(ch.deathChance)) {
        if (npcRealmIndex(n, c) >= b.npcRealmCap)
          say(year, `절정 고수 ${npcLabel(n, c)}이(가) 세상을 떠났다`);
        return false;
      }
      if (n.exp < capExp) n.exp = Math.min(capExp, n.exp + rng.int(0, ch.expPerYear));
      return true;
    });
    // 빈자리: 일일 틱 respawn 과 같은 규칙을 해 끝에 한꺼번에 (본거지 없는 세력은 건너뜀)
    let factionSlots = 0;
    for (const f of snap.factions) {
      const def = c.factions.find((x) => x.id === f.id);
      const home = factionHome(snap.world, f.id);
      if (!def || !home) continue;
      factionSlots += def.members;
      let members = snap.npcs.filter((n) => n.factionId === f.id).length;
      for (; members < def.members; members++)
        snap.npcs.push(born(createNpc(rng, c, `npc_${seq++}`, f.id, home, snap.world), seed, c));
    }
    const towns = snap.world.sites.filter((x) => x.kind === 'town');
    let ronin = snap.npcs.filter((n) => n.factionId === null).length;
    for (; towns.length && ronin < b.npcCount - factionSlots; ronin++)
      snap.npcs.push(
        born(createNpc(rng, c, `npc_${seq++}`, null, rng.pick(towns), snap.world), seed, c),
      );
  }
  const family = snap.factions.find((f) => f.id === FAMILY_SECT_ID);
  if (family && family.power > b.factionMinPower)
    say(from + years, `${factionName(c, FAMILY_SECT_ID)}은(는) 명맥을 이었다`);
  return { snapshot: snap, history };
}

function born<T extends Parameters<typeof rollNpcGear>[1]>(npc: T, seed: number, c: Content): T {
  npc.gear = rollNpcGear(seed, npc, c);
  return npc;
}

/** 새 인물 번호: 남은 인물·이미 쓴 번호와 겹치지 않게 가장 큰 번호 + 1부터 */
function nextSeq(ids: string[]): number {
  let max = -1;
  for (const id of ids) if (id.startsWith('npc_')) max = Math.max(max, Number(id.slice(4)) || 0);
  return max + 1;
}

/** 세력값이 가장 큰 세력 (같으면 목록 앞) */
function topFaction(fs: FactionState[]): string | null {
  let best: FactionState | null = null;
  for (const f of fs) if (!best || f.power > best.power) best = f;
  return best?.id ?? null;
}

function factionName(c: Content, id: string): string {
  return c.factions.find((f) => f.id === id)?.name ?? id;
}
