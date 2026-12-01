import { describe, expect, it } from 'vitest';
import { getEnemy } from '../src/content/lookup.js';
import { enemyFoe, startCombat } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { bestEnding, resolveEnding } from '../src/engine/ending.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  emptySetup,
  familyWalls,
  heirOption,
  inheritLine,
  isUnlocked,
  LegacyError,
  lifePoints,
  parseLegacy,
  recordLife,
  rememberedArts,
  spend,
  unlockedContent,
  type Legacy,
  type LifeRecord,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { menuEntries } from '../src/ui/legacy-menu.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const DAY = content.balance.ticksPerDay;
const PEAK = content.realms.find((r) => r.id === 'peak')!.expRequired;
const FIRST = content.realms.find((r) => r.id === 'first_rate')!.expRequired;

function dead(s: GameState, cause = '시험'): GameState {
  return { ...s, status: 'dead', record: { ...s.record, causeOfDeath: cause } };
}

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
    points: 20,
    founded: null,
    spouse: null,
    children: [],
    disciples: [],
    ...over,
  };
}

const legacyOf = (lives: LifeRecord[], points = 0): Legacy => ({
  ...emptyLegacy(),
  points,
  lives,
});

/** 마을이 아닌 곳에 서 있는 시작 상태 */
function inTown(s: GameState): GameState {
  const t = s.world.sites.find((x) => x.kind === 'town')!;
  s.player.x = t.x;
  s.player.y = t.y;
  return s;
}

describe('엔딩', () => {
  it('은거는 미리보기 후 확정해야 생애가 끝난다', () => {
    const s = game();
    s.tick = 20 * DAY;
    const preview = step(s, { type: 'retire', confirm: false }, content);
    expect(preview.state.status).toBe('exploring');
    expect(preview.messages.join('\n')).toMatch(/은거 확정/);
    const done = step(s, { type: 'retire', confirm: true }, content);
    expect(done.state.status).toBe('ended');
    expect(done.state.record.endingId).toBe('hermit');
    expect(done.messages.join('\n')).toMatch(/엔딩 「은거」/);
  });

  it('출도한 지 얼마 안 되면 은거할 수 없다', () => {
    const r = step(game(), { type: 'retire', confirm: true }, content);
    expect(r.state.status).toBe('exploring');
    expect(r.messages.join('\n')).toMatch(/떠날 때가 아니다/);
  });

  it('조건을 갖추면 더 높은 엔딩이 우선한다 (천하제일인 > 은거)', () => {
    const s = game();
    s.tick = 20 * DAY;
    s.player.exp = PEAK;
    s.player.fame = 500;
    expect(bestEnding(s, content, 'retire')?.id).toBe('heaven_peak');
  });

  it('악명 높은 사파 고수는 마두로 군림한다', () => {
    const s = game();
    s.player.exp = FIRST;
    s.player.infamy = 200;
    s.player.virtue = -80;
    expect(bestEnding(s, content, 'retire')?.id).toBe('demon_lord');
  });

  it('창파는 마을에서만, 조건을 갖춰야 하며 은자를 쓴다', () => {
    const s = game();
    s.player.exp = FIRST;
    s.player.fame = 100;
    s.player.silver = 500;
    const wild = structuredClone(s);
    const field = wild.world.tiles.find((t) => !t.siteId)!;
    wild.player.x = field.x;
    wild.player.y = field.y;
    const w = step(wild, { type: 'found', confirm: true }, content);
    expect(w.state.status).toBe('exploring');
    expect(w.messages.join('\n')).toMatch(/마을/);
    const town = inTown(structuredClone(s));
    const r = step(town, { type: 'found', confirm: true }, content).state;
    expect(r.status).toBe('ended');
    expect(r.record.endingId).toBe('sect_founder');
    expect(r.player.silver).toBe(300);
  });

  it('문파의 최고 직위가 아니면 창파할 수 없다', () => {
    const s = inTown(game());
    s.player.exp = FIRST;
    s.player.fame = 100;
    s.player.silver = 500;
    s.player.sect = { factionId: 'cheongun', rank: 0, merit: 0, task: null, joinedDay: 0 };
    const r = step(s, { type: 'found', confirm: true }, content);
    expect(r.state.status).toBe('exploring');
    expect(r.messages.join('\n')).toMatch(/최고 직위/);
  });

  it('죽으면 객사 엔딩, 끝난 생애에는 더 이상 명령이 통하지 않는다', () => {
    const s = dead(game());
    expect(resolveEnding(s, content)).toBe('death');
    const r = step(
      { ...game(), status: 'ended', record: { ...s.record, endingId: 'hermit' } },
      { type: 'look' },
      content,
    );
    expect(r.messages.join('\n')).toMatch(/막을 내렸다/);
  });

  it('명령 파서: 은거 확정 / 창파 / 전설', () => {
    expect(parseCommand('은거 확정')).toEqual({ type: 'retire', confirm: true });
    expect(parseCommand('은거')).toEqual({ type: 'retire', confirm: false });
    expect(parseCommand('창파 y')).toEqual({ type: 'found', confirm: true });
    expect(parseCommand('연대기')).toEqual({ type: 'chronicle' }); // M19.3부터 연표 화면
  });
});

