import { describe, expect, it } from 'vitest';
import { loadContent, parseContent } from '../src/content/load.js';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import {
  facilityBonus,
  missionOdds,
  recruitBlock,
  weeklyIncome,
  weeklyWage,
} from '../src/engine/sect-manage.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const idx = (id: string) => content.facilities.findIndex((f) => f.id === id) + 1;

/** 시작 마을에 문파를 세운 생애 (금고 200) */
function leading(): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  return run(s, '창파 이끌기').state;
}

describe('시설 데이터 종류', () => {
  it('표본 3: 연무장·장서각·전장', () => {
    expect(content.facilities.map((f) => f.id)).toEqual(
      expect.arrayContaining(['training_hall', 'library', 'counting_house']),
    );
  });

  it('비용이 음수거나 id가 겹치면 로더가 거부한다', () => {
    const neg = structuredClone(loadContent());
    neg.facilities[0]!.cost = -1;
    expect(() => parseContent(neg)).toThrow();
    const dup = structuredClone(loadContent());
    dup.facilities.push(structuredClone(dup.facilities[0]!));
    expect(() => parseContent(dup)).toThrow();
  });
});

describe('시설 효과', () => {
  const withAll = () => {
    const s = leading();
    s.ownSect!.facilities = ['training_hall', 'library', 'counting_house', 'ghost'];
    return s;
  };
  const eff = (id: string) => content.facilities.find((f) => f.id === id)!.effects;

  it('지은 시설의 효과를 더하고, 데이터에 없는 id는 무시한다', () => {
    const ctx = ctxOf(withAll());
    const o = ctx.s.ownSect!;
    expect(facilityBonus(ctx, o, 'trainExp')).toBe(eff('training_hall').trainExp);
    expect(facilityBonus(ctx, o, 'maxMembers')).toBe(0);
  });

  it('임무 성공률·주 수입이 오른다', () => {
    const base = ctxOf(leading());
    const ctx = ctxOf(withAll());
    const m = content.missions.find((x) => x.id === 'clear_bandits')!;
    expect(missionOdds(ctx, m, [])).toBeCloseTo(
      missionOdds(base, m, []) + eff('library').missionOdds!,
    );
    expect(weeklyIncome(ctx, ctx.s.ownSect!)).toBe(
      weeklyIncome(base, base.s.ownSect!) + eff('counting_house').income!,
    );
  });

  it('녹봉 깎기는 0 아래로 내려가지 않고, 정원 더하기는 모집 상한을 늘린다', () => {
    const c = structuredClone(content);
    c.facilities.push({
      id: 'dorm',
      name: '숙사',
      text: '문도가 묵는 집.',
      cost: 10,
      effects: { wage: 100, maxMembers: 2 },
    });
    const s = leading();
    s.ownSect!.facilities = ['dorm'];
    for (let i = 0; i < 6; i++)
      s.ownSect!.members.push({
        id: `m${i + 1}`,
        name: 'x',
        exp: 0,
        loyalty: 60,
        joinedDay: 0,
        missionId: null,
      });
    const ctx = new Ctx(s, c);
    expect(weeklyWage(ctx, ctx.s.ownSect!)).toBe(0);
    expect(recruitBlock(ctx)).toBeNull();
  });

  it('연무장이 있으면 수련 수위가 더 오른다', () => {
    let s = run(leading(), '경영 모집').state;
    s.ownSect!.facilities = ['training_hall'];
    s = run(s, '경영 수련').state;
    expect(s.ownSect!.members[0]!.exp).toBe(
      content.balance.sectManage.trainExp + eff('training_hall').trainExp!,
    );
  });
});

describe('경영 건설', () => {
  it('파싱', () => {
    expect(parseCommand('경영 건설 2')).toEqual({ type: 'manage', action: 'build', index: 1 });
    expect(parseCommand('문파 경영 건설 1')).toEqual({
      type: 'manage',
      action: 'build',
      index: 0,
    });
    expect(parseCommand('경영 건설')).toEqual({ type: 'manage', action: 'build', index: -1 });
  });

  it('본산에서 금고로 짓고, 같은 시설은 두 번 짓지 않는다', () => {
    const f = content.facilities.find((x) => x.id === 'training_hall')!;
    const r = run(leading(), `경영 건설 ${idx('training_hall')}`);
    expect(r.state.ownSect!.facilities).toEqual(['training_hall']);
    expect(r.state.ownSect!.treasury).toBe(200 - f.cost);
    expect(text(r)).toContain(f.name);
    const again = run(r.state, `경영 건설 ${idx('training_hall')}`);
    expect(again.state.ownSect!.facilities).toEqual(['training_hall']);
    expect(text(again)).toContain('이미');
  });

  it('본산 밖·금고 부족·없는 번호는 거절', () => {
    const away = leading();
    away.ownSect!.siteId = 'nowhere';
    expect(run(away, '경영 건설 1').state.ownSect!.facilities).toEqual([]);
    const poor = leading();
    poor.ownSect!.treasury = 0;
    const r = run(poor, '경영 건설 1');
    expect(r.state.ownSect!.facilities).toEqual([]);
    expect(text(r)).toContain('금고');
    expect(text(run(leading(), '경영 건설 99'))).toContain('번호');
  });

  it('화면에 시설 목록과 건설 명령이 보인다', () => {
    const s = run(leading(), `경영 건설 ${idx('library')}`).state;
    const t = text(run(s, '경영'));
    expect(t).toContain('시설');
    expect(t).toContain('장서각 (지음)');
    expect(t).toContain('경영 건설');
  });
});
