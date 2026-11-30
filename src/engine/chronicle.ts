import type { Rng } from '../core/rng.js';
import { applyJosa } from '../core/korean.js';
import type { Content } from '../content/schema.js';
import type { Chronicle } from './legacy.js';
import { FAMILY_SECT_ID } from './family.js';
import { createNpc, factionHome, factionLeaderName, npcRealmIndex, rollNpcGear } from './npc.js';
import type { FactionState, GameState, Npc } from './state.js';

type Snapshot = Chronicle['snapshot'];
const TOP_EVERY = 5;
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
  const declined = new Set<string>(); // 쇠락은 세력마다 한 번만 적는다 (바닥에서 튀어 오르며 되풀이)
  for (let year = from + 1; year <= from + years; year++) {
    for (const f of snap.factions) {
      const before = f.power;
      f.power = Math.max(
        b.factionMinPower,
        Math.min(b.factionMaxPower, f.power + rng.int(-ch.powerSwing, ch.powerSwing)),
      );
      if (before > b.factionMinPower && f.power === b.factionMinPower && !declined.has(f.id)) {
        declined.add(f.id);
        say(year, `${factionName(c, f.id)}이(가) 쇠락했다`);
      }
      if (rng.chance(ch.leaderChance)) f.leader = factionLeaderName(seed, f.id, year, c);
    }
    // 판도는 TOP_EVERY 해마다만 본다: 해마다 보면 1위가 뒤집히는 줄로 연표가 넘친다
    if ((year - from) % TOP_EVERY === 0 || year === from + years) {
      const now = topFaction(snap.factions);
      if (now && now !== top) say(year, `${factionName(c, now)}이(가) 강호 제일의 세력이 되었다`);
      top = now;
    }
    snap.npcs = snap.npcs.filter((n) => {
      if (rng.chance(ch.deathChance)) {
        if (npcRealmIndex(n, c) >= b.npcRealmCap)
          say(year, `절정 고수 ${label(n, c)}이(가) 세상을 떠났다`);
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

/** npcLabel 과 같되, 콘텐츠에 없는 세력(대가 끊긴 가문 문파)의 인물은 이름만 */
function label(n: Npc, c: Content): string {
  const f = n.factionId ? c.factions.find((x) => x.id === n.factionId) : undefined;
  if (f) return `${f.name} ${f.memberTitle} ${n.name}`;
  return n.factionId ? n.name : `낭인 ${n.name}`;
}

function factionName(c: Content, id: string): string {
  return c.factions.find((f) => f.id === id)?.name ?? id;
}

/**
 * M19.3 이번 생애의 큰일을 그 해(`s.era.year`)의 연표 줄로: 끝난 전쟁의 승패·멸문·아크 결말·창파.
 * 수장 교체·동맹·무림대회는 잦아 넣지 않는다. c 는 contentFor 된 것(가문 문파 이름).
 * shortcut: s.events 는 최근 eventKeep 개라 오래된 큰일은 빠진다, 모자라면 생애 연표 칸.
 */
export function lifeHistory(s: GameState, c: Content): HistoryLine[] {
  const year = s.era.year;
  const out: string[] = [];
  const n = (id: string | null | undefined) => (id ? factionName(c, id) : '?');
  for (const e of s.events) {
    if (!e.done) continue;
    if (e.kind === 'war' && e.winner)
      out.push(
        `${n(e.factions[0])}과(와) ${n(e.factions[1])}의 전쟁에서 ${n(e.winner)}이(가) 이겼다`,
      );
    else if (e.kind === 'fall') out.push(`${n(e.factions[0])}이(가) 멸문했다`);
  }
  for (const arc of s.arcs ?? []) {
    const def = c.arcs.find((d) => d.id === arc.id);
    const end = def?.endings?.find((e) => e.id === arc.ending);
    if (def && end)
      out.push(`${def.name} — ${end.chronicle.replaceAll('{player}', s.player.name)}`);
    else if (arc.done && arc.winner && def) out.push(`${def.name} — ${arc.winner}이(가) 이겼다`);
  }
  if (s.record.sectName) out.push(`${s.player.name}이(가) ${s.record.sectName}을(를) 세웠다`);
  return out.map((text) => ({ year, text: applyJosa(text) }));
}

/**
 * M19.3 `연대기` 화면: 이 생애 앞의 연표 + 올해의 큰일. 기호 없이 글자만 (낭독 모드로 그대로 읽힌다).
 * shortcut: 연표 전부를 한 화면에 (생애마다 15줄 안팎), 길어서 못 읽으면 최근 N줄·페이지.
 */
export function chronicleScreen(s: GameState, c: Content): string[] {
  const past = (s.era.history ?? []).map((h) => `  영화 ${h.year}년 — ${h.text}`);
  const now = lifeHistory(s, c).map((h) => `  영화 ${h.year}년(올해) — ${h.text}`);
  const lines = [...past, ...now];
  return [
    `강호 연표 (영화 ${s.era.year}년)`,
    ...(lines.length ? lines : ['  이 강호의 연표에는 아직 적힌 것이 없다.']),
  ];
}