describe('계승 포인트와 기록', () => {
  it('같은 생애 → 같은 포인트, 수정자는 포인트를 늘린다', () => {
    const s = dead(game());
    s.tick = 10 * DAY;
    const base = lifePoints(s, content, 'death');
    expect(lifePoints(s, content, 'death')).toBe(base);
    const hard = { ...s, run: { ...s.run, modifiers: ['heavenly_tribulation'] } };
    expect(lifePoints(hard, content, 'death')).toBe(Math.floor(base * 1.5));
    expect(lifePoints(s, content, 'heaven_peak')).toBeGreaterThan(base);
  });

  it('끝나지 않은 생애는 기록할 수 없다', () => {
    expect(() => recordLife(emptyLegacy(), game(), content)).toThrow(LegacyError);
  });

  it('생애를 기록하면 포인트가 쌓이고 새로 열린 것을 알려 준다', () => {
    const s = dead(game());
    s.tick = 45 * DAY;
    s.player.exp = PEAK;
    const { legacy, record, newlyUnlocked } = recordLife(emptyLegacy(), s, content);
    expect(legacy.points).toBe(record.points);
    expect(legacy.lives).toHaveLength(1);
    expect(record).toMatchObject({ days: 45, realmId: 'peak', endingId: 'death' });
    const names = newlyUnlocked.modifiers.map((m) => m.id);
    expect(names).toContain('heavenly_tribulation');
    expect(newlyUnlocked.backgrounds.map((b) => b.id)).toContain('ex_constable');
  });

  it('해금 조건: 한 생애가 모든 항목을 만족해야 한다', () => {
    const l = legacyOf([life({ realmId: 'peak', days: 5 }), life({ days: 50 })]);
    expect(isUnlocked({ realm: 'first_rate' }, l, content)).toBe(true);
    expect(isUnlocked({ days: 40 }, l, content)).toBe(true);
    expect(isUnlocked({ realm: 'peak', days: 40 }, l, content)).toBe(false);
    expect(isUnlocked({ lives: 3 }, l, content)).toBe(false);
    expect(isUnlocked({ sect: true }, l, content)).toBe(false);
    expect(isUnlocked({ ending: 'death' }, l, content)).toBe(true);
  });

  it('첫 생애에는 잠긴 출신·수정자를 고를 수 없다', () => {
    const open = unlockedContent(emptyLegacy(), content);
    expect(open.backgrounds.some((b) => b.unlock)).toBe(false);
    expect(open.modifiers).toEqual([]);
  });

  it('계승 기록 파일 검증', () => {
    const l = legacyOf([life()], 5);
    expect(parseLegacy(JSON.stringify(l))).toEqual(l);
    expect(() => parseLegacy('{oops')).toThrow(LegacyError);
    expect(() => parseLegacy('{"version":99,"points":0,"lives":[]}')).toThrow(LegacyError);
    expect(() => spend(l, 6)).toThrow(LegacyError);
  });
});

