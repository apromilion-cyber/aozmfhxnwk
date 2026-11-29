import { describe, expect, it } from 'vitest';
import { checkTemplate } from '../src/core/template.js';
import { getEnemy, getRegion } from '../src/content/lookup.js';
import { parseContent } from '../src/content/load.js';
import type { Content, Formation, CombatEncounter } from '../src/content/schema.js';
import { resolveArgName } from '../src/engine/args.js';
import { assessCombatThreat, enemyFoe, startCombat } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { startGroup } from '../src/engine/story-group.js';
import { activeFormation } from '../src/engine/formation.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { Rng } from '../src/core/rng.js';
import { content, game } from './helpers/fixtures.js';

const certain: Content = {
  ...content,
  balance: {
    ...content.balance,
    minHitChance: 1,
    maxHitChance: 1,
    damageVariance: 0,
    critChance: 0,
  },
};
const sample = content.encounters.find((e) => e.id === 'enc_heukrang_samjae')!;
const samjae = content.formations.find((f) => f.id === 'heukrang_samjae')!;
const scout = enemyFoe(getEnemy(content, 'heukrang_scout'));
const thug = enemyFoe(getEnemy(content, 'nokrim_thug'));
const cmd = (text: string) => parseCommand(text)!;
const tough = <T extends { maxHp: number }>(foe: T, hp = 500): T => ({ ...foe, maxHp: hp });

/** 진법을 펼친 무리 전투 (진안 = 1번 척후) */
function formationFight(c: Content = certain, s: GameState = game(), hp = 500) {
  const ctx = new Ctx(s, c);
  startCombat(ctx, tough(scout, hp), {
    reinforcements: [tough(thug, hp), tough(thug, hp)],
    formation: samjae.id,
  });
  return { s: ctx.commit(), out: ctx.out };
}

/** 첫 NPC 를 동료로 들인 생애 */
function withCompanion(seed = 1): GameState {
  const s = game(seed);
  const npc = s.npcs.find((n) => n.alive)!;
  s.player.companions = [{ npcId: npc.id, loyalty: 60 }];
  return s;
}

