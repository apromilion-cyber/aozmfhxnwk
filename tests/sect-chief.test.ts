import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { dailyOwnSect, readyMembers } from '../src/engine/sect-manage.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');

/** 시작 마을에 문파를 세우고 문도 셋을 들인 생애 */
function leading(): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  let st = run(s, '창파 이끌기').state;
  for (let i = 0; i < 3; i++) st = run(st, '경영 모집').state;
  expect(st.ownSect!.members).toHaveLength(3);
  return st;
}
const chiefNpc = (s: GameState, i = 0) =>
  s.npcs.find((n) => n.id === s.ownSect!.members[i]!.npcId)!;

describe('수제자 지명: 파싱', () => {
  it('경영 수제자 N', () => {
    expect(parseCommand('경영 수제자 2')).toEqual({ type: 'manage', action: 'chief', index: 1 });
    expect(parseCommand('경영 chief 1')).toEqual({ type: 'manage', action: 'chief', index: 0 });
  });
});

describe('수제자 지명', () => {
  it('문도를 강호 인물로: 이름·수위·관계·자리·낭인·만남', () => {
    const before = leading();
    const r = run(before, '경영 수제자 1');
    const m = r.state.ownSect!.members[0]!;
    expect(m.npcId).toBeDefined();
    const n = chiefNpc(r.state);
    expect(n.name).toBe(m.name);
    expect(n.exp).toBe(m.exp);
    expect(n.relation).toBe(m.loyalty);
    expect(n.factionId).toBeNull();
    expect(n.met).toBe(true);
    expect(n.alive).toBe(true);
    expect([n.x, n.y]).toEqual([r.state.player.x, r.state.player.y]);
    expect(r.state.npcs).toHaveLength(before.npcs.length + 1);
    expect(text(r)).toContain('수제자');
    expect(text(run(r.state, '경영'))).toContain('수제자');
  });

  it('같은 시드 같은 인물 (결정론)', () => {
    const a = run(leading(), '경영 수제자 1').state;
    const b = run(leading(), '경영 수제자 1').state;
    expect(chiefNpc(a)).toEqual(chiefNpc(b));
  });

  it('본산 밖·없는 번호·이미 수제자·상한이면 막는다', () => {
    const s = leading();
    const away = structuredClone(s);
    away.player.x = (away.player.x + 3) % away.world.width;
    expect(run(away, '경영 수제자 1').state.ownSect!.members[0]!.npcId).toBeUndefined();
    expect(text(run(s, '경영 수제자 9'))).toContain('번호');
    const one = run(s, '경영 수제자 1').state;
    expect(text(run(one, '경영 수제자 1'))).toContain('이미');
    const two = run(one, '경영 수제자 2').state;
    const three = run(two, '경영 수제자 3');
    expect(three.state.ownSect!.members[2]!.npcId).toBeUndefined();
    expect(text(three)).toContain(String(content.balance.sectManage.maxChiefs));
  });

  it('수제자는 본산에 머문다', () => {
    let s = run(leading(), '경영 수제자 1').state;
    const at = [chiefNpc(s).x, chiefNpc(s).y];
    for (let i = 0; i < 5; i++) s = run(s, '휴식').state;
    expect([chiefNpc(s).x, chiefNpc(s).y]).toEqual(at);
  });

  it('수위를 큰 쪽으로 맞춘다 (가르침이 올린 인물 수위가 문도에)', () => {
    const s = run(leading(), '경영 수제자 1').state;
    const ctx = ctxOf(s);
    const n = ctx.s.npcs.find((x) => x.id === ctx.s.ownSect!.members[0]!.npcId)!;
    n.exp += 500;
    dailyOwnSect(ctx);
    expect(ctx.s.ownSect!.members[0]!.exp).toBe(n.exp);
  });

  it('인물이 죽으면 문도에서 빠진다', () => {
    const s = run(leading(), '경영 수제자 1').state;
    const ctx = ctxOf(s);
    const id = ctx.s.ownSect!.members[0]!.npcId;
    ctx.s.npcs.find((x) => x.id === id)!.alive = false;
    dailyOwnSect(ctx);
    expect(ctx.s.ownSect!.members.some((m) => m.npcId === id)).toBe(false);
  });

  it('충성 0으로 떠나면 원한을 품고 연결이 끊긴다', () => {
    const s = run(leading(), '경영 수제자 1').state;
    const ctx = ctxOf(s);
    const o = ctx.s.ownSect!;
    const id = o.members[0]!.npcId!;
    o.members[0]!.loyalty = 0;
    o.treasury = 0;
    o.influence = []; // 수입이 없어 체불
    o.lastSettleDay = ctx.s.day - content.balance.sectManage.settleEvery;
    dailyOwnSect(ctx);
    expect(o.members.some((m) => m.npcId === id)).toBe(false);
    const n = ctx.s.npcs.find((x) => x.id === id)!;
    expect(n.alive).toBe(true);
    expect(n.memory.some((m) => m.kind === 'grudge')).toBe(true);
  });

  it('동행 중인 수제자는 쉬는 문도에서 빠진다', () => {
    const s = run(leading(), '경영 수제자 1').state;
    const o = s.ownSect!;
    const companions = [{ npcId: o.members[0]!.npcId!, loyalty: 50 }];
    expect(readyMembers(o, s.day, companions)).toHaveLength(2);
    expect(readyMembers(o, s.day)).toHaveLength(3);
  });
});