describe('전생 기억 · 후손', () => {
  it('전생에 가장 깊이 익힌 무공을 최근 순으로, 중복 없이 기억한다', () => {
    const l = legacyOf([
      life({ bestArt: { id: 'samjae_geom', stage: 4 } }),
      life({ bestArt: { id: 'pasan_do', stage: 2 } }),
      life({ bestArt: { id: 'samjae_geom', stage: 1 } }),
    ]);
    const m = rememberedArts(l, content);
    expect(m.map((x) => x.artId)).toEqual(['samjae_geom', 'pasan_do']);
    expect(m[1]?.cost).toBe(3 * content.balance.rememberCostPerTier);
  });

  it('객사한 생애의 후손은 없다. 은거했다면 가문을 잇는다', () => {
    expect(heirOption(legacyOf([life()]), content)).toBeNull();
    const heir = heirOption(
      legacyOf([life({ endingId: 'hermit', silver: 200, fame: 50 })]),
      content,
    );
    expect(heir).toMatchObject({ family: '전생', generation: 2, silver: 60, fame: 10 });
    expect(heir?.arts).toEqual(['taejo_jangkwon']);
  });

  it('가문을 이으면 가전무공은 전생 기억 목록에서 빠지고, 함께 고를 수 없다', () => {
    const l = legacyOf([life({ endingId: 'hermit' })], 100);
    expect(rememberedArts(l, content).map((m) => m.artId)).toEqual(['taejo_jangkwon']);
    expect(rememberedArts(l, content, true)).toEqual([]);
    const ch = { ...defaultChoices(content), heir: true, memories: ['taejo_jangkwon'] };
    expect(() => buildSetup(l, ch, content)).toThrow(/가전무공/);
  });

  it('문파를 세운 가문은 무공 둘을 물려준다, 대가 이어지면 세대가 늘어난다', () => {
    const founder = life({
      endingId: 'sect_founder',
      arts: ['taejo_jangkwon', 'yeonhwa_bo'],
      lineage: { family: '조상', generation: 3 },
    });
    const heir = heirOption(legacyOf([founder]), content);
    expect(heir?.arts).toEqual(['taejo_jangkwon', 'yeonhwa_bo']);
    expect(heir).toMatchObject({ family: '조상', generation: 4 });
  });
});

describe('새 생애 준비 (buildSetup → newGame)', () => {
  const rich = legacyOf(
    [
      life({ realmId: 'peak', days: 50, sects: ['baengnyeon'], endingId: 'hermit' }),
      life({ bestArt: { id: 'samjae_geom', stage: 5 }, endingId: 'hermit', silver: 300 }),
      life({ endingId: 'hermit' }),
    ],
    500,
  );

  it('포인트가 모자라거나 잠긴 것을 고르면 거절한다', () => {
    const poor = { ...rich, points: 10 };
    const ch = { ...defaultChoices(content), perks: ['strong_bones'] };
    expect(() => buildSetup(poor, ch, content)).toThrow(/모자란다/);
    const locked = { ...defaultChoices(content), modifiers: ['heavenly_tribulation'] };
    expect(() => buildSetup(legacyOf([life()]), locked, content)).toThrow(LegacyError);
    const badGate = {
      ...defaultChoices(content),
      startId: 'sect_gate',
      startFactionId: 'heukrang',
    };
    expect(() => buildSetup(rich, badGate, content)).toThrow(/문파/);
  });

  it('계승 특성·기억·수정자·가문이 새 생애에 반영된다', () => {
    const ch = {
      ...defaultChoices(content),
      perks: ['strong_bones', 'elixir_pouch', 'veteran_eye'],
      memories: ['samjae_geom'],
      modifiers: ['penniless'],
      heir: true,
    };
    const { setup, cost } = buildSetup(rich, ch, content);
    expect(cost).toBe(20 + 10 + 30 + content.balance.rememberCostPerTier);
    const plain = newGame(3, '후손', 'escort_porter', content);
    const s = newGame(3, '후손', 'escort_porter', content, setup);
    expect(s.player.baseStats.str).toBe(plain.player.baseStats.str + 1);
    expect(s.player.baseStats.con).toBe(plain.player.baseStats.con + 1);
    expect(s.player.arts.map((a) => a.id)).toEqual(
      expect.arrayContaining(['ohodan_do', 'samjae_geom', 'taejo_jangkwon']),
    );
    expect(s.player.exp).toBe(
      30 + Math.floor(rich.lives.at(-1)!.exp * content.balance.legacyExpRatio),
    ); // 특전 + 선대 수위 (사슬 길)
    // 무일푼: 출신 은자는 0, 가문의 유산만 남는다
    expect(s.player.silver).toBe(heirOption(rich, content)!.silver);
    expect(s.player.inventory).toContainEqual({ id: 'wound_salve', qty: 2 });
    expect(s.run).toEqual({
      modifiers: ['penniless'],
      startId: 'hometown',
      lineage: { family: '전생', generation: 2 },
    });
    expect(s.player.hp).toBeGreaterThan(0);
  });

  it('같은 시드 + 같은 계승 → 같은 강호 (결정론)', () => {
    const ch = { ...defaultChoices(content), startId: 'far_town' };
    const { setup } = buildSetup(rich, ch, content);
    expect(newGame(5, 'a', 'farmer_son', content, setup)).toEqual(
      newGame(5, 'a', 'farmer_son', content, setup),
    );
  });

  it('대안 시작점: 시작 마을이 아닌 마을에서, 옛 사문은 그 문파 평판을 안고 시작한다', () => {
    const isTown = (st: GameState) =>
      st.world.sites.some((x) => x.kind === 'town' && x.x === st.player.x && x.y === st.player.y);
    const far = buildSetup(rich, { ...defaultChoices(content), startId: 'far_town' }, content);
    const s1 = newGame(5, 'a', 'farmer_son', content, far.setup);
    expect(s1.player).not.toMatchObject(s1.world.start);
    expect(isTown(s1)).toBe(true);
    expect(s1.run.startId).toBe('far_town');

    const gate = buildSetup(
      rich,
      { ...defaultChoices(content), startId: 'sect_gate', startFactionId: 'baengnyeon' },
      content,
    );
    const s2 = newGame(5, 'a', 'farmer_son', content, gate.setup);
    expect(isTown(s2)).toBe(true);
    expect(s2.factions.find((f) => f.id === 'baengnyeon')?.playerRep).toBe(
      content.balance.sectGateRep,
    );
  });

  it('험한 시작점은 계승 포인트를 더 준다', () => {
    const s = dead(game());
    s.tick = 10 * DAY;
    const base = lifePoints(s, content, 'death');
    const far = { ...s, run: { ...s.run, startId: 'far_town' } };
    expect(lifePoints(far, content, 'death')).toBe(Math.floor(base * 1.2));
  });
});

