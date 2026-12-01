import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { parseContent } from '../src/content/load.js';
import { completeArg, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { deserialize, serialize } from '../src/engine/save.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { pathBetween } from '../src/engine/travel.js';
import { steps, zoneAt } from '../src/world/generate.js';
import { content, game } from './helpers/fixtures.js';

const quiet = {
  ...content,
  balance: {
    ...content.balance,
    npcCount: 1,
    duelChance: 0,
    encounterBaseChance: 0,
    encounterPerDanger: 0,
    fortuneChance: 0,
  },
};

function setup() {
  const state = game(72);
  const towns = state.world.sites.filter((site) => site.kind === 'town');
  const origin = towns.find((a) =>
    towns.some(
      (b) =>
        a.id !== b.id &&
        steps(a, b) <= 12 &&
        zoneAt(state.world, a.x, a.y) === zoneAt(state.world, b.x, b.y),
    ),
  )!;
  const npc = state.npcs[0]!;
  Object.assign(npc, {
    name: '임수련',
    x: origin.x,
    y: origin.y,
    honor: 0.6,
    relation: 30,
    goalSiteId: origin.id,
    goalKind: 'train',
    goalDays: 30,
  });
  state.npcs = [npc];
  Object.assign(state.player, { x: origin.x, y: origin.y });
  return { state, npc, origin };
}

function command(state: GameState, line: string, c = quiet) {
  return step(state, parseCommand(resolveArgName(state, c, line))!, c);
}

describe('M17.3 인물의 대화 화제', () => {
  it('기존 인사는 친분을 쌓고, 같은 순서의 화제를 글과 Tab으로 보여 준다', () => {
    const { state, npc } = setup();
    const greeted = command(state, '대화 1');
    expect(greeted.state.npcs[0]?.relation).toBe(npc.relation + 2);
    expect(greeted.messages.join('\n')).toContain('1. 소문 · 2. 부탁 · 3. 비밀');
    expect(completeArg(state, quiet, '대화 임')).toEqual(['대화 임수련']);
    expect(completeArg(state, quiet, '대화 1 ')).toEqual([
      '대화 1 소문',
      '대화 1 부탁',
      '대화 1 비밀',
    ]);
    expect(completeArg(state, quiet, '대화 임수련 비')).toEqual(['대화 임수련 비밀']);
    expect(resolveArgName(state, quiet, '대화 임수련 부탁')).toBe('대화 1 2');
    expect(command(state, '대화 1 0').state).toEqual(state);
    expect(command(state, '대화 1 4').messages.join('\n')).toContain('그런 화제');
    npc.name = '임 수련';
    expect(completeArg(state, quiet, '대화 임 수')).toEqual(['대화 임 수련']);
    expect(completeArg(state, quiet, '대화 임 수련 비')).toEqual(['대화 임 수련 비밀']);
    expect(resolveArgName(state, quiet, '대화 임 수련 부탁')).toBe('대화 1 2');
  });

  it('친분과 성향에 따라 비밀을 털어놓고 소문은 기존 강호 기록에서 전한다', () => {
    const { state, npc } = setup();
    const art = getArt(content, npc.artId).name;
    const trusted = command(state, '대화 1 3');
    expect(trusted).toEqual(command(state, '대화 임수련 비밀'));
    expect(trusted.messages.join('\n')).toContain(art);
    expect(trusted.state.npcs[0]?.relation).toBe(npc.relation);
    npc.relation = 29;
    expect(command(state, '대화 1 비밀').messages.join('\n')).not.toContain(art);
    npc.relation = 30;
    npc.honor = -0.01;
    expect(command(state, '대화 1 비밀').messages.join('\n')).not.toContain(art);
    state.rumors.push({ id: 99, day: state.day, weight: 2, text: '북해 나루에 짐배가 닿는다.' });
    expect(command(state, '대화 1 소문').messages.join('\n')).toContain(
      '북해 나루에 짐배가 닿는다.',
    );
    npc.relation = -1;
    expect(command(state, '대화 1 소문').messages.join('\n')).not.toContain(
      '북해 나루에 짐배가 닿는다.',
    );
  });

  it('부탁은 저장 가능한 일회성 서신 의뢰가 되고 도착하면 부탁한 인물의 은혜로 기록된다', () => {
    const { state, npc, origin } = setup();
    const asked = command(state, '대화 임수련 부탁');
    const quest = asked.state.player.quests[0]!;
    expect(quest).toMatchObject({
      kind: 'delivery',
      requesterNpcId: npc.id,
      siteId: origin.id,
      rewardSilver: 8,
    });
    expect(quest.deadlineDay).toBeGreaterThan(state.day);
    const loaded = deserialize(serialize(asked.state), quiet);
    expect(loaded).toEqual(asked.state);
    expect(command(loaded, '일지').messages.join('\n')).toContain(quest.title);
    expect(command(loaded, '대화 1 2').state.player.quests).toEqual([quest]);

    const dest = loaded.world.sites.find(({ id }) => id === quest.destSiteId)!;
    let reached = loaded;
    for (const tile of pathBetween(origin, dest).slice(1)) {
      const p = reached.player;
      const dir = tile.x > p.x ? 'e' : tile.x < p.x ? 'w' : tile.y > p.y ? 's' : 'n';
      reached = step(reached, { type: 'move', dir }, quiet).state;
    }
    expect(reached.player.quests).toHaveLength(0);
    expect(reached.player.silver - loaded.player.silver).toBe(quest.rewardSilver);
    expect(reached.relationships).toMatchObject([
      { kind: 'favor', sourceId: 'delivery', from: { npcId: npc.id }, heardFromNpcId: null },
    ]);
    Object.assign(reached.player, { x: origin.x, y: origin.y });
    expect(command(reached, '대화 1 부탁').state.player.quests).toHaveLength(0);
  });

  it('의뢰 한도와 거리를 검사하고, 의뢰를 받지 못한 시도는 부탁을 소모하지 않는다', () => {
    const { state } = setup();
    const noRoom = { ...quiet, balance: { ...quiet.balance, maxActiveQuests: 0 } };
    const full = command(state, '대화 1 부탁', noRoom);
    expect(full.messages.join('\n')).toContain('의뢰는 0개까지');
    expect(full.state.questSeq).toBe(state.questSeq);
    expect(full.state.npcs[0]?.requestedTopics).toBeUndefined();
    expect(command(full.state, '대화 1 부탁').state.player.quests).toHaveLength(1);

    const noDestination = {
      ...quiet,
      dialogue: quiet.dialogue.map((topic) =>
        topic.kind === 'request' ? { ...topic, request: { ...topic.request, range: 1 } } : topic,
      ),
    };
    expect(command(state, '대화 1 부탁', noDestination).state.player.quests).toHaveLength(0);
  });

  it('세력 전용 화제는 해당 인물 번호에만 보이고, 데이터는 고유한 이름과 세 가지 무조건 변주가 필요하다', () => {
    const { npc, state } = setup();
    const factionId = content.factions[0]!.id;
    const rumor = content.dialogue.find((topic) => topic.kind === 'rumor')!;
    const topic = { ...rumor, id: 'faction_news', name: '사문', factions: [factionId] };
    const scoped = { ...quiet, dialogue: [topic, ...quiet.dialogue] };
    expect(completeArg(state, scoped, '대화 1 사')).toEqual(['대화 1 사문']);
    expect(resolveArgName(state, scoped, '대화 1 소문')).toBe('대화 1 2');
    npc.factionId = null;
    expect(completeArg(state, scoped, '대화 1 사')).toEqual([]);
    expect(resolveArgName(state, scoped, '대화 1 소문')).toBe('대화 1 1');
    expect(() =>
      parseContent({ ...scoped, dialogue: [{ ...topic, reply: topic.reply.slice(0, 2) }] }),
    ).toThrow(/3개 이상/);
    expect(() =>
      parseContent({ ...scoped, dialogue: [topic, { ...topic, id: 'duplicated' }] }),
    ).toThrow(/중복 화제 이름/);
    expect(() =>
      parseContent({ ...scoped, dialogue: [{ ...topic, factions: ['missing'] }] }),
    ).toThrow(/dialogue\.faction_news\.factions/);
  });
});
