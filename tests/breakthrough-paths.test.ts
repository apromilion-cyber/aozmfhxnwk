import { describe, expect, it } from 'vitest';
import { loadContent, parseContent } from '../src/content/load.js';
import { choose, eligibleFortunes, startFortune } from '../src/engine/fortune.js';
import { trialLines } from '../src/engine/breakthrough.js';
import { visitLandmark } from '../src/engine/landmark.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const realm = (id: string) => content.realms.find((r) => r.id === id)!;
const gate = content.fortunes.find((f) => f.id === 'sword_tomb_gate')!;
const bout = content.fortunes.find((f) => f.id === 'sword_saint_bout')!;

/** 이 시련 경지의 벽에 막힌 상태 */
function walled(id: string, seed = 1): GameState {
  const s = game(seed);
  s.player.exp = realm(id).expRequired - 1;
  return s;
}

/** 산악 위험도 6+ 칸 (마을 아님) 에 세운다 */
function onMountain(s: GameState): void {
  const ctx = ctxOf(s);
  const t = s.world.tiles.find(
    (x) =>
      !x.siteId &&
      ctx.c.regions.find((r) => r.id === x.regionId)?.terrain === '산악' &&
      (ctx.c.regions.find((r) => r.id === x.regionId)?.danger ?? 0) >= bout.minDanger,
  )!;
  const i = s.world.tiles.indexOf(t);
  s.player.x = i % s.world.width;
  s.player.y = Math.floor(i / s.world.width);
}

/** 명승 위에 세운다 */
function onLandmark(s: GameState, id: string): void {
  const site = s.world.sites.find((x) => x.kind === 'landmark' && x.refId === id)!;
  s.player.x = site.x;
  s.player.y = site.y;
}

describe('돌파 시련의 다른 길', () => {
  it('표본: 검총의 관문(초절정)·무명 검성의 비무(화경)', () => {
    expect(gate.landmark).toBe('sword_tomb');
    expect(gate.wall).toBe('super_peak');
    expect(bout.wall).toBe('harmony');
    expect(bout.once).toBe(true);
  });

  it('볼륨: 시련 경지마다 벽 기연이 있고, 각 기연은 자기 벽만 넘긴다', () => {
    const walls = content.fortunes.filter((f) => f.wall);
    for (const r of content.realms.filter((x) => x.trial))
      expect(
        walls.some((f) => f.wall === r.id),
        r.id,
      ).toBe(true);
    for (const f of walls) {
      const breaks = Object.values(f.nodes).flatMap((n) =>
        n.choices.flatMap((c) => [c.success?.breakWall, c.failure?.breakWall]),
      );
      expect(breaks.filter(Boolean), f.id).toEqual([f.wall]);
    }
  });

  it('길 위 벽 기연: 초절정·화경 벽에는 어느 지형에서든 일어나는 기연이 있다', () => {
    const terrains = [...new Set(content.regions.map((r) => r.terrain))];
    for (const id of ['super_peak', 'harmony'])
      expect(
        content.fortunes.some(
          (f) =>
            f.wall === id &&
            !f.landmark &&
            f.minDanger === 0 &&
            terrains.every((t) => f.terrains.includes(t)),
        ),
        id,
      ).toBe(true);
  });

  it('벽 기연은 그 벽에 막혔을 때만 길 위 후보에 든다', () => {
    const free = game(1);
    onMountain(free);
    expect(eligibleFortunes(ctxOf(free)).some((f) => f.id === bout.id)).toBe(false);
    const other = walled('super_peak');
    onMountain(other);
    expect(eligibleFortunes(ctxOf(other)).some((f) => f.id === bout.id)).toBe(false);
    const s = walled('harmony');
    onMountain(s);
    expect(eligibleFortunes(ctxOf(s)).some((f) => f.id === bout.id)).toBe(true);
  });

  it('가문이 연 벽은 막힌 벽이 아니다', () => {
    const s = walled('harmony');
    s.player.flags.push('wall-open:harmony');
    onMountain(s);
    expect(eligibleFortunes(ctxOf(s)).some((f) => f.id === bout.id)).toBe(false);
  });

  it('명승의 벽 기연도 막혔을 때만 일어난다', () => {
    const always = { ...content, balance: { ...content.balance, landmarkFortuneChance: 1 } };
    for (let seed = 1; seed <= 20; seed++) {
      const free = game(seed);
      onLandmark(free, 'sword_tomb');
      const ctx = ctxOf(free);
      ctx.c = always;
      visitLandmark(ctx);
      expect(ctx.s.event?.fortuneId).not.toBe(gate.id);
    }
    const hits = [...Array(20).keys()].filter((i) => {
      const s = walled('super_peak', i + 1);
      onLandmark(s, 'sword_tomb');
      const ctx = ctxOf(s);
      ctx.c = always;
      visitLandmark(ctx);
      return ctx.s.event?.fortuneId === gate.id;
    });
    expect(hits.length).toBeGreaterThan(0);
  });

  it('breakWall: 막힌 벽을 넘기고 기록에 남긴다 (폐관 시도는 세지 않는다)', () => {
    const s = walled('super_peak');
    const ctx = ctxOf(s);
    startFortune(ctx, gate);
    ctx.s.event!.node = 'pass';
    choose(ctx, 0);
    expect(ctx.s.player.exp).toBe(realm('super_peak').expRequired);
    expect(ctx.s.record.trials.passed).toEqual(['super_peak']);
    expect(ctx.s.record.trials.tried).toBe(0);
    expect(ctx.s.player.trial).toBeNull();
  });

  it('breakWall: 막힌 벽이 다르면 아무 일도 없다', () => {
    const s = walled('harmony');
    const ctx = ctxOf(s);
    startFortune(ctx, gate);
    ctx.s.event!.node = 'pass';
    const exp = ctx.s.player.exp;
    choose(ctx, 0);
    expect(ctx.s.player.exp).toBe(exp);
    expect(ctx.s.record.trials.passed).toEqual([]);
  });

  it('비무: 무명 검성과 싸우고, 이기면 이어지는 노드에서 화경의 벽을 넘는다', () => {
    const fight = Object.values(bout.nodes)
      .flatMap((n) => n.choices)
      .find((ch) => ch.success.combat);
    expect(fight?.success.combat).toBe('master_sword_saint');
    expect(fight?.hint).toBeTruthy();
    const won = bout.nodes[fight!.success.winGoto!]!;
    expect(won.choices.some((ch) => ch.success.breakWall === 'harmony')).toBe(true);
  });

  it('돌파 안내: 이 벽을 넘는 기연이 있으면 한 줄로 알린다', () => {
    expect(trialLines(ctxOf(walled('super_peak'))).join('\n')).toContain('기연');
    const none = { ...content, fortunes: content.fortunes.filter((f) => !f.wall) };
    const ctx = ctxOf(walled('super_peak'));
    ctx.c = none;
    expect(trialLines(ctx).join('\n')).not.toContain('기연');
  });

  it('로더: wall·breakWall 은 시련 경지여야 한다', () => {
    const bad = () => structuredClone(loadContent()) as ReturnType<typeof loadContent>;
    const a = bad();
    a.fortunes.find((f) => f.id === gate.id)!.wall = 'peak';
    expect(() => parseContent(a)).toThrow(/잘못된 참조/);
    const b = bad();
    b.fortunes.find((f) => f.id === gate.id)!.nodes['pass']!.choices[0]!.success.breakWall =
      'nowhere';
    expect(() => parseContent(b)).toThrow(/잘못된 참조/);
  });
});
