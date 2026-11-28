import { describe, expect, it } from 'vitest';
import { getRegion } from '../src/content/lookup.js';
import type { MartialArt, MartialStyle } from '../src/content/schema.js';
import { assessThreat, enemyFoe, matchup, threatNotes, threatRatio } from '../src/engine/combat.js';
import {
  dangerLevel,
  dangerShiftWarning,
  safeDanger,
  surroundingLines,
} from '../src/engine/explore.js';
import { difficultyWord, startFortune } from '../src/engine/fortune.js';
import { step } from '../src/engine/step.js';
import type { Foe } from '../src/engine/state.js';
import { tileAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const b = content.balance;
const realmExp = (i: number) => content.realms[i]?.expRequired ?? 0;

describe('경지에 견준 위험 표시', () => {
  it('경지가 오를수록 감당할 만한 위험도가 오른다 (경지마다 값이 있다)', () => {
    const s = game(1);
    const safe = content.realms.map((_, i) => {
      s.player.exp = realmExp(i);
      return safeDanger(s.player, content);
    });
    expect(safe).toEqual(b.realmSafeDanger);
    for (let i = 1; i < safe.length; i++) expect(safe[i]).toBeGreaterThan(safe[i - 1] ?? 0);
  });

  it('경계값: 감당할 만함 · 버거움 · 무모함', () => {
    const p = game(1).player;
    const safe = safeDanger(p, content);
    expect(dangerLevel(p, content, safe)).toBe(0);
    expect(dangerLevel(p, content, safe + 1)).toBe(1);
    expect(dangerLevel(p, content, safe + b.dangerRecklessMargin)).toBe(1);
    expect(dangerLevel(p, content, safe + b.dangerRecklessMargin + 1)).toBe(2);
    expect(dangerLevel(p, content, 0)).toBe(0);
  });

  it('더 험한 급의 땅으로 넘어올 때만 경고하고, 같은 급을 걸을 때는 반복하지 않는다', () => {
    const ctx = ctxOf(game(1));
    const p = ctx.s.player;
    const tile = ctx.s.world.tiles.find(
      (t) => dangerLevel(p, content, getRegion(content, t.regionId).danger) === 2,
    );
    if (!tile) throw new Error('험지 없음');
    p.x = tile.x;
    p.y = tile.y;
    const here = getRegion(content, tile.regionId).danger;
    expect(dangerShiftWarning(ctx, 0)).toContain('무모한');
    expect(dangerShiftWarning(ctx, here)).toBeNull();
    p.exp = realmExp(content.realms.length - 1); // 절정이면 같은 땅도 감당할 만하다
    expect(dangerShiftWarning(ctx, 0) ?? '').not.toContain('무모한');
  });

  it('사방 미리보기에 경지 기준 평가가 글자로 붙는다', () => {
    const s = game(1);
    s.player.exp = 0;
    const tile = s.world.tiles.find(
      (t) => dangerLevel(s.player, content, getRegion(content, t.regionId).danger) > 0,
    );
    if (!tile) throw new Error('험지 없음');
    s.player.x = tile.x;
    s.player.y = tile.y;
    const out = step(s, { type: 'look' }, content).messages.join('\n');
    expect(out).toMatch(/버거움|무모함/);
  });
});

describe('위협도: 출혈·기절·상성', () => {
  const base = enemyFoe(
    content.enemies.find((e) => e.id === 'masked_bandit') ?? content.enemies[0]!,
  );
  /** 같은 적에게 부가 효과가 붙은 가짜 초식만 쥐여 준다 */
  function withArt(onHit: MartialArt['onHit'], style?: string): { foe: Foe; c: typeof content } {
    const hand = content.martialArts.find((a) => a.id === 'bare_hand') as MartialArt;
    const art: MartialArt = {
      ...hand,
      id: 'test_art',
      style: (style ?? hand.style) as MartialArt['style'],
      power: 6,
      internalCost: 0,
      onHit,
    };
    const c = { ...content, martialArts: [...content.martialArts, art] };
    return { foe: { ...base, arts: ['test_art'] }, c };
  }

  it('출혈과 기절을 거는 상대는 같은 위력이라도 더 위험하게 판정된다', () => {
    const s = game(1);
    const ratio = (onHit: MartialArt['onHit']) => {
      const x = withArt(onHit);
      return threatRatio(s.player, x.foe, x.c);
    };
    const plain = ratio(undefined);
    expect(ratio({ status: 'bleed', chance: 1, power: 4 })).toBeGreaterThan(plain);
    expect(ratio({ status: 'stun', chance: 0.5, power: 0 })).toBeGreaterThan(plain);
    expect(ratio({ status: 'bleed', chance: 0, power: 4 })).toBeCloseTo(plain); // 걸리지 않는 효과는 무관
  });

  it('상대의 수법이 내 계열을 누르면 더 위험하다', () => {
    const s = game(1);
    const myStyle = 'bare_hand';
    const mine = content.martialArts.find((a) => a.id === myStyle)!.style;
    const counter = Object.entries(content.styleMatchups).find(([, beats]) =>
      beats.includes(mine),
    )?.[0];
    if (!counter) throw new Error('상극 없음');
    const make = (style: string) => withArt(undefined, style);
    const styles = Object.keys(content.styleMatchups) as MartialStyle[];
    const neutral = styles.find((st) => st !== mine && matchup(content, st, mine) === 1);
    if (!neutral) throw new Error('무관 계열 없음');
    const r = (style: string) => {
      const x = make(style);
      return threatRatio(s.player, x.foe, x.c);
    };
    expect(r(counter)).toBeGreaterThan(r(neutral));
  });

  it('귀띔은 상대 수법의 부가 효과와 상극을 글로 알린다', () => {
    const s = game(1);
    const bleed = withArt({ status: 'injury', chance: 0.5, power: 3 });
    const notes = threatNotes(s.player, bleed.foe, bleed.c);
    expect(notes.join(' ')).toContain('내상');
    expect(notes.join(' ')).toContain('싸움이 끝나도');
    expect(threatNotes(s.player, withArt(undefined).foe, withArt(undefined).c)).not.toContain(
      '내상',
    );
  });

  it('결정론: 같은 입력이면 같은 판정', () => {
    const s = game(3);
    for (const e of content.enemies.slice(0, 10)) {
      const foe = enemyFoe(e);
      expect(assessThreat(s.player, foe, content)).toBe(assessThreat(s.player, foe, content));
      expect(threatNotes(s.player, foe, content)).toEqual(threatNotes(s.player, foe, content));
    }
  });
});

describe('기연 판정 난이도', () => {
  it('성공 확률 구간을 세 단계 말로', () => {
    expect(difficultyWord(0.95)).toBe('쉬움');
    expect(difficultyWord(0.7)).toBe('쉬움');
    expect(difficultyWord(0.69)).toBe('보통');
    expect(difficultyWord(0.4)).toBe('보통');
    expect(difficultyWord(0.05)).toBe('어려움');
  });

  it('판정이 걸린 선택지에는 엔진이 자질과 난이도를 붙인다 (데이터에 직접 적지 않는다)', () => {
    for (const f of content.fortunes)
      for (const n of Object.values(f.nodes))
        for (const ch of n.choices) expect(ch.label, f.id).not.toMatch(/판정/);
    const f = content.fortunes.find((x) =>
      x.nodes[x.start]?.choices.some((ch) => ch.check && ch.failure),
    );
    if (!f) throw new Error('판정 기연 없음');
    const ctx = ctxOf(game(1));
    startFortune(ctx, f);
    expect(ctx.out.join('\n')).toMatch(/\((근력|민첩|체질|오성) 판정 · (쉬움|보통|어려움)\)/);
  });
});

describe('주변 지형 요약 (화면낭독기)', () => {
  it('사방을 문장으로, 가 보지 않은 칸은 알 수 없음', () => {
    const lines = surroundingLines(ctxOf(game(1)));
    expect(lines).toHaveLength(5);
    for (const d of ['북쪽', '남쪽', '동쪽', '서쪽'])
      expect(lines.some((l) => l.includes(d))).toBe(true);
    expect(lines.join('\n')).toContain('알 수 없음');
  });

  it('맵 끝에서는 강호의 끝이라고 말한다', () => {
    const s = game(1);
    s.player.x = 0;
    s.player.y = 0;
    expect(tileAt(s.world, 0, 0)).toBeDefined();
    const lines = surroundingLines(ctxOf(s));
    expect(lines.find((l) => l.includes('북쪽'))).toContain('강호의 끝');
    expect(lines.find((l) => l.includes('서쪽'))).toContain('강호의 끝');
  });
});