describe('M16.4 진법', () => {
  it('산악 인카운터가 진법을 펼치며 시작을 알리고 깨는 단서를 준다', () => {
    const s = game();
    const tile = s.world.tiles.findIndex((t) => {
      const danger = getRegion(content, t.regionId).danger;
      return t.terrain === '산악' && danger >= sample.minDanger && danger <= sample.maxDanger;
    });
    expect(tile).toBeGreaterThanOrEqual(0);
    s.player.x = tile % s.world.width;
    s.player.y = Math.floor(tile / s.world.width);
    const ctx = new Ctx(s, { ...content, encounters: [sample] });
    // 무리는 장면에서만 온다 (서사 무리 전투)
    startGroup(ctx, sample as CombatEncounter, 'groupRevenge', { faction: '흑랑채', name: '척후' });
    expect(s.combat?.formation).toEqual({ id: samjae.id, eye: 0, front: 0 });
    const announce = ctx.out.findIndex((line) => line.includes(`진법 【${samjae.name}】`));
    expect(announce).toBeGreaterThanOrEqual(0);
    expect(ctx.out[announce + 2]).toMatch(/깨는 법: 진안은 적 1번 흑랑채 척후다.*권장으로/);
    expect(ctx.out.some((line) => line.startsWith('진법:') && line.includes('진안'))).toBe(true);
  });

  it('진이 서 있는 동안 적의 칼이 무겁고, 진안이 아닌 자는 덜 다친다', () => {
    const { s } = formationFight();
    const plain = (() => {
      const ctx = new Ctx(game(), certain);
      startCombat(ctx, tough(scout), { reinforcements: [tough(thug), tough(thug)] });
      return ctx.commit();
    })();
    // 2번(진안 아님)을 맨손으로 친다: 감싸기로 피해가 줄어든다
    const guarded = step(s, cmd('공격 2 1'), certain).state;
    const open = step(plain, cmd('공격 2 1'), certain).state;
    const dealt = (st: GameState) => 500 - st.combat!.enemies[1]!.hp;
    expect(dealt(guarded)).toBeLessThan(dealt(open));
    // 같은 라운드에 적 셋이 주인공을 친다: 진법 쪽이 더 아프다
    expect(guarded.player.hp).toBeLessThan(open.player.hp);
    expect(activeFormation(certain, guarded.combat)).not.toBeNull();
  });

  it('진안을 깨는 계열(권장)로 맞히면 진이 무너지고 알린다', () => {
    const { s } = formationFight();
    const fist = s.player.arts.findIndex((a) => getArtStyle(a.id) === '권장');
    expect(fist).toBeGreaterThanOrEqual(0);
    const r = step(s, cmd(`공격 1 ${fist + 1}`), certain);
    expect(r.state.combat?.formation).toBeUndefined();
    expect(r.messages.some((m) => m.startsWith('⚑') && m.includes(samjae.name))).toBe(true);
    // 깨진 뒤에는 감싸기가 없다
    expect(r.state.combat!.enemies.length).toBe(3);
  });

  it('진안이 쓰러지면 진이 무너지고, 진안이 아닌 자가 쓰러져도 진은 남는다', () => {
    const { s } = formationFight(certain, game(), 500);
    s.combat!.enemies[1]!.hp = 1;
    s.combat!.enemies[0]!.status.stunned = true;
    const r1 = step(s, cmd('공격 2 1'), certain).state;
    expect(r1.combat!.enemies[1]!.hp).toBe(0);
    expect(r1.combat!.formation).toBeDefined();
    r1.combat!.enemies[0]!.hp = 1;
    const r2 = step(r1, cmd('공격 1 1'), certain).state;
    expect(r2.combat?.formation).toBeUndefined();
  });

  it('진법 전투를 저장하고 불러와도 진이 그대로다', () => {
    const { s } = formationFight();
    const back = deserialize(serialize(s), certain);
    expect(back.combat?.formation).toEqual(s.combat?.formation);
    expect(step(back, cmd('방어'), certain).state).toEqual(step(s, cmd('방어'), certain).state);
  });

  it('위협도는 진법의 타격 배율을 반영해 더 위험하게 본다 (예고 없는 사망 0)', () => {
    const s = game();
    s.player.hp = 40;
    const { s: withFormation } = formationFight(certain, structuredClone(s), 30);
    const ctx = new Ctx(structuredClone(s), certain);
    startCombat(ctx, tough(scout, 30), { reinforcements: [tough(thug, 30), tough(thug, 30)] });
    const order = ['trivial', 'even', 'dangerous', 'deadly'];
    const level = (st: GameState) =>
      order.indexOf(assessCombatThreat(st.player, st.combat!, certain));
    expect(level(withFormation)).toBeGreaterThanOrEqual(level(ctx.commit()));
    // 경고가 감당할 수 없음이 아니면, 한 라운드에 진법의 최대 타격으로 죽지 않는다
    for (let seed = 1; seed <= 20; seed++) {
      const st = game(seed);
      const { s: fight } = formationFight(content, st, 30);
      if (assessCombatThreat(fight.player, fight.combat!, content) === 'deadly') continue;
      expect(step(fight, cmd('방어'), content).state.status).not.toBe('dead');
    }
  });

  it('차륜진: 한 명씩 나서고 쉬는 자는 기혈을 되찾는다', () => {
    const wheel: Formation = {
      ...samjae,
      id: 'test_wheel',
      kind: 'wheel',
      guard: 1,
      regen: 0.1,
      breakStyle: undefined,
      breakCombo: false,
    };
    const c = { ...certain, formations: [...certain.formations, wheel] };
    const ctx = new Ctx(game(), c);
    startCombat(ctx, tough(scout), {
      reinforcements: [tough(thug), tough(thug)],
      formation: 'test_wheel',
    });
    const s = ctx.commit();
    for (const enemy of s.combat!.enemies) enemy.hp = 400;
    const hp = s.player.hp;
    const r = step(s, cmd('방어'), c);
    const after = r.state.combat!;
    // 0번만 쳤다: 쉬던 1·2번은 기혈 10%를 되찾고, 다음 라운드엔 1번이 나선다
    expect(after.enemies.map((e) => e.hp)).toEqual([400, 450, 450]);
    expect(after.formation?.front).toBe(1);
    expect(r.state.player.hp).toBeLessThan(hp);
    // 쉬던 2·3번은 이번 라운드에 치지 않았다 (명단·진법 안내 줄은 뺀다)
    const strikes = r.messages.filter(
      (m) => (m.includes('적 2번') || m.includes('적 3번')) && !/기혈|진법|나선 자/.test(m),
    );
    expect(strikes).toEqual([]);
  });

  it('같은 시드와 명령이면 진법 전투 결과가 같다', () => {
    const run = () => {
      let st = formationFight(content).s;
      for (const text of ['공격 1', '방어', '공격 2', '공격 1 1']) {
        if (st.status !== 'combat') break;
        st = step(st, cmd(text), content).state;
      }
      return st;
    };
    expect(run()).toEqual(run());
  });

  it('잘못된 진법 참조는 데이터 검증에서 걸린다', () => {
    const raw = structuredClone(content) as unknown as {
      encounters: { id: string; formation?: string; reinforcements?: string[] }[];
    };
    const enc = raw.encounters.find((e) => e.id === 'enc_heukrang_samjae')!;
    enc.formation = 'no_such_formation';
    expect(() => parseContent(raw)).toThrow(/formation/);
    enc.formation = 'heukrang_samjae';
    delete enc.reinforcements;
    expect(() => parseContent(raw)).toThrow(/reinforcements/);
  });

  it('진법 문장은 엔진이 넘기는 변수만 쓴다', () => {
    const allowed = { announce: ['name', 'eye'], clue: ['eye', 'style'], broken: ['name', 'eye'] };
    for (const f of content.formations)
      for (const [key, vars] of Object.entries(allowed)) {
        const texts = [f[key as keyof typeof allowed]].flat();
        for (const t of texts) {
          const text = typeof t === 'string' ? t : t.text;
          for (const v of checkTemplate(text)) expect(vars, `${f.id}.${key}: ${v}`).toContain(v);
        }
      }
  });
});

