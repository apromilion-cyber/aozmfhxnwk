import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { completeArg, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  familyTreeLines,
  heirCandidates,
  parseLegacy,
  recordLife,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const { marriageRelation, childWaitDays } = content.balance.kinship;
const wait = childWaitDays * content.balance.ticksPerDay;
const disabled = { ...content, balance: { ...content.balance, kinshipEnabled: false } };
const play = (s: ReturnType<typeof game>, input: string, c = content) =>
  step(s, parseCommand(resolveArgName(s, c, input))!, c);

function meeting() {
  const s = game(94);
  const npc = s.npcs[0]!;
  Object.assign(npc, {
    name: '한혁영',
    alive: true,
    x: s.player.x,
    y: s.player.y,
    factionId: null,
    exp: 0,
    honor: 0,
    relation: marriageRelation,
  });
  s.player.silver = 500;
  return { s, npc };
}

describe('혼인과 자녀', () => {
  it('번호·이름·Tab을 지원하고 조건이 맞을 때 확정으로 혼인한다', () => {
    const { s, npc } = meeting();
    expect(completeArg(s, content, '혼인 한')).toContain('혼인 한혁영');
    expect(resolveArgName(s, content, '혼인 한혁영 확정')).toBe('혼인 1 확정');
    expect(parseCommand('혼인 1 잘못된인자')).toBeNull();
    expect(parseCommand('자녀 확정 잘못된인자')).toBeNull();
    npc.relation -= 1;
    expect(play(s, '혼인 1 확정').messages.join('\n')).toContain(
      `호감 ${npc.relation}/${marriageRelation}`,
    );
    npc.relation += 1;
    const faction = s.factions[0]!;
    npc.factionId = faction.id;
    faction.playerRep = content.balance.npcHostileRepThreshold;
    expect(play(s, '혼인 1 확정').messages.join('\n')).toContain('적대 세력');
    npc.factionId = null;
    expect(play(s, '혼인 1').state).toEqual(s);
    expect(play(s, '혼인 1 확정', disabled).state).toEqual(s);
    const married = play(s, '혼인 한혁영 확정');
    expect(play(s, '혼인 1 확정')).toEqual(married);
    expect(married.state.player.kinship.spouse).toEqual({
      npcId: npc.id,
      name: npc.name,
      marriedTick: s.tick,
    });
    expect(married.state.tick).toBe(s.tick + 1);
    expect(married.state.player.silver).toBe(s.player.silver);
    expect(play(married.state, '혼인 1 확정').state).toEqual(married.state);
    expect(play(married.state, '보기').messages.join('\n')).toMatch(/한혁영.*배우자/);
  });

  it('배우자는 동행할 수 있고 동행 종료 후에도 가족으로 남는다', () => {
    const { s, npc } = meeting();
    const married = play(s, '혼인 1 확정').state;
    const withCompanion = play(married, '동행 1 확정').state;
    expect(withCompanion.player.companions[0]?.npcId).toBe(npc.id);
    const separated = play(withCompanion, '작별 1').state;
    expect(separated.player.companions).toEqual([]);
    expect(separated.player.kinship).toEqual(married.player.kinship);
    const companionFirst = play(s, '동행 1 확정').state;
    expect(play(companionFirst, '혼인 1 확정').state.player.companions).toEqual(
      companionFirst.player.companions,
    );
  });

  it('정해진 때에 살아 있는 배우자 곁에서만 자녀를 맞이하고 두 명까지 저장한다', () => {
    const { s } = meeting();
    expect(play(s, '자녀 확정').state).toEqual(s);
    const married = play(s, '혼인 1 확정').state;
    married.tick = s.tick + wait - 1;
    expect(play(married, '자녀 확정').messages.join('\n')).toContain('부터 맞이할 수 있다');
    married.tick += 1;
    married.day = Math.floor(married.tick / content.balance.ticksPerDay);
    const partner = married.npcs[0]!;
    partner.alive = false;
    expect(play(married, '자녀 확정').messages.join('\n')).toContain('세상을 떠났다');
    partner.alive = true;
    partner.x += 1;
    expect(play(married, '자녀 확정').messages.join('\n')).toContain('같은 곳');
    partner.x -= 1;
    expect(play(married, '자녀').state).toEqual(married);
    const first = play(married, '자녀 확정');
    expect(play(married, '자녀 확정')).toEqual(first);
    expect(first.state.player.kinship.children).toEqual([
      { id: 'child_1', name: expect.any(String), bornTick: married.tick },
    ]);
    expect(play(first.state, '자녀 확정').state).toEqual(first.state);
    first.state.tick = married.tick + wait;
    first.state.day = Math.floor(first.state.tick / content.balance.ticksPerDay);
    const second = play(first.state, '자녀 확정').state;
    expect(second.player.kinship.children.map(({ id }) => id)).toEqual(['child_1', 'child_2']);
    expect(play(second, '자녀 확정').messages.join('\n')).toContain('최대 2명');
    expect(deserialize(serialize(second), content).player.kinship).toEqual(second.player.kinship);
  });

  it('객사 뒤 여러 자녀 중에서 골라 계승하고 계보에 배우자를 표시한다', () => {
    const { s, npc } = meeting();
    const married = play(s, '혼인 1 확정').state;
    married.tick = s.tick + wait;
    married.day = Math.floor(married.tick / content.balance.ticksPerDay);
    const parent = play(married, '자녀 확정').state;
    parent.tick += wait - 1;
    parent.day = Math.floor(parent.tick / content.balance.ticksPerDay);
    const dead = { ...play(parent, '자녀 확정').state, status: 'dead' as const };
    const result = recordLife(emptyLegacy(), dead, content);
    const legacy = parseLegacy(JSON.stringify(result.legacy));
    const heirs = heirCandidates(legacy, content);
    expect(heirs.map(({ child }) => child)).toEqual(dead.player.kinship.children);
    expect(familyTreeLines(legacy, content).join('\n')).toContain(`배우자 ${npc.name}`);
    const choice = { ...defaultChoices(content), heir: true, heirChildId: 'child_2' };
    expect(() => buildSetup(legacy, { ...choice, heirChildId: 'unknown' }, content)).toThrow(
      /자녀/,
    );
    expect(() => buildSetup(legacy, { ...choice, heir: false }, content)).toThrow(/자녀/);
    expect(buildSetup(legacy, defaultChoices(content), content).setup.lineage).toBeNull();
    const { setup } = buildSetup(legacy, choice, content);
    expect(setup).toMatchObject({
      lineage: { family: dead.player.name, generation: 2, childId: 'child_2' },
      silver: heirs[0]?.silver,
      arts: heirs[0]?.arts,
    });
    const heir = newGame(150, heirs[1]!.child!.name, 'farmer_son', content, setup);
    const resumed = deserialize(serialize(heir), content);
    expect(resumed.run.lineage).toEqual(setup.lineage);
    const chain = recordLife(legacy, { ...resumed, status: 'dead' }, content).legacy;
    expect(parseLegacy(JSON.stringify(chain)).lives[1]?.lineage).toEqual(setup.lineage);
    expect(familyTreeLines(chain, content).join('\n')).toMatch(/배우자 한혁영[\s\S]*2대/);
  });

  it('기본 봇은 동료와 친분을 쌓아 혼인하고 자녀를 맞이한다', () => {
    const { s, npc } = meeting();
    npc.relation = content.balance.companions.minRelation;
    let companion = play(s, '동행 1 확정').state;
    const rng = new Rng(1);
    for (let i = 0; i < 2; i++) {
      const talk = heuristicCommand(companion, content, rng);
      expect(talk).toEqual({ type: 'talk', index: 0 });
      companion = step(companion, talk, content).state;
    }
    const proposal = heuristicCommand(companion, content, rng);
    expect(proposal).toEqual({ type: 'marry', index: 0, confirm: true });
    const married = step(companion, proposal, content).state;
    married.tick = companion.tick + wait;
    married.day = Math.floor(married.tick / content.balance.ticksPerDay);
    expect(heuristicCommand(married, content, rng)).toEqual({ type: 'child', confirm: true });
  });
});
