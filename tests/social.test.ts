import { describe, expect, it } from 'vitest';
import { npcFoe } from '../src/engine/npc.js';
import { onFoeDefeated, title } from '../src/engine/reputation.js';
import { step } from '../src/engine/step.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/** 지정 세력의 NPC 하나를 플레이어 칸으로 데려온다 */
function bringNpc(s: GameState, factionId: string | null): Npc {
  const npc = s.npcs.find((n) => n.alive && n.factionId === factionId)!;
  for (const other of s.npcs) if (other.x === s.player.x && other.y === s.player.y) other.x = -99;
  npc.x = s.player.x;
  npc.y = s.player.y;
  return npc;
}

describe('NPC 상호작용', () => {
  it('대화하면 관계가 쌓이고 서로를 알게 된다', () => {
    const s = game(1);
    const npc = bringNpc(s, 'baengnyeon');
    npc.relation = 0;
    const r = step(s, { type: 'talk', index: 0 }, content).state;
    const after = r.npcs.find((n) => n.id === npc.id)!;
    expect(after.met).toBe(true);
    expect(after.relation).toBeGreaterThan(0);
  });

  it('관계가 깊어지면 협의 있는 고수에게 깨달음을 얻는다', () => {
    let s = game(1);
    const npc = bringNpc(s, 'cheongun');
    npc.exp = 300; // 일류
    npc.honor = 0.8;
    npc.relation = 28;
    s = step(s, { type: 'talk', index: 0 }, content).state;
    expect(s.player.insight).toBe(4);
  });

  it('도전하면 그 NPC 와 전투가 시작된다', () => {
    const s = game(1);
    const npc = bringNpc(s, 'cheongun');
    const r = step(s, { type: 'challenge', index: 0 }, content).state;
    expect(r.status).toBe('combat');
    expect(r.combat?.enemies[0].snapshot.npcId).toBe(npc.id);
  });

  it('원수지간 세력의 문도는 마주치면 덤벼들 수 있다', () => {
    let attacked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = game(seed);
      s.factions.find((f) => f.id === 'heukrang')!.playerRep = -100;
      // 플레이어 옆 칸에 흑랑채 문도를 세우고 그 칸으로 이동
      const npc = bringNpc(s, 'heukrang');
      const dir = s.player.x > 0 ? 'w' : 'e';
      npc.x = s.player.x + (dir === 'w' ? -1 : 1);
      const r = step(s, { type: 'move', dir }, content).state;
      if (r.status === 'combat' && r.combat?.enemies[0].snapshot.npcId === npc.id) attacked++;
    }
    expect(attacked).toBeGreaterThan(3);
  });
});

describe('평판·성향', () => {
  it('정파 문도를 쓰러뜨리면 사(邪)로 기울고 악명이 오르며 그 세력과 우방의 평판이 떨어진다', () => {
    const ctx = ctxOf(game(1));
    const npc = ctx.s.npcs.find((n) => n.factionId === 'cheongun')!;
    onFoeDefeated(ctx, npcFoe(npc, content));
    const rep = (id: string) => ctx.s.factions.find((f) => f.id === id)!.playerRep;
    expect(rep('cheongun')).toBeLessThan(0);
    expect(rep('baengnyeon')).toBeLessThan(0); // 우방
    expect(rep('jeogyeom')).toBeGreaterThan(0); // 적대 세력은 반긴다
    expect(ctx.s.player.virtue).toBeLessThan(0);
    expect(ctx.s.player.infamy).toBeGreaterThan(0);
  });

  it('사파 무리를 쓰러뜨리면 정(正)으로 기울고 명성이 오른다', () => {
    const ctx = ctxOf(game(1));
    const npc = ctx.s.npcs.find((n) => n.factionId === 'heukrang')!;
    onFoeDefeated(ctx, npcFoe(npc, content));
    expect(ctx.s.player.virtue).toBeGreaterThan(0);
    expect(ctx.s.player.fame).toBeGreaterThan(0);
  });

  it('악랄한 낭인을 벌하면 정(正), 협의 있는 낭인을 해치면 사(邪)로 기운다', () => {
    const ctx = ctxOf(game(1));
    const ronin = ctx.s.npcs.filter((n) => n.factionId === null);
    const villain = ronin[0]!;
    const hero = ronin[1]!;
    villain.honor = -0.9;
    hero.honor = 0.9;
    onFoeDefeated(ctx, npcFoe(villain, content));
    expect(ctx.s.player.virtue).toBe(5);
    onFoeDefeated(ctx, npcFoe(hero, content));
    expect(ctx.s.player.virtue).toBe(-5);
    expect(ctx.s.player.infamy).toBe(5);
  });

  it('별칭은 명성과 성향을 따른다', () => {
    const p = game(1).player;
    expect(title(p)).toBe('무명소졸');
    expect(title({ ...p, fame: 80, virtue: 50 })).toBe('대협(大俠)');
    expect(title({ ...p, infamy: 80, virtue: -50 })).toBe('마두(魔頭)');
  });
});