describe('M16.4 협공', () => {
  it('동료가 먼저 같은 적을 치고, 맞히면 위력이 더해지며 내력을 더 쓴다', () => {
    const s = withCompanion();
    const ctx = new Ctx(s, certain);
    startCombat(ctx, tough(thug), { reinforcements: [tough(thug)] });
    const base = ctx.commit();
    base.player.internalEnergy = 50;
    expect(base.combat!.allies.length).toBe(2);
    const solo = step(structuredClone(base), cmd('공격 2 1'), certain);
    const combo = step(structuredClone(base), cmd('협공 2 1'), certain);
    expect(combo.messages.some((m) => m.includes(base.combat!.allies[1]!.snapshot.name))).toBe(
      true,
    );
    const lost = (r: typeof solo) => 500 - r.state.combat!.enemies[1]!.hp;
    expect(lost(combo)).toBeGreaterThan(lost(solo));
    expect(base.player.internalEnergy - combo.state.player.internalEnergy).toBe(
      certain.balance.combo.internalCost,
    );
    // 협공한 라운드에는 동료가 1번 적을 따로 치지 않는다
    expect(combo.state.combat!.enemies[0]!.hp).toBe(500);
  });

  it('동료가 없거나 내력이 모자라면 턴을 쓰지 않고 알린다', () => {
    const ctx = new Ctx(game(), certain);
    startCombat(ctx, tough(thug), { reinforcements: [tough(thug)] });
    const s = ctx.commit();
    const r = step(s, cmd('협공 1'), certain);
    expect(r.messages[0]).toBe('함께 협공할 동료가 없다.');
    expect(r.state.combat!.round).toBe(1);

    const withAlly = withCompanion();
    const ctx2 = new Ctx(withAlly, certain);
    startCombat(ctx2, tough(thug), { reinforcements: [tough(thug)] });
    const s2 = ctx2.commit();
    s2.player.internalEnergy = certain.balance.combo.internalCost - 1;
    const r2 = step(s2, cmd('협공 1 1'), certain);
    expect(r2.messages[0]).toMatch(/내력이 부족해 협공으로/);
    expect(r2.state.combat!.round).toBe(1);
  });

  it('협공으로 진안을 맞히면 진이 무너진다', () => {
    const { s } = formationFight(certain, withCompanion());
    s.player.internalEnergy = 50;
    // 맨손이 아닌 초식으로도 협공이면 깨진다
    const notFist = s.player.arts.findIndex((a) => getArtStyle(a.id) !== '권장');
    const index = notFist >= 0 ? notFist + 1 : 1;
    const r = step(s, cmd(`협공 1 ${index}`), certain);
    expect(r.state.combat?.formation).toBeUndefined();
  });

  it('명령: 협공·co 를 파싱하고 이름을 번호로 바꾼다', () => {
    expect(parseCommand('협공 2 1')).toEqual({ type: 'combo', index: 0, target: 1 });
    expect(parseCommand('co 2')).toEqual({ type: 'combo', index: 1, targetOrArt: true });
    const { s } = formationFight(certain, withCompanion());
    expect(resolveArgName(s, certain, `협공 ${scout.name}`)).toBe('협공 1');
    expect(step(game(), cmd('협공'), certain).messages).toContain('주위에 적이 없다.');
  });

  it('봇은 진안을 노리고 동료가 있으면 협공한다', () => {
    const { s } = formationFight(certain, withCompanion(), 10);
    s.player.internalEnergy = 50;
    const command = heuristicCommand(s, certain, new Rng(1));
    expect(command).toMatchObject({ type: 'combo', target: 0 });
  });
});

function getArtStyle(id: string): string | undefined {
  return content.martialArts.find((a) => a.id === id)?.style;
}
