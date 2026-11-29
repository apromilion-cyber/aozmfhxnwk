import { describe, expect, it } from 'vitest';
import { NPC_GRUDGE_THRESHOLD } from '../src/engine/npc.js';
import { readFileSync } from 'node:fs';
import { newGame } from '../src/engine/newgame.js';
import { deserialize } from '../src/engine/save.js';
import type { Content } from '../src/content/schema.js';
import {
  bondJournalLines,
  checkBondVisit,
  remember,
  spreadFromSlain,
} from '../src/engine/bonds.js';
import { Ctx } from '../src/engine/context.js';
import { step } from '../src/engine/step.js';
import { victory } from '../src/engine/combat-end.js';
import { npcFoe } from '../src/engine/npc.js';
import { talk } from '../src/engine/social.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { addTie, assignTies, tieEnemies } from '../src/engine/ties.js';
import { dailyTick } from '../src/engine/worldsim.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('M17.2 은원 사건 데이터', () => {
  it('보은·복수 사건 표본이 하나씩 있다', () => {
    const kinds = new Set(content.bondEvents.map((e) => e.kind));
    expect([...kinds].sort()).toEqual(['repay', 'revenge']);
    expect(content.bondEvents.length).toBeGreaterThanOrEqual(12); // M17.6 볼륨
    expect(content.balance.bonds.maxTies).toBe(3);
  });
});

describe('M17.2 인물끼리의 관계', () => {
  const rule = {
    kinChance: content.balance.bonds.kinChance,
    maxTies: content.balance.bonds.maxTies,
  };

  it('새 강호의 인물은 관계를 갖고, 같은 시드면 같은 관계다', () => {
    const a = game(7);
    const b = newGame(7, '다른 이름', 'farmer_son', content);
    expect(a.npcs.map((n) => n.ties)).toEqual(b.npcs.map((n) => n.ties));
    expect(a.npcs.filter((n) => n.ties.length > 0).length).toBeGreaterThan(a.npcs.length / 2);
  });

  it('관계는 서로 맺고, 한 인물에 상한까지, 벗은 같은 세력이다', () => {
    const s = game(7);
    const byId = new Map(s.npcs.map((n) => [n.id, n]));
    for (const n of s.npcs) {
      expect(n.ties.length).toBeLessThanOrEqual(rule.maxTies);
      expect(new Set(n.ties.map((t) => t.npcId)).size).toBe(n.ties.length);
      for (const t of n.ties) {
        const o = byId.get(t.npcId);
        expect(o?.ties.some((x) => x.npcId === n.id && x.bond === t.bond)).toBe(true);
        if (t.bond === 'friend') expect(o?.factionId).toBe(n.factionId);
        expect(t.npcId).not.toBe(n.id);
      }
    }
  });

  it('지정한 인물에게만 관계를 붙인다 (리스폰)', () => {
    const s = game(7);
    for (const n of s.npcs) n.ties = [];
    const id = s.npcs.find((n) => n.factionId)!.id;
    assignTies(s.npcs, s.seed, new Set([id]), rule);
    const tied = s.npcs.filter((n) => n.ties.length > 0).map((n) => n.id);
    expect(tied).toContain(id);
    expect(tied.length).toBeLessThanOrEqual(3);
  });

  it('v12 세이브를 불러오면 인물에 관계가 채워진다', () => {
    const s = deserialize(fixture('save-v12.json'), content);
    expect(s.npcs.some((n) => n.ties.length > 0)).toBe(true);
  });
});

const B = content.balance.bonds;

/** 관계를 비운 강호에서 처음 몇 인물을 꺼낸다 */
function cleared(seed = 7): { s: GameState; n: Npc[] } {
  const s = game(seed);
  for (const x of s.npcs) x.ties = [];
  return { s, n: s.npcs.filter((x) => x.alive).slice(0, 6) };
}

