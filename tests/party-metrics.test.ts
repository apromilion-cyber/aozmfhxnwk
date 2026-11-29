import { describe, expect, it } from 'vitest';
import { summarizeRun, type RunSummary } from '../src/sim/report.js';
import {
  MVP_COMMANDS_PER_COMBAT,
  partySection,
  partyStats,
  SECTIONS,
} from '../src/sim/sections.js';
import { content } from './helpers/fixtures.js';

const base = summarizeRun(0, content, { maxSteps: 30 });
const run = (days: number, party: Partial<RunSummary['party']>, dead = false): RunSummary => ({
  ...base,
  days,
  cause: dead ? '녹림도' : null,
  party: {
    hired: false,
    companionDays: 0,
    combats: 0,
    groupCombats: 0,
    combatCommands: 0,
    combatDeath: false,
    groupDeath: false,
    ...party,
  },
});

describe('동료와 전투 지표 (M16.7)', () => {
  it('동료 동행·무리 전투·전투당 명령 수를 모은다', () => {
    const runs = [
      run(10, { hired: true, companionDays: 5, combats: 4, groupCombats: 2, combatCommands: 12 }),
      run(
        20,
        { combats: 6, groupCombats: 1, combatCommands: 18, combatDeath: true, groupDeath: true },
        true,
      ),
      run(10, { combats: 0, combatCommands: 0, combatDeath: true }, true),
      run(10, {}, true),
    ];
    const p = partyStats(runs);
    expect(p.hired).toBe(0.25);
    expect(p.companionDayShare).toBeCloseTo(5 / 50);
    expect(p.groupShare).toBeCloseTo(3 / 10);
    expect(p.commandsPerCombat).toBeCloseTo(3);
    expect(p.vsMvp).toBeCloseTo(3 / MVP_COMMANDS_PER_COMBAT);
    expect(p.deaths).toBe(3);
    expect(p.groupDeathShare).toBeCloseTo(1 / 3);
    expect(p.combatDeathShare).toBeCloseTo(2 / 3);
  });

  it('한 판 요약은 전투 수와 전투 중 명령 수를 센다 (같은 시드 → 같은 값)', () => {
    const a = summarizeRun(3, content, { maxSteps: 600 });
    expect(a.party.combats).toBeGreaterThan(0);
    expect(a.party.combatCommands).toBeGreaterThanOrEqual(a.party.combats);
    expect(a.party.groupCombats).toBeLessThanOrEqual(a.party.combats);
    expect(a.party.companionDays).toBeLessThanOrEqual(Math.ceil(a.days) + 1);
    if (a.party.groupDeath) expect(a.party.combatDeath).toBe(true);
    expect(summarizeRun(3, content, { maxSteps: 600 }).party).toEqual(a.party);
  });

  it('"동료와 전투" 섹션이 등록되고 완료 기준을 보인다', () => {
    expect(SECTIONS).toContain(partySection);
    const runs = [run(10, { hired: true, companionDays: 5, combats: 2, combatCommands: 7 })];
    const md = partySection.markdown({ runs, chains: [], long: [], c: content }).join('\n');
    expect(md).toContain('MVP');
    expect(md).toContain('30%');
    expect(partySection.console({ runs, chains: [], long: [], c: content })[0]).toContain(
      '동료와 전투',
    );
  });
});
