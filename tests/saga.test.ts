import { describe, expect, it } from 'vitest';
import { loadContent, parseContent } from '../src/content/load.js';
import { arcNewsLines, dailyArcs } from '../src/engine/arcs.js';
import { lifeHistory } from '../src/engine/chronicle.js';
import { eligibleFortunes, sagaFortune } from '../src/engine/fortune.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const valid = () =>
  structuredClone(loadContent()) as Record<string, unknown> & ReturnType<typeof loadContent>;
const arc = content.arcs.find((a) => a.id === 'blood_revival')!;
const sagas = content.fortunes.filter((f) => f.saga?.arc === 'blood_revival');

describe('M19.4 대사건 표본 데이터', () => {
  it('혈마 부활: 3단계, 결말 셋, 단계마다 사가 기연', () => {
    expect(arc.sides).toEqual(['마교', '정파']);
    expect(arc.stages).toHaveLength(3);
    expect(arc.endings?.map((e) => e.id)).toEqual(['seal', 'rise', 'warn']);
    expect(sagas.map((f) => f.saga!.stage).sort()).toEqual([0, 1]);
    for (const f of sagas) {
      expect(f.once).toBe(true);
      for (const node of Object.values(f.nodes))
        for (const ch of node.choices) expect(ch.hint).toBeTruthy();
    }
  });

  it('암시 없는 사가 선택지는 로더가 거부한다', () => {
    const c = valid();
    const f = c.fortunes.find((x) => x.saga)!;
    delete Object.values(f.nodes)[0]!.choices[0]!.hint;
    expect(() => parseContent(c)).toThrow(/잘못된 참조/);
  });

  it('없는 아크·없는 단계를 가리키는 사가 기연은 로더가 거부한다', () => {
    const c = valid();
    c.fortunes.find((x) => x.saga)!.saga!.arc = 'ghost';
    expect(() => parseContent(c)).toThrow(/잘못된 참조/);
    const d = valid();
    d.fortunes.find((x) => x.saga)!.saga!.stage = 9;
    expect(() => parseContent(d)).toThrow(/잘못된 참조/);
  });
});

/** 혈마 부활이 stage 단계에 있는 상태 (주인공은 시작 마을 안) */
function inTown(stage: number, seed = 1): GameState {
  const s = game(seed);
  s.arcs = [{ id: 'blood_revival', stage, stageDay: s.day, done: false, winner: null }];
  return s;
}

/** 같은 상태, 주인공은 마을 밖 산악 들판 */
function withArc(stage: number, seed = 1): GameState {
  const s = inTown(stage, seed);
  const w = s.world;
  const i = w.tiles.findIndex(
    (t) => !t.siteId && content.regions.find((r) => r.id === t.regionId)?.terrain === '산악',
  );
  s.player.x = i % w.width;
  s.player.y = Math.floor(i / w.width);
  return s;
}

/** 시작 마을에서 장소가 아닌 칸으로 한 걸음 */
function walk(s: GameState) {
  for (const dir of ['n', 'e', 's', 'w'] as const) {
    const r = step(s, { type: 'move', dir }, content);
    const { x, y } = r.state.player;
    const moved = x !== s.player.x || y !== s.player.y;
    if (moved && !r.state.world.tiles[y * r.state.world.width + x]!.siteId) return r;
  }
  throw new Error('막힘');
}

describe('M19.4 사가 기연 열기', () => {
  it('사가 기연은 무작위 기연 후보에 없다 (지형이 맞는 산악 들판에서도)', () => {
    const list = eligibleFortunes(ctxOf(withArc(0)));
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((f) => f.saga)).toBe(false);
  });

  it('아크 단계에 맞는 사가 기연이 한 번만 열린다 (난수 없이)', () => {
    const ctx = ctxOf(withArc(0));
    expect(sagaFortune(ctx)).toBe(true);
    expect(ctx.s.status).toBe('event');
    expect(ctx.s.event?.fortuneId).toBe('saga_blood_omen');
    ctx.s.status = 'exploring';
    ctx.s.event = null;
    expect(sagaFortune(ctx)).toBe(false);
    const one = ctxOf(withArc(1));
    expect(sagaFortune(one)).toBe(true);
    expect(one.s.event?.fortuneId).toBe('saga_blood_rite');
  });

  it('아크가 없거나 끝났거나 마을 안이면 열리지 않는다', () => {
    expect(sagaFortune(ctxOf(inTown(0)))).toBe(false);
    const none = withArc(0);
    none.arcs = [];
    expect(sagaFortune(ctxOf(none))).toBe(false);
    const s = withArc(1);
    s.arcs![0]!.done = true;
    expect(sagaFortune(ctxOf(s))).toBe(false);
  });

  it('이동하면 사가 기연이 열리고, 선택지마다 결과 암시가 붙는다', () => {
    const r = walk(inTown(0));
    expect(r.state.event?.fortuneId).toBe('saga_blood_omen');
    const text = r.messages.join('\n');
    expect(text).toContain('검붉은 사당');
    expect(text).toContain('1. 서찰을 들고 가까운 정파 문파에 알린다 → 정파가 미리 대비한다');
    expect(text).toContain('→ 결판은 강호에 맡긴다');
  });
});

