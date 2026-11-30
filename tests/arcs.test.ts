import { describe, expect, it, vi } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { arcSides, dailyArcs, startArc } from '../src/engine/arcs.js';
import { dailyEvents, relation } from '../src/engine/events.js';
import { activeWars } from '../src/engine/quests.js';
import { parseContent } from '../src/content/load.js';
import { rawContent } from '../src/content/sources.gen.js';
import { Ctx } from '../src/engine/context.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const def = content.arcs.find((a) => a.id === 'orthodox_war')!;
const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);

/** 아크가 시작되는 첫 날 (자정만 돌림) */
function firstStart(seed = 1): { s: GameState; day: number; out: string[] } {
  const s0 = game(seed);
  for (let d = def.minDay; d < 2000; d++) {
    const s = structuredClone(s0);
    s.day = d;
    const ctx = ctxOf(s);
    dailyArcs(ctx);
    if (ctx.s.arcs?.length) return { s: ctx.s, day: d, out: ctx.out };
  }
  throw new Error('아크가 시작되지 않는다');
}

describe('M18.4 아크 시작', () => {
  it('같은 시드 → 같은 시작일, minDay 전에는 시작 안 함', () => {
    const a = firstStart(1);
    expect(firstStart(1).day).toBe(a.day);
    expect(a.day).toBeGreaterThanOrEqual(def.minDay);
    const s = game(1);
    s.day = def.minDay - 1;
    const ctx = ctxOf(s);
    dailyArcs(ctx);
    expect(ctx.s.arcs ?? []).toEqual([]);
  });

  it('시작 판정은 world 난수를 쓰지 않는다', () => {
    const s = game(1);
    s.day = def.minDay;
    const ctx = ctxOf(s);
    const spy = vi.spyOn(ctx, 'rng');
    for (let d = def.minDay; d < def.minDay + 5; d++) {
      ctx.s.day = d;
      ctx.s.arcs = undefined;
      dailyArcs(ctx);
    }
    // 알림 문장은 narration 스트림을 쓴다. 첫 단계는 war 가 없어 world 도 안 쓴다
    expect(spy).not.toHaveBeenCalledWith('world');
  });

  it('시작하면 첫 단계 알림과 관계 이동', () => {
    const s = game(1);
    const ctx = ctxOf(s);
    const [as, bs] = arcSides(ctx, def);
    expect(as.length).toBeGreaterThan(0);
    expect(bs.length).toBeGreaterThan(0);
    const before = relation(as[0]!, bs[0]!);
    startArc(ctx, def);
    const text = ctx.out.join('\n');
    expect(text).toContain('⚑ 강호 소식');
    expect(text).toContain(`【${def.name} · ${def.stages[0]!.name}】`);
    expect(relation(as[0]!, bs[0]!)).toBe(Math.max(-100, before + (def.stages[0]!.relation ?? 0)));
    expect(ctx.s.arcs).toEqual([
      { id: def.id, stage: 0, stageDay: s.day, done: false, winner: null },
    ]);
  });

  it('한쪽 진영이 강호에 없으면 시작하지 않는다', () => {
    const s = game(1);
    const ctx = new Ctx(s, { ...content, arcs: [def] }); // 이 아크만 (M19.6: 정파 없는 대사건이 생김)
    const [as] = arcSides(ctx, def);
    const gone = new Set(as.map((f) => f.id));
    ctx.s.factions = ctx.s.factions.filter((f) => !gone.has(f.id));
    for (let d = def.minDay; d < def.minDay + 400; d++) {
      ctx.s.day = d;
      dailyArcs(ctx);
    }
    expect(ctx.s.arcs ?? []).toEqual([]);
  });

  it('arcs 칸이 없는 옛 상태에서도 자정이 돈다', () => {
    const s = game(1);
    delete s.arcs;
    expect(() => dailyArcs(ctxOf(s))).not.toThrow();
  });
});

