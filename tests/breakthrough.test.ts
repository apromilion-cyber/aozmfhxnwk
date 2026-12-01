import { describe, expect, it } from 'vitest';
import { realmFor } from '../src/content/lookup.js';
import { currentWall, trialOdds } from '../src/engine/breakthrough.js';
import { parseCommand } from '../src/engine/commands.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { siteAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const superPeak = content.realms.find((r) => r.id === 'super_peak')!;
const def = superPeak.breakthrough!;

/** 초절정의 벽에 막힌 채 시작 마을에 선 상태 */
function walled(seed = 1, growth?: number): GameState {
  const s = game(seed);
  s.player.exp = superPeak.expRequired - 1;
  s.player.insight = 5;
  if (growth !== undefined) s.rngs.growth.s = growth;
  return s;
}

const go = (s: GameState, text: string) => step(s, parseCommand(text)!, content);

/** 성공·실패가 각각 나오는 난수 상태를 찾는다 */
function find(outcome: 'pass' | 'fail'): GameState {
  for (let g = 1; g < 400; g++) {
    const s = walled(1, g);
    const r = go(s, '돌파 확정').state;
    if ((r.player.trial === null) === (outcome === 'pass')) return s;
  }
  throw new Error(`${outcome} 결과를 찾지 못했다`);
}

