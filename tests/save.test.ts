import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize, SaveError, serialize } from '../src/engine/save.js';
import { getEnemy, realmFor } from '../src/content/lookup.js';
import { enemyFoe } from '../src/engine/combat.js';
import { npcFoe } from '../src/engine/npc.js';
import { noStatus, SAVE_VERSION } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { simulateRun } from '../src/sim/bot.js';
import { content, game, inCombat } from './helpers/fixtures.js';

const load = (text: string) => deserialize(text, content);
/** 변환만 보는 테스트: M18.6 에 더한 세력은 빼고 불러온다 (새 세력 세우기는 save-factions.test) */
const M18_6 = ['murimmaeng', 'eorimwi', 'sahae', 'hyeolyeong'];
const before186 = { ...content, factions: content.factions.filter((f) => !M18_6.includes(f.id)) };
const loadOld = (text: string) => deserialize(text, before186);
/** v6(M7) 에서 생긴 장비 칸: 구버전 세이브는 빈손으로 이어진다 */
const NO_GEAR = { weapon: null, armor: null, trinket: null };
/** v11(M15)에서 생긴 주인공 칸 */
const M15 = { heart: null, trial: null, createdArts: [] };
/** v13(M17)에서 생긴 주인공 칸 */
const M17 = { spouse: null, children: [], disciples: [] };

/** v8 에서 인물에 장비(gear)가 붙었다: 그 밖의 필드가 보존됐는지 본다 */
const withoutGear = (npcs: object[]) =>
  npcs.map(
    ({
      gear: _gear,
      memory: _memory,
      ties: _ties,
      ...n
    }: {
      gear?: unknown;
      memory?: unknown;
      ties?: unknown;
    }) => n,
  );
