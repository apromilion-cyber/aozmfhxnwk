import { describe, expect, it } from 'vitest';
import type { Content } from '../src/content/schema.js';
import { parseContent } from '../src/content/load.js';
import { Ctx } from '../src/engine/context.js';
import type { Command } from '../src/engine/commands.js';
import { eligibleFortunes } from '../src/engine/fortune.js';
import { deserialize, serialize } from '../src/engine/save.js';
import type { GameState, Quest } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { content, game } from './helpers/fixtures.js';

const quiet: Content = {
  ...content,
  balance: {
    ...content.balance,
    npcCount: 2,
    duelChance: 0,
    encounterBaseChance: 0,
    encounterPerDanger: 0,
    fortuneChance: 0,
    ambushPerDangerOnRest: 0,
    restTicks: 1,
  },
};

const names = ['임수련', '하운', '정연호'];
const rest = { type: 'rest' } as const;
const journal = { type: 'journal' } as const;

function atTown() {
  const state = game(72);
  const town = state.world.sites.find((site) => site.kind === 'town' && site.x > 0)!;
  const factionId = content.factions.find((f) => f.kind === 'merchant')!.id;
  state.player.x = town.x;
  state.player.y = town.y;
  state.npcs = state.npcs.slice(0, 3).map((npc, i) => ({
    ...npc,
    name: names[i]!,
    factionId,
    x: town.x,
    y: town.y,
    exp: 0,
    gear: [],
    goalKind: 'train',
    goalSiteId: town.id,
    goalDays: 30,
  }));
  return { state, town, factionId };
}

function morning(state: GameState) {
  return { ...state, tick: (state.day + 1) * quiet.balance.ticksPerDay - 1 };
}