describe('전설', () => {
  const lives = [
    life({
      name: '마두',
      endingId: 'demon_lord',
      exp: PEAK,
      bestArt: { id: 'heuksal_jang', stage: 5 },
    }),
    life({ name: '객사자', bestArt: { id: 'pasan_do', stage: 3 } }),
  ];
  const setup = buildSetup(legacyOf(lives), defaultChoices(content), content).setup;
  const s = newGame(11, '후생', 'farmer_son', content, setup);

  it('전생은 소문이 되고, 객사한 전생만 무덤을 남긴다', () => {
    expect(s.legends.map((l) => [l.name, l.livesAgo])).toEqual([
      ['객사자', 1],
      ['마두', 2],
    ]);
    expect(s.legends[0]?.x).not.toBeNull();
    expect(s.legends[1]?.x).toBeNull();
    expect(s.rumors.filter((r) => r.text.startsWith('[전설]'))).toHaveLength(2);
  });

  it('마두로 군림한 전생은 노마두가 되어 강호를 떠돈다', () => {
    const npc = s.npcs.find((n) => n.id === 'legend_0');
    expect(npc).toMatchObject({ name: '노마두 마두', exp: PEAK, artId: 'heuksal_jang', honor: -1 });
  });

  it('무덤을 찾으면 그 전생의 비급 단편을 한 번만 얻는다', () => {
    const g = s.legends[0]!;
    const start = structuredClone(s);
    // 무덤 옆 칸에서 무덤으로 걸어 들어간다
    start.player.x = g.x! - 1 >= 0 ? g.x! - 1 : g.x! + 1;
    start.player.y = g.y!;
    start.npcs = start.npcs.map((n) => ({ ...n, x: -99 }));
    const dir = start.player.x < g.x! ? 'e' : 'w';
    const r = step(start, { type: 'move', dir }, content);
    expect(r.messages.join('\n')).toMatch(/객사자/);
    const copy = r.state.player.manuals.find((m) => m.manualId.length > 0);
    expect(copy?.fragments).toBe(content.balance.graveFragments);
    expect(r.state.legends[0]?.found).toBe(true);
    const back = step(r.state, { type: 'move', dir: dir === 'e' ? 'w' : 'e' }, content).state;
    if (back.status === 'exploring') {
      const again = step(back, { type: 'move', dir }, content);
      expect(again.state.player.manuals[0]?.fragments).toBe(content.balance.graveFragments);
      expect(again.messages.join('\n')).toMatch(/무덤이 있다/);
    }
  });

  it('전설 명령은 언제든 볼 수 있다', () => {
    const r = step(s, { type: 'legends' }, content);
    expect(r.messages.join('\n')).toMatch(/1생 전 객사자 — 「객사」/);
  });
});

describe('수정자', () => {
  it('천겁: 적의 기혈·근력이 강해진다', () => {
    const enemy = enemyFoe(getEnemy(content, 'nokrim_thug'));
    const s = game();
    s.run.modifiers = ['heavenly_tribulation'];
    const ctx = ctxOf(s);
    startCombat(ctx, enemy);
    expect(ctx.s.combat?.enemies[0].snapshot.maxHp).toBe(Math.round(enemy.maxHp * 1.3));
    expect(ctx.s.combat?.enemies[0].snapshot.stats.str).toBe(Math.round(enemy.stats.str * 1.3));
  });

  it('계승 없이 시작한 생애는 수정자가 없다', () => {
    expect(newGame(1, 'x', 'farmer_son', content, emptySetup()).run.modifiers).toEqual([]);
  });
});