describe('M17.2 기억과 전파', () => {
  it('기억은 5개까지, 넘치면 가장 오래된 것을 버리고, 관계 수치가 움직인다', () => {
    const { s, n } = cleared();
    const ctx = ctxOf(s);
    const npc = n[0]!;
    npc.relation = 0;
    for (let i = 0; i < 6; i++) remember(ctx, npc, 'favor', 10, `일${i}`);
    expect(npc.memory.map((m) => m.cause)).toEqual(['일1', '일2', '일3', '일4', '일5']);
    expect(npc.relation).toBe(30);
    remember(ctx, npc, 'grudge', 50, '원한');
    expect(npc.relation).toBe(-20);
    remember(ctx, npc, 'grudge', 100, '큰 원한');
    // 기억만으로는 기존 원한 습격 문턱(-50)을 넘지 않는다: 복수는 방문(경지 제한)으로만
    expect(npc.relation).toBe(NPC_GRUDGE_THRESHOLD + 1);
    npc.relation = -80;
    remember(ctx, npc, 'grudge', 30, '또 원한');
    expect(npc.relation).toBe(-80);
  });

  it('죽은 이의 혈육·벗은 원한을, 원수는 은혜를 품는다. 죽은 관계 인물과 사라진 id는 건너뛴다', () => {
    const { s, n } = cleared();
    const ctx = ctxOf(s);
    const [victim, kin, friend, enemy, dead] = n as [Npc, Npc, Npc, Npc, Npc];
    for (const x of n) x.relation = 0;
    victim.ties = [
      { npcId: kin.id, bond: 'kin' },
      { npcId: friend.id, bond: 'friend' },
      { npcId: enemy.id, bond: 'enemy' },
      { npcId: dead.id, bond: 'kin' },
      { npcId: 'npc_사라짐', bond: 'kin' },
    ];
    dead.alive = false;
    spreadFromSlain(ctx, victim, '테스트이(가) 아무개을(를) 죽였다');
    expect(kin.memory).toEqual([
      {
        day: s.day,
        kind: 'grudge',
        amount: Math.round(B.killBase * B.kin),
        cause: '테스트가 아무개를 죽였다',
      },
    ]);
    expect(friend.memory[0]?.amount).toBe(Math.round(B.killBase * B.friend));
    expect(enemy.memory[0]?.kind).toBe('favor');
    expect(dead.memory).toEqual([]);
    expect(ctx.s.record.bonds.spread).toBe(3);
  });

  it('이름 있는 인물을 쓰러뜨리면 그 관계를 따라 원한이 번진다', () => {
    const { s, n } = cleared();
    const ctx = ctxOf(s);
    const [victim, kin] = n as [Npc, Npc];
    addTie(victim, kin, 'kin', 3);
    victory(ctx, npcFoe(victim, content));
    expect(kin.memory[0]?.kind).toBe('grudge');
    expect(kin.memory[0]?.cause).toContain(victim.name);
  });

  it('대화로 관계가 처음 깊어지면 은혜를 기억한다 (한 번만)', () => {
    const { s } = cleared();
    const npc = s.npcs.find((x) => x.alive && x.honor > 0)!;
    for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
    Object.assign(npc, { x: s.player.x, y: s.player.y, relation: 28 });
    const ctx = ctxOf(s);
    talk(ctx, 0);
    expect(npc.memory.map((m) => [m.kind, m.amount])).toEqual([['favor', B.talkFavor]]);
    talk(ctx, 0);
    expect(npc.memory.length).toBe(1);
  });

  it('인물끼리 죽이면 죽은 이의 혈육·벗이 이긴 이를 원수로 단다', () => {
    const { n } = cleared();
    const [loser, winner, kin, friend] = n as [Npc, Npc, Npc, Npc];
    addTie(loser, kin, 'kin', 3);
    addTie(loser, friend, 'friend', 3);
    tieEnemies(n, loser, winner, 3);
    expect(kin.ties).toContainEqual({ npcId: winner.id, bond: 'enemy' });
    expect(friend.ties).toContainEqual({ npcId: winner.id, bond: 'enemy' });
    expect(winner.ties.filter((t) => t.bond === 'enemy').length).toBe(2);
  });

  it('리스폰으로 들어온 문도도 관계를 갖는다', () => {
    const s = game(7);
    const ctx = ctxOf(s);
    const before = new Set(s.npcs.map((x) => x.id));
    for (const x of s.npcs.slice(0, s.npcs.length / 2)) x.alive = false;
    for (let d = 0; d < 40; d++) {
      ctx.s.day += 1;
      dailyTick(ctx);
    }
    const fresh = ctx.s.npcs.filter((x) => !before.has(x.id) && x.factionId);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.some((x) => x.ties.length > 0)).toBe(true);
  });
});

/** 방문이 반드시 일어나는 콘텐츠 */
/** 방문 확률 1, 사건은 M17.2 표본 둘만 (M17.6 볼륨과 무관하게 수치를 본다) */
const sure: Content = {
  ...content,
  bondEvents: content.bondEvents.filter((e) => ['repay_gift', 'revenge_visit'].includes(e.id)),
  balance: { ...content.balance, bonds: { ...B, visitChance: 1 } },
};

