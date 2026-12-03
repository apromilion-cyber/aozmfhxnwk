import { describe, expect, it } from 'vitest';
import { argOptions, resolveArgName } from '../src/engine/args.js';
import { parseCommand } from '../src/engine/commands.js';
import { discipleBlock, takeDisciple, teach } from '../src/engine/disciples.js';
import { emptyLegacy, recordLife, type Legacy } from '../src/engine/legacy.js';
import { buildSetup, defaultChoices } from '../src/engine/legacy-setup.js';
import { newGame } from '../src/engine/newgame.js';
import { npcRealmIndex } from '../src/engine/npc.js';
import type { GameState, Npc } from '../src/engine/state.js';
import { advanceWorld } from '../src/engine/worldsim.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const D = content.balance.disciples;
const realmExp = (i: number) => content.realms[i]!.expRequired;

/** 일류 주인공 칸에 삼류 낭인 하나만 세운다 */
function alone(relation: number, seed = 1): { s: GameState; npc: Npc } {
  const s = game(seed);
  for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
  const npc = s.npcs.find((x) => x.alive && !x.factionId)!;
  Object.assign(npc, {
    x: s.player.x,
    y: s.player.y,
    relation,
    honor: 0,
    memory: [],
    ties: [],
    exp: realmExp(1),
  });
  s.player.exp = realmExp(D.minRealm);
  return { s, npc };
}

function withDisciple(): { s: GameState; npc: Npc } {
  const r = alone(70);
  takeDisciple(ctxOf(r.s), 0, true);
  return r;
}

describe('M17.5 제자 들이기', () => {
  it('제자 [번호] [확정]과 가르침 [번호]를 읽는다', () => {
    expect(parseCommand('제자')).toEqual({ type: 'disciple', index: null, confirm: false });
    expect(parseCommand('문하 2 확정')).toEqual({ type: 'disciple', index: 1, confirm: true });
    expect(parseCommand('가르침 1')).toEqual({ type: 'teach', index: 0 });
    expect(parseCommand('가르치기')).toEqual({ type: 'teach', index: 0 });
    expect(parseCommand('제자 1 춤')).toBeNull();
  });

  it('경지·관계·원한·제자 수·사부면 들이지 못한다', () => {
    const low = alone(70);
    low.s.player.exp = realmExp(D.minRealm - 1);
    expect(discipleBlock(ctxOf(low.s), low.npc)).toBe('realm');
    const strong = alone(70);
    strong.npc.exp = strong.s.player.exp;
    expect(discipleBlock(ctxOf(strong.s), strong.npc)).toBe('weaker');
    const cold = alone(D.takeRelation - 1);
    expect(discipleBlock(ctxOf(cold.s), cold.npc)).toBe('affinity');
    const foe = alone(-80);
    expect(discipleBlock(ctxOf(foe.s), foe.npc)).toBe('grudge');
    const twice = withDisciple();
    expect(discipleBlock(ctxOf(twice.s), twice.npc)).toBe('already');
    const full = alone(70);
    const others = full.s.npcs.filter((x) => x.alive && x.id !== full.npc.id);
    full.s.player.disciples = Array.from({ length: D.max }, (_, i) => ({
      npcId: others[i]!.id,
      name: others[i]!.name,
      sinceDay: 0,
      artId: 'bare_hand',
      lessons: 0,
    }));
    expect(discipleBlock(ctxOf(full.s), full.npc)).toBe('full');
    const m = alone(70);
    m.s.player.master = {
      npcId: m.npc.id,
      name: m.npc.name,
      sinceDay: 0,
      lessonDay: -1,
      lessons: 0,
      enemyNpcId: null,
      avenged: false,
      secretTaught: false,
    };
    expect(discipleBlock(ctxOf(m.s), m.npc)).toBe('master');
    const ok = alone(70);
    expect(discipleBlock(ctxOf(ok.s), ok.npc)).toBeNull();
  });

  it('미리보기는 바꾸지 않고, 확정하면 제자가 되어 내 무공을 익힌다', () => {
    const { s, npc } = alone(70);
    s.player.arts = [
      { id: 'bare_hand', stage: 9, exp: 0 },
      { id: 'samjae_geom', stage: 3, exp: 0 },
    ];
    const ctx = ctxOf(s);
    takeDisciple(ctx, 0, false);
    expect(s.player.disciples).toEqual([]);
    takeDisciple(ctx, 0, true);
    expect(s.player.disciples).toEqual([
      { npcId: npc.id, name: npc.name, sinceDay: s.day, artId: 'samjae_geom', lessons: 0 },
    ]);
    expect(npc.artId).toBe('samjae_geom');
    expect(ctx.out.join('\n')).toContain(npc.name);
  });

  it('죽은 제자는 자리를 차지하지 않는다', () => {
    const { s, npc } = alone(70);
    const dead = s.npcs.find((x) => x.alive && x.id !== npc.id)!;
    dead.alive = false;
    s.player.disciples = Array.from({ length: D.max }, () => ({
      npcId: dead.id,
      name: dead.name,
      sinceDay: 0,
      artId: 'bare_hand',
      lessons: 0,
    }));
    expect(discipleBlock(ctxOf(s), npc)).toBeNull();
  });

  it('관계가 얕으면 확정해도 들이지 않는다', () => {
    const { s } = alone(10);
    takeDisciple(ctxOf(s), 0, true);
    expect(s.player.disciples).toEqual([]);
  });

  it('제자·가르침은 이름으로도 받는다', () => {
    const { s, npc } = alone(70);
    expect(argOptions(s, content, 'disciple')).toEqual([npc.name]);
    expect(argOptions(s, content, 'teach')).toEqual([npc.name]);
    expect(resolveArgName(s, content, `제자 ${npc.name} 확정`)).toBe('제자 1 확정');
    expect(resolveArgName(s, content, `가르침 ${npc.name}`)).toBe('가르침 1');
  });
});

