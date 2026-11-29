import { describe, expect, it } from 'vitest';
import type { Content } from '../src/content/schema.js';
import { getEnemy } from '../src/content/lookup.js';
import { enemyFoe, playerAttack, startCombat } from '../src/engine/combat.js';
import { Ctx } from '../src/engine/context.js';
import { dropFoeGear } from '../src/engine/equipment.js';
import { avengeGrave, checkGrave } from '../src/engine/legends.js';
import { emptySetup, lifeRecord, parseLegacy } from '../src/engine/legacy.js';
import { lessonReady, masterCmd, onMasterKill, onNpcSlain } from '../src/engine/master.js';
import { newGame } from '../src/engine/newgame.js';
import { inheritGear, npcFoe, npcRealmIndex, rollNpcGear } from '../src/engine/npc.js';
import type { Foe, GameState, Npc } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { dailyTick } from '../src/engine/worldsim.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const b = content.balance;
const realm = (n: Npc) => npcRealmIndex(n, content);

/** 장비가 반드시 온전히 남는 콘텐츠 */
const sure: Content = { ...content, balance: { ...content.balance, npcGearDrop: 1 } };

describe('인물의 장비', () => {
  it('시드·NPC 로 정해진다 (같은 시드 → 같은 장비), 경지가 높을수록 많이 찬다', () => {
    const a = game(3);
    const c = newGame(3, '다른 이름', 'farmer_son', content);
    expect(a.npcs.map((n) => n.gear)).toEqual(c.npcs.map((n) => n.gear));
    const geared = (r: number) => {
      const xs = a.npcs.filter((n) => realm(n) === r);
      return xs.filter((n) => n.gear.length > 0).length / Math.max(1, xs.length);
    };
    expect(geared(0)).toBe(0);
    expect(geared(4)).toBe(1);
    expect(geared(3)).toBeGreaterThan(geared(1));
  });

  it('무기는 주무공 계열을 따르고, 명품(상점 밖 물건)은 차지 않는다', () => {
    for (const n of game(5).npcs) {
      for (const id of n.gear) {
        const it = content.items.find((x) => x.id === id);
        expect(it?.shop).not.toBe(false);
        expect(it?.tier).toBeLessThanOrEqual(b.npcGearMaxTier);
      }
    }
    const n = game(5).npcs.find((x) => realm(x) >= 3);
    if (!n) throw new Error('고수 없음');
    expect(rollNpcGear(5, n, content)).toEqual(n.gear);
  });

  it('장비는 전투에 그대로 반영되고, 쓰러뜨리면 그 장비를 거둔다', () => {
    const s = game(2);
    const n = s.npcs.find((x) => x.gear.length >= 2);
    if (!n) throw new Error('장비 찬 인물 없음');
    const foe = npcFoe(n, content);
    expect(foe.gear).toEqual(n.gear);
    expect(foe.description).toContain('쥐고 있다');
    const ctx = new Ctx(s, sure);
    dropFoeGear(ctx, foe);
    for (const id of n.gear) expect(ctx.s.player.inventory.some((x) => x.id === id)).toBe(true);
    expect(ctx.s.record.gearGained.npc).toBe(n.gear.length);
  });

  it('이름 있는 적(데이터)도 차고 있는 장비를 남긴다', () => {
    const ctx = new Ctx(game(1), sure);
    const foe = enemyFoe(getEnemy(content, 'bandit_king'));
    expect(foe.gear.length).toBeGreaterThan(0);
    dropFoeGear(ctx, foe);
    expect(ctx.s.record.gearGained.foe).toBe(foe.gear.length);
  });

  it('결투에서 이긴 이는 진 이의 더 좋은 장비를 거둔다', () => {
    const s = game(1);
    const [w, l] = s.npcs;
    if (!w || !l) throw new Error();
    w.gear = ['rusty_sword'];
    l.gear = ['pine_pattern_sword', 'leather_vest'];
    inheritGear(w, l, content);
    expect(w.gear).toEqual(['pine_pattern_sword', 'leather_vest']);
    expect(l.gear).toEqual([]);
  });

  it('상점·무작위 전리품·인물 장비는 경로별로 기록된다', () => {
    const s = game(1);
    s.player.silver = 9999;
    const town = s.world.sites.find((x) => x.kind === 'town');
    if (!town) throw new Error();
    s.player.x = town.x;
    s.player.y = town.y;
    const shop = step(s, { type: 'shop' }, content).messages.join('\n');
    const gearLine = shop.split('\n').findIndex((l) => l.includes('품]'));
    expect(gearLine).toBeGreaterThan(0);
    // 진열 첫 장비의 번호 = 그 줄의 "N." 앞 숫자
    const no = Number(/^\s*(\d+)\./.exec(shop.split('\n')[gearLine] ?? '')?.[1]);
    const after = step(s, { type: 'buy', index: no - 1 }, content).state;
    expect(after.record.gearGained.shop).toBe(1);
  });
});

