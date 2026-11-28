import { describe, expect, it } from 'vitest';
import { seasonName } from '../src/engine/clock.js';
import {
  boutWon,
  currentTournament,
  fall,
  newsLines,
  nextTournamentDay,
  startWar,
  succession,
  tournament,
} from '../src/engine/events.js';
import { activeWars, completeQuest } from '../src/engine/quests.js';
import { addRumor, freshRumors } from '../src/engine/rumor.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { advanceWorld } from '../src/engine/worldsim.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const b = content.balance;
const tpd = b.ticksPerDay;

/** 하루씩 쉬며 n 일을 보낸다 (휴식 명령은 시간을 흘려 월드 틱을 돌린다) */
function passDays(s: GameState, days: number): { s: GameState; out: string[] } {
  const out: string[] = [];
  const ctx = ctxOf(s);
  ctx.s.tick += days * tpd;
  ctx.s.player.hp = 9999; // 월드 진행만 보려는 것
  advanceWorld(ctx);
  out.push(...ctx.out);
  return { s: ctx.commit(), out };
}

const fs = (s: GameState, id: string) => {
  const f = s.factions.find((x) => x.id === id);
  if (!f) throw new Error(id);
  return f;
};

describe('강호의 사건: 결정론과 빈도', () => {
  it('같은 시드·같은 날수 → 같은 사건', () => {
    const a = passDays(game(7), 30).s;
    const c = passDays(game(7), 30).s;
    expect(a.events).toEqual(c.events);
    expect(a.eventSeq).toBeGreaterThanOrEqual(2); // 30일이면 큰일이 두 번은 난다
  });

  it('큰 사건은 소문(중요도 3)과 "강호 소식"으로 플레이어에게 바로 전해진다', () => {
    const { s, out } = passDays(game(3), 12);
    expect(out.some((l) => l.startsWith('⚑ 강호 소식'))).toBe(true);
    expect(s.rumors.some((r) => r.weight === 3)).toBe(true);
  });
});

describe('무림대회', () => {
  it('일정: 첫 대회 이후 주기마다, 며칠 전에 알린다', () => {
    const ctx = ctxOf(game(1));
    expect(nextTournamentDay(ctx, 0)).toBe(b.tournamentFirstDay);
    expect(nextTournamentDay(ctx, b.tournamentFirstDay + 1)).toBe(
      b.tournamentFirstDay + b.tournamentInterval,
    );
    const before = passDays(game(1), b.tournamentFirstDay - b.tournamentNotice - 1).s;
    expect(before.events.some((e) => e.kind === 'tournament')).toBe(false);
    const noticed = passDays(game(1), b.tournamentFirstDay - b.tournamentNotice).s;
    const t = noticed.events.find((e) => e.kind === 'tournament');
    expect(t?.startDay).toBe(b.tournamentFirstDay);
  });

  it('대회 날이 지나면 우승자가 정해지고 끝난다', () => {
    const s = passDays(game(1), b.tournamentFirstDay + 1).s;
    const t = s.events.find((e) => e.kind === 'tournament');
    expect(t?.done).toBe(true);
    expect(t?.winner).toBeTruthy();
    expect(t?.field.length).toBeGreaterThan(3);
  });

  /** 대회 당일, 대회 마을에 선 상태 */
  function atTournament(): GameState {
    const s = passDays(game(1), b.tournamentFirstDay).s;
    const t = s.events.find((e) => e.kind === 'tournament' && !e.done);
    const site = s.world.sites.find((x) => x.id === t?.siteId);
    if (!site) throw new Error('대회 없음');
    s.player.x = site.x;
    s.player.y = site.y;
    s.player.hp = 60;
    return s;
  }

  it('비무에서 지면 죽지 않고 탈락한다', () => {
    let s = step(atTournament(), { type: 'tourney' }, content).state;
    expect(s.status).toBe('combat');
    expect(s.combat?.bout).not.toBeNull();
    for (let i = 0; i < 200 && s.status === 'combat'; i++) {
      s.player.hp = 1; // 한 대만 맞아도 쓰러지게
      s = step(s, { type: 'defend' }, content).state;
    }
    expect(s.status).toBe('exploring');
    expect(s.player.hp).toBeGreaterThanOrEqual(1);
    expect(s.events.find((e) => e.kind === 'tournament' && !e.done)?.playerRound).toBe(-1);
    const again = step(s, { type: 'tourney' }, content).messages.join('\n');
    expect(again).toContain('떨어졌다');
  });

  it('도주는 기권이다', () => {
    const s = step(atTournament(), { type: 'tourney' }, content).state;
    const out = step(s, { type: 'flee' }, content);
    expect(out.state.status).toBe('exploring');
    expect(out.messages.join('\n')).toContain('기권');
  });

  it('모든 판을 이기면 우승: 명성·상금, 강호 소식, 상대는 죽지 않는다', () => {
    const ctx = ctxOf(atTournament());
    const t = currentTournament(ctx);
    if (!t) throw new Error('대회 없음');
    const fame0 = ctx.s.player.fame;
    const alive0 = ctx.s.npcs.filter((n) => n.alive).length;
    for (let r = 0; r < b.tournamentFame.length; r++)
      boutWon(ctx, { eventId: t.id, round: r }, null);
    expect(ctx.s.player.fame - fame0).toBe(b.tournamentFame.reduce((x, y) => x + y, 0));
    expect(t.winner).toBe(ctx.s.player.name);
    expect(ctx.s.player.flags).toContain('tourney-champion');
    expect(ctx.out.join('\n')).toContain('⚑ 강호 소식');
    expect(ctx.s.npcs.filter((n) => n.alive).length).toBe(alive0);
    tournament(ctx);
    expect(ctx.out.at(-1)).toContain('제패');
  });

  it('대회가 없을 때는 다음 대회 무렵을 알려 준다', () => {
    const ctx = ctxOf(game(1));
    tournament(ctx);
    expect(ctx.out.join('\n')).toContain(`${b.tournamentFirstDay + 1}일째`);
  });
});

