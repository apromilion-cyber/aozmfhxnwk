import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { newGame } from '../src/engine/newgame.js';
import { deserialize } from '../src/engine/save.js';
import { assignTies } from '../src/engine/ties.js';
import { content, game } from './helpers/fixtures.js';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('M17.2 은원 사건 데이터', () => {
  it('보은·복수 사건 표본이 하나씩 있다', () => {
    const kinds = content.bondEvents.map((e) => e.kind).sort();
    expect(kinds).toEqual(['repay', 'revenge']);
    expect(content.balance.bonds.maxTies).toBe(3);
  });
});

describe('M17.2 인물끼리의 관계', () => {
  const rule = {
    kinChance: content.balance.bonds.kinChance,
    maxTies: content.balance.bonds.maxTies,
  };

  it('새 강호의 인물은 관계를 갖고, 같은 시드면 같은 관계다', () => {
    const a = game(7);
    const b = newGame(7, '다른 이름', 'farmer_son', content);
    expect(a.npcs.map((n) => n.ties)).toEqual(b.npcs.map((n) => n.ties));
    expect(a.npcs.filter((n) => n.ties.length > 0).length).toBeGreaterThan(a.npcs.length / 2);
  });

  it('관계는 서로 맺고, 한 인물에 상한까지, 벗은 같은 세력이다', () => {
    const s = game(7);
    const byId = new Map(s.npcs.map((n) => [n.id, n]));
    for (const n of s.npcs) {
      expect(n.ties.length).toBeLessThanOrEqual(rule.maxTies);
      expect(new Set(n.ties.map((t) => t.npcId)).size).toBe(n.ties.length);
      for (const t of n.ties) {
        const o = byId.get(t.npcId);
        expect(o?.ties.some((x) => x.npcId === n.id && x.bond === t.bond)).toBe(true);
        if (t.bond === 'friend') expect(o?.factionId).toBe(n.factionId);
        expect(t.npcId).not.toBe(n.id);
      }
    }
  });

  it('지정한 인물에게만 관계를 붙인다 (리스폰)', () => {
    const s = game(7);
    for (const n of s.npcs) n.ties = [];
    const id = s.npcs.find((n) => n.factionId)!.id;
    assignTies(s.npcs, s.seed, new Set([id]), rule);
    const tied = s.npcs.filter((n) => n.ties.length > 0).map((n) => n.id);
    expect(tied).toContain(id);
    expect(tied.length).toBeLessThanOrEqual(3);
  });

  it('v12 세이브를 불러오면 인물에 관계가 채워진다', () => {
    const s = deserialize(fixture('save-v12.json'), content);
    expect(s.npcs.some((n) => n.ties.length > 0)).toBe(true);
  });
});
