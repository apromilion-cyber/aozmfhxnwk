import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import {
  contentFor,
  FAMILY_SECT_ID,
  familyFaction,
  sectNameFor,
  withFamilySect,
} from '../src/engine/family.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  familyLines,
  familySectSeed,
  familyTreeLines,
  isUnlocked,
  legacyGoalLines,
  legacyProgress,
  LEGACY_VERSION,
  LegacyError,
  parseLegacy,
  recordLife,
  rememberedArts,
  unlockText,
  type Legacy,
  type LifeRecord,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { step } from '../src/engine/step.js';
import { simulateRun } from '../src/sim/bot.js';
import { menuEntries } from '../src/ui/legacy-menu.js';
import { distance } from '../src/world/generate.js';
import { generateWorld } from '../src/world/generate.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const FIRST = content.realms.find((r) => r.id === 'first_rate')!.expRequired;

function life(over: Partial<LifeRecord> = {}): LifeRecord {
  return {
    name: '전생',
    backgroundId: 'farmer_son',
    seed: 1,
    days: 10,
    realmId: 'third_rate',
    exp: 40,
    endingId: 'death',
    killer: null,
    cause: '녹림도',
    fame: 0,
    infamy: 0,
    virtue: 0,
    kills: 3,
    silver: 100,
    bestArt: { id: 'taejo_jangkwon', stage: 3 },
    arts: ['taejo_jangkwon'],
    sects: [],
    modifiers: [],
    lineage: null,
    kinship: { spouse: null, children: [] },
    disciples: [],
    points: 20,
    founded: null,
    ...over,
  };
}

const legacyOf = (lives: LifeRecord[], points = 0): Legacy => ({ ...emptyLegacy(), points, lives });

const founder = (over: Partial<LifeRecord> = {}) =>
  life({
    name: '서운학',
    endingId: 'sect_founder',
    realmId: 'peak',
    bestArt: { id: 'cheongun_geom', stage: 6 },
    arts: ['cheongun_geom', 'samjae_geom', 'yeonhwa_bo'],
    founded: { name: '운학검문', alignment: '정파', realm: 4 },
    ...over,
  });

/** 가문의 문파가 선 강호 (후손으로) */
function familyGame(seed = 99, heir = true) {
  const { setup } = buildSetup(
    legacyOf([founder()]),
    { ...defaultChoices(content), heir },
    content,
  );
  return newGame(seed, '서진', 'farmer_son', content, setup);
}

describe('계승 기록 v2 (M11)', () => {
  it('v1 기록을 불러오면 생애마다 founded: null 이 채워진다', () => {
    const v1 = { version: 1, points: 12, lives: [{ ...life(), founded: undefined }] };
    const parsed = parseLegacy(JSON.stringify(v1));
    expect(parsed.version).toBe(LEGACY_VERSION);
    expect(parsed.createdArts).toEqual([]);
    expect(parsed.points).toBe(12);
    expect(parsed.lives[0]?.founded).toBeNull();
  });

  it('M10 이전의 v1 기록(killer 없음)도 불러온다', () => {
    const old = { ...life() } as Record<string, unknown>;
    delete old.killer;
    delete old.founded;
    const parsed = parseLegacy(JSON.stringify({ version: 1, points: 0, lives: [old] }));
    expect(parsed.lives[0]?.killer).toBeNull();
  });

  it('더 새 버전의 기록은 거부한다', () => {
    expect(() => parseLegacy(`{"version":${LEGACY_VERSION + 1},"points":0,"lives":[]}`)).toThrow(
      /더 새 버전/,
    );
    expect(() => parseLegacy('{"version":0,"points":0,"lives":[]}')).toThrow(LegacyError);
  });
});