/** 플레이어 칸에 사부감 낭인을 세운다 */
function withRonin(seed = 4, over: Partial<Npc> = {}): { s: GameState; npc: Npc } {
  const s = game(seed);
  const npc = s.npcs.find((n) => n.factionId === null && realm(n) >= 2);
  if (!npc) throw new Error('낭인 고수 없음');
  Object.assign(
    npc,
    { x: s.player.x, y: s.player.y, relation: b.masterRelation, honor: 0.6 },
    over,
  );
  // 같은 칸의 다른 인물은 치운다 (번호를 0 으로 고정)
  for (const n of s.npcs) if (n !== npc && n.x === s.player.x && n.y === s.player.y) n.x += 1;
  return { s, npc };
}

describe('사사(師事)', () => {
  it('경지가 낮은 이·친분이 얕은 이는 제자를 받지 않는다. 문파 사람은 친분을 더 쌓아야 하고, 그 세력에 밉보였으면 거절한다', () => {
    const shallow = withRonin(4, { relation: 0 });
    const out1 = step(shallow.s, { type: 'apprentice', index: 0 }, content);
    expect(out1.state.player.master).toBeNull();
    expect(out1.messages.join('\n')).toContain('대화');

    const low = withRonin(4);
    low.npc.exp = 0;
    expect(step(low.s, { type: 'apprentice', index: 0 }, content).state.player.master).toBeNull();

    // ◆A: 문파 사람도 스승이 될 수 있다 (친분을 더 쌓아야 한다)
    const near = withRonin(4);
    near.npc.factionId = 'cheongun';
    expect(step(near.s, { type: 'apprentice', index: 0 }, content).state.player.master).toBeNull();
    const sect = withRonin(4, { relation: b.masterRelation + b.masterFactionRelation });
    sect.npc.factionId = 'cheongun';
    expect(step(sect.s, { type: 'apprentice', index: 0 }, content).state.player.master?.npcId).toBe(
      sect.npc.id,
    );
    // 그 세력에 밉보였으면 거절
    const disliked = withRonin(4, { relation: 100 });
    disliked.npc.factionId = 'cheongun';
    disliked.s.factions.find((f) => f.id === 'cheongun')!.playerRep = -10;
    const out3 = step(disliked.s, { type: 'apprentice', index: 0 }, content);
    expect(out3.state.player.master).toBeNull();
    expect(out3.messages.join('\n')).toContain('평판');
  });

  it('제자가 되면 사부의 무공을 익히고, 사부에게는 성향이 반대인 원수가 있다', () => {
    const { s, npc } = withRonin();
    const out = step(s, { type: 'apprentice', index: 0 }, content);
    const m = out.state.player.master;
    expect(m?.npcId).toBe(npc.id);
    expect(out.state.player.arts.some((a) => a.id === npc.artId)).toBe(true);
    const enemy = out.state.npcs.find((n) => n.id === m?.enemyNpcId);
    expect(enemy).toBeTruthy();
    expect((enemy?.honor ?? 0) * npc.honor).toBeLessThan(0);
    expect(enemy?.exp ?? Infinity).toBeLessThan(npc.exp);
    expect(out.messages.join('\n')).toContain('사부의 원수');
  });

  it('가르침은 balance.masterLessonDays 마다 한 번, 사부는 거처를 떠나지 않는다', () => {
    const { s } = withRonin();
    const ctx = ctxOf(step(s, { type: 'apprentice', index: 0 }, content).state);
    const m = ctx.s.player.master;
    if (!m) throw new Error();
    expect(lessonReady(ctx)).toBe(true);
    const insight = ctx.s.player.insight;
    masterCmd(ctx);
    expect(m.lessons).toBe(1);
    expect(ctx.s.player.insight).toBe(insight + b.masterLessonInsight);
    expect(lessonReady(ctx)).toBe(false);
    masterCmd(ctx);
    expect(m.lessons).toBe(1);
    const teacher = ctx.s.npcs.find((n) => n.id === m.npcId);
    const pos = { x: teacher?.x, y: teacher?.y };
    for (let d = 0; d < b.masterLessonDays; d++) {
      ctx.s.day += 1;
      dailyTick(ctx);
    }
    expect({ x: teacher?.x, y: teacher?.y }).toEqual(pos);
    if (teacher?.alive) {
      expect(lessonReady(ctx)).toBe(true);
      masterCmd(ctx);
      expect(m.lessons).toBe(2);
    }
  });

  it('사부의 원수를 갚으면 명성, 사부께 알리면 비전을 전수받는다', () => {
    const { s } = withRonin();
    const ctx = ctxOf(step(s, { type: 'apprentice', index: 0 }, content).state);
    const m = ctx.s.player.master;
    if (!m?.enemyNpcId) throw new Error();
    const fame = ctx.s.player.fame;
    const arts = ctx.s.player.arts.length;
    onMasterKill(ctx, m.enemyNpcId);
    expect(m.avenged).toBe(true);
    expect(ctx.s.player.fame).toBe(fame + b.masterAvengeFame);
    masterCmd(ctx);
    expect(m.secretTaught).toBe(true);
    expect(ctx.s.player.arts.length).toBe(arts + 1);
  });

  it('사부가 강호에서 쓰러지면 그 손이 원수가 되고, 비보가 전해진다', () => {
    const { s } = withRonin();
    const ctx = ctxOf(step(s, { type: 'apprentice', index: 0 }, content).state);
    const m = ctx.s.player.master;
    const teacher = ctx.s.npcs.find((n) => n.id === m?.npcId);
    const killer = ctx.s.npcs.find((n) => n.alive && n.id !== m?.npcId && n.id !== m?.enemyNpcId);
    if (!m || !teacher || !killer) throw new Error();
    teacher.alive = false;
    onNpcSlain(ctx, teacher, killer);
    expect(m.enemyNpcId).toBe(killer.id);
    expect(ctx.out.join('\n')).toContain('비보');
    masterCmd(ctx);
    expect(ctx.out.at(-2)).toContain('세상을 떠났다');
  });

  it('사부를 제 손으로 베면 패륜: 사제 관계가 끊기고 성향·악명이 무너진다', () => {
    const { s, npc } = withRonin();
    const ctx = ctxOf(step(s, { type: 'apprentice', index: 0 }, content).state);
    const virtue = ctx.s.player.virtue;
    onMasterKill(ctx, npc.id);
    expect(ctx.s.player.master).toBeNull();
    expect(ctx.s.player.virtue).toBe(Math.max(-100, virtue - 30));
    expect(ctx.s.player.infamy).toBeGreaterThanOrEqual(10);
  });
});

