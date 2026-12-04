import { describe, expect, it, vi } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { victory } from '../src/engine/combat-end.js';
import { dailyOwnSect } from '../src/engine/sect-manage.js';
import { dailySectWar, startSectWar, warEnemy } from '../src/engine/sect-war.js';
import { step } from '../src/engine/step.js';
import type { GameState, OwnSect } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const b = content.balance.sectWar;

/** 시작 마을에 문파를 세우고 문도 셋을 둔 생애 */
function leading(): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  const t = run(s, '창파 이끌기').state;
  const o = t.ownSect!;
  for (const id of ['m1', 'm2', 'm3'])
    o.members.push({ id, name: `문도${id}`, exp: 0, loyalty: 60, joinedDay: 0, missionId: null });
  return t;
}
const war = (o: OwnSect) => o.war!;

describe('M18.5 명령 파싱', () => {
  it('경영 배치 · 경영 결전', () => {
    expect(parseCommand('경영 배치')).toEqual({ type: 'manage', action: 'deploy' });
    expect(parseCommand('경영 결전')).toEqual({ type: 'manage', action: 'duel' });
    expect(parseCommand('경영 배치 2')).toBeNull();
  });
});

describe('M18.5 전쟁 시작', () => {
  /** 전쟁이 시작되는 첫 날 */
  function firstWar(): { s: GameState; day: number } {
    const s0 = leading();
    for (let d = s0.ownSect!.foundedDay + b.minDays; d < 2000; d++) {
      const s = structuredClone(s0);
      s.day = d;
      s.ownSect!.lastSettleDay = d;
      const ctx = ctxOf(s);
      dailySectWar(ctx);
      if (ctx.s.ownSect!.war) return { s: ctx.s, day: d };
    }
    throw new Error('전쟁 없음');
  }

  it('결정론 시작일, minDays 전에는 없음, world 난수 안 씀', () => {
    const a = firstWar();
    expect(firstWar().day).toBe(a.day);
    expect(a.day).toBeGreaterThanOrEqual(a.s.ownSect!.foundedDay + b.minDays);
    const s = structuredClone(leading());
    s.day = a.day;
    const ctx = ctxOf(s);
    const spy = vi.spyOn(ctx, 'rng');
    dailySectWar(ctx);
    expect(spy).not.toHaveBeenCalledWith('world');
    const w = war(ctx.s.ownSect!);
    expect(w).toMatchObject({ startDay: a.day, endDay: a.day + b.days, score: 0, done: false });
  });

  it('적은 관부가 아닌, 다툼 마을에서 본거지가 가장 가까운 세력. 다툼 마을은 영향력 최대', () => {
    const ctx = ctxOf(leading());
    const o = ctx.s.ownSect!;
    const enemy = warEnemy(ctx, o.siteId)!;
    expect(enemy).toBeTruthy();
    const kind = ctx.c.factions.find((f) => f.id === enemy.id)!.kind;
    expect(kind).not.toBe('government');
    startSectWar(ctx);
    expect(war(o).siteId).toBe(o.siteId);
    expect(war(o).factionId).toBe(enemy.id);
    expect(ctx.out.join('\n')).toContain('경영 배치');
  });

  it('war 없는 옛 문파, 문파 없는 생애에서도 자정이 돈다 (문파 없으면 난수 안 씀)', () => {
    const s = leading();
    delete s.ownSect!.war;
    expect(() => dailyOwnSect(ctxOf(s))).not.toThrow();
    const ctx = ctxOf(game(1));
    const spy = vi.spyOn(ctx, 'rng');
    dailySectWar(ctx);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('M18.5 배치와 판정', () => {
  it('배치는 대기 문도만, 임무 중 문도는 남는다', () => {
    const s = leading();
    s.ownSect!.members[2]!.missionId = 'ms1';
    const ctx = ctxOf(s);
    startSectWar(ctx);
    const t = run(ctx.commit(), '경영 배치');
    expect(text(t)).toContain('2명');
    expect(t.state.ownSect!.members.map((m) => m.missionId)).toEqual(['war', 'war', 'ms1']);
    expect(text(run(t.state, '경영'))).toContain('전쟁 배치');
    expect(text(run(t.state, '경영'))).toMatch(
      /전쟁: .+ — 영향권 .+ · \d+일 남음 · 형세 .+ · 배치 2명/,
    );
  });

  it('전쟁이 없으면 배치·결전 안내', () => {
    const s = leading();
    expect(text(run(s, '경영 배치'))).toContain('전쟁');
    expect(text(run(s, '경영 결전'))).toContain('전쟁');
  });

  it('이기면 영향력이 오르고 적 세력값이 내려간다, 배치 문도는 돌아와 수위가 오른다', () => {
    const ctx = ctxOf(leading());
    const o = ctx.s.ownSect!;
    startSectWar(ctx);
    for (const m of o.members) m.missionId = 'war';
    const w = war(o);
    const foe = ctx.s.factions.find((f) => f.id === w.factionId)!;
    const p0 = content.balance.factionMinPower + 50;
    foe.power = p0;
    const inf0 = o.influence.find((x) => x.siteId === w.siteId)!.amount;
    w.score = 1000;
    ctx.s.day = w.endDay;
    dailySectWar(ctx);
    expect(w.done).toBe(true);
    expect(w.won).toBe(true);
    expect(o.influence.find((x) => x.siteId === w.siteId)!.amount).toBe(
      Math.min(100, inf0 + b.winInfluence),
    );
    expect(foe.power).toBe(p0 - b.powerLoss);
    for (const m of o.members) {
      expect(m.missionId).toBeNull();
      expect(m.exp).toBe(b.warExp);
    }
    expect(ctx.out.join('\n')).toContain('승리');
  });

  it('지면 영향력이 줄되 0 아래로는 안 간다', () => {
    const ctx = ctxOf(leading());
    const o = ctx.s.ownSect!;
    startSectWar(ctx);
    const w = war(o);
    o.influence.find((x) => x.siteId === w.siteId)!.amount = 5;
    w.score = -1000;
    ctx.s.day = w.endDay;
    dailySectWar(ctx);
    expect(w.won).toBe(false);
    expect(o.influence.find((x) => x.siteId === w.siteId)!.amount).toBe(0);
    expect(ctx.out.join('\n')).toContain('패배');
  });

  it('하루 판정: 배치 문도가 없으면 형세가 기울고, 전사로 문도 수가 준다', () => {
    const ctx = ctxOf(leading());
    const o = ctx.s.ownSect!;
    startSectWar(ctx);
    const w = war(o);
    w.endDay = 10_000;
    ctx.s.day += 1;
    dailySectWar(ctx);
    expect(w.score).toBeLessThan(0);
    for (const m of o.members) m.missionId = 'war';
    const before = o.members.length;
    for (let i = 0; i < 300 && o.members.length === before; i++) {
      ctx.s.day += 1;
      dailySectWar(ctx);
    }
    expect(o.members.length).toBeLessThan(before);
    expect(ctx.out.join('\n')).toContain('전사');
  });

  it('끝난 뒤 쿨다운 동안 새 전쟁 없음', () => {
    const ctx = ctxOf(leading());
    const o = ctx.s.ownSect!;
    startSectWar(ctx);
    const w = war(o);
    ctx.s.day = w.endDay;
    dailySectWar(ctx);
    const ended = o.war;
    for (let d = w.endDay + 1; d < w.endDay + b.cooldown; d++) {
      ctx.s.day = d;
      dailySectWar(ctx);
      expect(o.war).toBe(ended);
    }
  });
});

describe('M18.5 결전', () => {
  function atWar(): GameState {
    const ctx = ctxOf(leading());
    startSectWar(ctx);
    return ctx.commit();
  }

  it('다툼 마을이 아니면 못 한다', () => {
    const s = atWar();
    s.player.x += 3;
    expect(text(run(s, '경영 결전'))).toContain('결전');
    expect(run(s, '경영 결전').state.status).toBe('exploring');
  });

  it('적 세력 인물과 무리 전투, 한 전쟁에 한 번, 이기면 형세가 크게 기운다', () => {
    const s = atWar();
    const w = war(s.ownSect!);
    const r = run(s, '경영 결전');
    const foes = s.npcs.filter((n) => n.alive && n.factionId === w.factionId);
    if (!foes.length) {
      expect(text(r)).toContain('고수');
      return;
    }
    expect(r.state.status).toBe('combat');
    expect(r.state.combat!.sectWar).toBe(true);
    expect(r.state.combat!.enemies.length).toBeLessThanOrEqual(content.balance.storyGroups.maxFoes);
    expect(war(r.state.ownSect!).duel).toBe(true);
    // 마지막 적을 쓰러뜨린 것으로 친다
    const ctx = ctxOf(r.state);
    const before = war(ctx.s.ownSect!).score;
    victory(ctx, ctx.s.combat!.enemies[0]!.snapshot);
    expect(war(ctx.s.ownSect!).score).toBe(before + b.duelScore);
    expect(ctx.out.join('\n')).toContain('결전');
    const after = ctx.commit();
    expect(after.status).toBe('exploring');
    expect(text(run(after, '경영 결전'))).toContain('이미');
  });

  it('배치한 문도 한 명마다 결전 상대가 한 명씩 줄고, 적어도 한 명은 남는다', () => {
    const max = content.balance.storyGroups.maxFoes;
    for (const k of [0, 1, 3]) {
      const s = atWar();
      const w = war(s.ownSect!);
      s.ownSect!.members.slice(0, k).forEach((m) => (m.missionId = 'war'));
      const pool = s.npcs.filter((n) => n.alive && n.factionId === w.factionId).length;
      const r = run(s, '경영 결전');
      if (!pool) continue;
      const want = Math.min(pool, Math.max(1, max - k));
      expect(r.state.combat!.enemies.length).toBe(want);
      expect(text(r).includes('붙잡아')).toBe(k > 0 && want < Math.min(pool, max));
    }
  });
});