describe('창파한 문파의 이름과 기록', () => {
  it('문파 이름은 시드와 개파조사 이름으로 정해진다 (결정론)', () => {
    expect(sectNameFor(7, '서운학', content)).toBe(sectNameFor(7, '서운학', content));
    const names = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => sectNameFor(s, '갑', content)));
    expect(names.size).toBeGreaterThan(1);
  });

  it('창파하면 문파 이름이 기록되고 생애 기록의 founded 로 남는다', () => {
    const s = game();
    const town = s.world.sites.find((x) => x.kind === 'town')!;
    s.player.x = town.x;
    s.player.y = town.y;
    s.player.exp = FIRST;
    s.player.fame = 100;
    s.player.silver = 500;
    s.player.virtue = 40;
    const r = step(s, { type: 'found', confirm: true }, content);
    expect(r.state.record.sectName).toBe(sectNameFor(s.seed, s.player.name, content));
    expect(r.messages.join('\n')).toContain(`「${r.state.record.sectName}」`);
    const rec = recordLife(emptyLegacy(), r.state, content).record;
    expect(rec.founded).toEqual({
      name: r.state.record.sectName,
      alignment: '정파',
      realm: content.realms.findIndex((x) => x.id === 'first_rate'),
    });
  });

  it('창파하지 않은 생애는 founded 가 없다', () => {
    const s = { ...game(), status: 'dead' as const };
    expect(recordLife(emptyLegacy(), s, content).record.founded).toBeNull();
  });

  it('가장 최근에 창파한 생애의 문파가 가문의 문파가 된다', () => {
    const old = founder({ name: '갑', founded: { name: '옛문', alignment: '사파', realm: 3 } });
    const legacy = legacyOf([old, life(), founder(), life()]);
    const fs = familySectSeed(legacy, content)!;
    expect(fs.name).toBe('운학검문');
    expect(fs.founder).toBe('서운학');
    expect(fs.livesAgo).toBe(2);
    expect(fs.arts[0]).toBe('cheongun_geom'); // 가장 깊이 익힌 무공이 맨 앞
    expect(familySectSeed(legacyOf([life()]), content)).toBeNull();
  });
});

describe('가문의 문파가 강호에 선다', () => {
  it('세력 정의: 개파조사의 무공을 전수하고, 같은 길의 세력과는 가깝다', () => {
    const f = familyFaction(familySectSeed(legacyOf([founder()]), content)!, content);
    expect(f.id).toBe(FAMILY_SECT_ID);
    expect(f.name).toBe('운학검문');
    expect(f.teachings.map((t) => t.artId).sort()).toEqual(
      ['cheongun_geom', 'samjae_geom'].sort(), // 위력 없는 신법(연화보)은 문파 무공에서 빠진다
    );
    expect(f.relations.cheongun).toBeGreaterThan(0);
    expect(f.relations.heukrang).toBeLessThan(0);
    expect(f.relations[FAMILY_SECT_ID]).toBeUndefined();
  });

  it('새 강호에 본산·문도·세력 상태·소문이 생기고, 후손은 평판을 안고 태어난다', () => {
    const s = familyGame();
    expect(s.familySect?.name).toBe('운학검문');
    const hq = s.world.sites.find((x) => x.kind === 'hq' && x.factionId === FAMILY_SECT_ID)!;
    expect(hq.name).toBe('운학검문 본당');
    expect(distance(hq, s.world.start)).toBeLessThanOrEqual(content.balance.familySectHqNear);
    expect(s.npcs.some((n) => n.factionId === FAMILY_SECT_ID)).toBe(true);
    const st = s.factions.find((f) => f.id === FAMILY_SECT_ID)!;
    expect(st.playerRep).toBe(content.balance.familySectHeirRep);
    expect(s.factions.find((f) => f.id === 'cheongun')?.relations[FAMILY_SECT_ID]).toBe(40);
    expect(s.rumors.some((r) => r.text.includes('운학검문'))).toBe(true);
    expect(familyGame(99, false).factions.find((f) => f.id === FAMILY_SECT_ID)?.playerRep).toBe(0);
  });

  it('같은 계승 → 같은 강호 (결정론)', () => {
    expect(familyGame(5)).toEqual(familyGame(5));
  });

  it('본산에서 입문하고 개파조사의 무공을 배울 수 있다', () => {
    let s = familyGame();
    const hq = s.world.sites.find((x) => x.factionId === FAMILY_SECT_ID && x.kind === 'hq')!;
    s.player.x = hq.x;
    s.player.y = hq.y;
    s.player.virtue = 10;
    const info = step(s, { type: 'sect' }, content);
    expect(info.messages.join('\n')).toContain('운학검문의 본산');
    s = step(s, { type: 'join' }, content).state;
    expect(s.player.sect?.factionId).toBe(FAMILY_SECT_ID);
    s.player.sect!.merit = 100;
    const learnt = step(s, { type: 'learn', index: 0 }, content);
    expect(learnt.state.player.arts.some((a) => a.id === 'samjae_geom')).toBe(true);
  });

  it('엔진 밖에서도 상태에 맞는 콘텐츠로 세력을 찾는다', () => {
    const s = familyGame();
    expect(contentFor(s, content).factions.some((f) => f.id === FAMILY_SECT_ID)).toBe(true);
    expect(contentFor(game(), content)).toBe(content);
    expect(withFamilySect(content, s.familySect)).toBe(withFamilySect(content, s.familySect));
    expect(ctxOf(s).c.factions.at(-1)?.id).toBe(FAMILY_SECT_ID);
  });

  it('가문의 문파가 있는 강호에서 봇이 300수를 둬도 멈추지 않는다', () => {
    const { state } = simulateRun(familyGame(), content, 7, 300);
    expect(state.familySect?.name).toBe('운학검문');
  });

  it('계승 메뉴: 가문의 문파에 몸담았던 전생이 있으면 옛 사문 시작점에 뜬다', () => {
    const legacy = legacyOf([founder(), life({ sects: [FAMILY_SECT_ID] })]);
    const labels = menuEntries(legacy, content, defaultChoices(content)).map((e) => e.label);
    expect(labels.some((l) => l.includes('운학검문'))).toBe(true);
    const ch = { ...defaultChoices(content), startId: 'sect_gate', startFactionId: FAMILY_SECT_ID };
    const { setup } = buildSetup(legacy, ch, content);
    const s = newGame(3, '갑', 'farmer_son', content, setup);
    const hq = s.world.sites.find((x) => x.factionId === FAMILY_SECT_ID && x.kind === 'hq')!;
    expect(distance(s.player, hq)).toBeLessThan(distance(s.world.start, hq) + 0.01);
  });
});

