import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { realmIndex } from '../src/content/lookup.js';
import { compressYears } from '../src/engine/chronicle.js';
import { FAMILY_SECT_ID, withStateContent } from '../src/engine/family.js';
import { npcRealmIndex } from '../src/engine/npc.js';
import type { Chronicle } from '../src/engine/legacy.js';
import { content, game } from './helpers/fixtures.js';

type Snapshot = Chronicle['snapshot'];
const snap = (seed = 1): Snapshot => {
  const s = game(seed);
  return structuredClone({ world: s.world, factions: s.factions, npcs: s.npcs });
};
const run = (sn: Snapshot, seed = 7, years = 20, c = content) =>
  compressYears(sn, 37, years, seed, new Rng(seed), c);
const b = content.balance;

describe('M19.2 세월 압축 시뮬', () => {
  it('수치', () => {
    expect(b.chronicle).toMatchObject({
      powerSwing: 10,
      leaderChance: 0.15,
      deathChance: 0.04,
      expPerYear: 25,
    });
  });

  it('같은 시드·같은 스냅샷 → 같은 후대, 입력은 그대로', () => {
    const sn = snap();
    const before = structuredClone(sn);
    const a = run(sn);
    expect(sn).toEqual(before);
    expect(run(sn)).toEqual(a);
    expect(run(sn, 8)).not.toEqual(a);
  });

  it('세력값은 범위 안, 해가 흐르며 인물이 바뀐다', () => {
    const sn = snap();
    const { snapshot } = run(sn);
    for (const f of snapshot.factions) {
      expect(f.power).toBeGreaterThanOrEqual(b.factionMinPower);
      expect(f.power).toBeLessThanOrEqual(b.factionMaxPower);
    }
    const old = new Set(sn.npcs.map((n) => n.id));
    const stayed = snapshot.npcs.filter((n) => old.has(n.id)).length;
    expect(stayed).toBeLessThan(sn.npcs.length * 0.7);
    expect(stayed).toBeGreaterThan(sn.npcs.length * 0.2);
    expect(snapshot.factions.map((f) => f.leader)).not.toEqual(sn.factions.map((f) => f.leader));
  });

  it('빈자리를 채운다: 인물 수 유지, id 안 겹침, 모두 살아 있고 장비를 찬다', () => {
    const sn = snap();
    const { snapshot } = run(sn);
    const ids = snapshot.npcs.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(snapshot.npcs.length).toBeGreaterThanOrEqual(sn.npcs.length - content.factions.length);
    expect(snapshot.npcs.every((n) => n.alive)).toBe(true);
    const born = snapshot.npcs.filter((n) => !sn.npcs.some((m) => m.id === n.id));
    expect(born.length).toBeGreaterThan(0);
    expect(born.some((n) => n.gear.length > 0)).toBe(true);
  });

  it('본거지 없는 세력에는 문도를 채우지 않는다', () => {
    const sn = snap();
    const gone = sn.factions[0]!.id;
    sn.world.sites = sn.world.sites.filter((x) => x.factionId !== gone);
    sn.npcs = sn.npcs.filter((n) => n.factionId !== gone);
    expect(run(sn).snapshot.npcs.some((n) => n.factionId === gone)).toBe(false);
  });

  it('수련으로 인물 경지 상한을 넘지 않는다', () => {
    const sn = snap();
    const top = content.realms[b.npcRealmCap + 1]!.expRequired;
    for (const n of sn.npcs) n.exp = top - 5;
    for (const n of run(sn).snapshot.npcs) {
      expect(n.exp).toBeLessThan(top);
      expect(npcRealmIndex(n, content)).toBeLessThanOrEqual(b.npcRealmCap);
    }
  });

  it('절정 고수의 죽음과 세력의 쇠락이 연표에 남는다 (해 순서대로)', () => {
    const sn = snap();
    const peak = content.realms[realmIndex(content, 'peak')]!.expRequired;
    for (const n of sn.npcs) n.exp = peak;
    sn.factions[0]!.power = b.factionMinPower + 1;
    const { history } = run(sn);
    expect(
      history.some((h) => h.text.includes('절정 고수') && h.text.includes('세상을 떠났다')),
    ).toBe(true);
    const fallen = history.filter((h) => h.text.includes('쇠락했다')).map((h) => h.text);
    expect(fallen.length).toBeGreaterThan(0);
    expect(new Set(fallen).size).toBe(fallen.length);
    const tops = history.filter((h) => h.text.includes('제일의 세력'));
    expect(tops.every((h) => (h.year - 37) % 5 === 0)).toBe(true);
    const years = history.map((h) => h.year);
    expect(years).toEqual([...years].sort((x, y) => x - y));
    expect(years.every((y) => y > 37 && y <= 57)).toBe(true);
  });

  it('보통 강호에서 20년 연표는 수십 줄로 넘치지 않는다', () => {
    for (const seed of [1, 2, 3]) expect(run(snap(seed), seed).history.length).toBeLessThan(25);
  });

  it('가문 문파가 살아 있으면 명맥을 이었다고 남는다', () => {
    const fs = {
      name: '청운문',
      founder: '연호',
      alignment: '정파' as const,
      arts: ['taejo_jangkwon'],
      realm: 3,
      livesAgo: 1,
    };
    const c = withStateContent(content, fs, []);
    const sn = snap();
    sn.factions.push({ ...sn.factions[0]!, id: FAMILY_SECT_ID, power: b.factionMaxPower });
    const { history } = run(sn, 7, 20, c);
    expect(history.at(-1)).toEqual({ year: 57, text: '청운문은 명맥을 이었다' });
  });

  it('콘텐츠에 없는 세력(끊긴 가문 문파)의 고수가 죽어도 예외 없이 이름만 남는다', () => {
    const sn = snap();
    const peak = content.realms[realmIndex(content, 'peak')]!.expRequired;
    for (const n of sn.npcs) {
      n.factionId = FAMILY_SECT_ID;
      n.exp = peak;
    }
    const { history } = run(sn);
    expect(
      history.some((h) => h.text.startsWith('절정 고수 ') && !h.text.includes('undefined')),
    ).toBe(true);
  });

  it('20년 압축은 1초 안에 끝난다', () => {
    const sn = snap();
    const t = performance.now();
    run(sn);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
