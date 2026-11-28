import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from '../engine/commands.js';
import { serialize } from '../engine/save.js';
import { SAVE_VERSION, type GameState } from '../engine/state.js';
import pkg from '../../package.json' with { type: 'json' };
import { DATA_DIR } from './paths.js';

/**
 * 크래시 리포트 (M6). 로컬 파일에만 남기며 어디로도 보내지 않는다.
 *
 * 엔진이 순수·결정론이므로 "명령 직전 상태 + 그 명령"만 있으면 크래시가 그대로 재현된다.
 * `npm run replay:crash -- <파일>` 로 다시 돌려 볼 수 있다.
 */
export const CRASH_DIR = join(DATA_DIR, 'crash');
export const CRASH_KEEP = 20;
export const GAME_VERSION: string = pkg.version;

export interface CrashReport {
  kind: 'step' | 'fatal';
  time: string;
  gameVersion: string;
  saveVersion: number;
  node: string;
  platform: string;
  message: string;
  stack: string;
  /** 크래시를 낸 명령 (step 크래시만) */
  command: Command | null;
  /** 명령 직전 상태의 세이브 문자열 (step 크래시만) */
  state: string | null;
  /** 최근 입력 (최신이 앞) */
  recentInput: string[];
}

export interface CrashInput {
  kind: CrashReport['kind'];
  error: unknown;
  state?: GameState | null;
  command?: Command | null;
  recentInput?: readonly string[];
  now?: Date;
}

export function buildCrashReport(input: CrashInput): CrashReport {
  const err = input.error instanceof Error ? input.error : new Error(String(input.error));
  return {
    kind: input.kind,
    time: (input.now ?? new Date()).toISOString(),
    gameVersion: GAME_VERSION,
    saveVersion: SAVE_VERSION,
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    message: err.message,
    stack: err.stack ?? err.message,
    command: input.command ?? null,
    state: input.state ? serialize(input.state) : null,
    recentInput: [...(input.recentInput ?? [])].slice(0, 20),
  };
}

/** 리포트를 파일로 쓰고 경로를 돌려준다. 오래된 리포트는 CRASH_KEEP 개만 남긴다. 실패하면 null. */
export function writeCrashReport(input: CrashInput, dir = CRASH_DIR): string | null {
  try {
    const report = buildCrashReport(input);
    mkdirSync(dir, { recursive: true });
    const stamp = report.time.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    let path = join(dir, `crash-${stamp}.json`);
    for (let i = 2; existsIn(dir, path); i++) path = join(dir, `crash-${stamp}-${i}.json`);
    writeFileSync(path, JSON.stringify(report, null, 2), 'utf8');
    pruneCrashReports(dir);
    return path;
  } catch {
    return null; // 크래시 기록이 또 다른 크래시를 낳지 않도록
  }
}

const existsIn = (dir: string, path: string) => readdirSync(dir).some((f) => join(dir, f) === path);

export function listCrashReports(dir = CRASH_DIR): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => /^crash-.*\.json$/.test(f))
      .sort()
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

export function pruneCrashReports(dir = CRASH_DIR, keep = CRASH_KEEP): void {
  const files = listCrashReports(dir);
  for (const f of files.slice(0, Math.max(0, files.length - keep))) rmSync(f, { force: true });
}

export function readCrashReport(path: string): CrashReport {
  return JSON.parse(readFileSync(path, 'utf8')) as CrashReport;
}