describe('전쟁·동맹·멸문·수장 교체', () => {
  it('전쟁이 나면 양쪽이 전쟁 의뢰를 걸고, 완수하면 전황이 기운다', () => {
    const ctx = ctxOf(game(2));
    const war = startWar(ctx, fs(ctx.s, 'heukrang'), fs(ctx.s, 'cheongun'));
    expect(activeWars(ctx)).toHaveLength(1);
    const posted = ctx.s.questBoard.filter((q) => q.eventId === war.id);
    expect(posted.length).toBeGreaterThanOrEqual(2);
    expect(posted.some((q) => q.title.includes('암살'))).toBe(true);
    expect(posted.some((q) => q.title.includes('정탐'))).toBe(true);
    const mine = posted.find((q) => q.rewardFactionId === 'cheongun');
    if (!mine) throw new Error('청운 의뢰 없음');
    ctx.s.player.quests.push(mine);
    const before = war.score;
    completeQuest(ctx, mine);
    expect(war.score).toBe(before - b.warQuestScore); // 방어 측(인덱스 1) 편
    expect(fs(ctx.s, 'heukrang').playerRep).toBeLessThan(0);
  });

  it('사파 편의 전쟁 의뢰는 악명을 남긴다', () => {
    const ctx = ctxOf(game(2));
    const war = startWar(ctx, fs(ctx.s, 'heukrang'), fs(ctx.s, 'cheongun'));
    const q = ctx.s.questBoard.find(
      (x) => x.eventId === war.id && x.rewardFactionId === 'heukrang',
    );
    if (!q) throw new Error('흑랑채 의뢰 없음');
    completeQuest(ctx, q);
    expect(ctx.s.player.infamy).toBeGreaterThan(0);
  });

  it('기한이 되면 전쟁이 끝나고, 남은 전쟁 의뢰는 사라진다', () => {
    const ctx = ctxOf(game(2));
    const war = startWar(ctx, fs(ctx.s, 'heukrang'), fs(ctx.s, 'cheongun'));
    const q = ctx.s.questBoard.find((x) => x.eventId === war.id);
    if (q) ctx.s.player.quests.push(q);
    const s = passDays(ctx.commit(), war.endDay - ctx.s.day + 1).s;
    const done = s.events.find((e) => e.id === war.id);
    expect(done?.done).toBe(true);
    expect(done?.winner).toMatch(/heukrang|cheongun/);
    expect(s.player.quests.some((x) => x.eventId === war.id)).toBe(false);
    expect(s.questBoard.some((x) => x.eventId === war.id)).toBe(false);
  });

  it('멸문: 세력값이 바닥나고 문도 절반이 쓰러지며 새 수장이 선다', () => {
    const ctx = ctxOf(game(2));
    const f = fs(ctx.s, 'heukrang');
    const members = ctx.s.npcs.filter((n) => n.alive && n.factionId === 'heukrang').length;
    const leader = f.leader;
    fall(ctx, f);
    expect(f.power).toBe(b.factionMinPower);
    const left = ctx.s.npcs.filter((n) => n.alive && n.factionId === 'heukrang').length;
    expect(left).toBe(members - Math.floor(members * b.fallMemberLoss));
    expect(f.leader).not.toBe(leader);
    expect(ctx.s.events.map((e) => e.kind)).toEqual(['fall', 'succession']);
  });

  it('수장 교체는 이름을 바꾸고 관계를 흔든다 (범위 안에서)', () => {
    const ctx = ctxOf(game(4));
    const f = fs(ctx.s, 'cheongun');
    const old = f.leader;
    succession(ctx, f);
    expect(f.leader).not.toBe(old);
    for (const v of Object.values(f.relations)) {
      expect(v).toBeGreaterThanOrEqual(-100);
      expect(v).toBeLessThanOrEqual(100);
    }
    expect(newsLines(ctx).join('\n')).toContain(f.leader);
  });

  it('정세: 진행 중인 전쟁과 대회가 보인다', () => {
    const ctx = ctxOf(game(2));
    startWar(ctx, fs(ctx.s, 'heukrang'), fs(ctx.s, 'cheongun'));
    const text = newsLines(ctx).join('\n');
    expect(text).toContain('⚔ 전쟁');
    expect(text).toContain('흑랑채');
  });
});

