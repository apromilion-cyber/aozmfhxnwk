import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { startArc, dailyArcs } from '../src/engine/arcs.js';
import { parseCommand } from '../src/engine/commands.js';
import type { Ctx } from '../src/engine/context.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const b = content.balance.sectWar;
const def = content.arcs.find((a) => a.id === 'orthodox_war')!;
const align = (ctx: Ctx, id: string) => content.factions.find((f) => f.id === id)?.alignment;

/** 협의 virtue 로 시작 마을에 문파를 세운 생애 */
function leading(virtue: number): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  s.player.virtue = virtue;
  return run(s, '창파 이끌기').state;
}

/** 아크를 idx 단계까지 넘긴다 (전쟁은 끝난 것으로 쳐서 결말을 막지 않음) */
function advance(ctx: Ctx, idx: number): void {
  const arc = ctx.s.arcs!.find((a) => a.id === def.id)!;
  while (arc.stage < idx) {
    for (const e of ctx.s.events) if (e.kind === 'war') e.done = true;
    ctx.s.day += 1;
    dailyArcs(ctx);
  }
}

const warIdx = def.stages.findIndex((st) => st.war);
const endIdx = def.stages.findIndex((st) => st.resolve !== undefined);

describe('문파가 아크 진영에 든다', () => {
  it('정파 문파는 정사대전 격돌 단계에 사파 세력과 지휘 전쟁을 맞는다', () => {
    const ctx = ctxOf(leading(40));
    startArc(ctx, def);
    expect(ctx.s.ownSect!.war).toBeUndefined();
    advance(ctx, warIdx);
    const war = ctx.s.ownSect!.war!;
    expect(war.done).toBe(false);
    expect(align(ctx, war.factionId)).toBe('사파');
    expect(ctx.out.join('\n')).toContain(def.name);
  });

  it('사파 문파는 정파 세력과 싸운다', () => {
    const ctx = ctxOf(leading(-40));
    startArc(ctx, def);
    advance(ctx, warIdx);
    expect(align(ctx, ctx.s.ownSect!.war!.factionId)).toBe('정파');
  });

  it('중립 문파는 아크에 들지 않는다', () => {
    const ctx = ctxOf(leading(0));
    startArc(ctx, def);
    advance(ctx, warIdx);
    expect(ctx.s.ownSect!.war).toBeUndefined();
  });

  it('이미 지휘 전쟁 중이면 새로 열지 않는다', () => {
    const ctx = ctxOf(leading(40));
    const o = ctx.s.ownSect!;
    o.war = {
      factionId: 'gwanbu',
      siteId: o.siteId,
      startDay: ctx.s.day,
      endDay: ctx.s.day + 100,
      score: 0,
      done: false,
      won: null,
      duel: false,
    };
    startArc(ctx, def);
    advance(ctx, warIdx);
    expect(o.war.factionId).toBe('gwanbu');
  });

  it('결말에서 우리 진영이 이기면 본산 영향력이 오르고 지면 내린다', () => {
    for (const virtue of [40, -40]) {
      const ctx = ctxOf(leading(virtue));
      startArc(ctx, def);
      advance(ctx, warIdx);
      ctx.s.ownSect!.war!.done = true;
      const home = () =>
        ctx.s.ownSect!.influence.find((x) => x.siteId === ctx.s.ownSect!.siteId)!.amount;
      const before = home();
      advance(ctx, endIdx);
      const arc = ctx.s.arcs!.find((a) => a.id === def.id)!;
      const ours = virtue > 0 ? '정파' : '사파';
      const want =
        arc.winner === ours ? before + b.arcInfluence : Math.max(0, before - b.arcInfluence);
      expect(home()).toBe(want);
    }
  });

  it('경영 화면에 문파 성향이 보인다', () => {
    expect(run(leading(40), '경영').messages[0]).toContain('(정파)');
    expect(run(leading(0), '경영').messages[0]).toContain('(중립)');
  });
});