describe('M18.4 아크 진행', () => {
  it('단계 기한이 지나면 다음 단계, 전쟁 단계는 전쟁을 연다', () => {
    const ctx = ctxOf(game(1));
    startArc(ctx, def);
    const warIdx = def.stages.findIndex((x) => x.war);
    expect(warIdx).toBeGreaterThan(0);
    ctx.out.length = 0;
    ctx.s.day += def.stages[0]!.days - 1;
    dailyArcs(ctx);
    expect(ctx.s.arcs![0]!.stage).toBe(0);
    ctx.s.day += 1;
    dailyArcs(ctx);
    expect(ctx.s.arcs![0]!.stage).toBe(1);
    expect(ctx.out.join('\n')).toContain(`【${def.name} · ${def.stages[1]!.name}】`);
    if (warIdx === 1) {
      const [as, bs] = arcSides(ctx, def);
      const war = activeWars(ctx)[0]!;
      expect(war).toBeTruthy();
      expect(as.map((f) => f.id)).toContain(war.factions[0]);
      expect(bs.map((f) => f.id)).toContain(war.factions[1]);
    }
  });

  it('이미 다른 전쟁 중이면 전쟁 단계가 새 전쟁을 열지 않는다', () => {
    const ctx = ctxOf(game(1));
    ctx.s.events.push({
      id: 999,
      kind: 'war',
      factions: ['gwanbu', 'mangeum'],
      siteId: null,
      startDay: 0,
      endDay: 99,
      done: false,
      score: 0,
      winner: null,
      field: [],
      playerRound: 0,
    });
    startArc(ctx, def);
    const warIdx = def.stages.findIndex((x) => x.war);
    for (let i = 0; i < warIdx; i++) {
      ctx.s.day += def.stages[i]!.days;
      dailyArcs(ctx);
    }
    expect(ctx.s.arcs![0]!.stage).toBe(warIdx);
    expect(activeWars(ctx)).toHaveLength(1);
  });

  it('결말: 진영 세력값 합이 큰 쪽이 이기고 세력값이 움직이고 끝난다', () => {
    const ctx = ctxOf(game(1));
    const [as, bs] = arcSides(ctx, def);
    for (const f of as) f.power = 90;
    for (const f of bs) f.power = 20;
    ctx.s.events = [];
    startArc(ctx, def);
    const last = def.stages.length - 1;
    ctx.s.arcs![0]!.stage = last - 1;
    ctx.s.arcs![0]!.stageDay = ctx.s.day;
    const pa = as.map((f) => f.power);
    const pb = bs.map((f) => f.power);
    ctx.s.day += def.stages[last - 1]!.days;
    dailyArcs(ctx);
    const arc = ctx.s.arcs![0]!;
    expect(arc.done).toBe(true);
    expect(arc.winner).toBe(def.sides[0]);
    const r = def.stages[last]!.resolve!;
    as.forEach((f, i) =>
      expect(f.power).toBe(Math.min(content.balance.factionMaxPower, pa[i]! + r)),
    );
    bs.forEach((f, i) =>
      expect(f.power).toBe(Math.max(content.balance.factionMinPower, pb[i]! - r)),
    );
    expect(ctx.out.join('\n')).toContain(`【${def.name} · ${def.stages[last]!.name}】`);
  });

  it('결말은 전쟁이 끝날 때까지 기다리고, 아크 동안의 전쟁 승자 진영이 이긴다', () => {
    const ctx = ctxOf(game(1));
    const [as, bs] = arcSides(ctx, def);
    for (const f of as) f.power = 90;
    for (const f of bs) f.power = 20;
    ctx.s.events = [];
    startArc(ctx, def);
    const last = def.stages.length - 1;
    const arc = ctx.s.arcs![0]!;
    arc.stage = last - 1;
    arc.stageDay = ctx.s.day;
    const war = {
      id: 500,
      kind: 'war' as const,
      factions: [as[0]!.id, bs[0]!.id],
      siteId: null,
      startDay: ctx.s.day,
      endDay: ctx.s.day + 99,
      done: false,
      score: 0,
      winner: null as string | null,
      field: [],
      playerRound: 0,
    };
    ctx.s.events.push(war);
    ctx.s.day += def.stages[last - 1]!.days + 3;
    dailyArcs(ctx);
    expect(arc.stage).toBe(last - 1);
    war.done = true;
    war.winner = bs[0]!.id;
    dailyArcs(ctx);
    expect(arc.done).toBe(true);
    expect(arc.winner).toBe(def.sides[1]);
  });

  it('한 생애에 아크마다 한 번', () => {
    const ctx = ctxOf(game(1));
    startArc(ctx, def);
    ctx.s.arcs![0]!.done = true;
    const from = ctx.s.day;
    for (let d = from; d < from + 400; d++) {
      ctx.s.day = d;
      dailyArcs(ctx);
    }
    expect(ctx.s.arcs!.filter((a) => a.id === def.id)).toHaveLength(1);
  });

  it('같은 시드로 끝까지 돌리면 같은 기록', () => {
    const go = () => {
      const { s } = firstStart(1);
      const ctx = ctxOf(s);
      for (let i = 0; i < 90; i++) {
        ctx.s.day += 1;
        dailyEvents(ctx);
        dailyArcs(ctx);
      }
      return ctx.s.arcs;
    };
    const a = go();
    expect(go()).toEqual(a);
    expect(a![0]!.done).toBe(true);
  });
});

describe('M18.4 정세', () => {
  it('진행 중 아크와 지난 아크가 정세에 나온다', () => {
    const ctx = ctxOf(game(1));
    startArc(ctx, def);
    const s = ctx.commit();
    const now = run(s, '정세').messages.join('\n');
    expect(now).toContain(`📜 ${def.name} — 1/${def.stages.length} ${def.stages[0]!.name}`);
    s.arcs![0]!.done = true;
    s.arcs![0]!.winner = def.sides[1];
    const past = run(s, '정세').messages.join('\n');
    expect(past).toContain(`📜 지난 아크: ${def.name} — ${def.sides[1]} 승리`);
  });
});

describe('M18.4 데이터 검증', () => {
  it('resolve는 마지막 단계에만, 모르는 변수는 거부', () => {
    const bad = structuredClone(rawContent) as {
      arcs: { stages: { resolve?: number; text: string }[] }[];
    };
    bad.arcs[0]!.stages[0]!.resolve = 5;
    expect(() => parseContent(bad)).toThrow(/resolve/);
    const bad2 = structuredClone(rawContent) as typeof bad;
    bad2.arcs[0]!.stages[0]!.text = '{nope}';
    expect(() => parseContent(bad2)).toThrow(/nope/);
  });
});