describe('장기 해금 (여러 생애에 걸친 조건)', () => {
  it('진척: 생존일 합 · 엔딩 가짓수 · 가문의 대 · 같은 문파 생애 수', () => {
    const legacy = legacyOf([
      life({ days: 30, sects: ['cheongun'] }),
      life({ days: 20, endingId: 'hermit', sects: ['cheongun', 'heukrang'] }),
      life({ days: 5, lineage: { family: '전생', generation: 2 }, sects: ['heukrang'] }),
      life({ days: 1, sects: ['cheongun'] }),
    ]);
    expect(legacyProgress(legacy)).toEqual({
      lives: 4,
      totalDays: 56,
      endings: 2,
      generation: 2,
      sectLives: 3,
    });
  });

  it('조건 경계값', () => {
    const two = legacyOf([life({ days: 100 }), life({ days: 99, endingId: 'hermit' })]);
    expect(isUnlocked({ totalDays: 199 }, two, content)).toBe(true);
    expect(isUnlocked({ totalDays: 200 }, two, content)).toBe(false);
    expect(isUnlocked({ endings: 2 }, two, content)).toBe(true);
    expect(isUnlocked({ endings: 3 }, two, content)).toBe(false);
    expect(isUnlocked({ generation: 2 }, two, content)).toBe(false);
    expect(
      isUnlocked(
        { generation: 2 },
        legacyOf([life({ lineage: { family: '갑', generation: 2 } })]),
        content,
      ),
    ).toBe(true);
    expect(isUnlocked({ sectLives: 2 }, legacyOf([life({ sects: ['a'] })]), content)).toBe(false);
    expect(
      isUnlocked(
        { sectLives: 2 },
        legacyOf([life({ sects: ['a'] }), life({ sects: ['a'] })]),
        content,
      ),
    ).toBe(true);
  });

  it('조건 문구와 장기 목표 목록', () => {
    expect(unlockText({ totalDays: 200, endings: 3 }, content)).toBe(
      '모든 생애를 합쳐 200일 생존, 서로 다른 엔딩 3가지',
    );
    const goals = legacyGoalLines(legacyOf([life({ days: 50 })]), content);
    expect(goals.some((g) => g.includes('떠돌이 서생') && g.includes('50/200일'))).toBe(true);
    expect(goals.some((g) => g.includes('백전'))).toBe(true);
  });

  it('새 해금 콘텐츠는 모두 여러 생애 조건을 쓴다', () => {
    const ids = ['wandering_scholar', 'family_records', 'hundred_battles', 'last_days'];
    const all = [...content.backgrounds, ...content.legacy.perks, ...content.legacy.modifiers];
    for (const id of ids) {
      const u = all.find((x) => x.id === id)?.unlock;
      expect(u, id).toBeDefined();
      expect(isUnlocked(u, emptyLegacy(), content)).toBe(false);
    }
  });
});