/** 플레이어 칸에 기억을 품은 하수 인물 하나를 세운다 (다른 인물의 기억은 비운다) */
function visitor(kind: 'favor' | 'grudge', amount: number): { s: GameState; npc: Npc } {
  const s = game(7);
  for (const x of s.npcs) x.memory = [];
  const npc = s.npcs.find((x) => x.alive && x.factionId === null)!;
  Object.assign(npc, {
    exp: 0,
    relation: kind === 'grudge' ? -60 : 30,
    x: s.player.x + 1,
    y: s.player.y,
  });
  npc.memory = [{ day: 0, kind, amount, cause: '그날의 일' }];
  return { s, npc };
}

describe('M17.2 보은·복수 방문', () => {
  it('은혜를 품은 인물이 찾아와 은자와 깨달음을 주고, 은혜 기억은 갚은 것으로 지운다', () => {
    const { s, npc } = visitor('favor', 40);
    const ctx = new Ctx(s, sure);
    const silver = s.player.silver;
    const insight = s.player.insight;
    expect(checkBondVisit(ctx)).toBe(true);
    expect(ctx.s.player.silver - silver).toBeGreaterThanOrEqual(20);
    expect(ctx.s.player.silver - silver).toBeLessThanOrEqual(50);
    expect(ctx.s.player.insight).toBe(insight + 3);
    expect(ctx.s.record.insightGained.bond).toBe(3);
    expect(npc.memory).toEqual([]);
    expect([npc.x, npc.y]).toEqual([s.player.x, s.player.y]);
    expect(ctx.s.record.bonds.repaid).toBe(1);
    expect(ctx.out.join('\n')).toContain('그날의 일');
  });

  it('원한을 품은 인물이 찾아와 덤빈다', () => {
    const { s, npc } = visitor('grudge', 50);
    s.player.exp = content.realms[2]!.expRequired;
    const ctx = new Ctx(s, sure);
    expect(checkBondVisit(ctx)).toBe(true);
    expect(ctx.s.status).toBe('combat');
    expect(ctx.s.combat?.enemies[0]?.snapshot.npcId).toBe(npc.id);
    expect(ctx.s.combat?.enemies.length).toBe(1);
    expect(ctx.s.record.bonds.avenged).toBe(1);
    expect(npc.memory).toEqual([]);
  });

  it('원수는 플레이어보다 경지가 낮고 플레이어가 성할 때만 온다, 못 오면 기억은 남는다', () => {
    const hurt = visitor('grudge', 90);
    hurt.s.player.exp = content.realms[2]!.expRequired;
    hurt.s.player.hp = 1;
    expect(checkBondVisit(new Ctx(hurt.s, sure))).toBe(false);
    const { s, npc } = visitor('grudge', 90);
    s.player.exp = 0;
    const ctx = new Ctx(s, sure);
    expect(checkBondVisit(ctx)).toBe(false);
    expect(npc.memory.length).toBe(1);
  });

  it('기억이 얕거나 동료·사부인 인물은 찾아오지 않는다', () => {
    const shallow = visitor('favor', 10);
    expect(checkBondVisit(new Ctx(shallow.s, sure))).toBe(false);
    const ally = visitor('favor', 40);
    ally.s.player.companions.push({ npcId: ally.npc.id, loyalty: 100 });
    expect(checkBondVisit(new Ctx(ally.s, sure))).toBe(false);
  });

  it('후보가 없으면 인카운터 난수를 쓰지 않는다', () => {
    const { s } = visitor('favor', 10);
    const ctx = new Ctx(s, content);
    expect(checkBondVisit(ctx)).toBe(false);
    expect(ctx.commit().rngs.encounter).toEqual(s.rngs.encounter);
  });

  it('같은 상태 → 같은 방문', () => {
    const { s } = visitor('favor', 40);
    const a = new Ctx(structuredClone(s), sure);
    const b = new Ctx(structuredClone(s), sure);
    checkBondVisit(a);
    checkBondVisit(b);
    expect(a.out).toEqual(b.out);
    expect(a.commit()).toEqual(b.commit());
  });

  it('일지에서 은원의 출처를 글로 본다', () => {
    const { s, npc } = visitor('grudge', 64);
    npc.memory[0]!.cause = '테스트가 아무개를 죽였다';
    expect(bondJournalLines(ctxOf(s))).toEqual([
      '은원',
      `  · ${npc.name} — 원한 64: 테스트가 아무개를 죽였다 (1일째)`,
    ]);
    const out = step(s, { type: 'journal' }, content).messages.join('\n');
    expect(out).toContain('맡은 의뢰가 없다.');
    expect(out).toContain('테스트가 아무개를 죽였다');
  });
});
