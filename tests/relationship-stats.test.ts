import { describe, expect, it } from 'vitest';
import { applyOverride, compareRelationshipLines } from '../src/sim/compare.js';
import { relationshipStats, summarizeRelationships } from '../src/sim/relationship-stats.js';
import { aggregate, formatMarkdown, summarizeChain, summarizeRun } from '../src/sim/report.js';
import { content, game } from './helpers/fixtures.js';

describe('인연 시뮬레이션 지표', () => {
  it('소문이 아닌 방문 횟수와 생애의 가족 상태를 센다', () => {
    const s = game();
    const memory = {
      from: { kind: 'npc', npcId: 'npc_1' },
      toward: { kind: 'player' },
      kind: 'favor',
      sourceId: 'delivery',
      strength: 35,
      tick: 3,
      heardFromNpcId: 'npc_0',
      originNpcId: 'npc_0',
    } as const;
    s.relationships.push(
      memory,
      { ...memory, visited: true },
      { ...memory, kind: 'grudge', visited: true },
    );
    s.player.kinship = {
      spouse: { npcId: 'npc_3', name: '청란', marriedTick: 0 },
      children: [{ id: 'child_1', name: '소담', bornTick: 48 }],
    };
    expect(summarizeRelationships(s)).toEqual({
      favors: 1,
      grudges: 1,
      married: true,
      parent: true,
    });
  });

  it('30일과 사슬 생애를 각각 분모로 삼고 10생이 있는 사슬의 평균을 비교한다', () => {
    const run = summarizeRun(0, content, { maxSteps: 0 });
    const visits = { ...run.relationships, favors: 2 };
    const runs = [
      { ...run, days: 29.9, relationships: visits },
      { ...run, days: 30, relationships: { ...visits, married: true, parent: true } },
      { ...run, days: 50 },
    ];
    const chain = summarizeChain(0, content, 0);
    const chains = [
      {
        ...chain,
        days: Array<number>(15).fill(30),
        points: [10, ...Array<number>(8).fill(1), 20],
        heirLives: 5,
        childHeirLives: 1,
        allUnlocked: 15,
      },
      {
        ...chain,
        days: Array<number>(5).fill(30),
        points: [100, 50],
        heirLives: 3,
        childHeirLives: 1,
      },
    ];
    expect(relationshipStats(runs, chains)).toMatchObject({
      visits: 2,
      favors: 4,
      longLived: 2,
      longWithVisit: 1,
      marriages: 1,
      parents: 1,
      chainLives: 20,
      childHeirs: 2,
      pointsChains: 1,
      firstMean: 10,
      tenthMean: 20,
      pointsRatio: 2,
      completed: 1,
      allUnlocked: 1,
    });
    const md = formatMarkdown(aggregate(runs, chains, content), { contentStats: [] });
    expect(md.match(/^## 인연$/gm)).toHaveLength(1);
    expect(md).toContain('1/2 (50.00%) | 50% 이상 | 충족');
    expect(md).toContain('2/20 (10.00%) | 10% 이상 | 충족');
    expect(md).toContain('2.00배 | 2배 이하 | 충족');
    expect(relationshipStats([], []).pointsRatio).toBeNull();
  });

  it('은원 켬·끔을 고정된 순서로 비교하고 리포트에 싣는다', () => {
    const run = summarizeRun(0, content, { maxSteps: 0 });
    const offContent = applyOverride(content, { key: 'relationshipsEnabled', value: false });
    const onRuns = [{ ...run, days: 32, relationships: { ...run.relationships, grudges: 1 } }];
    const offRuns = [{ ...run, days: 32 }];
    const make = (c: typeof content, runs: typeof onRuns) => ({
      report: aggregate(runs, [], c),
      input: { c, runs, long: [], chains: [] },
    });
    const on = make(content, onRuns);
    const off = make(offContent, offRuns);
    const comparison = compareRelationshipLines(off, on);
    expect(comparison).toEqual(compareRelationshipLines(on, off));
    expect(compareRelationshipLines(on, on)).toEqual([]);
    expect(comparison.join('\n')).toContain('1/1 (100.00%) | 0/1 (0.00%)');
    expect(
      formatMarkdown(on.report, { contentStats: [], relationshipComparison: comparison }),
    ).toContain('## 은원 켬·끔 비교');
  });
});
