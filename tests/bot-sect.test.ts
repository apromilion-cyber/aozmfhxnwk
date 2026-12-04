import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { Rng } from '../src/core/rng.js';
import { maxHp } from '../src/engine/character.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { heuristicCommand, leadsSect } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const bot = (s: GameState) => heuristicCommand(s, content, new Rng(3));
const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content).state;

/** 창파 조건을 갖추고 시작 마을에 선, 이끌기를 고르는 시드의 생애 */
function ready(lead: boolean): GameState {
  let seed = 1;
  while (leadsSect(game(seed)) !== lead) seed += 1;
  const s = structuredClone(game(seed));
  for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  return s;
}

describe('M18.2 봇의 문파 경영', () => {
  it('시드에 따라 창파 이끌기 또는 창파 확정', () => {
    expect(bot(ready(true))).toEqual({ type: 'found', confirm: false, lead: true });
    expect(bot(ready(false))).toEqual({ type: 'found', confirm: true });
  });

  it('문파를 세우면 모집 → 수련 → 파견, 이미 이끄는 문파로 다시 창파하지 않는다', () => {
    let s = run(ready(true), '창파 이끌기');
    expect(bot(s)).toEqual({ type: 'manage', action: 'recruit' });
    s = run(s, '경영 모집');
    // 파견할 수 있는 임무(문도 하나) 중 보상이 가장 큰 것
    const solo = content.missions.filter((m) => m.members === 1);
    const top = Math.max(...solo.map((m) => m.silver));
    const best = content.missions.findIndex((m) => m.members === 1 && m.silver === top);
    expect(bot(s)).toEqual({ type: 'manage', action: 'dispatch', index: best });
  });

  it('모집할 수 없고 금고가 넉넉하면 가장 싼 시설을 짓는다', () => {
    const s = run(ready(true), '창파 이끌기');
    s.ownSect!.members = Array.from({ length: content.balance.sectManage.maxMembers }, (_, i) => ({
      id: `m${i + 1}`,
      name: 'x',
      exp: 0,
      loyalty: 60,
      joinedDay: s.day,
      missionId: 'busy',
    }));
    s.ownSect!.treasury = 1000;
    const cheapest = Math.min(...content.facilities.map((f) => f.cost));
    const index = content.facilities.findIndex((f) => f.cost === cheapest);
    expect(bot(s)).toEqual({ type: 'manage', action: 'build', index });
    const built = run(s, `경영 건설 ${index + 1}`);
    expect(built.ownSect!.facilities).toHaveLength(1);
    expect(bot(built)).not.toEqual({ type: 'manage', action: 'build', index });
  });

  it('문파를 세운 지 20일이 지나면 어디서든 창파 확정', () => {
    const s = run(ready(true), '창파 이끌기');
    s.ownSect!.foundedDay = s.day - 20;
    s.player.x += 1;
    expect(bot(s)).toEqual({ type: 'found', confirm: true });
  });
});

describe('봇의 결전 (2026-12-04)', () => {
  /** 문파를 이끌고, 시작 마을을 다툼 마을로 한 전쟁 중인 생애 */
  function atWar(): GameState {
    const s = run(ready(true), '창파 이끌기');
    const o = s.ownSect!;
    const enemy = s.factions.find((f) => {
      const k = content.factions.find((x) => x.id === f.id)?.kind;
      return k !== 'government' && s.npcs.some((n) => n.alive && n.factionId === f.id);
    })!;
    o.war = {
      factionId: enemy.id,
      siteId: o.siteId,
      startDay: s.day,
      endDay: s.day + 10,
      score: 0,
      done: false,
      won: null,
      duel: false,
    };
    s.player.hp = maxHp(s.player, content);
    return s;
  }

  it('다툼 마을에서 기혈이 가득하면 결전', () => {
    expect(bot(atWar())).toEqual({ type: 'manage', action: 'duel' });
  });

  it('기혈이 모자라면 먼저 객잔', () => {
    const s = atWar();
    s.player.hp = 1;
    s.player.silver = 100;
    expect(bot(s)).toEqual({ type: 'inn' });
  });

  it('이미 치렀거나 맞설 적 인물이 없으면 결전하지 않는다', () => {
    const done = atWar();
    done.ownSect!.war!.duel = true;
    expect(bot(done)).not.toEqual({ type: 'manage', action: 'duel' });
    const empty = atWar();
    for (const n of empty.npcs) if (n.factionId === empty.ownSect!.war!.factionId) n.alive = false;
    expect(bot(empty)).not.toEqual({ type: 'manage', action: 'duel' });
  });
});
