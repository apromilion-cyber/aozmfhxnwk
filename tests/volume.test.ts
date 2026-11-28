import { describe, expect, it } from 'vitest';
import type { Content } from '../src/content/schema.js';
import { rollEncounter } from '../src/engine/encounter.js';
import { tileAt } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

/**
 * M6 콘텐츠 볼륨: 목표치와 "모든 콘텐츠가 실제로 플레이에서 닿을 수 있는가".
 * 데이터만 늘리고 연결을 빠뜨리면(얻을 길 없는 무공, 나오지 않는 적) 여기서 걸린다.
 */
const outcomes = (c: Content) =>
  c.fortunes.flatMap((f) =>
    Object.values(f.nodes).flatMap((n) =>
      n.choices.flatMap((ch) => [ch.success, ...(ch.failure ? [ch.failure] : [])]),
    ),
  );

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

describe('도달 가능성', () => {
  it('모든 무공은 출신·문파 전수·비급·기연 중 하나로 얻거나, 적이 쓴다', () => {
    const c = content;
    const obtainable = new Set<string>([
      ...c.backgrounds.flatMap((b) => b.startingArts),
      ...c.factions.flatMap((f) => f.teachings.map((t) => t.artId)),
      ...c.manuals.map((m) => m.artId),
      ...outcomes(c).flatMap((o) => (o.learnArt ? [o.learnArt] : [])),
      ...c.enemies.flatMap((e) => e.arts),
      ...c.factions.flatMap((f) => f.arts),
    ]);
    // bare_hand 는 무공이 없을 때 쓰는 기본기 (로더가 존재를 강제)
    const orphans = c.martialArts
      .filter((a) => a.id !== 'bare_hand' && !obtainable.has(a.id))
      .map((a) => a.id);
    expect(orphans).toEqual([]);
  });

  it('모든 비급은 노점·기연·적의 낙하 중 하나로 단편을 얻을 수 있다', () => {
    const c = content;
    const fromFortune = new Set(outcomes(c).flatMap((o) => (o.manual ? [o.manual.id] : [])));
    const foeArts = new Set([
      ...c.enemies.flatMap((e) => e.arts),
      ...c.factions.flatMap((f) => f.arts), // 문파 NPC
    ]);
    const orphans = c.manuals
      .filter((m) => m.price === 0 && !fromFortune.has(m.id) && !foeArts.has(m.artId))
      .map((m) => m.id);
    expect(orphans).toEqual([]);
  });

  it('모든 적은 인카운터나 기연 전투로 등장한다', () => {
    const c = content;
    const appears = new Set([
      ...c.encounters.flatMap((e) => (e.kind === 'combat' ? [e.enemyId] : [])),
      ...outcomes(c).flatMap((o) => (o.combat ? [o.combat] : [])),
    ]);
    expect(c.enemies.filter((e) => !appears.has(e.id)).map((e) => e.id)).toEqual([]);
  });

  it('기연의 모든 노드는 시작 노드에서 닿을 수 있다', () => {
    for (const f of content.fortunes) {
      const seen = new Set([f.start]);
      const queue = [f.start];
      while (queue.length) {
        const node = f.nodes[queue.shift() ?? ''];
        for (const ch of node?.choices ?? [])
          for (const o of [ch.success, ch.failure])
            for (const next of [o?.goto, o?.winGoto])
              if (next && !seen.has(next)) {
                seen.add(next);
                queue.push(next);
              }
      }
      expect(
        Object.keys(f.nodes).filter((k) => !seen.has(k)),
        f.id,
      ).toEqual([]);
    }
  });

  it('위험도 1~10 모든 구간·모든 지형에 전투와 이벤트 인카운터가 있다', () => {
    for (let d = 1; d <= 10; d++)
      for (const t of ['평야', '산악', '강호', '사막', '밀림', '설원'] as const)
        for (const kind of ['combat', 'event'] as const) {
          const ok = content.encounters.some(
            (e) =>
              e.kind === kind &&
              d >= e.minDanger &&
              d <= e.maxDanger &&
              (!e.terrains || e.terrains.includes(t)),
          );
          expect(ok, `위험도 ${d} ${t} ${kind}`).toBe(true);
        }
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
