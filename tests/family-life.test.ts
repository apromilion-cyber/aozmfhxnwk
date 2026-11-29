import { describe, expect, it } from 'vitest';
import { argOptions, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { dailyCompanions, recruit } from '../src/engine/companions.js';
import { dailyFamily, marry, marryBlock } from '../src/engine/family-life.js';
import { emptyLegacy, lifeRecord, type LifeRecord } from '../src/engine/legacy.js';
import { heirOption } from '../src/engine/legacy-setup.js';
import { familyTreeLines } from '../src/engine/legacy-view.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const F = content.balance.family;

/** 플레이어 칸에 떠돌이 인물 하나만 세운다 */
function alone(relation: number, silver = 500, seed = 1): { s: GameState; npc: Npc } {
  const s = game(seed);
  for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
  const npc = s.npcs.find((x) => x.alive && !x.factionId)!;
  Object.assign(npc, { x: s.player.x, y: s.player.y, relation, honor: 0, memory: [], ties: [] });
  s.player.silver = silver;
  return { s, npc };
}

function married(sinceDay = 0): { s: GameState; npc: Npc } {
  const r = alone(90);
  r.s.player.spouse = { npcId: r.npc.id, name: r.npc.name, sinceDay };
  return r;
}

/** 자정 한 번: 날짜를 맞추고 dailyFamily */
function midnight(s: GameState, day: number): string[] {
  s.day = day;
  const ctx = ctxOf(s);
  dailyFamily(ctx);
  return ctx.out;
}

describe('M17.4 혼인', () => {
  it('혼인 [번호] [확정]을 읽는다', () => {
    expect(parseCommand('혼인')).toEqual({ type: 'marry', index: null, confirm: false });
    expect(parseCommand('혼인 2')).toEqual({ type: 'marry', index: 1, confirm: false });
    expect(parseCommand('청혼 1 확정')).toEqual({ type: 'marry', index: 0, confirm: true });
    expect(parseCommand('혼인 1 춤')).toBeNull();
  });

  it('관계·예물·원한·이미 배우자가 있으면 맺지 못한다', () => {
    expect(marryBlock(ctxOf(alone(F.marryRelation - 1).s), alone(F.marryRelation - 1).npc)).toBe(
      'affinity',
    );
    const poor = alone(90, F.marrySilver - 1);
    expect(marryBlock(ctxOf(poor.s), poor.npc)).toBe('silver');
    const foe = alone(-80);
    expect(marryBlock(ctxOf(foe.s), foe.npc)).toBe('grudge');
    const twice = married();
    expect(marryBlock(ctxOf(twice.s), twice.npc)).toBe('married');
  });

  it('미리보기는 상태를 바꾸지 않고, 확정하면 예물을 내고 배우자가 된다', () => {
    const { s, npc } = alone(90);
    const ctx = ctxOf(s);
    marry(ctx, 0, false);
    expect(s.player.spouse).toBeNull();
    marry(ctx, 0, true);
    expect(s.player.spouse).toEqual({ npcId: npc.id, name: npc.name, sinceDay: s.day });
    expect(s.player.silver).toBe(500 - F.marrySilver);
    expect(ctx.out.join('\n')).toContain(npc.name);
  });

  it('관계가 얕으면 확정해도 맺지 않는다', () => {
    const { s } = alone(10);
    marry(ctxOf(s), 0, true);
    expect(s.player.spouse).toBeNull();
    expect(s.player.silver).toBe(500);
  });

  it('혼인은 이름으로도 청한다', () => {
    const { s, npc } = alone(90);
    expect(argOptions(s, content, 'marry')).toEqual([npc.name]);
    expect(resolveArgName(s, content, `혼인 ${npc.name} 확정`)).toBe('혼인 1 확정');
    expect(resolveArgName(s, content, `혼인 ${npc.name}`)).toBe('혼인 1');
  });
});

describe('M17.4 자녀', () => {
  it('혼인하고 childEvery일이 지난 자정에 자녀가 태어나고, maxChildren에서 멈춘다', () => {
    const { s } = married(0);
    expect(midnight(s, F.childEvery - 1)).toEqual([]);
    expect(s.player.children).toEqual([]);
    const out = midnight(s, F.childEvery);
    expect(s.player.children.length).toBe(1);
    expect(s.player.children[0]!.bornDay).toBe(F.childEvery);
    expect(out.join('\n')).toContain(s.player.children[0]!.name);
    for (let k = 2; k <= F.maxChildren + 2; k++) midnight(s, F.childEvery * k);
    expect(s.player.children.length).toBe(F.maxChildren);
  });

  it('배우자가 죽으면 더 태어나지 않지만 배우자 기록은 남는다', () => {
    const { s, npc } = married(0);
    npc.alive = false;
    midnight(s, F.childEvery);
    expect(s.player.children).toEqual([]);
    expect(s.player.spouse?.name).toBe(npc.name);
  });

  it('결정론: 같은 상태 → 같은 자녀 이름', () => {
    const run = () => {
      const { s } = married(0);
      midnight(s, F.childEvery);
      midnight(s, F.childEvery * 2);
      return s.player.children;
    };
    expect(run()).toEqual(run());
  });

  it('배우자는 착수금과 자정 보수 없이 동행한다', () => {
    const { s, npc } = married(0);
    npc.relation = 90;
    const ctx = ctxOf(s);
    recruit(ctx, 0, true);
    expect(s.player.companions.map((x) => x.npcId)).toEqual([npc.id]);
    expect(s.player.silver).toBe(500);
    dailyCompanions(ctx);
    expect(s.player.silver).toBe(500);
  });
});

/** 실제 결산으로 만든 생애 기록 */
function life(endingId: string, children: string[], spouse: string | null = null): LifeRecord {
  const s = game(1);
  s.tick = 30 * content.balance.ticksPerDay;
  s.status = endingId === 'death' ? 'dead' : 'ended';
  return { ...lifeRecord(s, content), endingId, children, spouse };
}

describe('M17.4 후손과 계보', () => {
  it('객사했어도 자녀가 있으면 맏이가 대를 잇고, 자녀가 없으면 잇지 못한다', () => {
    const none = heirOption({ ...emptyLegacy(), lives: [life('death', [])] }, content);
    expect(none).toBeNull();
    const heir = heirOption(
      { ...emptyLegacy(), lives: [life('death', ['테운', '테현'], '연화')] },
      content,
    );
    expect(heir?.child).toBe('테운');
    expect(heir?.generation).toBe(2);
    const alive = heirOption({ ...emptyLegacy(), lives: [life('hermit', [])] }, content);
    expect(alive?.child).toBeNull();
  });

  it('계보도에 배우자와 자녀를 적는다', () => {
    const first = life('death', ['테운'], '연화');
    const second = { ...life('hermit', []), lineage: { family: first.name, generation: 2 } };
    const text = familyTreeLines({ ...emptyLegacy(), lives: [first, second] }, content).join('\n');
    expect(text).toContain('배우자 연화');
    expect(text).toContain('자녀 1');
  });
});