describe('M17.5 가르침', () => {
  it('하루 한 번 수위·관계·깨달음(teach)을 올린다', () => {
    const { s, npc } = withDisciple();
    const exp = npc.exp;
    const rel = npc.relation;
    const ctx = ctxOf(s);
    teach(ctx, 0);
    expect(npc.exp).toBe(exp + D.lessonExp);
    expect(npc.relation).toBe(rel + D.lessonRelation);
    expect(s.record.insightGained.teach).toBe(D.lessonInsight);
    expect(s.player.disciples[0]!.lessons).toBe(1);
    teach(ctx, 0);
    expect(npc.exp).toBe(exp + D.lessonExp);
    s.day += 1;
    teach(ctx, 0);
    expect(s.player.disciples[0]!.lessons).toBe(2);
    expect(s.player.flags.filter((f) => f.startsWith('lesson:'))).toEqual([
      `lesson:${npc.id}:${s.day}`,
    ]);
  });

  it('스승의 수위를 넘겨 가르치지 못하고, 제자가 아니면 거절한다', () => {
    const { s, npc } = withDisciple();
    npc.exp = s.player.exp - 1;
    teach(ctxOf(s), 0);
    expect(npc.exp).toBe(s.player.exp);
    const other = alone(70);
    teach(ctxOf(other.s), 0);
    expect(other.npc.exp).toBe(realmExp(1));
  });

  it('제자는 자정에 거처를 떠나지 않고 수련한다', () => {
    const { s, npc } = withDisciple();
    const pos = [npc.x, npc.y];
    const exp = npc.exp;
    const ctx = ctxOf(s);
    for (let d = 0; d < 5; d++) {
      ctx.s.tick += content.balance.ticksPerDay;
      advanceWorld(ctx);
    }
    const n = ctx.s.npcs.find((x) => x.id === npc.id)!;
    expect([n.x, n.y]).toEqual(pos);
    expect(n.exp).toBeGreaterThan(exp);
    expect(npcRealmIndex(n, content)).toBeGreaterThanOrEqual(1);
  });
});

/** 일류 주인공이 제자 하나를 두고 생애를 마친 계승 기록 */
function legacyWith(
  opts: {
    dead?: boolean;
    factionId?: string | null;
    relation?: number;
    honor?: number;
    virtue?: number;
  } = {},
) {
  const { s, npc } = withDisciple();
  if (opts.relation !== undefined) npc.relation = opts.relation;
  if (opts.honor !== undefined) npc.honor = opts.honor;
  if (opts.virtue !== undefined) s.player.virtue = opts.virtue;
  if (opts.factionId !== undefined) npc.factionId = opts.factionId;
  if (opts.dead) npc.alive = false;
  s.tick = 30 * content.balance.ticksPerDay;
  s.status = 'ended';
  s.record.endingId = 'hermit';
  return { legacy: recordLife(emptyLegacy(), s, content).legacy, npc, master: s.player.name };
}

