import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { Rng } from '../src/core/rng.js';
import { maxHp } from '../src/engine/character.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { siteAt } from '../src/world/generate.js';
import { heuristicCommand, LONG_BOT } from '../src/sim/bot.js';
import { LONG_RUN_DAYS } from '../src/sim/days.js';
import { summarizeRun, topFactionId, type RunSummary } from '../src/sim/report.js';
import { factionStats, factionsSection, SECTIONS } from '../src/sim/sections.js';
import { content, game } from './helpers/fixtures.js';

const base = summarizeRun(0, content, { maxSteps: 30 });
const run = (days: number, f: Partial<RunSummary['factions']>): RunSummary => ({
  ...base,
  days,
  factions: { ...base.factions, ...f },
});

describe('M18.7 한 판 요약', () => {
  it('가장 강한 세력: 세력값 최대, 같으면 목록 앞', () => {
    const s = structuredClone(game(1));
    for (const f of s.factions) f.power = 10;
    expect(topFactionId(s)).toBe(s.factions[0]!.id);
    s.factions[2]!.power = 99;
    expect(topFactionId(s)).toBe(s.factions[2]!.id);
  });

  it('summarizeRun이 factions를 채운다 (같은 시드 → 같은 값)', () => {
    const a = summarizeRun(3, content, { maxSteps: 600 });
    expect(a.factions.topChanges).toBeGreaterThanOrEqual(0);
    if (a.factions.led) expect(a.factions.founded).toBe(true);
    if (!a.factions.led) expect(a.factions.ledDays).toBe(0);
    expect(summarizeRun(3, content, { maxSteps: 600 }).factions).toEqual(a.factions);
  });
});

describe('M18.7 문파와 세력 집계', () => {
  it('창파·경영 비율, 존속 일수 중앙값, 전쟁, 판도 교체', () => {
    const runs = [
      run(40, {
        founded: true,
        led: true,
        ledDays: 30,
        peakMembers: 4,
        wars: 2,
        warsWon: 1,
        duels: 2,
        duelsWon: 1,
        topChanges: 2,
      }),
      run(30, {
        founded: true,
        led: true,
        ledDays: 10,
        peakMembers: 2,
        wars: 0,
        warsWon: 0,
        duels: 0,
        duelsWon: 0,
        topChanges: 0,
      }),
      run(20, { founded: true, topChanges: 1 }),
      run(5, {}),
    ];
    const f = factionStats(runs);
    expect(f.runs).toBe(4);
    expect(f.founded).toBe(3);
    expect(f.ledShare).toBeCloseTo(2 / 3);
    expect(f.ledDays).toBe(20);
    expect(f.peakMembers).toBe(3);
    expect(f.warsPerLed).toBe(1);
    expect(f.warWinRate).toBe(0.5);
    expect(f.duelsPerLed).toBe(1);
    expect(f.duelWinRate).toBe(0.5);
    expect(f.changedShare).toBe(0.5);
    expect(f.changesPerRun).toBe(0.75);
  });

  it('100일까지 산 판만 보면 판도 교체 비율이 그 판들에서', () => {
    const runs = [run(LONG_RUN_DAYS, { topChanges: 1 }), run(50, { topChanges: 3 })];
    expect(factionStats(runs, LONG_RUN_DAYS).changedShare).toBe(1);
  });

  it('빈 입력은 0 (NaN 아님)', () => {
    const f = factionStats([]);
    expect([
      f.ledShare,
      f.ledDays,
      f.peakMembers,
      f.warsPerLed,
      f.warWinRate,
      f.duelsPerLed,
      f.duelWinRate,
      f.changedShare,
    ]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('"문파와 세력" 섹션이 등록되고 완료 기준을 보인다, 오래 버티는 봇이 없으면 기본 줄만', () => {
    expect(SECTIONS).toContain(factionsSection);
    const runs = [run(40, { founded: true, led: true, ledDays: 30 })];
    const input = { runs, chains: [], long: [], c: content };
    const md = factionsSection.markdown(input).join('\n');
    expect(md).toContain('30%');
    expect(md).toContain('16ms');
    expect(md).not.toContain('오래 버티는 봇 0판');
    expect(factionsSection.console(input)[0]).toContain('문파와 세력');
    const withLong = factionsSection.markdown({ ...input, long: runs }).join('\n');
    expect(withLong).toContain('오래 버티는 봇');
  });
});

describe('M18.7 오래 버티는 봇', () => {
  /** 창파 조건을 갖추고 시작 마을에 선 생애 */
  function ready(): GameState {
    const s = structuredClone(game(1));
    s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
    s.player.fame = 60;
    s.player.silver = 260;
    s.player.hp = maxHp(s.player, content);
    expect(siteAt(s.world, s.player.x, s.player.y)?.kind).toBe('town');
    return s;
  }

  it('창파 조건이 되면 문파를 이끌고, 이끄는 중에는 맺지 않는다', () => {
    const s = ready();
    const cmd = heuristicCommand(s, content, new Rng(1), LONG_BOT);
    expect(cmd).toEqual({ type: 'found', confirm: false, lead: true });
    const t = step(s, parseCommand('창파 이끌기')!, content).state;
    expect(t.ownSect).toBeTruthy();
    t.day += 100;
    t.tick += 100 * content.balance.ticksPerDay;
    for (let i = 0; i < 20; i++)
      expect(heuristicCommand(t, content, new Rng(i), LONG_BOT).type).not.toBe('found');
  });
});