describe('가문 계보', () => {
  it('후손 기록의 바로 앞 생애가 윗대다', () => {
    const legacy = legacyOf([
      life({ name: '방랑객' }),
      life({ name: '한운', endingId: 'hermit' }),
      life({ name: '한별', lineage: { family: '한운', generation: 2 }, endingId: 'hermit' }),
      life({ name: '한솔', lineage: { family: '한운', generation: 3 } }),
      life({ name: '외톨이' }),
    ]);
    const lines = familyLines(legacy);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.family).toBe('한운');
    expect(lines[0]?.members.map((m) => [m.record.name, m.generation, m.life])).toEqual([
      ['한운', 1, 2],
      ['한별', 2, 3],
      ['한솔', 3, 4],
    ]);
    const tree = familyTreeLines(legacy, content);
    expect(tree[0]).toBe('【한운가(家)】 3대');
    expect(tree[1]).toMatch(/^ {2}1대 한운 \(제2생\)/);
    expect(tree[3]).toMatch(/^ {6}3대 한솔 \(제4생\)/);
    expect(tree.at(-1)).toBe('대를 잇지 않은 생애 2번');
  });

  it('가문이 없으면 안내 문구, 가문의 문파가 있으면 마지막 줄에', () => {
    expect(familyTreeLines(emptyLegacy(), content)).toEqual(['아직 기록된 전생이 없다.']);
    const tree = familyTreeLines(legacyOf([founder()]), content);
    expect(tree[0]).toMatch(/대를 이은 가문이 없다/);
    expect(tree.at(-1)).toMatch(/가문의 문파: 「운학검문」 — 개파조사 서운학, 1생 전/);
  });
});

describe('길목 마을 (시작 지점 다양화)', () => {
  it('시작 마을 둘레에 서로 다른 방향의 길목 마을이 생긴다', () => {
    const b = content.balance;
    let ok = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const w = generateWorld(new Rng(seed).fork('world'), content);
      const ring = w.sites.filter(
        (s) =>
          s.kind === 'town' &&
          distance(s, w.start) >= b.waypointMin &&
          distance(s, w.start) <= b.waypointMax,
      );
      if (ring.length >= b.waypointTowns) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(27);
  });
});

describe('가전무공과 전생 기억 (회귀)', () => {
  it('가문을 이을 때 메뉴에 뜬 전생 기억을 고를 수 있다', () => {
    // 기억은 최근 rememberMaxArts(5)개까지 — 가전무공이 빠지면 여섯째 기억이 들어온다
    const lives = [
      'taejo_jangkwon',
      'samjae_geom',
      'ohodan_do',
      'nokrim_do',
      'bido_sul',
      'nangin_geom',
    ].map((id, i) => life({ name: `생${i}`, bestArt: { id, stage: 3 }, arts: [id] }));
    lives.push(
      life({ name: '은자', endingId: 'hermit', bestArt: { id: 'jikdo_chang', stage: 4 } }),
    );
    const legacy = legacyOf(lives, 999);
    const memories = rememberedArts(legacy, content, true);
    const ch = { ...defaultChoices(content), heir: true, memories: memories.map((m) => m.artId) };
    expect(() => buildSetup(legacy, ch, content)).not.toThrow();
  });
});
