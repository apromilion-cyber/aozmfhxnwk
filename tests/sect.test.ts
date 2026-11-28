import { describe, expect, it } from 'vitest';
import { getFaction } from '../src/content/lookup.js';
import { npcFoe } from '../src/engine/npc.js';
import { dailySectCheck, joinBlocker, onSectKill, sectWarnFlag } from '../src/engine/sect.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/** 지정 문파의 본산으로 순간이동 */
function atHq(factionId: string, seed = 1): GameState {
  const s = game(seed);
  const hq = s.world.sites.find((x) => x.kind === 'hq' && x.factionId === factionId)!;
  s.player.x = hq.x;
  s.player.y = hq.y;
  s.npcs = s.npcs.map((n) => (n.x === hq.x && n.y === hq.y ? { ...n, x: -99 } : n));
  return s;
}

function rep(s: GameState, id: string, v: number) {
  s.factions.find((f) => f.id === id)!.playerRep = v;
}

describe('문파 입문', () => {
  it('평판이 모자라면 입문할 수 없다', () => {
    const s = atHq('cheongun');
    rep(s, 'cheongun', 0);
    const r = step(s, { type: 'join' }, content);
    expect(r.state.player.sect).toBeNull();
    expect(r.messages.join('\n')).toMatch(/평판/);
  });

  it('성향이 맞지 않으면 입문할 수 없다 (사파는 협객을 받지 않는다)', () => {
    const s = atHq('heukrang');
    s.player.virtue = 50;
    expect(joinBlocker(ctxOf(s), getFaction(content, 'heukrang'))).toMatch(/성향/);
  });

  it('입문하면 최하 직위로 시작하고 평판이 오른다', () => {
    const s = atHq('baengnyeon');
    const r = step(s, { type: 'join' }, content).state;
    expect(r.player.sect).toMatchObject({ factionId: 'baengnyeon', rank: 0, merit: 0 });
    expect(r.factions.find((f) => f.id === 'baengnyeon')!.playerRep).toBeGreaterThan(0);
  });

  it('입문 불가 세력(관부·상단)은 거절한다', () => {
    const hq = game(1).world.sites.find((x) => x.factionId === 'gwanbu');
    expect(getFaction(content, 'gwanbu').join).toBeUndefined();
    expect(hq).toBeDefined();
  });
});

function member(factionId: string, merit = 0, rank = 0): GameState {
  const s = atHq(factionId);
  s.player.sect = { factionId, rank, merit, task: null, joinedDay: 0 };
  return s;
}

describe('무공 전수', () => {
  it('공적을 바치고 무공을 배운다', () => {
    const s = member('baengnyeon', 10);
    const r = step(s, { type: 'learn', index: 0 }, content).state; // 나한권 공적 5
    expect(r.player.arts.some((a) => a.id === 'nahan_gwon')).toBe(true);
    expect(r.player.sect!.merit).toBe(5);
  });

  it('직위가 모자라면 배울 수 없다', () => {
    const s = member('baengnyeon', 999, 0);
    const r = step(s, { type: 'learn', index: 4 }, content).state; // 금강부동권 (직위 2)
    expect(r.player.arts.some((a) => a.id === 'geumgang_gwon')).toBe(false);
  });

  it('본산이 아니면 배울 수 없다', () => {
    const s = member('baengnyeon', 99);
    s.player.x = s.world.start.x;
    s.player.y = s.world.start.y;
    const r = step(s, { type: 'learn', index: 0 }, content).state;
    expect(r.player.arts.some((a) => a.id === 'nahan_gwon')).toBe(false);
  });
});

