import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyLegacy, lifeRecord, type Legacy, type LifeRecord } from '../src/engine/legacy.js';
import { BetaReviewSchema, formatBetaReview } from '../src/sim/beta-review.js';
import { botBaseline, formatHumanStats, humanStats, livesFrom } from '../src/sim/beta.js';
import { BUNDLE_KIND, buildBundle, writeBundle, type BetaBundle } from '../src/ui/bundle.js';
import { GAME_VERSION } from '../src/ui/crash.js';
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

  it('봇도 사람과 같은 정수 생존일로 비교하고 상한에 닿은 생애는 사망에서 뺀다', () => {
    const runs = [
      { days: 3 + 1 / 12, ending: 'death', capped: false },
      { days: 4, ending: 'death', capped: false },
      { days: 1, ending: 'hermit', capped: false },
      { days: 3, ending: 'death', capped: true },
    ];
    expect(botBaseline(runs)).toEqual({ medianDays: 3, earlyDeath: 0.25 });
  });
});

describe('2차 베타 설문 검토', () => {
  it('이해도 3.5는 통과하고 반복감 30%는 미달한다', () => {
    const testers = Array.from({ length: 10 }, (_, i) => ({
      id: `t${i}`,
      understanding: i % 2 === 0 ? 3 : 4,
      repetition: i < 3 ? 'often' : 'sometimes',
      screenReader: i < 2,
      finishedWithReader: i < 2 ? true : null,
    }));
    const review = BetaReviewSchema.parse({
      gameVersion: GAME_VERSION,
      testers,
      unreproducibleCrashes: 0,
      saveDamage: 1,
    });
    expect(formatBetaReview(review)).toEqual([
      `베타 검토 ${GAME_VERSION} · 참가자 10명`,
      '재현 불가 크래시: 0건 · 통과',
      '알려진 세이브 손상: 1건 · 미달',
      '첫 판 이해도: 3.50/5 (10/10명 응답) · 통과',
      '반복감 ‘자주’: 30.0% (3/10명 응답) · 미달',
      '화면낭독기 첫 생애 완주: 2/2명 · 통과',
    ]);
  });

  it('미응답은 대기 상태로 두고 화면낭독기 미완주는 미달로 표시한다', () => {
    const review = BetaReviewSchema.parse({
      gameVersion: GAME_VERSION,
      testers: [
        { id: 't1', screenReader: true, finishedWithReader: true },
        { id: 't2', screenReader: true },
      ],
    });
    expect(
      formatBetaReview(review)
        .slice(1)
        .every((line) => line.endsWith('확인 대기')),
    ).toBe(true);
    const incomplete = BetaReviewSchema.parse({
      ...review,
      testers: [...review.testers, { id: 't3', screenReader: true, finishedWithReader: false }],
    });
    expect(formatBetaReview(incomplete).at(-1)).toContain('미달');
  });

  it('같은 참가자 ID와 잘못된 설문 점수를 거부한다', () => {
    const parse = (testers: unknown) =>
      BetaReviewSchema.safeParse({ gameVersion: GAME_VERSION, testers });
    expect(parse([{ id: 't1' }, { id: ' t1 ' }]).success).toBe(false);
    expect(parse([{ id: 't1', understanding: 6 }]).success).toBe(false);
  });
});

describe('베타 검토 명령', () => {
  let dir: string;
  beforeEach(() => {
    dir = tmp();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function runReview(testers: unknown[]) {
    const path = join(dir, 'review.json');
    writeFileSync(path, JSON.stringify({ gameVersion: GAME_VERSION, testers }));
    const script = fileURLToPath(new URL('../scripts/beta-stats.ts', import.meta.url));
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', script, '--review', path, '--bot', '0'],
      {
        encoding: 'utf8',
        timeout: 10_000,
      },
    );
    expect(result.error).toBeUndefined();
    return result;
  }

  it('이전 생애와 복귀 사용자의 생존 비교 제외를 적용하며 생애 없는 제보도 받는다', () => {
    writeFileSync(join(dir, 'returning.json'), JSON.stringify(legacyOf([life(2), life(12)])));
    writeFileSync(join(dir, 'new.json'), JSON.stringify(legacyOf([life(8)])));
    writeFileSync(
      join(dir, 'empty.json'),
      JSON.stringify(buildBundle({ legacyText: null, crashTexts: [] })),
    );
    const result = runReview([
      { id: 'returning', report: 'returning.json', priorLives: 1 },
      { id: 'new', report: 'new.json' },
      { id: 'empty', report: 'empty.json' },
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('참가자 3명');
    expect(result.stdout).toContain('테스터 2명 · 생애 2개 (첫 생애 1개)');
    expect(result.stdout).toContain('첫 생애 3일 내 사망: 0.00%');
    expect(result.stdout).toContain('생존 곡선: 확인 대기 (봇 비교 생략)');
  });

  it('같은 제보의 중복 참조와 다른 빌드의 제보를 거부한다', () => {
    writeFileSync(join(dir, 'shared.json'), JSON.stringify(legacyOf([life(4)])));
    const duplicate = runReview([
      { id: 'a', report: 'shared.json' },
      { id: 'b', report: './shared.json' },
    ]);
    expect(duplicate.status).toBe(1);
    expect(duplicate.stderr).toContain('같은 제보 파일');

    const wrongVersion = {
      ...buildBundle({ legacyText: null, crashTexts: [] }),
      gameVersion: '0.0.0',
    };
    writeFileSync(join(dir, 'other.json'), JSON.stringify(wrongVersion));
    const mismatch = runReview([{ id: 'a', report: 'other.json' }]);
    expect(mismatch.status).toBe(1);
    expect(mismatch.stderr).toContain('제보 묶음 버전이 검토 대상과 다릅니다');
  });
});
