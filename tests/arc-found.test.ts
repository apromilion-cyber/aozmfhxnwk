import { describe, expect, it, vi } from 'vitest';
import { parseContent } from '../src/content/load.js';
import { rawContent } from '../src/content/sources.gen.js';
import type { Content } from '../src/content/schema.js';
import { arcSides, dailyArcs, startArc } from '../src/engine/arcs.js';
import type { Ctx } from '../src/engine/context.js';
import { newGame } from '../src/engine/newgame.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { foundFaction } from '../src/engine/seat.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const CULT = 'hyeolmagyo';
const cult = () => content.factions.find((f) => f.id === CULT)!;

type Raw = {
  factions: { id: string; dormant?: boolean }[];
  arcs: { id: string; stages: { found?: string }[] }[];
};

/** 잠든 세력이 없는 콘텐츠 (혈마교와 결성 칸을 뺌) */
function withoutCult(): Content {
  const raw = structuredClone(rawContent) as unknown as Raw;
  raw.factions = raw.factions.filter((f) => f.id !== CULT);
  for (const a of raw.arcs) for (const st of a.stages) delete st.found;
  return parseContent(raw);
}

describe('잠든 세력 (dormant)', () => {
  it('표본 혈마교는 잠든 마교 세력', () => {
    expect(cult().dormant).toBe(true);
    expect(cult().alignment).toBe('마교');
  });

  it('새 강호에 없고, 지도·인물 난수 순서는 잠든 세력이 없을 때와 같다', () => {
    const s = game(7);
    expect(s.factions.some((f) => f.id === CULT)).toBe(false);
    expect(s.world.sites.some((x) => x.factionId === CULT)).toBe(false);
    expect(s.npcs.some((n) => n.factionId === CULT)).toBe(false);
    const t = newGame(7, '시험', 'farmer_son', withoutCult());
    expect(s.world.sites).toEqual(t.world.sites);
    expect(s.npcs.map((n) => [n.id, n.name, n.x, n.y])).toEqual(
      t.npcs.map((n) => [n.id, n.name, n.x, n.y]),
    );
  });

  it('불러오기(seatNewFactions)도 잠든 세력을 세우지 않는다', () => {
    const s = deserialize(serialize(game(3)), content);
    expect(s.factions.some((f) => f.id === CULT)).toBe(false);
  });

  it('결성 칸은 잠든 세력만 가리킨다', () => {
    const bad = structuredClone(rawContent) as unknown as Raw;
    bad.arcs[0]!.stages[0]!.found = 'cheongun';
    expect(() => parseContent(bad)).toThrow(/found/);
  });
});

describe('foundFaction', () => {
  it('주인 없는 마을을 본거지로 삼고 세력 상태와 문도를 만든다', () => {
    const ctx = ctxOf(game(5));
    const before = ctx.s.npcs.length;
    expect(foundFaction(ctx, CULT)).toBe(true);
    const town = ctx.s.world.sites.find((x) => x.factionId === CULT)!;
    expect(town.kind).toBe('town');
    expect([town.x, town.y]).not.toEqual([ctx.s.world.start.x, ctx.s.world.start.y]);
    const st = ctx.s.factions.find((f) => f.id === CULT)!;
    expect(st.power).toBe(cult().power);
    expect(st.leader).toBeTruthy();
    const members = ctx.s.npcs.slice(before);
    expect(members).toHaveLength(cult().members);
    expect(members.every((n) => n.factionId === CULT && n.alive)).toBe(true);
    expect(new Set(ctx.s.npcs.map((n) => n.id)).size).toBe(ctx.s.npcs.length);
  });

  it('두 번 불러도 한 번만, 같은 시드는 같은 마을, world 난수를 쓰지 않는다', () => {
    const ctx = ctxOf(game(5));
    const spy = vi.spyOn(ctx, 'rng');
    foundFaction(ctx, CULT);
    expect(foundFaction(ctx, CULT)).toBe(false);
    expect(spy).not.toHaveBeenCalledWith('world');
    expect(ctx.s.factions.filter((f) => f.id === CULT)).toHaveLength(1);
    const again = ctxOf(game(5));
    foundFaction(again, CULT);
    const town = (c: Ctx) => c.s.world.sites.find((x) => x.factionId === CULT)?.id;
    expect(town(again)).toBe(town(ctx));
  });

  it('주인 없는 마을이 없으면 세우지 않는다', () => {
    const ctx = ctxOf(game(5));
    for (const x of ctx.s.world.sites) if (x.kind === 'town') x.factionId ??= 'gwanbu';
    expect(foundFaction(ctx, CULT)).toBe(false);
    expect(ctx.s.factions.some((f) => f.id === CULT)).toBe(false);
  });
});

describe('아크 단계의 결성', () => {
  it('「혈마 부활」 의식 단계에서 혈마교가 일어나 마교 진영에 든다', () => {
    const def = content.arcs.find((a) => a.id === 'blood_revival')!;
    const idx = def.stages.findIndex((st) => st.found === CULT);
    expect(idx).toBeGreaterThan(0);
    const ctx = ctxOf(game(5));
    startArc(ctx, def);
    expect(ctx.s.factions.some((f) => f.id === CULT)).toBe(false);
    const arc = ctx.s.arcs![0]!;
    while (arc.stage < idx) {
      ctx.s.day += 1;
      dailyArcs(ctx);
    }
    expect(ctx.s.factions.some((f) => f.id === CULT)).toBe(true);
    expect(arcSides(ctx, def)[0].some((f) => f.id === CULT)).toBe(true);
    expect(ctx.out.join('\n')).toContain(cult().name);
  });
});