describe('사문 과제', () => {
  it('과제를 받고, 완수해 보고하면 공적과 직위가 오른다', () => {
    let s = member('cheongun', content.balance.sectRankMerit[1]! - 1);
    s = step(s, { type: 'task' }, content).state;
    const t = s.player.sect!.task!;
    expect(t).not.toBeNull();
    t.done = true;
    s = step(s, { type: 'task' }, content).state;
    expect(s.player.sect!.task).toBeNull();
    expect(s.player.sect!.rank).toBe(1);
  });

  it('기한을 넘기면 과제가 실패하고 공적을 잃는다', () => {
    const s = member('cheongun', 20);
    s.player.sect!.task = {
      kind: 'train',
      title: '시험',
      targetNpcId: null,
      artId: 'taejo_jangkwon',
      stage: 9,
      deadlineDay: 0,
      done: false,
    };
    s.day = 1;
    const ctx = ctxOf(s);
    dailySectCheck(ctx);
    expect(ctx.s.player.sect!.task).toBeNull();
    expect(ctx.s.player.sect!.merit).toBe(20 - content.balance.sectTaskMerit);
  });

  it('사문의 원수를 처단하면 공적을 얻고, 과제 대상이면 완수된다', () => {
    const s = member('cheongun');
    const enemy = s.npcs.find((n) => n.alive && n.factionId === 'jeogyeom')!;
    s.player.sect!.task = {
      kind: 'hunt',
      title: '시험',
      targetNpcId: enemy.id,
      artId: null,
      stage: null,
      deadlineDay: 99,
      done: false,
    };
    const ctx = ctxOf(s);
    onSectKill(ctx, npcFoe(enemy, content));
    expect(ctx.s.player.sect!.merit).toBe(content.balance.sectKillMerit);
    expect(ctx.s.player.sect!.task!.done).toBe(true);
  });
});

describe('파문', () => {
  it('동문을 해치면 파문당하고 그 문파의 원수가 된다', () => {
    const s = member('cheongun');
    const brother = s.npcs.find((n) => n.alive && n.factionId === 'cheongun')!;
    const ctx = ctxOf(s);
    onSectKill(ctx, npcFoe(brother, content));
    expect(ctx.s.player.sect).toBeNull();
    expect(ctx.s.player.formerSects).toContain('cheongun');
    expect(ctx.s.factions.find((f) => f.id === 'cheongun')!.playerRep).toBeLessThanOrEqual(
      content.balance.sectExpelRep,
    );
  });

  it('성향이 사문과 크게 어긋나면 한 번 경고한 뒤 파문한다', () => {
    const s = member('cheongun');
    s.player.virtue = -60;
    const ctx = ctxOf(s);
    dailySectCheck(ctx);
    expect(ctx.s.player.sect).not.toBeNull();
    expect(ctx.out.join('\n')).toContain('사문의 경고');
    dailySectCheck(ctx);
    expect(ctx.s.player.sect).toBeNull();
    expect(ctx.s.player.flags).not.toContain(sectWarnFlag('cheongun'));
  });

  it('경고를 받고 행실을 바로잡으면 경고가 사라진다', () => {
    const s = member('cheongun');
    const min = getFaction(content, 'cheongun').join?.minVirtue ?? 0;
    s.player.virtue = min - 5; // 기준은 벗어났지만 여유 폭 안
    const ctx = ctxOf(s);
    dailySectCheck(ctx);
    expect(ctx.s.player.flags).toContain(sectWarnFlag('cheongun'));
    dailySectCheck(ctx);
    expect(ctx.out.filter((l) => l.includes('사문의 경고'))).toHaveLength(1); // 매일 반복하지 않는다
    ctx.s.player.virtue = min + 10;
    dailySectCheck(ctx);
    expect(ctx.s.player.flags).not.toContain(sectWarnFlag('cheongun'));
    expect(ctx.s.player.sect).not.toBeNull();
  });

  it('파문당한 문파에는 다시 입문할 수 없다', () => {
    const s = atHq('baengnyeon');
    s.player.formerSects = ['baengnyeon'];
    expect(step(s, { type: 'join' }, content).state.player.sect).toBeNull();
  });

  it('탈문하면 스스로 파문된다', () => {
    const r = step(member('baengnyeon'), { type: 'leave' }, content).state;
    expect(r.player.sect).toBeNull();
    expect(r.player.formerSects).toContain('baengnyeon');
  });

  it('사문의 본산에서는 기습 없이 두 배로 회복한다', () => {
    const s = member('baengnyeon');
    s.player.hp = 1;
    const r = step(s, { type: 'rest' }, content);
    expect(r.state.status).toBe('exploring');
    expect(r.messages.join('\n')).toMatch(/정실/);
  });
});
