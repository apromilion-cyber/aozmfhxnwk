import { describe, expect, it, vi } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { dailyOwnSect } from '../src/engine/sect-manage.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

describe('M18.2 경영 명령 파싱', () => {
  it('경영·문파 경영·하위 명령', () => {
    expect(parseCommand('경영')).toEqual({ type: 'manage', action: 'view' });
    expect(parseCommand('문파 경영')).toEqual({ type: 'manage', action: 'view' });
    expect(parseCommand('문파')).toEqual({ type: 'sect' });
    expect(parseCommand('경영 모집')).toEqual({ type: 'manage', action: 'recruit' });
    expect(parseCommand('경영 수련')).toEqual({ type: 'manage', action: 'train' });
    expect(parseCommand('경영 파견 2')).toEqual({ type: 'manage', action: 'dispatch', index: 1 });
    expect(parseCommand('문파 경영 파견 1')).toEqual({
      type: 'manage',
      action: 'dispatch',
      index: 0,
    });
    expect(parseCommand('경영 춤')).toBeNull();
  });

  it('임무 데이터 표본 3종이 들어 있다', () => {
    expect(content.missions.map((m) => m.id)).toEqual(
      expect.arrayContaining(['clear_bandits', 'escort_caravan', 'gather_herbs']),
    );
  });
});

/** 시작 마을에 문파를 세운 생애 (금고 200) */
function leading(): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  const r = run(s, '창파 이끌기');
  expect(r.state.ownSect).not.toBeNull();
  return r.state;
}
const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');

describe('M18.2 경영 화면·모집·수련·파견', () => {
  it('문파가 없으면 안내한다', () => {
    expect(text(run(game(1), '경영'))).toContain('창파 이끌기');
  });

  it('화면은 금고·문도·임무·성공률을 글자로 보인다', () => {
    const t = text(run(leading(), '경영'));
    for (const w of ['금고 200냥', '문도', '임무', '상단 호위', '성공', '정산'])
      expect(t).toContain(w);
  });

  it('모집: 본산에서 금고 30냥, 같은 시드 같은 이름, 상한', () => {
    const a = run(leading(), '경영 모집');
    const b = run(leading(), '경영 모집');
    expect(a.state.ownSect!.treasury).toBe(170);
    expect(a.state.ownSect!.members).toHaveLength(1);
    expect(a.state.ownSect!.members[0]).toMatchObject({ id: 'm1', exp: 0, loyalty: 60 });
    expect(a.state.ownSect!.members[0]!.name).toBe(b.state.ownSect!.members[0]!.name);
    let s = a.state;
    for (let i = 0; i < 6; i++) s = run(s, '경영 모집').state;
    expect(s.ownSect!.members).toHaveLength(6);
    expect(new Set(s.ownSect!.members.map((m) => m.id)).size).toBe(6);
  });

  it('모집: 본산 밖에서는 거절', () => {
    const s = leading();
    s.ownSect!.siteId = 'nowhere';
    const r = run(s, '경영 모집');
    expect(r.state.ownSect!.members).toHaveLength(0);
    expect(text(r)).toContain('본산');
  });

  it('수련: 하루 한 번, 대기 문도 수위 +30', () => {
    let s = run(run(leading(), '경영 모집').state, '경영 수련').state;
    expect(s.ownSect!.members[0]!.exp).toBe(30);
    expect(s.ownSect!.treasury).toBe(160);
    const again = run(s, '경영 수련');
    s = again.state;
    expect(s.ownSect!.members[0]!.exp).toBe(30);
    expect(text(again)).toContain('오늘');
  });

  it('파견: 인원이 모자라면 거절, 수위 높은 순으로 보낸다', () => {
    let s = run(leading(), '경영 모집').state;
    const short = run(s, '경영 파견 2'); // 상단 호위는 2명
    expect(short.state.ownSect!.missions).toHaveLength(0);
    s = run(s, '경영 모집').state;
    s.ownSect!.members[1]!.exp = 100;
    const idx = content.missions.findIndex((m) => m.id === 'gather_herbs');
    const r = run(s, `경영 파견 ${idx + 1}`);
    const o = r.state.ownSect!;
    expect(o.missions).toHaveLength(1);
    expect(o.missions[0]).toMatchObject({ missionId: 'gather_herbs', memberIds: ['m2'] });
    expect(o.missions[0]!.dueDay).toBe(o.missions[0]!.startDay + 2);
    expect(o.members.find((m) => m.id === 'm2')!.missionId).toBe(o.missions[0]!.id);
    expect(text(run(r.state, '경영'))).toContain('약초 채집');
  });
});