describe('흑도 청부', () => {
  it('완수하면 은자와 악명, 성향은 사(邪) 쪽으로', () => {
    const s = passDays(game(5), b.questRefreshDays).s;
    const q = s.questBoard.find((x) => x.title.startsWith('[흑도 청부]'));
    if (!q) throw new Error('청부 없음');
    const ctx = ctxOf(s);
    completeQuest(ctx, q);
    expect(ctx.s.player.infamy).toBe(b.contractInfamy);
    expect(ctx.s.player.virtue).toBeLessThan(0);
  });
});

describe('소문 정리', () => {
  it('하루치 소문은 상한까지, 무거운 것이 가벼운 것을 밀어낸다', () => {
    const ctx = ctxOf(game(1));
    addRumor(ctx, '잡담1', 1);
    addRumor(ctx, '잡담2', 1);
    addRumor(ctx, '다툼', 2);
    addRumor(ctx, '잡담3', 1); // 넘쳐서 버려진다
    addRumor(ctx, '큰일', 3); // 가장 가벼운 잡담1을 밀어낸다
    expect(ctx.s.rumors.map((r) => r.text)).toEqual(['잡담2', '다툼', '큰일']);
    expect(freshRumors(ctx, 2).map((r) => r.text)).toEqual(['다툼', '큰일']);
  });

  it('소문을 들으면 강호의 판도를 두고 수군거리는 말이 따라온다', () => {
    const s = game(1);
    s.player.silver = 10;
    const out = step(s, { type: 'rumor' }, content).messages.join('\n');
    const top = [...s.factions].sort((a, c) => c.power - a.power || a.id.localeCompare(c.id))[0];
    const name = content.factions.find((f) => f.id === top?.id)?.name ?? '';
    expect(out).toContain(name);
  });

  it('계절은 seasonDays 마다 바뀐다', () => {
    expect(seasonName(0, content)).toBe('봄');
    expect(seasonName(b.seasonDays * tpd, content)).toBe('여름');
    expect(seasonName(b.seasonDays * 4 * tpd, content)).toBe('봄');
  });
});
