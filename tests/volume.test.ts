import { describe, expect, it } from 'vitest';
import type { Content } from '../src/content/schema.js';
import {
  encounterGaps,
  lonelyLandmarks,
  orphanArts,
  orphanFormations,
  orphanPatterns,
  orphanManuals,
  unreachableNodes,
  unseenEnemies,
} from '../src/content/coverage.js';
import { rollEncounter } from '../src/engine/encounter.js';
import { tileAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/**
 * M6 콘텐츠 볼륨: 목표치와 "모든 콘텐츠가 실제로 플레이에서 닿을 수 있는가".
 * 데이터만 늘리고 연결을 빠뜨리면(얻을 길 없는 무공, 나오지 않는 적) 여기서 걸린다.
 */
describe('콘텐츠 볼륨 (M6 목표)', () => {
  it('지역 30+, 무공 100+, 이벤트 300+, 적·인물 원형 50+', () => {
    const fortuneNodes = content.fortunes.reduce((n, f) => n + Object.keys(f.nodes).length, 0);
    expect(content.regions.length).toBeGreaterThanOrEqual(30);
    expect(content.martialArts.length).toBeGreaterThanOrEqual(100);
    expect(content.encounters.length + fortuneNodes).toBeGreaterThanOrEqual(300);
    expect(content.enemies.length).toBeGreaterThanOrEqual(50);
  });

  it('지형마다 지역이 둘 이상이고, 위험도 0~9 구간이 고르게 있다', () => {
    for (const t of ['평야', '산악', '강호', '사막', '밀림', '설원'] as const)
      expect(content.regions.filter((r) => r.terrain === t).length).toBeGreaterThanOrEqual(2);
    const dangers = new Set(content.regions.map((r) => r.danger));
    for (let d = 0; d <= 9; d++) expect(dangers.has(d), `위험도 ${d}`).toBe(true);
  });
});

describe('도달 가능성 (판정은 src/content/coverage.ts)', () => {
  it('모든 무공은 출신·문파 전수·비급·기연 중 하나로 얻거나, 적이 쓴다', () => {
    expect(orphanArts(content)).toEqual([]);
  });

  it('모든 비급은 노점·기연·적의 낙하 중 하나로 단편을 얻을 수 있다', () => {
    expect(orphanManuals(content)).toEqual([]);
  });

  it('모든 적은 인카운터나 기연 전투로 등장한다', () => {
    expect(unseenEnemies(content)).toEqual([]);
  });

  it('기연의 모든 노드는 시작 노드에서 닿을 수 있다', () => {
    expect(unreachableNodes(content)).toEqual([]);
  });

  it('모든 명승에는 그곳에서만 일어나는 기연과 인카운터가 이어져 있다 (M14.5)', () => {
    expect(content.landmarks.length).toBeGreaterThanOrEqual(2);
    expect(lonelyLandmarks(content)).toEqual([]);
  });

  it('모든 진법은 그 진법을 펼치는 무리 인카운터가 있다 (M16.4)', () => {
    expect(content.formations.length).toBeGreaterThanOrEqual(1);
    expect(orphanFormations(content)).toEqual([]);
  });

  it('모든 고수 패턴은 그 패턴을 쓰는 적이 있다 (M16.5)', () => {
    expect(content.patterns.length).toBeGreaterThanOrEqual(1);
    expect(orphanPatterns(content)).toEqual([]);
  });

  it('위험도 1~10 모든 구간·모든 지형에 전투와 이벤트 인카운터가 있다', () => {
    expect(encounterGaps(content)).toEqual([]);
  });
});

describe('다대다 전투 볼륨 (M16.6)', () => {
  it('진법 4+(차륜진 포함), 고수 패턴 10+, 무리 인카운터 32+', () => {
    expect(content.formations.length).toBeGreaterThanOrEqual(4);
    expect(content.formations.some((f) => f.kind === 'wheel')).toBe(true);
    expect(content.patterns.length).toBeGreaterThanOrEqual(10);
    const groups = content.encounters.filter((e) => e.kind === 'combat' && e.reinforcements);
    expect(groups.length).toBeGreaterThanOrEqual(32);
  });

  it('무리 전투 서술은 상황마다 변주가 6개 이상', () => {
    const n = content.narration;
    for (const key of ['groupHit', 'groupMiss', 'groupDefeat', 'comboStrike'] as const)
      expect(n[key].length, key).toBeGreaterThanOrEqual(6);
  });

  it('초반(위험도 3 이하)에서 시작하는 무리 인카운터는 없다', () => {
    const early = content.encounters.filter(
      (e) => e.kind === 'combat' && e.reinforcements && e.minDanger <= 3,
    );
    expect(early.map((e) => e.id)).toEqual([]);
  });
});

describe('지형 한정 인카운터', () => {
  it('terrains 가 있는 인카운터는 다른 지형에서 일어나지 않는다', () => {
    const s = game(1);
    const tile = tileAt(s.world, s.player.x, s.player.y);
    expect(tile).toBeDefined();
    const other = tile?.terrain === '설원' ? '사막' : '설원';
    const only = content.encounters.find((e) => e.kind === 'event');
    if (!only) throw new Error('이벤트 인카운터가 없다');
    const c: Content = {
      ...content,
      encounters: [{ ...only, minDanger: 0, maxDanger: 10, terrains: [other] }],
    };
    const ctx = ctxOf(s);
    // 같은 상태를 다른 콘텐츠로 본다
    Object.assign(ctx, { c });
    expect(rollEncounter(ctx, 1)).toBe(false);
    const ctx2 = ctxOf(game(1));
    Object.assign(ctx2, {
      c: { ...c, encounters: [{ ...only, minDanger: 0, maxDanger: 10, terrains: undefined }] },
    });
    expect(rollEncounter(ctx2, 1)).toBe(true);
  });
});