/** 문도 셋을 두고 산적 토벌(3명)을 보낸 생애, 기한 당일로 옮긴다 */
function onMission(seed: number): GameState {
  let s = leading();
  s.seed = seed;
  s.rngs.world = { s: seed };
  for (let i = 0; i < 3; i++) s = run(s, '경영 모집').state;
  const idx = content.missions.findIndex((m) => m.id === 'clear_bandits');
  s = run(s, `경영 파견 ${idx + 1}`).state;
  s.day = s.ownSect!.missions[0]!.dueDay;
  s.ownSect!.lastSettleDay = s.day; // 정산은 따로 본다
  return s;
}
function midnight(s: GameState) {
  const ctx = ctxOf(structuredClone(s));
  dailyOwnSect(ctx);
  return ctx;
}

describe('M18.2 자정: 임무 결과와 주 정산', () => {
  it('기한 된 임무: 성공이면 금고·영향력·수위, 실패면 충성. 같은 시드 같은 결과', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 40 && outcomes.size < 2; seed++) {
      const before = onMission(seed);
      const a = midnight(before).s.ownSect!;
      const b = midnight(before).s.ownSect!;
      expect(a).toEqual(b);
      expect(a.missions).toHaveLength(0);
      expect(a.members.every((m) => m.missionId === null)).toBe(true);
      const won = a.treasury > before.ownSect!.treasury;
      outcomes.add(won ? 'win' : 'lose');
      if (won) {
        expect(a.treasury).toBe(before.ownSect!.treasury + 90);
        expect(a.influence[0]!.amount).toBe(before.ownSect!.influence[0]!.amount + 5);
        expect(a.members.every((m) => m.exp === 50 && m.loyalty === 65)).toBe(true);
      } else {
        expect(a.members.every((m) => m.exp === 0 && m.loyalty === 50)).toBe(true);
      }
    }
    expect(outcomes).toEqual(new Set(['win', 'lose']));
  });

  it('기한 전 임무는 그대로', () => {
    const s = onMission(1);
    s.day -= 1;
    expect(midnight(s).s.ownSect!.missions).toHaveLength(1);
  });

  it('7일 정산: 수입 = 영향력 × 2, 녹봉 = 문도 × 8, 충성 +3', () => {
    const s = run(run(leading(), '경영 모집').state, '경영 모집').state;
    s.day = s.ownSect!.lastSettleDay + 7;
    const before = s.ownSect!.treasury;
    const ctx = midnight(s);
    const o = ctx.s.ownSect!;
    expect(o.treasury).toBe(before + 20 * 2 - 2 * 8);
    expect(o.members.every((m) => m.loyalty === 63)).toBe(true);
    expect(o.lastSettleDay).toBe(s.day);
    expect(ctx.out.join('\n')).toContain('정산');
    s.day -= 1;
    expect(midnight(s).s.ownSect!.treasury).toBe(before);
  });

  it('체불: 금고는 0, 충성 −20, 충성 0이면 떠나고 임무 명단에서 빠진다', () => {
    const s = onMission(1);
    const o = s.ownSect!;
    o.treasury = 0;
    o.influence = [];
    o.missions[0]!.dueDay = s.day + 3; // 임무는 아직
    o.lastSettleDay = s.day - 7;
    o.members[0]!.loyalty = 20;
    o.members[1]!.loyalty = 15;
    const ctx = midnight(s);
    const after = ctx.s.ownSect!;
    expect(after.treasury).toBe(0);
    expect(after.members.map((m) => m.id)).toEqual(['m3']);
    expect(after.members[0]!.loyalty).toBe(40);
    expect(after.missions[0]!.memberIds).toEqual(['m3']);
    expect(ctx.out.join('\n')).toContain('떠났다');
  });

  it('임무 중 문도가 모두 떠나면 임무도 지운다', () => {
    const s = onMission(1);
    const o = s.ownSect!;
    o.treasury = 0;
    o.influence = [];
    o.missions[0]!.dueDay = s.day + 3;
    o.lastSettleDay = s.day - 7;
    for (const m of o.members) m.loyalty = 10;
    expect(midnight(s).s.ownSect!.missions).toHaveLength(0);
  });

  it('문파가 없거나 임무가 없으면 world 난수를 쓰지 않는다', () => {
    for (const s of [game(1), leading()]) {
      const ctx = ctxOf(structuredClone(s));
      const spy = vi.spyOn(ctx, 'rng');
      dailyOwnSect(ctx);
      expect(spy).not.toHaveBeenCalled();
    }
  });
});
