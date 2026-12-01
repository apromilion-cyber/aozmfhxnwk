import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { dailyOwnSect, dispatchable } from '../src/engine/sect-manage.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import type { Content } from '../src/content/schema.js';
import { Ctx } from '../src/engine/context.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string, c: Content = content) => step(s, parseCommand(input)!, c);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const idx = (id: string) => content.missions.findIndex((m) => m.id === id) + 1;

/** 시작 마을에 문파를 세우고 문도 n명을 모은 생애 */
function leading(n = 0): GameState {
  let s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  s = run(s, '창파 이끌기').state;
  s.ownSect!.treasury = 1000;
  for (let i = 0; i < n; i++) s = run(s, '경영 모집').state;
  return s;
}

describe('경영 손맛 파싱', () => {
  it('파견에 문도 번호, 헌납·인출에 양', () => {
    expect(parseCommand('경영 파견 2 1 3')).toEqual({
      type: 'manage',
      action: 'dispatch',
      index: 1,
      members: [0, 2],
    });
    expect(parseCommand('경영 파견 2')).toEqual({ type: 'manage', action: 'dispatch', index: 1 });
    expect(parseCommand('경영 헌납 50')).toEqual({ type: 'manage', action: 'donate', amount: 50 });
    expect(parseCommand('경영 인출 30')).toEqual({
      type: 'manage',
      action: 'withdraw',
      amount: 30,
    });
    expect(parseCommand('경영 헌납')).toBeNull();
    expect(parseCommand('경영 인출 많이')).toBeNull();
    expect(parseCommand('경영 파견 2 가')).toBeNull();
    expect(parseCommand('경영 모집 1')).toBeNull();
  });
});

describe('문도 골라 파견', () => {
  it('고른 문도가 나간다 (수위 순이 아니어도)', () => {
    const s = leading(3);
    s.ownSect!.members[0]!.exp = 500;
    const r = run(s, `경영 파견 ${idx('escort_caravan')} 2 3`);
    expect(r.state.ownSect!.missions[0]!.memberIds).toEqual(['m2', 'm3']);
    expect(r.state.ownSect!.members[0]!.missionId).toBeNull();
  });

  it('수가 틀리거나 겹치거나 없거나 바쁜 문도면 거절', () => {
    const s = leading(3);
    const m = idx('escort_caravan');
    for (const bad of [`${m} 1`, `${m} 1 1`, `${m} 1 9`, `${m} 1 2 3`]) {
      const r = run(s, `경영 파견 ${bad}`);
      expect(r.state.ownSect!.missions, bad).toHaveLength(0);
    }
    const busy = run(s, `경영 파견 ${idx('gather_herbs')} 1`).state;
    const r = run(busy, `경영 파견 ${m} 1 2`);
    expect(r.state.ownSect!.missions).toHaveLength(1);
    expect(text(r)).toContain('대기');
  });
});

describe('헌납·인출', () => {
  it('헌납: 내 은자 → 금고, 모자라면 거절', () => {
    const s = leading();
    s.player.silver = 100;
    const r = run(s, '경영 헌납 40');
    expect(r.state.player.silver).toBe(60);
    expect(r.state.ownSect!.treasury).toBe(1040);
    expect(run(s, '경영 헌납 101').state.player.silver).toBe(100);
  });

  it('인출: 금고 → 내 은자, 문도 충성 −5', () => {
    const s = leading(2);
    const silver = s.player.silver;
    const r = run(s, '경영 인출 100');
    expect(r.state.player.silver).toBe(silver + 100);
    expect(r.state.ownSect!.treasury).toBe(s.ownSect!.treasury - 100);
    expect(r.state.ownSect!.members.every((m) => m.loyalty === 55)).toBe(true);
    expect(run(s, '경영 인출 99999').state.ownSect!.treasury).toBe(s.ownSect!.treasury);
  });

  it('본산 밖에서는 둘 다 거절', () => {
    const s = leading();
    s.ownSect!.siteId = 'nowhere';
    expect(run(s, '경영 헌납 10').state.ownSect!.treasury).toBe(1000);
    expect(run(s, '경영 인출 10').state.ownSect!.treasury).toBe(1000);
  });
});

describe('부상 문도', () => {
  it('부상 중이면 파견·수련에서 빠지고, 끝나면 돌아온다', () => {
    const s = leading(1);
    s.ownSect!.members[0]!.injuredUntil = s.day + 2;
    const ctx = ctxOf(structuredClone(s));
    expect(dispatchable(ctx)).toEqual([]);
    expect(run(s, `경영 파견 ${idx('gather_herbs')}`).state.ownSect!.missions).toHaveLength(0);
    expect(text(run(s, '경영 수련'))).toContain('수련할 문도가 없다');
    expect(text(run(s, '경영'))).toContain('부상 2일');
    s.day += 2;
    expect(run(s, `경영 파견 ${idx('gather_herbs')}`).state.ownSect!.missions).toHaveLength(1);
  });
});

/** 임무 하나만 든 콘텐츠: 반드시 실패, 실패 시 사망 risk */
function failing(risk: number, injuryChance: number): Content {
  const base = content.missions.find((m) => m.id === 'gather_herbs')!;
  return {
    ...content,
    missions: [{ ...base, odds: 0, risk }],
    balance: {
      ...content.balance,
      sectManage: { ...content.balance.sectManage, oddsPerExp: 0, injuryChance },
    },
  };
}
function failAt(c: Content) {
  const s = leading(1);
  const sent = run(s, '경영 파견 1', c).state;
  sent.day = sent.ownSect!.missions[0]!.dueDay;
  sent.ownSect!.lastSettleDay = sent.day;
  const ctx = new Ctx(structuredClone(sent), c);
  dailyOwnSect(ctx);
  return ctx;
}

describe('임무 실패의 대가', () => {
  it('risk 1: 문도가 죽어 명단에서 빠진다', () => {
    const ctx = failAt(failing(1, 0));
    expect(ctx.s.ownSect!.members).toHaveLength(0);
    expect(ctx.out.join('\n')).toContain('목숨을 잃었다');
  });

  it('risk 0 · 부상 1: 부상 3일', () => {
    const ctx = failAt(failing(0, 1));
    const m = ctx.s.ownSect!.members[0]!;
    expect(m.injuredUntil).toBe(ctx.s.day + 3);
    expect(m.missionId).toBeNull();
    expect(ctx.out.join('\n')).toContain('다쳤다');
  });

  it('risk 0 · 부상 0: 지금처럼 충성만', () => {
    const ctx = failAt(failing(0, 0));
    expect(ctx.s.ownSect!.members[0]!.injuredUntil).toBeUndefined();
  });

  it('같은 상태 같은 결과', () => {
    const c = failing(0.5, 0.5);
    expect(failAt(c).s.ownSect).toEqual(failAt(c).s.ownSect);
  });

  it('위험한 임무 데이터: 산적 토벌에 risk', () => {
    expect(content.missions.find((m) => m.id === 'clear_bandits')!.risk).toBeGreaterThan(0);
    expect(content.missions.find((m) => m.id === 'gather_herbs')!.risk).toBeUndefined();
    expect(text(run(leading(), '경영'))).toContain('실패 시 사망');
  });
});
