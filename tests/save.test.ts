import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize, SaveError, serialize } from '../src/engine/save.js';
import { SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { simulateRun } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const load = (text: string) => deserialize(text, content);
/** v6(M7) 에서 생긴 장비 칸: 구버전 세이브는 빈손으로 이어진다 */
const NO_GEAR = { weapon: null, armor: null, trinket: null };

/** v8 에서 인물에 장비(gear)가 붙었다: 그 밖의 필드가 보존됐는지 본다 */
const withoutGear = (npcs: object[]) => npcs.map(({ gear: _gear, ...n }: { gear?: unknown }) => n);

describe('세이브', () => {
  it('직렬화 왕복 후 동일하다', () => {
    const s = simulateRun(game(7), content, 7, 50).state;
    expect(load(serialize(s))).toEqual(s);
  });

  it('손상된 파일은 SaveError', () => {
    expect(() => load('{not json')).toThrow(SaveError);
    expect(() => load('[]')).toThrow(SaveError);
    expect(() => load(`{"version":${SAVE_VERSION},"seed":"x"}`)).toThrow(SaveError);
  });

  it('미래 버전 세이브는 거부한다', () => {
    const raw = { ...game(1), version: SAVE_VERSION + 1 };
    expect(() => load(JSON.stringify(raw))).toThrow(/최신 버전/);
  });

  it('마이그레이션이 없는 구버전은 거부한다', () => {
    const raw = { ...game(1), version: 0 };
    expect(() => load(JSON.stringify(raw))).toThrow(SaveError);
  });
});

describe('세이브 마이그레이션', () => {
  const v1Text = readFileSync(new URL('./fixtures/save-v1.json', import.meta.url), 'utf8');
  const v1 = JSON.parse(v1Text);

  it('v1(M1) 세이브를 불러오면 성장 기록이 보존된다', () => {
    const s = load(v1Text);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.player.name).toBe(v1.player.name);
    expect(s.player.baseStats).toEqual(v1.player.baseStats);
    expect(s.player.arts).toEqual(v1.player.arts);
    expect(s.player.exp).toBe(v1.player.exp);
    expect(s.player.silver).toBe(v1.player.silver);
    expect(s.tick).toBe(v1.tick);
    expect(s.record.kills).toBe(v1.record.kills);
  });

  it('변환된 세이브는 시작 마을에서 정상적으로 이어진다', () => {
    const s = load(v1Text);
    expect(s.player).toMatchObject(s.world.start);
    expect(s.npcs.length).toBeGreaterThan(0);
    const next = step(s, { type: 'look' }, content).state;
    expect(next.status).toBe('exploring');
    expect(load(serialize(next))).toEqual(next);
  });
});

describe('세이브 마이그레이션 v2 → v3', () => {
  const v2Text = readFileSync(new URL('./fixtures/save-v2.json', import.meta.url), 'utf8');
  const v2 = JSON.parse(v2Text);

  it('M2 세이브의 월드와 성장이 그대로 보존되고 M3 필드는 기본값으로 채워진다', () => {
    const s = load(v2Text);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.player.arts).toEqual(v2.player.arts);
    expect(s.player.inventory).toEqual(v2.player.inventory);
    expect(withoutGear(s.npcs)).toEqual(v2.npcs);
    expect(s.world.start).toEqual(v2.world.start);
    expect(s.player).toMatchObject({ injury: 0, manuals: [], flags: [], sect: null });
    expect(s.event).toBeNull();
  });

  it('진행 중이던 전투는 자세·상태이상 없이 이어진다', () => {
    const raw = JSON.parse(v2Text);
    raw.status = 'combat';
    raw.combat = {
      foe: {
        ...raw.npcs[0],
        name: '시험',
        description: '',
        stats: { str: 1, agi: 1, con: 1, wis: 1 },
        maxHp: 10,
        internalEnergy: 0,
        arts: ['bare_hand'],
        artStage: 1,
        exp: 1,
        silver: [0, 0],
        factionId: null,
        npcId: null,
      },
      hp: 10,
      internalEnergy: 0,
      round: 2,
    };
    const s = load(JSON.stringify(raw));
    expect(s.combat).toMatchObject({ playerStance: null, foeStance: null, round: 2 });
    const next = step(s, { type: 'defend' }, content).state;
    expect(load(serialize(next))).toEqual(next);
  });
});

describe('세이브 마이그레이션 v3 → v4', () => {
  const v3Text = readFileSync(new URL('./fixtures/save-v3.json', import.meta.url), 'utf8');
  const v3 = JSON.parse(v3Text);

  it('M3 세이브는 그대로 보존되고 계승 필드는 비어 있는 채로 이어진다', () => {
    const s = load(v3Text);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.player).toEqual({ ...v3.player, equipment: NO_GEAR, master: null });
    expect(s.event).toEqual(v3.event);
    expect(withoutGear(s.npcs)).toEqual(v3.npcs);
    expect(s.record.endingId).toBeNull();
    expect(s.run).toEqual({ modifiers: [], startId: 'hometown', lineage: null });
    expect(s.legends).toEqual([]);
  });

  it('변환 후에도 진행 중이던 기연을 이어 갈 수 있다', () => {
    const s = load(v3Text);
    expect(s.status).toBe('event');
    const next = step(s, { type: 'choose', index: 0 }, content).state;
    expect(load(serialize(next))).toEqual(next);
  });
});

describe('세이브 마이그레이션 v4 → v5', () => {
  const v4Text = readFileSync(new URL('./fixtures/save-v4.json', import.meta.url), 'utf8');
  const v4 = JSON.parse(v4Text);

  it('M4 세이브(전투 중·전설 있음)는 보존되고, 서술 기억은 비고 안내는 꺼진 채 이어진다', () => {
    const s = load(v4Text);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.player).toEqual({ ...v4.player, equipment: NO_GEAR, master: null });
    expect(s.combat).toEqual({
      ...v4.combat,
      foe: { ...v4.combat.foe, gear: [] },
      bout: null,
      revenge: null,
    });
    expect(s.legends).toEqual(
      v4.legends.map((l: object) => ({ ...l, killer: null, avenged: false })),
    );
    expect(s.legends.length).toBeGreaterThan(0);
    expect(s.textMemory).toEqual({});
    expect(s.tutorial).toEqual({ on: false, seen: [] });
  });

  it('변환 후에도 진행 중이던 전투를 이어 갈 수 있다', () => {
    const s = load(v4Text);
    expect(s.status).toBe('combat');
    const next = step(s, { type: 'defend' }, content).state;
    expect(load(serialize(next))).toEqual(next);
    expect(Object.keys(next.textMemory).length).toBeGreaterThan(0);
  });
});
