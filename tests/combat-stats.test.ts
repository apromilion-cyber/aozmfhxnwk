import { describe, expect, it } from 'vitest';
import { getEnemy } from '../src/content/lookup.js';
import { enemyFoe, startCombat } from '../src/engine/combat.js';
import { Ctx } from '../src/engine/context.js';
import { simulateRun } from '../src/sim/bot.js';
import { combatStats, trackCombatRun } from '../src/sim/combat-stats.js';
import { applyOverride, compareCompanionLines } from '../src/sim/compare.js';
import { aggregate, formatMarkdown, summarizeRun } from '../src/sim/report.js';
import { content, game } from './helpers/fixtures.js';

describe('M16.7 동료와 전투 집계', () => {
  it('전투 중 입력은 종료까지 세고 마지막 적에게 죽어도 무리 전투 사망으로 기록한다', () => {
    const c = { ...content, balance: { ...content.balance, minHitChance: 1, maxHitChance: 1 } };
    const outside = game();
    outside.player.companions.push({ npcId: outside.npcs.find((n) => n.alive)!.id, loyalty: 100 });
    const ctx = new Ctx(structuredClone(outside), c);
    const bandit = enemyFoe(getEnemy(c, 'nokrim_thug'));
    startCombat(
      ctx,
      { ...bandit, maxHp: 1000, stats: { ...bandit.stats, str: 1000 } },
      {
        reinforcements: [bandit],
      },
    );
    ctx.s.combat!.enemies[1]!.hp = 0;
    const fighting = ctx.commit();
    const tracker = trackCombatRun();
    tracker.observe(outside, fighting);
    const observe = (after: typeof fighting, before: typeof fighting) =>
      tracker.observe(before, after);

    const held = simulateRun(fighting, c, 1, 1, () => ({ type: 'attack', index: 999 }), observe);
    expect(held.state.status).toBe('combat');
    expect(tracker.summary).toMatchObject({ accompanied: true, fights: 0, commands: 0 });

    const ended = simulateRun(held.state, c, 1, 1, () => ({ type: 'defend' }), observe);
    expect(ended.state.status).toBe('dead');
    expect(tracker.summary).toEqual({
      accompanied: true,
      fights: 1,
      companionFights: 1,
      groupFights: 1,
      commands: 2,
      groupCommands: 2,
      groupDeath: true,
    });
  });

  it('사망 몫과 전투별 사망률의 분모를 구분하고 명령 수는 전투 건수로 나눈다', () => {
    const base = summarizeRun(1, content, { maxSteps: 0 });
    const runs = [
      {
        ...base,
        cause: '적',
        combat: {
          ...base.combat,
          accompanied: true,
          fights: 2,
          groupFights: 2,
          companionFights: 1,
          commands: 10,
          groupCommands: 10,
          groupDeath: true,
        },
      },
      {
        ...base,
        cause: '내상',
        combat: { ...base.combat, fights: 3, groupFights: 1, commands: 7, groupCommands: 3 },
      },
      base,
    ];
    expect(combatStats(runs)).toMatchObject({
      accompaniedRate: 1 / 3,
      companionFightRate: 1 / 5,
      groupDeathShare: 1 / 2,
      groupFatalityRate: 1 / 3,
      commandsPerFight: 17 / 5,
      commandsPerGroupFight: 13 / 3,
    });
    expect(combatStats([])).toMatchObject({ groupFatalityRate: 0, commandsPerFight: 0 });
    const md = formatMarkdown(aggregate(runs, [], content), { contentStats: [] });
    expect(md).toContain('## 동료와 전투');
    expect(md).toContain('1/2판 (50.00%)');
  });

  it('비교 순서에 상관없이 동료 끔이 생존 중앙값 차이의 기준이다', () => {
    const base = summarizeRun(1, content, { maxSteps: 0 });
    const make = (c: typeof content, days: number) => {
      const runs = [{ ...base, days }];
      return { report: aggregate(runs, [], c, runs), input: { runs, chains: [], long: runs, c } };
    };
    const on = make(content, 30);
    const off = make(applyOverride(content, { key: 'companionsEnabled', value: false }), 25);
    const lines = compareCompanionLines(off, on);
    expect(lines).toEqual(compareCompanionLines(on, off));
    expect(lines).toContain('| 생존 중앙값 | 30.0일 | 25.0일 |');
    expect(lines.at(-1)).toContain('20.0%');
    const md = formatMarkdown(on.report, { contentStats: [], companionComparison: lines });
    expect(md).toContain('## 동료 켬·끔 비교');
    expect(md).toContain('오래 버티는 봇 100일 생존');
    expect(compareCompanionLines(on, on)).toEqual([]);
  });
});
