import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { completeArg, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { dailyEvents } from '../src/engine/events.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  parseLegacy,
  recordLife,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { factionHome, npcFoe, npcsHere } from '../src/engine/npc.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const config = content.balance.disciples;
const peak = content.realms.find(({ id }) => id === config.minRealm)!;
const arts = ['taejo_jangkwon', 'samjae_geom', 'ohodan_do', 'pasan_do'];
const disabled = { ...content, balance: { ...content.balance, disciplesEnabled: false } };
const play = (s: GameState, line: string, c = content) =>
  step(s, parseCommand(resolveArgName(s, c, line))!, c);

function meeting() {
  const s = game(94);
  const names = ['한운호', '설유진', '황보휘'];
  const visitors = s.npcs.slice(0, names.length);
  visitors.forEach((npc, i) => {
    Object.assign(npc, {
      name: names[i],
      alive: true,
      factionId: null,
      exp: 0,
      honor: 0,
      relation: config.minRelation,
      x: s.player.x,
      y: s.player.y,
    });
  });
  s.player.exp = peak.expRequired;
  s.player.arts = arts.map((id) => ({ id, stage: config.minArtStage, exp: 0 }));
  return { s, npc: visitors[0]! };
}

describe('제자와 무공 전수', () => {
  it('절정 경지와 친분을 갖춘 뒤 확정하며 이름과 번호로 같은 인물을 고른다', () => {
    const { s, npc } = meeting();
    const input = '제자 한운호 확정';
    expect(resolveArgName(s, content, input)).toBe('제자 1 확정');
    expect(completeArg(s, content, '제자 한')).toContain('제자 한운호');
    expect(parseCommand('제자 1 잘못된인자')).toBeNull();
    expect(parseCommand('전수 1 2 3')).toBeNull();
    s.player.exp -= 1;
    expect(play(s, input).messages.join('\n')).toContain('절정 경지부터');
    s.player.exp += 1;
    npc.relation -= 1;
    expect(play(s, input).messages.join('\n')).toContain(
      `호감 ${npc.relation}/${config.minRelation}`,
    );
    npc.relation += 1;
    npc.exp = peak.expRequired;
    expect(play(s, input).messages.join('\n')).toContain('나보다 낮은 경지');
    npc.exp = 0;
    expect(play(s, '제자 1').state).toEqual(s);
    expect(play(s, input, disabled).state).toEqual(s);
    const accepted = play(s, input);
    expect(play(s, input)).toEqual(accepted);
    expect(accepted.state.tick).toBe(s.tick + config.actionTicks);
    expect(accepted.state.player.disciples).toEqual([
      { npcId: npc.id, name: npc.name, acceptedTick: s.tick, artIds: [] },
    ]);
    expect(play(accepted.state, '보기').messages.join('\n')).toMatch(/한운호.*나의 제자/);
    expect(play(accepted.state, input).state).toEqual(accepted.state);
    const two = play(accepted.state, '제자 2 확정').state;
    expect(two.player.disciples).toHaveLength(config.maxDisciples);
    expect(play(two, '제자 3 확정').state).toEqual(two);
  });

  it('곁에 있는 제자에게 3성 이상의 초식을 전수하고 세 가지 초식을 저장한다', () => {
    const { s } = meeting();
    const accepted = play(s, '제자 1 확정').state;
    accepted.player.arts[0]!.stage -= 1;
    const preview = play(accepted, '전수 1');
    expect(preview.state).toEqual(accepted);
    expect(preview.messages.join('\n')).toContain('삼재검');
    expect(preview.messages.join('\n')).not.toContain('태조장권');
    const npc = accepted.npcs[0]!;
    npc.x += 1;
    expect(play(accepted, '전수 1 1').messages.join('\n')).toContain('같은 곳');
    npc.x -= 1;
    npc.alive = false;
    expect(play(accepted, '전수 1 1').messages.join('\n')).toContain('세상을 떠났다');
    npc.alive = true;
    const first = play(accepted, '전수 1 1').state;
    expect(play(first, '전수 1 1').state).toEqual(first);
    const second = play(first, '전수 1 2').state;
    const third = play(second, '전수 1 3').state;
    expect(third.player.disciples[0]?.artIds).toEqual(arts.slice(1));
    expect(npcFoe(third.npcs[0]!, content).arts).toEqual(expect.arrayContaining(arts.slice(1)));
    expect(play(third, '전수 1 1').messages.join('\n')).toContain('최대 3종');
    expect(deserialize(serialize(third), content)).toEqual(third);
  });

  it('생애를 마친 뒤 동일 시드에서 다시 만나고 사부로 모실 수 있다', () => {
    const { s, npc } = meeting();
    const taught = play(play(s, '제자 1 확정').state, '전수 1 2').state;
    const last = { ...taught, tick: 15 * content.balance.ticksPerDay, day: 15 };
    const ended = play(last, '은거 확정').state;
    const { legacy } = recordLife(emptyLegacy(), ended, content);
    const saved = parseLegacy(JSON.stringify(legacy));
    expect(saved.lives[0]?.disciples[0]).toMatchObject({ alive: true, artIds: ['samjae_geom'] });
    const { setup } = buildSetup(saved, defaultChoices(content), content);
    const fresh = newGame(151, '새 이름', 'farmer_son', content, setup);
    expect(newGame(151, '새 이름', 'farmer_son', content, setup)).toEqual(fresh);
    const returning = fresh.npcs.find((n) => n.formerDisciple)!;
    expect(returning.name).toBe(npc.name);
    expect(returning.id).not.toBe(npc.id);
    expect(returning.formerDisciple).toEqual({ role: 'master', teacher: s.player.name });
    expect(play(fresh, '전설').messages.join('\n')).toMatch(/한운호.*전생의 제자/);
    expect(play(fresh, '보기').messages.join('\n')).toContain('한운호');
    const index = npcsHere(fresh).indexOf(returning) + 1;
    const disciple = play(fresh, `사사 ${index}`).state;
    expect(disciple.player.master?.npcId).toBe(returning.id);
    expect(disciple.player.arts.map(({ id }) => id)).toContain('samjae_geom');
    expect(deserialize(serialize(disciple), content)).toEqual(disciple);

    // 같은 제자를 다시 들여도 그 뒤 강호에서 새 id를 받는다.
    fresh.player.exp = peak.expRequired;
    const acceptedAgain = play(fresh, `제자 ${index} 확정`).state;
    const next = recordLife(saved, { ...acceptedAgain, status: 'dead' }, content).legacy;
    const nextSetup = buildSetup(next, defaultChoices(content), content).setup;
    const returnedAgain = newGame(151, '새 이름', 'farmer_son', content, nextSetup).npcs.find(
      (n) => n.formerDisciple,
    );
    expect(returnedAgain?.name).toBe(returning.name);
    expect(returnedAgain?.id).not.toBe(returning.id);
  });

  it('원수는 다른 마을에서 다시 만나고 살아 있는 문파 제자는 정세에 수장으로 나온다', () => {
    const { s } = meeting();
    const accepted = play(play(s, '제자 1 확정').state, '제자 2 확정').state;
    const factionId = content.factions.find(
      (f) => f.kind === 'sect' && factionHome(s.world, f.id),
    )!.id;
    accepted.npcs[0]!.relation = -100;
    accepted.npcs[1]!.factionId = factionId;
    const { legacy } = recordLife(emptyLegacy(), { ...accepted, status: 'dead' }, content);
    const { setup } = buildSetup(legacy, defaultChoices(content), content);
    const fresh = newGame(151, '새 이름', 'farmer_son', content, setup);
    const rival = fresh.npcs.find((n) => n.formerDisciple?.role === 'rival')!;
    const leader = fresh.npcs.find((n) => n.formerDisciple?.role === 'leader')!;
    expect(rival.relation).toBe(-100);
    expect(npcsHere(fresh)).not.toContain(rival);
    const placed = { ...fresh, player: { ...fresh.player, x: rival.x, y: rival.y } };
    const count = npcsHere(placed).indexOf(rival) + 1;
    expect(play(placed, `대화 ${count}`).state.combat?.enemies[0]?.snapshot.npcId).toBe(rival.id);
    expect(leader).toMatchObject({ factionId, ...factionPosition(fresh, factionId) });
    const faction = fresh.factions.find((f) => f.id === factionId)!;
    expect(faction).toMatchObject({ leader: leader.name, leaderNpcId: leader.id });
    expect(play(fresh, '정세').messages.join('\n')).toContain(leader.name);
    leader.alive = false;
    const ctx = new Ctx(fresh, content);
    dailyEvents(ctx);
    expect(faction.leaderNpcId).toBeUndefined();
    expect(play(fresh, '전설').messages.join('\n')).toMatch(/설유진.*전 수장.*세상을 떠났다/);
  });

  it('죽은 제자는 돌아오지 않고 이전 v4에서 새 정보가 없는 제자는 무인으로 돌아온다', () => {
    const legacy = parseLegacy(
      readFileSync(new URL('./fixtures/legacy-v4.json', import.meta.url), 'utf8'),
    );
    const { setup } = buildSetup(legacy, defaultChoices(content), content);
    expect(
      newGame(151, '소담', 'farmer_son', content, setup).npcs.find((n) => n.formerDisciple),
    ).toMatchObject({ name: '한운호', formerDisciple: { role: 'master' } });
    expect(
      newGame(151, '소담', 'farmer_son', disabled, setup).npcs.some((n) => n.formerDisciple),
    ).toBe(false);
    legacy.lives[0]!.disciples[0]!.alive = false;
    const afterDeath = buildSetup(legacy, defaultChoices(content), content);
    expect(
      newGame(151, '소담', 'farmer_son', content, afterDeath.setup).npcs.some(
        (n) => n.formerDisciple,
      ),
    ).toBe(false);
  });

  it('기본 봇도 제자를 들이고 전수한다', () => {
    const { s } = meeting();
    const rng = new Rng(7);
    const accepted = heuristicCommand(s, content, rng);
    expect(accepted).toEqual({ type: 'disciple', index: 0, confirm: true });
    expect(heuristicCommand(step(s, accepted, content).state, content, rng)).toEqual({
      type: 'teach',
      index: 0,
      artIndex: 0,
    });
  });
});

function factionPosition(s: GameState, id: string) {
  const site = factionHome(s.world, id)!;
  return { x: site.x, y: site.y };
}