describe('M17.2 은원과 방문 기연', () => {
  it('서신을 전한 때부터 소문과 보은까지 같은 시드에서 같은 흐름을 따른다', () => {
    const { state, town, factionId } = atTown();
    const [origin, visitor] = state.npcs;
    state.npcs.pop();
    const q: Quest = {
      id: 'letter',
      kind: 'delivery',
      siteId: state.world.sites.find((site) => site.kind === 'town' && site.id !== town.id)!.id,
      title: '서신 전달',
      targetNpcId: null,
      destSiteId: town.id,
      deadlineDay: 3,
      rewardSilver: 5,
      rewardFame: 1,
      rewardFactionId: factionId,
      rewardRep: 5,
      rewardInfamy: 0,
      enemyFactionId: null,
      eventId: null,
    };
    state.player.quests.push(q);
    state.player.x = town.x - 1;
    const arrive: Command = { type: 'move', dir: 'e' };
    const delivered = step(state, arrive, quiet);
    expect(delivered.state.relationships).toMatchObject([
      { from: { npcId: origin!.id }, kind: 'favor', sourceId: 'delivery', heardFromNpcId: null },
    ]);
    expect(delivered.messages.join('\n')).toContain('의뢰 완수');
    expect(step(delivered.state, rest, quiet).state.event).toBeNull();
    const visit = step(morning(delivered.state), rest, quiet);
    expect(visit).toEqual(step(morning(step(state, arrive, quiet).state), rest, quiet));
    expect(visit.state.event).toMatchObject({
      fortuneId: 'repaying_a_letter',
      relationship: { visitorNpcId: visitor!.id, originNpcId: origin!.id },
    });
    expect(visit.state.relationships[1]).toMatchObject({
      heardFromNpcId: origin!.id,
      visited: true,
    });
    expect(
      visit.state.rumors.some(
        ({ text }) => text.includes(visitor!.name) && text.includes(origin!.name),
      ),
    ).toBe(true);
    const continued = deserialize(serialize(visit.state), quiet);
    expect(continued).toEqual(visit.state);
    expect(step(continued, { type: 'look' }, quiet).messages.join('\n')).toContain(visitor!.name);
    const paid = step(continued, { type: 'choose', index: 0 }, quiet).state;
    expect(paid.player.silver - continued.player.silver).toBe(8);
    expect(step(morning(paid), rest, quiet).state.event).toBeNull();
    expect(step(morning(paid), rest, quiet).state.relationships).toHaveLength(2);
    const log = step(paid, journal, quiet).messages.join('\n');
    expect(log).toContain('서신 전달');
    expect(log).toContain(`전한 인물 ${origin!.name}`);
    expect(log).toContain('찾아옴');
  });

  it('죽은 벗의 지인 둘이 소식을 전하고, 결투와 물러서기를 선택할 수 있다', () => {
    const { state } = atTown();
    const [origin, speaker, visitor] = state.npcs;
    state.player.fame = 4;
    state.player.baseStats.agi = 50;
    const duel = step(state, { type: 'challenge', index: 0 }, quiet).state;
    duel.combat!.enemies[0]!.hp = 1;
    const won = step(duel, { type: 'attack', index: 0 }, quiet).state;
    expect(won.npcs[0]?.alive).toBe(false);
    expect(won.relationships[0]).toMatchObject({
      sourceId: 'npc_slain',
      from: { npcId: origin!.id },
    });
    const visit = step(morning(won), rest, quiet);
    expect(visit.state.relationships[1]).toMatchObject({
      from: { npcId: visitor!.id },
      originNpcId: origin!.id,
      heardFromNpcId: speaker!.id,
    });
    expect(visit.state.event?.fortuneId).toBe('pursuer_of_a_fallen_friend');
    expect(visit.messages.join('\n')).toContain('명성 -2');
    const duelAgain = step(visit.state, { type: 'choose', index: 0 }, quiet).state;
    expect(duelAgain.combat?.enemies[0]?.snapshot.npcId).toBe(visitor!.id);
    const left = step(visit.state, { type: 'choose', index: 1 }, quiet).state;
    expect(left.status).toBe('exploring');
    expect(left.combat).toBeNull();
    expect(left.player.fame).toBe(visit.state.player.fame - 2);
    const log = step(left, journal, quiet).messages.join('\n');
    expect(log).toContain(`인물 처치 · 당사자 ${origin!.name} · 전한 인물 ${speaker!.name}`);
  });

  it('소문을 들은 이가 방문 범위 밖이거나 시스템이 꺼져 있으면 기연이 열리지 않는다', () => {
    const { state } = atTown();
    const [origin, visitor] = state.npcs;
    state.npcs.pop();
    state.relationships.push({
      from: { kind: 'npc', npcId: origin!.id },
      toward: { kind: 'player' },
      kind: 'favor',
      sourceId: 'delivery',
      tick: 0,
      strength: 35,
      heardFromNpcId: null,
    });
    const disabled = { ...quiet, balance: { ...quiet.balance, relationshipsEnabled: false } };
    const noSystem = step(morning(state), rest, disabled).state;
    expect(noSystem.relationships).toEqual(state.relationships);
    expect(noSystem.event).toBeNull();

    const zeroRange = {
      ...quiet,
      balance: {
        ...quiet.balance,
        relationships: { ...quiet.balance.relationships, visitRange: 0 },
      },
    };
    visitor!.x -= 1;
    const heard = step(morning(state), rest, zeroRange).state;
    expect(heard.relationships).toHaveLength(2);
    expect(heard.event).toBeNull();
    expect(step(heard, journal, quiet).state.event).toBeNull();
    expect(step(heard, rest, quiet).state.event?.fortuneId).toBe('repaying_a_letter');
    heard.npcs.find((npc) => npc.id === visitor!.id)!.alive = false;
    expect(step(heard, rest, quiet).state.event).toBeNull();
  });

  it('방문 기연은 길에서 무작위로 뽑히지 않고 일반 기연은 방문자를 전투 대상으로 쓸 수 없다', () => {
    const { state, town } = atTown();
    state.player.x -= 1;
    const tile = state.world.tiles[state.player.y * state.world.width + state.player.x]!;
    const fortune = structuredClone(quiet.fortunes.find((f) => f.relationship?.kind === 'grudge')!);
    fortune.terrains = [tile.terrain];
    expect(eligibleFortunes(new Ctx(state, { ...quiet, fortunes: [fortune] }))).toEqual([]);
    delete fortune.relationship;
    expect(() =>
      parseContent({
        ...quiet,
        fortunes: [...quiet.fortunes, { ...fortune, id: 'bad_visitor', name: town.name }],
      }),
    ).toThrow(/결투는 은원 기연/);
  });
});
