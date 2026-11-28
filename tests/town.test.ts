import { describe, expect, it } from 'vitest';
import { maxHp } from '../src/engine/character.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';
import { dailyTick } from '../src/engine/worldsim.js';

const run = (s: GameState, ...cmds: Parameters<typeof step>[1][]) =>
  cmds.reduce((acc, c) => step(acc, c, content).state, s);

describe('마을', () => {
  it('객잔: 은자를 내고 기혈·내력을 모두 회복한다', () => {
    const s = game(1);
    s.player.hp = 1;
    s.player.silver = 10;
    const r = step(s, { type: 'inn' }, content).state;
    expect(r.player.hp).toBe(maxHp(r.player, content));
    expect(r.player.silver).toBe(10 - content.balance.innPrice);
  });

  it('객잔: 은자가 모자라면 아무 일도 없다', () => {
    const s = game(1);
    s.player.hp = 1;
    s.player.silver = 0;
    const r = step(s, { type: 'inn' }, content);
    expect(r.state.player.hp).toBe(1);
    expect(r.messages.join()).toMatch(/모자란다/);
  });

  it('마을 밖에서는 객잔을 쓸 수 없다', () => {
    const s = game(1);
    s.player.x = s.world.start.x === 0 ? 1 : 0;
    s.player.y = s.world.start.y === 0 ? 1 : 0;
    expect(step(s, { type: 'inn' }, content).messages.join()).toMatch(/마을에서만/);
  });

  it('소문: 새 소문만 들려주고 커서를 옮긴다', () => {
    const ctx = ctxOf(game(2));
    for (let d = 0; d < 30; d++) dailyTick(ctx);
    const s = ctx.commit();
    s.player.silver = 5;
    const r = step(s, { type: 'rumor' }, content);
    expect(r.state.player.rumorCursor).toBe(s.rumorSeq);
    expect(r.messages.length).toBeGreaterThan(1);
  });

  it('상점에서 사고 사용할 수 있다', () => {
    const s = game(1);
    s.player.silver = 100;
    s.player.hp = 10;
    let r = run(s, { type: 'buy', index: 0 }, { type: 'buy', index: 0 });
    expect(r.player.inventory).toEqual([{ id: 'wound_salve', qty: 2 }]);
    r = run(r, { type: 'use', index: 0 });
    expect(r.player.hp).toBe(50);
    expect(r.player.inventory).toEqual([{ id: 'wound_salve', qty: 1 }]);
  });

  it('전투 중 아이템 사용은 턴을 소모한다', async () => {
    const { inCombat } = await import('./helpers/fixtures.js');
    const s = inCombat('nokrim_thug');
    s.player.inventory = [{ id: 'wound_salve', qty: 1 }];
    s.player.hp = 20;
    const r = step(s, { type: 'use', index: 0 }, content).state;
    expect(r.player.inventory).toEqual([]);
    expect(r.combat?.round ?? 99).toBeGreaterThan(s.combat!.round);
  });
});

describe('의뢰', () => {
  const boardHere = (s: GameState) => {
    const town = s.world.sites.find((x) => x.x === s.player.x && x.y === s.player.y)!;
    return s.questBoard.filter((q) => q.siteId === town.id);
  };

  it('호송 의뢰: 수락 시 기한이 정해지고, 목적지에 도착하면 보상', () => {
    let s = game(3);
    const idx = boardHere(s).findIndex((q) => q.kind === 'delivery');
    expect(idx, '이 시드의 시작 마을에 호송 의뢰가 있어야 한다').toBeGreaterThanOrEqual(0);
    s = step(s, { type: 'accept', index: idx }, content).state;
    const q = s.player.quests[0]!;
    expect(q.deadlineDay).not.toBeNull();
    const dest = s.world.sites.find((x) => x.id === q.destSiteId)!;
    // 목적지 옆 칸에서 한 칸 이동해 도착
    s.player.x = dest.x + (dest.x > 0 ? -1 : 1);
    s.player.y = dest.y;
    const silver = s.player.silver;
    const r = step(s, { type: 'move', dir: dest.x > 0 ? 'e' : 'w' }, content);
    expect(r.state.player.quests).toHaveLength(0);
    expect(r.state.player.silver).toBeGreaterThanOrEqual(silver + q.rewardSilver);
    expect(r.state.record.questsDone).toBe(1);
  });

  it('호송 의뢰: 기한이 지나면 실패하고 평판이 떨어진다', () => {
    let s = game(3);
    const idx = boardHere(s).findIndex((q) => q.kind === 'delivery');
    expect(idx, '시작 마을 게시판에 해당 의뢰가 있어야 한다').toBeGreaterThanOrEqual(0);
    s = step(s, { type: 'accept', index: idx }, content).state;
    const q = s.player.quests[0]!;
    s.tick = (q.deadlineDay! + 1) * content.balance.ticksPerDay - 1;
    s.day = q.deadlineDay!;
    const r = step(s, { type: 'rest' }, content);
    expect(r.state.player.quests).toHaveLength(0);
    expect(r.messages.join()).toMatch(/의뢰 실패/);
    expect(r.state.factions.find((f) => f.id === q.rewardFactionId)!.playerRep).toBeLessThan(0);
  });

  it('현상수배: 대상을 쓰러뜨리면 보상', () => {
    let s = game(6);
    const idx = boardHere(s).findIndex((q) => q.kind === 'bounty');
    expect(idx, '시작 마을 게시판에 해당 의뢰가 있어야 한다').toBeGreaterThanOrEqual(0);
    s = step(s, { type: 'accept', index: idx }, content).state;
    const q = s.player.quests[0]!;
    const target = s.npcs.find((n) => n.id === q.targetNpcId)!;
    // 대상을 플레이어 앞으로 데려오고, 플레이어를 압도적으로 강하게
    target.x = s.player.x;
    target.y = s.player.y;
    s.player.baseStats = { str: 200, agi: 200, con: 200, wis: 10 };
    s.player.hp = 5000;
    const here = s.npcs.filter((n) => n.alive && n.x === s.player.x && n.y === s.player.y);
    s = step(s, { type: 'challenge', index: here.indexOf(target) }, content).state;
    for (let i = 0; i < 20 && s.status === 'combat'; i++) {
      s = step(s, { type: 'attack', index: 0 }, content).state;
    }
    expect(s.npcs.find((n) => n.id === target.id)!.alive).toBe(false);
    expect(s.player.quests).toHaveLength(0);
    expect(s.record.questsDone).toBe(1);
  });

  it('동시에 맡을 수 있는 의뢰 수는 제한된다', () => {
    const s = game(3);
    s.player.quests = Array.from({ length: content.balance.maxActiveQuests }, (_, i) => ({
      ...s.questBoard[0]!,
      id: `dummy${i}`,
    }));
    const r = step(s, { type: 'accept', index: 0 }, content);
    expect(r.state.player.quests).toHaveLength(content.balance.maxActiveQuests);
  });
});