const nextLife = (legacy: Legacy, heir = false) =>
  newGame(
    7,
    '후인',
    content.backgrounds[0]!.id,
    content,
    buildSetup(legacy, { ...defaultChoices(content), heir }, content).setup,
  );

describe('M17.5 다음 생애의 제자', () => {
  it('전생의 제자가 가르친 무공·경지로 강호에 나오고 소문이 돈다', () => {
    const { legacy, npc, master } = legacyWith();
    const rec = legacy.lives[0]!.disciples[0]!;
    expect(rec.name).toBe(npc.name);
    const s = nextLife(legacy);
    const d = s.npcs.find((n) => n.name === npc.name && n.id.startsWith('disciple_'))!;
    expect(d).toBeDefined();
    expect(d.artId).toBe(rec.artId);
    expect(content.realms[npcRealmIndex(d, content)]!.id).toBe(rec.realmId);
    expect(d.relation).toBe(0);
    expect(s.rumors.some((r) => r.text.includes(npc.name) && r.text.includes(master))).toBe(true);
  });

  it('문파에 몸담은 제자는 그 문파의 수장이 되고, 후손에게는 친분이 있다', () => {
    const fid = content.factions[0]!.id;
    const { legacy, npc } = legacyWith({ factionId: fid });
    const s = nextLife(legacy, true);
    const d = s.npcs.find((n) => n.id.startsWith('disciple_'))!;
    expect(d.factionId).toBe(fid);
    expect(s.factions.find((f) => f.id === fid)!.leader).toBe(npc.name);
    expect(d.relation).toBe(content.balance.disciples.heirRelation);
  });

  it('죽은 제자는 나오지 않고, 제자 없는 계승 기록의 강호는 그대로다', () => {
    const { legacy } = legacyWith({ dead: true });
    expect(legacy.lives[0]!.disciples[0]!.realmId).toBeNull();
    const s = nextLife(legacy);
    expect(s.npcs.some((n) => n.id.startsWith('disciple_'))).toBe(false);
    const none = { ...legacy, lives: [{ ...legacy.lives[0]!, disciples: [] }] };
    expect(JSON.stringify(nextLife(none))).toBe(JSON.stringify(nextLife(legacy)));
  });
});

describe('원수가 된 제자', () => {
  it('갈라지지 않은 제자 기록에는 estranged 칸이 없다', () => {
    const { legacy } = legacyWith();
    expect('estranged' in legacy.lives[0]!.disciples[0]!).toBe(false);
  });

  it('관계가 0 아래인 제자는 갈라져 원한을 품고 나온다', () => {
    const { legacy, npc, master } = legacyWith({ relation: -5, virtue: 50 });
    expect(legacy.lives[0]!.disciples[0]!.estranged).toBe(true);
    const s = nextLife(legacy);
    const d = s.npcs.find((n) => n.id.startsWith('disciple_'))!;
    expect(d.relation).toBe(D.estrangedRelation);
    expect(d.honor).toBeCloseTo(-0.5);
    expect(d.memory).toEqual([
      {
        day: 0,
        kind: 'grudge',
        amount: D.estrangedGrudge,
        cause: `스승 ${master}에게서 등을 돌렸다`,
      },
    ]);
    const rumor = s.rumors.find((r) => r.text.includes(npc.name))!;
    expect(rumor.text.startsWith('[악연] ')).toBe(true);
    expect(rumor.text).toContain(master);
  });

  it('협의와 정사가 뚜렷이 반대면 갈라지고, 문턱 아래면 아니다', () => {
    const h = D.estrangeHonor;
    expect(
      legacyWith({ honor: -h, virtue: 100 * h }).legacy.lives[0]!.disciples[0]!.estranged,
    ).toBe(true);
    const mild = legacyWith({ honor: -h + 0.05, virtue: 100 });
    expect(mild.legacy.lives[0]!.disciples[0]!.estranged).toBeUndefined();
  });

  it('후손이어도 갈라진 제자는 원한을 품는다', () => {
    const { legacy } = legacyWith({ relation: -5 });
    const d = nextLife(legacy, true).npcs.find((n) => n.id.startsWith('disciple_'))!;
    expect(d.relation).toBe(D.estrangedRelation);
  });

  it('원한은 협의를 가리지 않는 복수 방문에 닿을 만큼 깊다', () => {
    expect(
      content.bondEvents.some(
        (e) => e.kind === 'revenge' && e.minAmount <= D.estrangedGrudge && !e.honor,
      ),
    ).toBe(true);
  });
});
