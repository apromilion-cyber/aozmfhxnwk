import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyLegacy, recordLife, spend } from '../src/engine/legacy.js';
import { SaveVersionError } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import {
  lockProfile,
  persistLifeChange,
  readLegacy,
  readSave,
  recoverLifeChange,
  SaveInUseError,
  writeLegacy,
  writeSave,
} from '../src/ui/storage.js';
import { content, game } from './helpers/fixtures.js';

describe('생애 저장과 복구', () => {
  let dir: string;
  let savePath: string;
  let legacyPath: string;
  let pending: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'murim-life-test-'));
    savePath = join(dir, 'slot1.json');
    legacyPath = join(dir, 'legacy.json');
    pending = join(dir, 'life-change.json');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('새 생애 저장이 중단되면 다시 시작해 계승 지출과 새 슬롯을 함께 확정한다', () => {
    const old = { ...emptyLegacy(), points: 50 };
    const next = spend(old, 20);
    const previous = game(41);
    const started = game(42);
    writeLegacy(old, legacyPath);
    writeSave(previous, savePath);

    mkdirSync(`${savePath}.tmp`);
    expect(() => persistLifeChange(next, started, dir)).toThrow();
    expect(readSave(content, savePath)).toEqual(previous);
    expect(readLegacy(legacyPath).legacy).toEqual(next);

    rmSync(`${savePath}.tmp`, { recursive: true });
    expect(recoverLifeChange(content, dir)).toBe(true);
    expect(readSave(content, savePath)).toEqual(started);
    expect(readLegacy(legacyPath).legacy.points).toBe(30);
    expect(recoverLifeChange(content, dir)).toBe(false);
  });

  it('결산 기록을 쓸 수 없을 때 이전 슬롯을 보존하고 다시 실행하면 한 번만 보상한다', () => {
    const initial = game(43);
    initial.tick = 30 * content.balance.ticksPerDay;
    const before = { ...emptyLegacy(), points: 12 };
    const { state } = step(initial, { type: 'retire', confirm: true }, content);
    const { legacy: after, record } = recordLife(before, state, content);
    writeSave(initial, savePath);
    writeLegacy(before, legacyPath);

    mkdirSync(`${legacyPath}.tmp`);
    expect(() => persistLifeChange(after, null, dir)).toThrow();
    expect(readSave(content, savePath)).toEqual(initial);
    expect(readLegacy(legacyPath).legacy).toEqual(before);
    const pendingText = readFileSync(pending, 'utf8');
    expect(() => persistLifeChange(before, initial, dir)).toThrow(/먼저 복구/);

    rmSync(`${legacyPath}.tmp`, { recursive: true });
    expect(recoverLifeChange(content, dir)).toBe(true);
    expect(existsSync(savePath)).toBe(false);
    expect(readLegacy(legacyPath).legacy).toEqual(after);

    // 두 파일을 반영한 뒤 복구 파일을 지우기 전에 중단된 경우도 같은 결과다.
    writeFileSync(pending, pendingText);
    expect(recoverLifeChange(content, dir)).toBe(true);
    expect(readLegacy(legacyPath).legacy.lives).toEqual([record]);
    expect(readLegacy(legacyPath).legacy.points).toBe(before.points + record.points);
    expect(recoverLifeChange(content, dir)).toBe(false);
  });

  it('미래 버전의 복구 데이터는 현재 파일에 반영하기 전에 거부한다', () => {
    const legacy = { ...emptyLegacy(), points: 12 };
    const initial = game(43);
    writeSave(initial, savePath);
    writeLegacy(legacy, legacyPath);
    const future = {
      version: 1,
      legacy: emptyLegacy(),
      save: { ...initial, version: SAVE_VERSION + 1 },
    };
    writeFileSync(pending, JSON.stringify(future));

    expect(() => recoverLifeChange(content, dir)).toThrow(SaveVersionError);
    expect(readLegacy(legacyPath).legacy).toEqual(legacy);
    expect(readSave(content, savePath)).toEqual(initial);
    expect(existsSync(pending)).toBe(true);
  });

  it('결산을 복구할 때 현재 슬롯이 미래 버전이면 원본을 보존한다', () => {
    const legacy = { ...emptyLegacy(), points: 20 };
    const future = JSON.stringify({ ...game(43), version: SAVE_VERSION + 1 });
    writeFileSync(savePath, future);
    writeLegacy(legacy, legacyPath);
    writeFileSync(pending, JSON.stringify({ version: 1, legacy: emptyLegacy(), save: null }));

    expect(() => recoverLifeChange(content, dir)).toThrow(SaveVersionError);
    expect(readLegacy(legacyPath).legacy).toEqual(legacy);
    expect(readFileSync(savePath, 'utf8')).toBe(future);
    expect(existsSync(pending)).toBe(true);
  });

  it('같은 저장 폴더에서 두 번째 게임을 막고 선행 게임 종료 후 다시 사용한다', async () => {
    const release = await lockProfile(dir);
    try {
      await expect(lockProfile(dir)).rejects.toBeInstanceOf(SaveInUseError);
    } finally {
      await release();
    }
    const reopened = await lockProfile(dir);
    await reopened();
  });
});
