import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Command } from '../src/engine/commands.js';
import { deserialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import {
  listCrashReports,
  pruneCrashReports,
  readCrashReport,
  writeCrashReport,
} from '../src/ui/crash.js';
import { resolveDataDir } from '../src/ui/paths.js';
import { content, game } from './helpers/fixtures.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'murim-crash-'));

/** 엔진이 예외를 던지는 상태: 콘텐츠에 없는 무공을 익혔다 */
function brokenState() {
  const s = game(3);
  s.player.arts.push({ id: 'no_such_art', stage: 1, exp: 0 });
  return s;
}

describe('크래시 리포트', () => {
  it('명령 직전 상태와 명령을 남기고, 그것으로 크래시가 그대로 재현된다', () => {
    const s = brokenState();
    const cmd: Command = { type: 'arts' };
    let error: unknown;
    try {
      step(s, cmd, content);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(Error);

    const dir = tmp();
    const path = writeCrashReport(
      { kind: 'step', error, state: s, command: cmd, recentInput: ['무공', 'l'] },
      dir,
    );
    expect(path).not.toBeNull();
    const report = readCrashReport(path ?? '');
    expect(report.kind).toBe('step');
    expect(report.command).toEqual(cmd);
    expect(report.recentInput).toEqual(['무공', 'l']);
    expect(report.message).toBe((error as Error).message);

    // 재현: 기록된 상태 + 명령 → 같은 오류
    const replayed = deserialize(report.state ?? '', content);
    expect(() => step(replayed, report.command as Command, content)).toThrow(
      (error as Error).message,
    );
  });

  it('치명적 오류는 상태 없이 남는다', () => {
    const dir = tmp();
    const path = writeCrashReport({ kind: 'fatal', error: 'boom' }, dir);
    const report = readCrashReport(path ?? '');
    expect(report.state).toBeNull();
    expect(report.command).toBeNull();
    expect(report.message).toBe('boom');
  });

  it('같은 초에 여러 번 나도 덮어쓰지 않고, 오래된 기록은 정해진 수만 남긴다', () => {
    const dir = tmp();
    const now = new Date('2026-01-02T03:04:05Z');
    const a = writeCrashReport({ kind: 'fatal', error: 'a', now }, dir);
    const b = writeCrashReport({ kind: 'fatal', error: 'b', now }, dir);
    expect(a).not.toBe(b);
    for (let i = 0; i < 5; i++) writeFileSync(join(dir, `crash-2025010${i}-000000.json`), '{}');
    pruneCrashReports(dir, 3);
    const left = listCrashReports(dir);
    expect(left.length).toBe(3);
    expect(left.some((f) => f === a || f === b)).toBe(true); // 최신 것은 남는다
  });

  it('기록 폴더를 쓸 수 없어도 예외를 던지지 않는다', () => {
    const file = join(tmp(), 'not-a-dir');
    writeFileSync(file, 'x');
    expect(writeCrashReport({ kind: 'fatal', error: 'x' }, join(file, 'crash'))).toBeNull();
    expect(readFileSync(file, 'utf8')).toBe('x');
  });
});

describe('저장 폴더 결정', () => {
  const home = '/home/p';
  it('MURIM_HOME 이 가장 우선한다 (상대 경로는 현재 폴더 기준)', () => {
    expect(
      resolveDataDir({ MURIM_HOME: '/data/m' }, 'file:///repo/src/ui/paths.ts', '/w', home),
    ).toBe('/data/m');
    expect(resolveDataDir({ MURIM_HOME: 'sv' }, 'file:///repo/src/ui/paths.ts', '/w', home)).toBe(
      join('/w', 'sv'),
    );
  });

  it('설치본(node_modules 안)이면 홈 폴더, 저장소에서 실행하면 saves/', () => {
    expect(
      resolveDataDir({}, 'file:///usr/lib/node_modules/murim-rogue/dist/ui/paths.js', '/w', home),
    ).toBe(join(home, '.murim-rogue'));
    expect(resolveDataDir({}, 'file:///repo/src/ui/paths.ts', '/repo', home)).toBe(
      join('/repo', 'saves'),
    );
  });
});
