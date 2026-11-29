import { describe, expect, it } from 'vitest';
import { getEnemy } from '../src/content/lookup.js';
import { assessThreat, enemyFoe } from '../src/engine/combat.js';
import { victory } from '../src/engine/combat-end.js';
import { maxHp } from '../src/engine/character.js';
import { gainInsight } from '../src/engine/growth.js';
import { decode } from '../src/engine/manuals.js';
import { applyEffects } from '../src/engine/effects.js';
import { insightBySource, insightSection } from '../src/sim/sections.js';
import { summarizeRun } from '../src/sim/report.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const g = content.balance.insightGain;

describe('깨달음 (M15.4)', () => {
  it('얻은 깨달음은 출처별로 쌓인다', () => {
    const ctx = ctxOf(game(1));
    const before = ctx.s.player.insight;
    gainInsight(ctx, 3, 'combat');
    gainInsight(ctx, 2, 'combat');
    gainInsight(ctx, 1, 'landmark');
    gainInsight(ctx, 0, 'fortune');
    expect(ctx.s.player.insight).toBe(before + 6);
    expect(ctx.s.record.insightGained).toEqual({ combat: 5, landmark: 1 });
  });

  it('효과로 얻는 깨달음은 부른 쪽의 출처로 남고, 깎이는 깨달음은 기록하지 않는다', () => {
    const ctx = ctxOf(game(1));
    applyEffects(ctx, { insight: 2 }, 'fortune');
    ctx.s.player.insight = 1;
    applyEffects(ctx, { insight: -5 }, 'event');
    expect(ctx.s.player.insight).toBe(0);
    expect(ctx.s.record.insightGained).toEqual({ fortune: 2 });
  });

  it('버거운 상대를 이기면 깨달음, 손쉬운 상대는 없다 (기혈이 온전하다고 보고 판정)', () => {
    const strong = ctxOf(game(1));
    const foe = enemyFoe(getEnemy(content, 'snow_beast'));
    const p = strong.s.player;
    const threat = assessThreat({ ...p, hp: maxHp(p, content) }, foe, content);
    expect(['dangerous', 'deadly']).toContain(threat);
    strong.s.player.hp = 1; // 싸움 끝의 상처는 판정에 들지 않는다
    victory(strong, foe);
    expect(strong.s.record.insightGained.combat).toBe(
      threat === 'deadly' ? g.combatDeadly : g.combatDangerous,
    );
    const weak = ctxOf(game(1));
    weak.s.player.exp = 600;
    weak.s.player.baseStats = { str: 40, agi: 40, con: 40, wis: 40 };
    victory(weak, enemyFoe(getEnemy(content, 'wild_dog')));
    expect(weak.s.record.insightGained.combat).toBeUndefined();
  });

  it('비급을 끝까지 해독하면 깨달음', () => {
    const ctx = ctxOf(game(1));
    ctx.s.player.manuals = [
      { manualId: 'manual_samjae', fragments: 1, progress: 999, forged: false, knownForged: false },
    ];
    ctx.s.player.arts = ctx.s.player.arts.filter((a) => a.id !== 'samjae_geom');
    decode(ctx, 0);
    expect(ctx.s.record.insightGained.manual).toBe(g.manualDone);
  });

  it('리포트: 출처별 판당 깨달음 (많은 순) · 섹션이 그려진다', () => {
    const base = summarizeRun(0, content, { maxSteps: 20 });
    const runs = [
      { ...base, insight: { combat: 4, fortune: 1 } },
      { ...base, insight: { combat: 2, master: 6 } },
    ];
    expect(insightBySource(runs)).toEqual([
      ['combat', 3],
      ['master', 3],
      ['fortune', 0.5],
    ]);
    const input = { runs, chains: [], long: [], c: content };
    expect(insightSection.console(input).join('')).toContain('버거운 상대를 이김 3.0');
    expect(insightSection.markdown(input).join('\n')).toContain('| 사부의 가르침 | 3.00 |');
  });
});
