import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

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

  it('임무 데이터 표본 3종', () => {
    expect(content.missions.map((m) => m.id).sort()).toEqual([
      'clear_bandits',
      'escort_caravan',
      'gather_herbs',
    ]);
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
    for (const w of ['금고 200냥', '문도', '임무', '상단 호위', '성공', '정산']) expect(t).toContain(w);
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
