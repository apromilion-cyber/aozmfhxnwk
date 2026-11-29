import { describe, expect, it } from 'vitest';
import { argOptions, completeArg, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { completeQuest, postRequest } from '../src/engine/quests.js';
import type { Content } from '../src/content/schema.js';
import { Ctx } from '../src/engine/context.js';
import { talk } from '../src/engine/social.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { addTie } from '../src/engine/ties.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const T = content.balance.talk;
const topic = (id: string) => content.topics.find((t) => t.id === id)!;
/** M17.3 표본 화제 여섯만 (M17.6 볼륨과 무관하게 성향·보상을 본다) */
const SAMPLE = [
  'rumor_chivalrous',
  'rumor_shady',
  'request_letter',
  'request_score',
  'secret_martial',
  'secret_stash',
];
const sample: Content = {
  ...content,
  topics: content.topics.filter((t) => SAMPLE.includes(t.id)),
};

/** 플레이어 칸에 인물 하나만 세운다 */
function alone(relation: number, honor = 0.5, seed = 1): { s: GameState; npc: Npc } {
  const s = game(seed);
  for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
  const npc = s.npcs.find((x) => x.alive && !x.factionId)!;
  Object.assign(npc, { x: s.player.x, y: s.player.y, relation, honor, memory: [], ties: [] });
  return { s, npc };
}

describe('M17.3 화제 데이터와 파서', () => {
  it('소문·부탁·비밀 화제가 모두 있고 부탁은 의뢰 종류를 단다', () => {
    const kinds = new Set(content.topics.map((t) => t.kind));
    expect([...kinds].sort()).toEqual(['request', 'rumor', 'secret']);
    for (const t of content.topics.filter((x) => x.kind === 'request'))
      expect(['delivery', 'bounty']).toContain(t.request);
    expect(content.balance.talk.requestRelation).toBe(10);
    expect(content.topics.length).toBeGreaterThanOrEqual(30); // M17.6 볼륨
  });

  it('대화 [번호] [화제]: 화제 단어·번호를 읽고 모르는 화제는 거부한다', () => {
    expect(parseCommand('대화')).toEqual({ type: 'talk', index: 0 });
    expect(parseCommand('대화 2 부탁')).toEqual({ type: 'talk', index: 1, topic: 'request' });
    expect(parseCommand('대화 1 소문')).toEqual({ type: 'talk', index: 0, topic: 'rumor' });
    expect(parseCommand('대화 1 3')).toEqual({ type: 'talk', index: 0, topic: 'secret' });
    expect(parseCommand('대화 1 춤')).toBeNull();
  });
});

describe('M17.3 화제 응답', () => {
  it('화제 없이 말을 걸면 열린 화제를 알려 준다', () => {
    const { s } = alone(0);
    const ctx = ctxOf(s);
    talk(ctx, 0);
    expect(ctx.out.join('\n')).toContain('대화 1 소문');
  });

  it('성향에 따라 소문 화제가 다르다', () => {
    const lines = (honor: number) => {
      const { s } = alone(0, honor);
      s.rumors = [{ id: 1, day: 0, text: '흑풍채가 길을 막았다 한다.', weight: 1 }];
      const ctx = new Ctx(s, sample);
      talk(ctx, 0, 'rumor');
      return ctx.out.join('\n');
    };
    const shady = ['공짜는 아니지만', '뒷골목에선', '돈 냄새가'];
    const kind = ['의로운 이라면', '억울한 이들이', '알아 두는 편이'];
    expect(shady.some((k) => lines(-0.8).includes(k))).toBe(true);
    expect(kind.some((k) => lines(0.8).includes(k))).toBe(true);
  });

  it('들은 소문이 없으면 소문 화제는 그렇다고만 말한다', () => {
    const { s } = alone(0, -0.8);
    s.rumors = [];
    const ctx = ctxOf(s);
    talk(ctx, 0, 'rumor');
    expect(ctx.out.join('\n')).toContain('아직 들은 소문이 없다');
    expect(ctx.out.join('\n')).not.toContain('뒷골목에선');
  });

  it('관계가 얕으면 부탁을 거절한다', () => {
    const { s } = alone(0);
    const ctx = ctxOf(s);
    talk(ctx, 0, 'request');
    expect(s.player.quests.length).toBe(0);
  });

  it('부탁은 의뢰가 되고, 같은 인물의 부탁은 하나만, 의뢰 상한을 지킨다', () => {
    const { s, npc } = alone(40);
    const ctx = ctxOf(s);
    talk(ctx, 0, 'request');
    expect(s.player.quests.length).toBe(1);
    const q = s.player.quests[0]!;
    expect(q.fromNpcId).toBe(npc.id);
    expect(q.title).toContain(npc.name);
    expect(q.rewardFactionId).toBeNull();
    talk(ctx, 0, 'request');
    expect(s.player.quests.length).toBe(1);
    const other = alone(40);
    other.s.player.quests = Array.from({ length: content.balance.maxActiveQuests }, (_, i) => ({
      ...q,
      id: `x${i}`,
      fromNpcId: undefined,
    }));
    talk(ctxOf(other.s), 0, 'request');
    expect(other.s.player.quests.every((x) => x.fromNpcId === undefined)).toBe(true);
  });

  it('배달 부탁은 기한을 정하고, 현상수배 부탁은 원수를 노린다', () => {
    const { s, npc } = alone(40);
    const ctx = ctxOf(s);
    const d = postRequest(ctx, npc, topic('request_letter'))!;
    expect(d.kind).toBe('delivery');
    expect(d.deadlineDay).not.toBeNull();
    const foe = s.npcs.find((x) => x.alive && x.id !== npc.id)!;
    foe.ties = [];
    expect(addTie(npc, foe, 'enemy', 3)).toBe(true);
    const b = postRequest(ctx, npc, topic('request_score'))!;
    expect(b.kind).toBe('bounty');
    expect(b.targetNpcId).toBe(foe.id);
  });

  it('원수도 악인도 없으면 현상수배 대신 배달을 부탁한다', () => {
    const { s, npc } = alone(40);
    for (const x of s.npcs) if (x.id !== npc.id) Object.assign(x, { factionId: null, honor: 0 });
    const q = postRequest(ctxOf(s), npc, topic('request_score'))!;
    expect(q.kind).toBe('delivery');
  });

  it('부탁을 들어주면 의뢰인이 은혜로 기억한다 (죽었으면 보상만)', () => {
    const { s, npc } = alone(40);
    const ctx = ctxOf(s);
    const q = postRequest(ctx, npc, topic('request_letter'))!;
    s.player.quests.push(q);
    completeQuest(ctx, q);
    expect(npc.memory.map((m) => [m.kind, m.amount, m.cause])).toEqual([
      ['favor', T.requestFavor, '부탁을 들어주었다'],
    ]);
    const q2 = postRequest(ctx, npc, topic('request_letter'))!;
    s.player.quests.push(q2);
    npc.alive = false;
    const silver = s.player.silver;
    completeQuest(ctx, q2);
    expect(npc.memory.length).toBe(1);
    expect(s.player.silver).toBe(silver + q2.rewardSilver);
  });

  it('비밀은 관계가 깊어야 하고 인물마다 한 번만 듣는다', () => {
    const shallow = alone(20, 0.5);
    talk(ctxOf(shallow.s), 0, 'secret');
    expect(shallow.s.record.insightGained.talk ?? 0).toBe(0);
    const { s, npc } = alone(60, 0.5);
    const ctx = new Ctx(s, sample);
    talk(ctx, 0, 'secret');
    expect(s.record.insightGained.talk).toBe(topic('secret_martial').insight);
    expect(s.player.flags).toContain(`secret:${npc.id}`);
    talk(ctx, 0, 'secret');
    expect(s.record.insightGained.talk).toBe(topic('secret_martial').insight);
  });

  it('결정론: 같은 상태 → 같은 응답', () => {
    const run = () => {
      const { s } = alone(40);
      const ctx = ctxOf(s);
      talk(ctx, 0, 'request');
      talk(ctx, 0, 'rumor');
      return [ctx.out, s.player.quests];
    };
    expect(run()).toEqual(run());
  });
});

describe('M17.3 대화 Tab 완성', () => {
  it('대화는 이 칸의 인물 이름을 받고, 뒤에 붙은 화제는 남긴다', () => {
    const { s, npc } = alone(0);
    expect(argOptions(s, content, 'talk')).toEqual([npc.name]);
    expect(completeArg(s, content, `대화 ${npc.name.slice(0, 1)}`)).toEqual([`대화 ${npc.name}`]);
    expect(resolveArgName(s, content, `대화 ${npc.name}`)).toBe('대화 1');
    expect(resolveArgName(s, content, `대화 ${npc.name} 부탁`)).toBe('대화 1 부탁');
    expect(resolveArgName(s, content, '대화 1 비밀')).toBe('대화 1 비밀');
  });
});
