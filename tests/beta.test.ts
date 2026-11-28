import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLegacy, lifeRecord, type Legacy, type LifeRecord } from '../src/engine/legacy.js';
import { formatHumanStats, humanStats, livesFrom } from '../src/sim/beta.js';
import { BUNDLE_KIND, buildBundle, writeBundle, type BetaBundle } from '../src/ui/bundle.js';
import { content, game } from './helpers/fixtures.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'murim-beta-'));

/** 생애 기록 하나 (실제 결산 함수로 만든다) */
function life(days: number, endingId = 'death', seed = 1): LifeRecord {
  const s = game(seed);
  s.tick = days * content.balance.ticksPerDay;
  s.status = 'dead';
  s.record.causeOfDeath = endingId === 'death' ? '복면 대도' : null;
  return { ...lifeRecord(s, content), days, endingId };
}

const legacyOf = (lives: LifeRecord[]): Legacy => ({ ...emptyLegacy(), lives });

describe('베타 제보 묶음', () => {
  it('계승 기록과 크래시 기록을 한 파일로 묶고, 손상된 것은 사유와 함께 넘긴다', () => {
    const b = buildBundle({
      legacyText: '{broken',
      crashTexts: ['{"kind":"step"}', 'not json'],
      now: new Date('2026-12-01T00:00:00Z'),
    });
    expect(b.kind).toBe(BUNDLE_KIND);
    expect(b.legacy).toBeNull();
    expect(b.legacyError).not.toBeNull();
    expect(b.crashes).toEqual([{ kind: 'step' }]);
    expect(b.time).toBe('2026-12-01T00:00:00.000Z');
  });

  it('저장 폴더에서 읽어 쓰고, 세이브·입력 기록은 넣지 않는다', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'legacy.json'), JSON.stringify(legacyOf([life(5)])));
    writeFileSync(join(dir, 'save.json'), '{"secret":"save"}');
    writeFileSync(join(dir, 'history.txt'), '북\n남\n');
    mkdirSync(join(dir, 'crash'));
    writeFileSync(join(dir, 'crash', 'crash-1.json'), '{"kind":"fatal"}');
    const path = writeBundle(dir, new Date('2026-12-01T00:00:00Z'));
    const text = readFileSync(path, 'utf8');
    const b = JSON.parse(text) as BetaBundle;
    expect(b.crashes).toHaveLength(1);
    expect(livesFrom(b)).toHaveLength(1);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('history');
  });

  it('기록이 하나도 없어도 묶음은 만들어진다', () => {
    const b = JSON.parse(readFileSync(writeBundle(tmp()), 'utf8')) as BetaBundle;
    expect(b.legacy).toBeNull();
    expect(b.crashes).toEqual([]);
  });
});

describe('베타 집계', () => {
  it('묶음과 legacy.json 둘 다에서 생애를 꺼내고, 모르는 파일은 null', () => {
    const legacy = legacyOf([life(4)]);
    expect(livesFrom(legacy)).toHaveLength(1);
    expect(livesFrom({ kind: BUNDLE_KIND, legacy })).toHaveLength(1);
    expect(livesFrom({ foo: 1 })).toBeNull();
    expect(livesFrom(null)).toBeNull();
  });

  it('3일 내 사망은 각 테스터의 첫 생애로 센다 (봇 단판과 같은 정의)', () => {
    const players = [
      [life(2), life(30)], // 첫 생애 3일 내 사망
      [life(3, 'death')], // 경계: 3일째도 포함
      [life(1, 'hermit')], // 엔딩은 사망이 아니다
      [life(10)],
    ];
    const h = humanStats(players, content);
    expect(h.players).toBe(4);
    expect(h.lives).toBe(5);
    expect(h.firstLives).toBe(4);
    expect(h.earlyDeath).toBeCloseTo(2 / 4);
  });

  it('봇과 견줘 판단 기준(2배 이내) 통과 여부를 적는다', () => {
    const h = humanStats([[life(2)], [life(20)], [life(25)], [life(30)]], content);
    const pass = formatHumanStats(h, { medianDays: 20, earlyDeath: 0.2 }).join('\n');
    expect(pass).toContain('통과');
    const fail = formatHumanStats(h, { medianDays: 20, earlyDeath: 0.1 }).join('\n');
    expect(fail).toContain('미달');
    expect(formatHumanStats(humanStats([], content), null)[0]).toContain('테스터 0명');
    const empty = formatHumanStats(humanStats([], content), { medianDays: 20, earlyDeath: 0 });
    expect(empty.join('\n')).toContain('견줄 수 없다');
  });
});