describe('전생 무덤의 원수', () => {
  const killer: Foe = { ...enemyFoe(getEnemy(content, 'nokrim_thug')), name: '원수 녹림도' };

  function graveGame(): GameState {
    const setup = emptySetup();
    setup.legends = [
      {
        name: '전생검객',
        endingId: 'death',
        backgroundId: 'farmer_son',
        realmId: 'third_rate',
        exp: 40,
        artId: null,
        killer,
        livesAgo: 1,
      },
    ];
    const s = newGame(11, '후생', 'farmer_son', content, setup);
    const g = s.legends[0];
    if (g?.x == null || g.y == null) throw new Error('무덤 없음');
    s.player.x = g.x;
    s.player.y = g.y;
    return s;
  }

  it('죽인 상대가 계승 기록에 남고, 다음 생애의 무덤에서 기다린다', () => {
    const s = graveGame();
    expect(s.legends[0]?.killer?.name).toBe('원수 녹림도');
    const ctx = ctxOf(s);
    expect(checkGrave(ctx)).toBe(true);
    expect(ctx.s.status).toBe('combat');
    expect(ctx.s.combat?.revenge).toBe(0);
    expect(ctx.s.legends[0]?.found).toBe(false); // 원수를 갚기 전에는 유품에 손이 닿지 않는다
    expect(ctx.out.join('\n')).toContain('전생검객');
  });

  it('원수를 쓰러뜨리면 한이 풀리고 명성과 유품을 얻는다', () => {
    const s = graveGame();
    const ctx = ctxOf(s);
    checkGrave(ctx);
    const fame = ctx.s.player.fame;
    ctx.s.player.hp = 9999;
    if (ctx.s.combat) ctx.s.combat.enemies[0].hp = 1;
    playerAttack(ctx, 0);
    for (let i = 0; i < 50 && ctx.s.status === 'combat'; i++) {
      if (ctx.s.combat) ctx.s.combat.enemies[0].hp = 1;
      playerAttack(ctx, 0);
    }
    expect(ctx.s.status).toBe('exploring');
    const l = ctx.s.legends[0];
    expect(l?.avenged).toBe(true);
    expect(l?.found).toBe(true);
    expect(ctx.s.player.fame).toBeGreaterThanOrEqual(fame + b.revengeFame);
    // 다시 와도 원수는 없다
    avengeGrave(ctx, 0);
    expect(ctx.s.player.fame).toBeLessThan(fame + b.revengeFame * 2 + 1);
  });

  it('전투에서 죽으면 그 상대가 기록되고, 옛 계승 기록(원수 없음)도 읽힌다', () => {
    const ctx = ctxOf(game(1));
    startCombat(ctx, enemyFoe(getEnemy(content, 'snow_beast')));
    let s = ctx.commit();
    for (let i = 0; i < 200 && s.status === 'combat'; i++) {
      s.player.hp = 1;
      s = step(s, { type: 'defend' }, content).state;
    }
    expect(s.status).toBe('dead');
    expect(s.record.killer?.name).toBe('설산 백호');
    expect(lifeRecord(s, content).killer?.name).toBe('설산 백호');
    const old = {
      version: 1,
      points: 0,
      lives: [{ ...lifeRecord(s, content), killer: undefined }],
    };
    expect(parseLegacy(JSON.stringify(old)).lives[0]?.killer).toBeNull();
  });
});
