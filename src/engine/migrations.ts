import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { expCap, getEnemy } from '../content/lookup.js';
import { placeFactionHq, type WorldMap } from '../world/generate.js';
import { enemyFoe } from './combat.js';
import { newGame } from './newgame.js';
import { factionLeaderName, rollNpcGear } from './npc.js';
import type { Npc } from './state.js';
import { assignTies } from './ties.js';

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

  /**
   * v6(M8) → v7(M9): 강호의 사건·세력 수장·소문 중요도·전쟁/청부 의뢰·무림대회 비무가 생겼다.
   * 이 강호가 생길 때 없던 세력(M7 에 추가된 장강수채·북해빙궁·만독곡 등)의 본거지도 이때 세운다.
   * 본거지 자리는 시드로 정해지므로 같은 세이브는 언제 변환해도 같은 강호가 된다.
   */
  6: (old, content) => {
    const seed = Number(old.seed);
    const world = structuredClone(obj(old.world)) as unknown as WorldMap;
    const leader = (id: string) => factionLeaderName(seed, id, 0, content);
    const factions: Raw[] = (Array.isArray(old.factions) ? old.factions : []).map((f) => {
      const o = obj(f);
      return { ...o, leader: leader(String(o.id)) };
    });
    const rng = new Rng(Rng.hashSeed(`${seed}:v7-factions`));
    for (const f of content.factions) {
      if (f.dormant || factions.some((x) => x.id === f.id)) continue;
      placeFactionHq(world, f, rng, content);
      factions.push({
        id: f.id,
        power: f.power,
        relations: { ...f.relations },
        playerRep: 0,
        leader: leader(f.id),
      });
    }
    const quest = (q: unknown) => ({
      ...obj(q),
      rewardInfamy: 0,
      enemyFactionId: null,
      eventId: null,
    });
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    const p = obj(old.player);
    return {
      ...old,
      world,
      factions,
      rumors: list(old.rumors).map((r) => ({ ...obj(r), weight: 1 })),
      events: [],
      eventSeq: 0,
      questBoard: list(old.questBoard).map(quest),
      player: { ...p, quests: list(p.quests).map(quest) },
      combat: old.combat ? { ...obj(old.combat), bout: null } : null,
    };
  },

  /**
   * v7(M9) → v8(M10): 인연 — 인물의 장비, 사사(사부), 전생의 원수, 장비 획득 경로 기록.
   * 인물의 장비는 시드·NPC id 로 정해지므로 새 게임과 같은 규칙으로 채운다 (이미 죽은 이는 빈손).
   * 이전 세이브의 무덤에는 원수가 없다 (누가 그 생애를 쓰러뜨렸는지 기록되지 않았다).
   */
  7: (old, content) => {
    const seed = Number(old.seed);
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    const npcs = list(old.npcs).map((n) => {
      const o = obj(n);
      return { ...o, gear: o.alive ? rollNpcGear(seed, o as unknown as Npc, content) : [] };
    });
    const combat = old.combat ? obj(old.combat) : null;
    return {
      ...old,
      npcs,
      player: { ...obj(old.player), master: null },
      combat: combat ? { ...combat, foe: { ...obj(combat.foe), gear: [] }, revenge: null } : null,
      legends: list(old.legends).map((l) => ({ ...obj(l), killer: null, avenged: false })),
      record: { ...obj(old.record), killer: null, gearGained: {} },
    };
  },
  // v8 → v9 (M11): 가문의 문파(옛 세이브의 강호에는 없다) · 창파한 문파 이름
  8: (old) => ({
    ...old,
    familySect: null,
    record: { ...obj(old.record), sectName: null },
  }),
  /**
   * v9 → v10 (M14 넓은 강호): 권역·장소 종류 확장·비경.
   * 옛 강호는 한 장짜리 지도이므로 통째로 시작 권역 하나가 된다 (다른 권역·관문·역참은 없다).
   */
  9: (old, content) => {
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    const world = obj(old.world);
    const start = content.zones.find((z) => z.start) ?? content.zones[0];
    const zoneId = start?.id ?? 'jungwon';
    return {
      ...old,
      world: {
        ...world,
        sites: list(world.sites).map((x) => ({ ...obj(x), refId: null })),
        zones: [{ id: zoneId, x: 0, y: 0, width: world.width, height: world.height }],
      },
      delve: null,
      record: {
        ...obj(old.record),
        zones: [zoneId],
        travels: 0,
        landmarks: [],
        delveRooms: [],
      },
    };
  },
  /**
   * v10 → v11 (M15 경지와 무공의 깊이): 돌파 시련·심법·자창무공·깨달음 기록.
   * 옛 생애의 경지는 절정까지이고, 초절정부터는 돌파 시련이 막으므로 수위를 그 문턱 아래로 맞춘다
   * (경지는 그대로 이어진다).
   */
  10: (old, content) => {
    const p = obj(old.player);
    return {
      ...old,
      player: {
        ...p,
        exp: Math.min(Number(p.exp) || 0, expCap(content, 0)),
        heart: null,
        trial: null,
        createdArts: [],
      },
      record: {
        ...obj(old.record),
        insightGained: {},
        trials: { tried: 0, failed: 0, passed: [] },
      },
    };
  },
  // v11 → v12 (M16): 동행 이력은 빈 채로 시작하고, 진행 중인 1:1 전투는 양쪽 첫 자리에 옮긴다.
  11: (old) => {
    const combat = old.combat === null ? null : obj(old.combat);
    return {
      ...old,
      player: { ...obj(old.player), companions: [] },
      combat: combat && {
        allies: [{ kind: 'player', stance: combat.playerStance, status: combat.playerStatus }],
        enemies: [
          {
            snapshot: combat.foe,
            hp: combat.hp,
            internalEnergy: combat.internalEnergy,
            stance: combat.foeStance,
            status: combat.foeStatus,
          },
        ],
        round: combat.round,
        bout: combat.bout,
        revenge: combat.revenge,
      },
    };
  },
  // v12 → v13 (M17 인연과 가문): 은원 기억·인물 관계·혼인·자녀·제자는 빈 채로 시작한다.
  // 인물끼리의 관계를 채우는 규칙은 M17.2에서 정한다.
  12: (old, content) => ({
    ...old,
    npcs: tiedNpcs(old, content),
    player: { ...obj(old.player), spouse: null, children: [], disciples: [] },
    record: { ...obj(old.record), bonds: { repaid: 0, avenged: 0, spread: 0 } },
  }),
  // v13 → v14 (M18.1): 이 생애에 이끄는 문파 (옛 생애에는 없다)
  13: (old) => ({ ...old, ownSect: null }),
  // v14 → v15 (M19.1): 연대기 모드. 옛 생애는 모두 영화 37년의 새 강호였다.
  14: (old, content) => ({
    ...old,
    era: { year: content.balance.chronicle.startYear, chronicle: false },
  }),
};

/** v12→v13: 인물에 빈 기억과 관계를 붙이고 M17.2 규칙으로 관계를 채운다. */
function tiedNpcs(old: Raw, content: Content): unknown[] {
  const npcs = (Array.isArray(old.npcs) ? old.npcs : []).map((n) => ({
    ...obj(n),
    memory: [],
    ties: [],
  })) as unknown as Npc[];
  const seed = typeof old.seed === 'number' ? old.seed : 0;
  assignTies(npcs, seed, new Set(npcs.map((n) => n.id)), content.balance.bonds);
  return npcs;
}