/** 결말 단계로 넘어가는 자정을 돌린 뒤의 상태 */
function resolveWith(flag: string | null) {
  const s = withArc(1);
  s.arcs![0]!.stageDay = s.day - arc.stages[1]!.days;
  if (flag) s.player.flags.push(`saga:blood_revival:${flag}`);
  const ctx = ctxOf(s);
  dailyArcs(ctx);
  return ctx;
}
const sideOf = (id: string) => content.factions.find((f) => f.id === id)?.alignment;
const powers = (ctx: ReturnType<typeof ctxOf>) =>
  ctx.s.factions.filter((f) => ['마교', '정파'].includes(sideOf(f.id)!)).map((f) => f.power);

describe('M19.4 결말 분기', () => {
  it('결말마다 판도가 다르게 바뀐다 (봉인·부활·대비·없음)', () => {
    const runs = [resolveWith('seal'), resolveWith('rise'), resolveWith('warn'), resolveWith(null)];
    const [seal, rise, warn] = runs;
    expect(runs.map((x) => x.s.arcs![0]!.done)).toEqual([true, true, true, true]);
    expect(runs.map((x) => x.s.arcs![0]!.ending)).toEqual(['seal', 'rise', 'warn', undefined]);
    expect(seal!.s.arcs![0]!.winner).toBe('정파');
    expect(rise!.s.arcs![0]!.winner).toBe('마교');
    expect(warn!.s.arcs![0]!.winner).toBe('정파');
    const keys = runs.map((x) => JSON.stringify(powers(x)));
    expect(new Set(keys).size).toBe(4);
    const before = ctxOf(withArc(1));
    const demon = (x: ReturnType<typeof ctxOf>) =>
      x.s.factions.filter((f) => sideOf(f.id) === '마교').reduce((n, f) => n + f.power, 0);
    expect(demon(seal!)).toBeLessThan(demon(warn!));
    expect(demon(warn!)).toBeLessThan(demon(before));
    expect(demon(rise!)).toBeGreaterThan(demon(before));
  });

  it('깃발이 여럿이면 목록 앞 결말 (봉인이 부활보다 먼저)', () => {
    const s = withArc(1);
    s.arcs![0]!.stageDay = s.day - arc.stages[1]!.days;
    s.player.flags.push('saga:blood_revival:rise', 'saga:blood_revival:seal');
    const ctx = ctxOf(s);
    dailyArcs(ctx);
    expect(ctx.s.arcs![0]!.ending).toBe('seal');
  });

  it('결말 알림·연표·정세에 결말이 남는다', () => {
    const ctx = resolveWith('seal');
    expect(ctx.out.join('\n')).toContain('테스트가 부순 제단');
    expect(lifeHistory(ctx.s, content).map((h) => h.text)).toContain(
      '혈마 부활 — 테스트가 혈마의 제단을 부숴 부활을 막았다',
    );
    expect(arcNewsLines(ctx).join('\n')).toContain('지난 아크: 혈마 부활 — 봉인 (정파 승리)');
  });

  it('결말 없는 아크의 줄은 그대로', () => {
    const ctx = resolveWith(null);
    expect(
      lifeHistory(ctx.s, content).some(
        (h) => h.text.startsWith('혈마 부활 — ') && h.text.endsWith('이겼다'),
      ),
    ).toBe(true);
    expect(arcNewsLines(ctx).join('\n')).toMatch(/지난 아크: 혈마 부활 — (마교|정파) 승리$/m);
  });
});
