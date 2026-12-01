import { describe, expect, it } from 'vitest';
import {
  artStageCap,
  expCap,
  getArt,
  openWalls,
  realmFor,
  realmWall,
} from '../src/content/lookup.js';
import { gainArtExp, gainExp } from '../src/engine/growth.js';
import { npcRealmAt } from '../src/engine/npc.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const names = content.realms.map((r) => r.name);
const peak = content.realms.findIndex((r) => r.id === 'peak');
const wall = content.realms.find((r) => r.trial)!;

describe('경지 8단계 (M15.1)', () => {
  it('사다리: 삼류 이하 → 삼류 → … → 생사경, 초절정부터 돌파 시련', () => {
    expect(names).toEqual([
      '삼류 이하',
      '삼류',
      '이류',
      '일류',
      '절정',
      '초절정',
      '화경',
      '현경',
      '생사경',
    ]);
    expect(content.realms.filter((r) => r.trial).map((r) => r.name)).toEqual([
      '초절정',
      '화경',
      '현경',
      '생사경',
    ]);
    expect(content.balance.realmSafeDanger).toHaveLength(content.realms.length);
  });

  it('화경·현경·생사경 문턱은 2000·4000·8000 (2026-12 판단)', () => {
    const exp = (id: string) => content.realms.find((r) => r.id === id)!.expRequired;
    expect([exp('harmony'), exp('mystic'), exp('life_death')]).toEqual([2000, 4000, 8000]);
  });

  it('수위는 돌파 시련 경지의 문턱 바로 아래에서 멈추고, 벽에 막혔다고 한 번만 알린다', () => {
    const ctx = ctxOf(game(1));
    ctx.s.player.exp = wall.expRequired - 50;
    gainExp(ctx, 500);
    expect(ctx.s.player.exp).toBe(wall.expRequired - 1);
    expect(realmFor(content, ctx.s.player.exp).id).toBe('peak');
    expect(realmWall(content, ctx.s.player.exp)?.id).toBe(wall.id);
    expect(ctx.out.join('\n')).toContain('돌파 시련');
    const said = ctx.out.length;
    gainExp(ctx, 500);
    expect(ctx.out.length).toBe(said);
  });

  it('문턱을 넘은 뒤에는 다음 시련 경지까지 쌓인다', () => {
    expect(expCap(content, 0)).toBe(wall.expRequired - 1);
    const next = content.realms.filter((r) => r.trial)[1]!;
    expect(expCap(content, wall.expRequired)).toBe(next.expRequired - 1);
    expect(expCap(content, content.realms.at(-1)!.expRequired)).toBe(Number.POSITIVE_INFINITY);
    expect(realmWall(content, 100)).toBeUndefined();
  });

  it('강호의 인물은 수위가 아무리 높아도 npcRealmCap(절정) 위로 오르지 않는다', () => {
    expect(npcRealmAt(content, 99999)).toBe(content.balance.npcRealmCap);
    expect(content.balance.npcRealmCap).toBe(peak);
    expect(npcRealmAt(content, 0)).toBe(0);
  });

  it('무공 숙련 상한: 초절정부터 경지의 덤만큼 더 익힌다 (맨손 같은 1성 무공은 그대로)', () => {
    const art = getArt(content, 'samjae_geom');
    expect(artStageCap(content, art, 0)).toBe(art.maxStage);
    expect(artStageCap(content, art, wall.expRequired)).toBe(art.maxStage + wall.stageBonus);
    expect(artStageCap(content, getArt(content, 'bare_hand'), 99999)).toBe(1);
    const ctx = ctxOf(game(1));
    ctx.s.player.exp = wall.expRequired;
    ctx.s.player.arts = [{ id: art.id, stage: art.maxStage, exp: 0 }];
    gainArtExp(ctx, art.id, 99999);
    expect(ctx.s.player.arts[0]!.stage).toBe(art.maxStage + wall.stageBonus);
  });
});

describe('사슬 길: 열린 벽', () => {
  it('열린 시련 경지는 수위 상한·벽이 되지 않는다', () => {
    expect(expCap(content, 1000)).toBe(1399);
    expect(expCap(content, 1000, ['super_peak'])).toBe(1999);
    expect(realmWall(content, 1399, ['super_peak'])).toBeUndefined();
    expect(realmWall(content, 1999, ['super_peak'])?.id).toBe('harmony');
  });

  it('깃발에서 열린 경지 목록을 읽는다', () => {
    expect(openWalls(['secret:x', 'wall-open:super_peak'])).toEqual(['super_peak']);
  });
});

describe('사슬 길: 수위가 열린 벽을 지난다', () => {
  it('깃발이 있으면 초절정 문턱을 돌파 없이 넘고 시련 기록은 늘지 않는다', () => {
    const ctx = ctxOf(game(1));
    ctx.s.player.flags.push('wall-open:super_peak');
    ctx.s.player.exp = 1300;
    gainExp(ctx, 300);
    expect(ctx.s.player.exp).toBe(1600);
    expect(realmFor(content, ctx.s.player.exp).id).toBe('super_peak');
    expect(ctx.s.record.trials.passed).toEqual([]);
    const out = ctx.out.join('\n');
    expect(out).toContain('☆ 벽을 넘었다');
    expect(out).not.toContain('수위가 벽에 막혔다');
  });
});
