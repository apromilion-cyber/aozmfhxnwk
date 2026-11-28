import type { Content } from '../content/schema.js';
import { getEnemy } from '../content/lookup.js';
import { enemyFoe } from './combat.js';
import { newGame } from './newgame.js';

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (typeof v === 'object' && v !== null ? (v as Raw) : {});

/**
 * 세이브 마이그레이션 테이블. key 버전 → key+1 버전으로 변환.
 * SAVE_VERSION 을 올릴 때 여기에 함수를 추가하고 tests/fixtures 에 구버전 세이브를 남긴다.
 */
export const MIGRATIONS: Record<number, (old: Raw, content: Content) => Raw> = {
  /**
   * v1(M1) → v2(M2): 8×8 무작위 월드가 노이즈 월드·세력·NPC 로 바뀌었다.
   * 같은 시드로 새 강호를 생성하고, 플레이어의 성장(자질·무공·경지·재물)을 옮긴다.
   * 위치는 시작 마을로 옮긴다 (구 좌표는 새 지도에서 의미가 없다).
   */
  1: (old, content) => {
    const p = obj(old.player);
    const seed = Number(old.seed);
    const fresh = newGame(seed, String(p.name), String(p.backgroundId), content);
    const tick = Number(old.tick) || 0;
    const oldRngs = obj(old.rngs);
    const oldCombat = old.combat ? obj(old.combat) : null;
    const record = obj(old.record);
    return {
      ...fresh,
      rngs: { ...fresh.rngs, ...oldRngs, world: fresh.rngs.world },
      tick,
      day: Math.floor(tick / content.balance.ticksPerDay), // 지난 날들은 시뮬레이션하지 않는다
      status: old.status,
      player: {
        ...fresh.player,
        baseStats: p.baseStats,
        hp: p.hp,
        internalEnergy: p.internalEnergy,
        exp: p.exp,
        silver: p.silver,
        insight: p.insight,
        arts: p.arts,
      },
      combat: oldCombat
        ? {
            foe: enemyFoe(getEnemy(content, String(oldCombat.enemyId))),
            hp: oldCombat.hp,
            internalEnergy: oldCombat.internalEnergy,
            round: oldCombat.round,
          }
        : null,
      record: { ...fresh.record, ...record, questsDone: 0 },
    };
  },

  /**
   * v2(M2) → v3(M3): 내상·비급·기연·사문이 생기고 전투에 자세·상태이상이 붙었다.
   * 새 필드는 기본값으로 채운다. 진행 중이던 전투는 자세 없이 이어진다.
   */
  2: (old) => {
    const p = obj(old.player);
    const none = { bleed: 0, bleedDmg: 0, stunned: false };
    const combat = old.combat
      ? {
          ...obj(old.combat),
          playerStance: null,
          foeStance: null,
          playerStatus: none,
          foeStatus: { ...none },
        }
      : null;
    return {
      ...old,
      player: { ...p, injury: 0, manuals: [], flags: [], sect: null, formerSects: [] },
      combat,
      event: null,
    };
  },

  /**
   * v3(M3) → v4(M4): 엔딩·계승·전설이 생겼다.
   * 이어 하는 생애는 계승 없이 시작한 것으로 본다 (수정자·가문·전설 없음).
   */
  3: (old) => ({
    ...old,
    record: { ...obj(old.record), endingId: null },
    run: { modifiers: [], startId: 'hometown', lineage: null },
    legends: [],
  }),

  /**
   * v4(M4) → v5(M5): 서술 반복 방지 기억과 첫 생애 안내가 생겼다.
   * 이어 하는 생애에는 안내를 띄우지 않는다.
   */
  4: (old) => ({
    ...old,
    textMemory: {},
    tutorial: { on: false, seen: [] },
  }),

  /**
   * v5(M6) → v6(M7): 장비 슬롯이 생겼다. 빈손으로 이어 간다.
   */
  5: (old) => ({
    ...old,
    player: { ...obj(old.player), equipment: { weapon: null, armor: null, trinket: null } },
  }),
};
