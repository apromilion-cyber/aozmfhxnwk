import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emptyLegacy, recordLife, spend } from '../src/engine/legacy.js';
import { parseSlot, SLOT_COUNT, slotDir } from '../src/ui/paths.js';
import {
  legacyPath,
  persistLifeChange,
  readLegacy,
  readSave,
  recoverLifeChange,
  savePath,
  slotSummary,
  writeLegacy,
  writeSave,
} from '../src/ui/storage.js';
import { content, game } from './helpers/fixtures.js';

describe('M20.3 칸 경로', () => {
  it('칸은 셋, 1칸은 저장 폴더 그대로, 2·3칸은 하위 폴더', () => {
    expect(SLOT_COUNT).toBe(3);
    expect(slotDir(1, '/d')).toBe('/d');
    expect(slotDir(2, '/d')).toBe(join('/d', 'slot2'));
    expect(slotDir(3, '/d')).toBe(join('/d', 'slot3'));
    expect(savePath('/d')).toBe(join('/d', 'slot1.json'));
    expect(legacyPath('/d')).toBe(join('/d', 'legacy.json'));
  });

  it('--slot N 은 1~3만, 없거나 틀리면 null', () => {
    expect(parseSlot(['--slot', '3'])).toBe(3);
    expect(parseSlot(['7', '--plain', '--slot', '1'])).toBe(1);
    for (const bad of [['--slot', '0'], ['--slot', '4'], ['--slot', 'x'], ['--slot'], []])
      expect(parseSlot(bad), bad.join(' ')).toBeNull();
  });
});

describe('M20.3 칸 사이에 기록이 섞이지 않는다', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'murim-slots-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const ended = () => {
    const s = structuredClone(game(43));
    s.status = 'dead';
    s.record.causeOfDeath = '객사';
    return s;
  };

  it('2칸에 생애를 시작·결산해도 1칸의 세이브와 계승 기록은 그대로', () => {
    const one = slotDir(1, root);
    const two = slotDir(2, root);
    const kept = game(41);
    const old = { ...emptyLegacy(), points: 7 };
    writeSave(kept, savePath(one));
    writeLegacy(old, legacyPath(one));

    persistLifeChange(emptyLegacy(), game(42), two);
    expect(readSave(content, savePath(two))).toEqual(game(42));
    const settled = recordLife(emptyLegacy(), ended(), content).legacy;
    persistLifeChange(settled, null, two);

    expect(readLegacy(legacyPath(two)).legacy.lives).toHaveLength(1);
    expect(readSave(content, savePath(one))).toEqual(kept);
    expect(readLegacy(legacyPath(one)).legacy).toEqual(old);
  });

  it('2칸에서 중단된 생애 저장은 2칸 복구로만 확정된다', () => {
    const one = slotDir(1, root);
    const two = slotDir(2, root);
    const before = { ...emptyLegacy(), points: 50 };
    writeLegacy(before, legacyPath(two));
    mkdirSync(`${savePath(two)}.tmp`, { recursive: true });
    expect(() => persistLifeChange(spend(before, 20), game(42), two)).toThrow();
    rmSync(`${savePath(two)}.tmp`, { recursive: true });

    expect(recoverLifeChange(content, one)).toBe(false);
    expect(readLegacy(legacyPath(one)).legacy).toEqual(emptyLegacy());
    expect(recoverLifeChange(content, two)).toBe(true);
    expect(readSave(content, savePath(two))).toEqual(game(42));
    expect(readLegacy(legacyPath(two)).legacy.points).toBe(30);
  });

  it('칸 요약: 비었음 · 생애 수 · 진행 중 이름과 날', () => {
    const two = slotDir(2, root);
    expect(slotSummary(two, content)).toBe('비었음');
    writeLegacy(recordLife(emptyLegacy(), ended(), content).legacy, legacyPath(two));
    expect(slotSummary(two, content)).toBe('생애 1번');
    const s = game(42);
    s.player.name = '을';
    s.tick = 4 * content.balance.ticksPerDay;
    writeSave(s, savePath(two));
    expect(slotSummary(two, content)).toBe('생애 1번 · 진행 중 을 5일째');
  });
});