/** v13: 빈 기억, 관계는 M17.2 규칙으로 채워진다 */
const withBonds = (npcs: object[]) =>
  npcs.map((n) => ({ ...n, memory: [], ties: expect.any(Array) as unknown }));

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
    expect(s.combat).toMatchObject({
      allies: [{ stance: null }],
      enemies: [{ stance: null }],
      round: 2,
    });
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
    expect(s.player).toEqual({
      ...v3.player,
      equipment: NO_GEAR,
      master: null,
      ...M15,
      companions: [],
      ...M17,
    });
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
    expect(s.player).toEqual({
      ...v4.player,
      equipment: NO_GEAR,
      master: null,
      ...M15,
      companions: [],
      ...M17,
    });
    expect(s.combat).toEqual({
      allies: [{ kind: 'player', stance: v4.combat.playerStance, status: v4.combat.playerStatus }],
      enemies: [
        {
          snapshot: { ...v4.combat.foe, gear: [] },
          hp: v4.combat.hp,
          internalEnergy: v4.combat.internalEnergy,
          stance: v4.combat.foeStance,
          status: v4.combat.foeStatus,
        },
      ],
      round: v4.combat.round,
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

describe('세이브 마이그레이션 v9 → v10 (M14 넓은 강호)', () => {
  const v9Text = readFileSync(new URL('./fixtures/save-v9.json', import.meta.url), 'utf8');
  const v9 = JSON.parse(v9Text);

  it('옛 강호는 통째로 시작 권역 하나가 되고, 장소·성장은 그대로 남는다', () => {
    const s = loadOld(v9Text);
    expect(s.world.zones).toEqual([
      { id: 'jungwon', x: 0, y: 0, width: v9.world.width, height: v9.world.height },
    ]);
    expect(s.world.tiles).toEqual(v9.world.tiles);
    expect(s.world.sites).toEqual(v9.world.sites.map((x: object) => ({ ...x, refId: null })));
    expect(s.player).toEqual({ ...v9.player, ...M15, companions: [], ...M17 });
    expect(s.delve).toBeNull();
    expect(s.record).toMatchObject({
      zones: ['jungwon'],
      travels: 0,
      landmarks: [],
      delveRooms: [],
    });
  });

  it('변환 후 이어 플레이하면 권역 기록이 그대로 유지된다', () => {
    let s = load(v9Text);
    for (const dir of ['n', 's', 'e', 'w'] as const)
      if (s.status === 'exploring') s = step(s, { type: 'move', dir }, content).state;
    expect(s.record.zones).toEqual(['jungwon']);
    expect(load(serialize(s))).toEqual(s);
  });
});

describe('세이브 마이그레이션 v10 → v11 (M15 경지와 무공의 깊이)', () => {
  const v10Text = readFileSync(new URL('./fixtures/save-v10.json', import.meta.url), 'utf8');
  const v10 = JSON.parse(v10Text);

  it('경지·무공은 그대로, 돌파·심법·자창무공·깨달음 기록은 빈 채로 이어진다', () => {
    const s = load(v10Text);
    expect(s.player).toEqual({ ...v10.player, ...M15, companions: [], ...M17 });
    expect(s.record).toMatchObject({
      insightGained: {},
      trials: { tried: 0, failed: 0, passed: [] },
    });
    expect(load(serialize(s))).toEqual(s);
  });

  it('절정을 넘는 수위를 가진 옛 세이브는 초절정 문턱 아래로 맞춰지고 경지는 절정 그대로다', () => {
    const raw = JSON.parse(v10Text);
    raw.player.exp = 5000;
    const s = load(JSON.stringify(raw));
    const wall = content.realms.find((r) => r.trial)!;
    expect(s.player.exp).toBe(wall.expRequired - 1);
    expect(realmFor(content, s.player.exp).id).toBe('peak');
  });
});

describe('세이브 마이그레이션 v11 → v12 (M16 동료와 전투 참가자)', () => {
  const v11Text = readFileSync(new URL('./fixtures/save-v11.json', import.meta.url), 'utf8');

  it('탐색 중인 생애는 동행 없이 이어진다', () => {
    const raw = JSON.parse(v11Text);
    const s = loadOld(v11Text);
    expect(s).toEqual({
      ...raw,
      version: SAVE_VERSION,
      npcs: withBonds(raw.npcs),
      player: { ...raw.player, companions: [], ...M17 },
      record: { ...raw.record, bonds: { repaid: 0, avenged: 0, spread: 0 } },
      ownSect: null,
      era: { year: 37, chronicle: false },
    });
    expect(game().player.companions).toEqual([]);
  });

  it.each([
    { bout: { eventId: 7, round: 1 }, revenge: null },
    { bout: null, revenge: 0 },
  ])('진행 중인 전투와 메타데이터를 보존한다 (%j)', ({ bout, revenge }) => {
    const raw = JSON.parse(v11Text);
    const foe = enemyFoe(getEnemy(content, 'nokrim_thug'));
    const playerStatus = { bleed: 1, bleedDmg: 2, stunned: false };
    const foeStatus = { bleed: 2, bleedDmg: 3, stunned: true };
    raw.status = 'combat';
    raw.combat = {
      foe,
      hp: foe.maxHp - 4,
      internalEnergy: 2,
      round: 3,
      playerStance: '권장',
      foeStance: '도법',
      playerStatus,
      foeStatus,
      bout,
      revenge,
    };

    const s = load(JSON.stringify(raw));
    expect(s.player).toEqual({ ...raw.player, companions: [], ...M17 });
    expect(s.combat).toEqual({
      allies: [{ kind: 'player', stance: '권장', status: playerStatus }],
      enemies: [
        { snapshot: foe, hp: raw.combat.hp, internalEnergy: 2, stance: '도법', status: foeStatus },
      ],
      round: 3,
      bout,
      revenge,
    });
    const cmd = { type: 'defend' } as const;
    const next = step(s, cmd, content);
    expect(step(s, cmd, content)).toEqual(next);
    expect(next.state.player.hp).toBe(s.player.hp - playerStatus.bleedDmg);
    expect(next.state.combat?.enemies[0]).toMatchObject({
      hp: raw.combat.hp - foeStatus.bleedDmg,
      internalEnergy: 2,
      status: { bleed: 1, stunned: false },
    });
    expect(next.state.combat?.round).toBe(4);
    expect(load(serialize(next.state))).toEqual(next.state);
  });
});

describe('v12 동행과 전투 참가자 저장', () => {
  it('동행 둘과 양쪽 참가자의 상태를 순서대로 왕복한다', () => {
    const s = inCombat('wild_dog');
    const combat = s.combat!;
    for (const [index, npc] of s.npcs.slice(0, 2).entries()) {
      npc.relation = index === 0 ? -100 : 100;
      s.player.companions.push({ npcId: npc.id, loyalty: index === 0 ? 0 : 100 });
      const snapshot = { ...npcFoe(npc, content), npcId: npc.id };
      combat.allies.push({
        snapshot,
        hp: 1,
        internalEnergy: 0,
        stance: '권장',
        status: noStatus(),
      });
    }
    const enemy = combat.enemies[0];
    combat.enemies.push({
      ...enemy,
      hp: 0,
      stance: '도법',
      status: { ...noStatus(), stunned: true },
    });
    expect(s.player.companions).toHaveLength(2);
    expect(load(serialize(s))).toEqual(s);
  });

  it('잘못된 인원수, 중복 동행, 범위 밖 충성도를 거부한다', () => {
    const s = inCombat('wild_dog');
    const companions = s.npcs.slice(0, 3).map(({ id }) => ({ npcId: id, loyalty: 50 }));
    expect(companions).toHaveLength(3);
    s.player.companions = companions;
    expect(() => load(serialize(s))).toThrow(SaveError);
    s.player.companions = [companions[0]!, companions[0]!];
    expect(() => load(serialize(s))).toThrow(SaveError);
    s.player.companions = [{ ...companions[0]!, loyalty: 101 }];
    expect(() => load(serialize(s))).toThrow(SaveError);

    s.player.companions = [];
    const { allies, enemies } = s.combat!;
    const player = allies.pop()!;
    expect(() => load(serialize(s))).toThrow(SaveError);
    allies.push(player);
    enemies.pop();
    expect(() => load(serialize(s))).toThrow(SaveError);
  });
});