describe('경지 돌파 (M15.2)', () => {
  it('시련 경지마다 돌파 시련이 있고, 높은 벽일수록 어렵다 (M15.6)', () => {
    const trials = content.realms.filter((r) => r.trial);
    expect(trials.every((r) => r.breakthrough)).toBe(true);
    for (let i = 1; i < trials.length; i++)
      expect(trials[i]!.breakthrough!.baseChance).toBeLessThan(
        trials[i - 1]!.breakthrough!.baseChance,
      );
  });

  it('명령: 돌파 / 돌파 확정 / 폐관', () => {
    expect(parseCommand('돌파')).toEqual({ type: 'breakthrough', confirm: false });
    expect(parseCommand('돌파 확정')).toEqual({ type: 'breakthrough', confirm: true });
    expect(parseCommand('폐관')).toEqual({ type: 'breakthrough', confirm: false });
  });

  it('벽에 막히지 않았으면 할 일이 없다', () => {
    const r = go(game(1), '돌파 확정');
    expect(r.messages.join('\n')).toContain('넘어야 할 벽이 없다');
    expect(r.state.tick).toBe(game(1).tick);
  });

  it('확정 전에 성공률·실패 시 내상·다시 시도할 날·장소를 글로 알린다 (시간은 흐르지 않는다)', () => {
    const s = walled();
    const r = go(s, '돌파');
    const text = r.messages.join('\n');
    expect(text).toContain(def.name);
    expect(text).toMatch(/성공 가능성: \d+%/);
    expect(text).toContain(`내상 ${def.failInjury[0]}~${def.failInjury[1]}`);
    expect(text).toContain(`${def.cooldownDays}일`);
    expect(text).toContain('돌파 확정');
    expect(r.state.tick).toBe(s.tick);
    // 상태창에도 벽이 보인다
    expect(go(s, '상태').messages.join('\n')).toContain('벽에 막힘');
  });

  it('성공률: 깨달음·오성·거듭한 실패가 올리고 내상이 깎는다 (5~95%)', () => {
    const base = trialOdds(ctxOf(walled()))!;
    const s = walled();
    s.player.insight = 0;
    expect(trialOdds(ctxOf(s))!.chance).toBeLessThan(base.chance);
    s.player.injury = 60;
    const hurt = trialOdds(ctxOf(s))!;
    expect(hurt.chance).toBeLessThan(base.chance);
    expect(hurt.fatal).toBe(true);
    expect(go(s, '돌파').messages.join('\n')).toContain('목숨을 잃을 수 있다');
    s.player.trial = { realmId: superPeak.id, attempts: 3, nextDay: 0 };
    expect(trialOdds(ctxOf(s))!.chance).toBeGreaterThan(hurt.chance);
    s.player.injury = 100;
    s.player.insight = 0;
    s.player.trial = null;
    expect(trialOdds(ctxOf(s))!.chance).toBe(0.05);
    expect(base.insight).toBe(Math.min(5, def.maxInsight));
  });

  it('마을이나 본산이 아니면 폐관할 수 없다', () => {
    const s = walled();
    const tiles = s.world.width * s.world.height;
    for (let i = 0; i < tiles; i++) {
      const x = i % s.world.width;
      const y = Math.floor(i / s.world.width);
      if (siteAt(s.world, x, y)) continue;
      s.player.x = x;
      s.player.y = y;
      break;
    }
    const r = go(s, '돌파 확정');
    expect(r.messages.join('\n')).toContain('폐관할 곳이 없다');
    expect(r.state.tick).toBe(s.tick);
    expect(r.state.player.insight).toBe(s.player.insight);
  });

  it('성공하면 경지가 초절정에 오르고 깨달음을 쓰며 기록이 남는다 (같은 상태 → 같은 결과)', () => {
    const s = find('pass');
    const r = go(s, '돌파 확정');
    expect(go(s, '돌파 확정')).toEqual(r);
    const n = r.state;
    expect(realmFor(content, n.player.exp).id).toBe('super_peak');
    expect(n.player.insight).toBe(s.player.insight - Math.min(s.player.insight, def.maxInsight));
    expect(n.tick).toBe(s.tick + def.ticks);
    expect(n.record.trials).toEqual({ tried: 1, failed: 0, passed: ['super_peak'] });
    expect(n.player.trial).toBeNull();
    expect(r.messages.join('\n')).toContain('【초절정】');
    // 다음 벽은 화경의 벽 (M15.6)
    n.player.exp = content.realms.find((x) => x.id === 'harmony')!.expRequired - 1;
    expect(go(n, '돌파').messages.join('\n')).toContain('화경의 벽');
    // 시련 정의가 없는 벽은 넘을 길이 알려지지 않았다고 알린다
    const bare = {
      ...content,
      realms: content.realms.map((r) =>
        r.id === 'harmony' ? { ...r, breakthrough: undefined } : r,
      ),
    };
    expect(step(n, parseCommand('돌파')!, bare).messages.join('\n')).toContain('알려지지 않았다');
  });

  it('실패하면 내상을 입고, 정한 날까지 다시 시도할 수 없다', () => {
    const s = find('fail');
    const n = go(s, '돌파 확정').state;
    expect(realmFor(content, n.player.exp).id).toBe('peak');
    expect(n.player.injury).toBeGreaterThanOrEqual(def.failInjury[0]);
    expect(n.player.trial).toEqual({
      realmId: 'super_peak',
      attempts: 1,
      nextDay: s.day + def.cooldownDays,
    });
    expect(n.record.trials).toMatchObject({ tried: 1, failed: 1, passed: [] });
    const again = go(n, '돌파 확정');
    expect(again.messages.join('\n')).toContain('다시 시도할 수 있다');
    expect(again.state.tick).toBe(n.tick);
  });

  it('내상이 깊은 채 실패하면 죽을 수 있다 (미리 알린 대로)', () => {
    for (let g = 1; g < 400; g++) {
      const s = walled(1, g);
      s.player.injury = 95;
      const r = go(s, '돌파 확정').state;
      if (r.status !== 'dead') continue;
      expect(r.record.causeOfDeath).toContain('돌파 실패');
      return;
    }
    throw new Error('죽는 경우를 찾지 못했다');
  });
});

describe('사슬 길: 가문이 연 벽', () => {
  it('초절정이 열려 있으면 다음 벽은 화경이다', () => {
    const s = game(1);
    s.player.flags.push('wall-open:super_peak');
    s.player.exp = 1999;
    expect(currentWall(ctxOf(s))?.realm.id).toBe('harmony');
  });

  it('열린 벽 앞에서 돌파는 가문이 이미 넘은 벽을 알린다', () => {
    const s = game(1);
    s.player.flags.push('wall-open:super_peak');
    s.player.exp = 1500;
    const out = go(s, '돌파').messages.join('\n');
    expect(out.startsWith('지금은 넘어야 할 벽이 없다')).toBe(true);
    expect(out).toContain('가문이 이미 넘은 벽: 초절정');
  });
});
