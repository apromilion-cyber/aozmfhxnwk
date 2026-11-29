import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { npcsHere } from '../src/engine/npc.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const F = content.balance.family;
const D = content.balance.disciples;
const realmExp = (i: number) => content.realms[i]!.expRequired;

/** 일류 주인공 칸에 삼류 낭인 하나만 세운다 (기혈 가득, 은자 넉넉) */
function alone(relation: number): { s: GameState; npc: Npc; index: number } {
  const s = game(1);
  for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
  const npc = s.npcs.find((x) => x.alive && !x.factionId)!;
  Object.assign(npc, {
    x: s.player.x,
    y: s.player.y,
    relation,
    honor: 0,
    memory: [],
    ties: [],
    exp: realmExp(1),
  });
  s.player.exp = realmExp(D.minRealm);
  s.player.silver = F.marrySilver + 200;
  return { s, npc, index: npcsHere(s).indexOf(npc) };
}

const bot = (s: GameState) => heuristicCommand(s, content, new Rng(3));

describe('M17.7 봇의 인연', () => {
  it('혼인할 수 있는 인물이 곁에 있으면 혼인한다', () => {
    const { s, index } = alone(F.marryRelation);
    expect(bot(s)).toEqual({ type: 'marry', index, confirm: true });
  });

  it('예물을 내고 나면 객잔비가 없을 때는 혼인하지 않는다', () => {
    const { s } = alone(F.marryRelation);
    s.player.silver = F.marrySilver;
    expect(bot(s)).not.toMatchObject({ type: 'marry' });
  });

  it('동행 중인 동료와 관계가 모자라면 말을 건다(구애), 비밀을 아직 안 들었으면 비밀 화제로', () => {
    const { s, npc, index } = alone(F.marryRelation - 10);
    s.player.exp = realmExp(1);
    s.player.companions = [{ npcId: npc.id, loyalty: 60 }];
    expect(bot(s)).toEqual({ type: 'talk', index, topic: 'secret' });
    s.player.flags.push(`secret:${npc.id}`);
    expect(bot(s)).toEqual({ type: 'talk', index });
  });

  it('배우자가 있으면 구애하지 않는다', () => {
    const { s, npc } = alone(F.marryRelation - 10);
    s.player.exp = realmExp(1);
    s.player.companions = [{ npcId: npc.id, loyalty: 60 }];
    s.player.spouse = { npcId: 'someone', name: '누군가', sinceDay: 0 };
    expect(bot(s)).not.toMatchObject({ type: 'talk' });
  });

  it('제자로 들일 수 있으면 들이고, 곁의 제자를 하루 한 번 가르친다', () => {
    const { s, npc, index } = alone(D.takeRelation);
    expect(bot(s)).toEqual({ type: 'disciple', index, confirm: true });
    s.player.disciples = [
      { npcId: npc.id, name: npc.name, sinceDay: 0, artId: 'bare_hand', lessons: 0 },
    ];
    expect(bot(s)).toEqual({ type: 'teach', index });
    s.player.flags.push(`lesson:${npc.id}:${s.day}`);
    expect(bot(s)).not.toMatchObject({ type: 'teach' });
  });
});