describe('계승 메뉴 (UI, 순수)', () => {
  it('번호로 선택·해제하고 시작 지점은 하나만 고른다', () => {
    const l = legacyOf([life({ days: 50, sects: ['cheongun'] })], 100);
    let ch = defaultChoices(content);
    const find = (label: RegExp) => menuEntries(l, content, ch).find((e) => label.test(e.label))!;
    ch = find(/타고난 근골/).toggle(ch);
    expect(ch.perks).toEqual(['strong_bones']);
    ch = find(/타고난 근골/).toggle(ch);
    expect(ch.perks).toEqual([]);
    ch = find(/옛 사문의 그늘 — 청운검문/).toggle(ch);
    expect(ch).toMatchObject({ startId: 'sect_gate', startFactionId: 'cheongun' });
    ch = find(/먼 객지/).toggle(ch);
    expect(ch).toMatchObject({ startId: 'far_town', startFactionId: null });
    ch = find(/먼 객지/).toggle(ch);
    expect(ch.startId).toBe('hometown');
  });
});

describe('사슬 길: 열린 벽과 선대 수위', () => {
  const choices = defaultChoices(content);
  const ratio = content.balance.legacyExpRatio;

  it('가문이 오른 시련 경지까지 벽이 열리고 직전 수위의 일부를 물려받는다', () => {
    const l = legacyOf([life({ realmId: 'super_peak', exp: 1600 })]);
    expect(familyWalls(l, content)).toEqual(['super_peak']);
    const { setup } = buildSetup(l, choices, content);
    expect(setup.openWalls).toEqual(['super_peak']);
    expect(setup.exp).toBe(Math.floor(1600 * ratio));
    const s = newGame(5, 'a', 'farmer_son', content, setup);
    expect(s.player.flags).toContain('wall-open:super_peak');
    expect(s.player.exp).toBeLessThanOrEqual(1999);
  });

  it('시련 경지에 닿지 않았거나 모르는 경지면 열린 벽이 없다', () => {
    expect(familyWalls(legacyOf([life({ realmId: 'peak', exp: 900 })]), content)).toEqual([]);
    expect(familyWalls(legacyOf([life({ realmId: 'no_such', exp: 900 })]), content)).toEqual([]);
  });

  it('작은 수위는 내림해 0을 물려받는다', () => {
    const { setup } = buildSetup(legacyOf([life({ exp: 1 })]), choices, content);
    expect(setup.exp).toBe(0);
  });

  it('물려받는 수위는 열린 벽 위 다음 벽에서 멈춘다', () => {
    const l = legacyOf([life({ realmId: 'super_peak', exp: 9000 })]);
    const s = newGame(5, 'a', 'farmer_son', content, buildSetup(l, choices, content).setup);
    expect(s.player.exp).toBe(1999);
  });

  it('첫 생애는 설정 없이 시작한 것과 같다', () => {
    const { setup } = buildSetup(emptyLegacy(), choices, content);
    const a = newGame(5, 'a', 'farmer_son', content, setup);
    const b = newGame(5, 'a', 'farmer_son', content);
    expect(a.player).toEqual(b.player);
    expect(a.world).toEqual(b.world);
  });
});

describe('사슬 길: 환생 화면 한 줄', () => {
  it('선대 수위와 열린 벽을 한 줄로, 없으면 null', () => {
    const l = legacyOf([life({ realmId: 'super_peak', exp: 1600 })]);
    const { setup } = buildSetup(l, defaultChoices(content), content);
    expect(inheritLine(setup, content)).toBe(
      `선대의 수위 ${Math.floor(1600 * content.balance.legacyExpRatio)} · 열린 벽: 초절정`,
    );
    expect(inheritLine(emptySetup(), content)).toBeNull();
  });

  it('보이는 수위는 실제로 쌓이는 상한을 넘지 않는다', () => {
    const l = legacyOf([life({ realmId: 'super_peak', exp: 9000 })]);
    const { setup } = buildSetup(l, defaultChoices(content), content);
    expect(inheritLine(setup, content)).toBe('선대의 수위 1999 · 열린 벽: 초절정');
    const low = buildSetup(legacyOf([life({ exp: 100 })]), defaultChoices(content), content);
    expect(inheritLine(low.setup, content)).toBe(
      `선대의 수위 ${Math.floor(100 * content.balance.legacyExpRatio)} · 열린 벽: 없음`,
    );
  });
});
