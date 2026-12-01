import { describe, expect, it } from 'vitest';
import { parseContent } from '../src/content/load.js';
import { getArt, getEnemy } from '../src/content/lookup.js';
import { Rng } from '../src/core/rng.js';
import { enemyFoe, startCombat } from '../src/engine/combat.js';
import { Ctx } from '../src/engine/context.js';
import { preparedSpecial } from '../src/engine/enemy-pattern.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { forReader } from '../src/ui/display.js';
import { content, game } from './helpers/fixtures.js';

const sample = getEnemy(content, 'aurora_swordsman');
const specialArt = getArt(content, 'ilseom_geom');
const certain = {
  ...content,
  balance: {
    ...content.balance,
    minHitChance: 1,
    maxHitChance: 1,
    critChance: 0,
    damageVariance: 0,
  },
  martialArts: content.martialArts.map((art) =>
    art.onHit ? { ...art, onHit: { ...art.onHit, chance: 0 } } : art,
  ),
};
const defend = { type: 'defend' } as const;
const look = { type: 'look' } as const;

function fight(hp: number) {
  const s = game();
  const ctx = new Ctx(s, certain);
  s.player.hp = 200;
  s.player.arts = [];
  startCombat(ctx, enemyFoe(sample));
  s.combat!.enemies[0].hp = hp;
  return ctx.commit();
}

describe('M16.5 고수 패턴', () => {
  it('기혈이 절반을 넘으면 기본 초식을 쓰고 경계값부터 연우검을 쓴다', () => {
    const half = sample.hp / 2;
    const high = step(fight(half + 1), defend, certain);
    const low = step(fight(half), defend, certain);
    expect(high.state.combat!.enemies[0].internalEnergy).toBe(
      sample.internalEnergy - getArt(content, 'hanseol_geom').internalCost,
    );
    expect(low.state.combat!.enemies[0].internalEnergy).toBe(
      sample.internalEnergy - getArt(content, 'yeonu_geom').internalCost,
    );
    expect(high.messages.join('\n')).not.toContain('큰 초식 예고');
    expect(low.state.combat?.round).toBe(2);
    expect(low.messages.map(forReader).join('\n')).toMatch(/큰 초식 예고.*다음 라운드.*일섬검/);
    expect(low.messages.filter((line) => line.includes(specialArt.name))).toHaveLength(1);
  });

  it('저장·재개와 보기 뒤에도 예고한 초식만 다음 라운드에 한 번 펼친다', () => {
    const s = fight(sample.hp / 2);
    const first = step(s, defend, certain);
    expect(step(s, defend, certain)).toEqual(first);
    const loaded = deserialize(serialize(first.state), certain);
    expect(loaded).toEqual(first.state);
    const viewed = step(loaded, look, certain);
    expect(viewed.state).toEqual(loaded);
    expect(viewed.messages.map(forReader).join('\n')).toMatch(/큰 초식 예고.*이번 라운드.*일섬검/);
    expect(heuristicCommand(loaded, certain, new Rng(1))).toEqual(defend);

    const second = step(viewed.state, defend, certain);
    const before = loaded.combat!.enemies[0].internalEnergy;
    const after = second.state.combat!.enemies[0].internalEnergy;
    expect(before - after).toBe(specialArt.internalCost);
    expect(second.messages.some((line) => line.includes(specialArt.name))).toBe(true);
    expect(second.messages.some((line) => line.includes('큰 초식 예고'))).toBe(false);
    const third = step(second.state, defend, certain);
    expect(third.messages.some((line) => line.includes(specialArt.name))).toBe(false);
  });

  it('큰 초식의 예고를 보고 방어하면 피해가 줄어든다', () => {
    const first = step(fight(sample.hp / 2 + 1), { type: 'attack', index: 0 }, certain);
    const warned = first.state;
    expect(warned.combat!.enemies[0].hp).toBeLessThanOrEqual(sample.hp / 2);
    expect(first.messages.filter((line) => line.includes(specialArt.name))).toHaveLength(1);
    const exposed = step(warned, { type: 'attack', index: 0 }, certain);
    const blocked = step(warned, defend, certain);
    expect(blocked.state.player.hp).toBeGreaterThan(exposed.state.player.hp);
  });

  it('주인공이 기절해 있으면 대응할 수 있는 라운드가 올 때까지 예고를 미룬다', () => {
    const s = fight(sample.hp / 2);
    const enemy = s.combat!.enemies[0];
    enemy.snapshot.phases![0]!.arts = ['hanseol_geom'];
    const stunning = {
      ...certain,
      martialArts: certain.martialArts.map((art) =>
        art.id === 'hanseol_geom' && art.onHit
          ? { ...art, onHit: { ...art.onHit, chance: 1 } }
          : art,
      ),
    };
    const first = step(s, defend, stunning);
    expect(first.state.combat!.allies[0].status.stunned).toBe(true);
    expect(first.messages.join('\n')).not.toContain(specialArt.name);
    const second = step(first.state, defend, certain);
    expect(second.state.combat!.allies[0].status.stunned).toBe(false);
    expect(second.messages.map(forReader).join('\n')).toMatch(/예고.*다음 라운드.*일섬검/);
  });

  it('차륜진에서 공격 순서가 바뀌면 오래된 예고를 다음 라운드로 넘기지 않는다', () => {
    const s = game();
    s.player.arts = [];
    s.player.hp = 200;
    const ordinary = enemyFoe(getEnemy(content, 'nokrim_thug'));
    const ctx = new Ctx(s, certain);
    startCombat(
      ctx,
      { ...ordinary, maxHp: 1 },
      {
        reinforcements: [enemyFoe(sample), ordinary],
        formation: { kind: 'rotation', name: '차륜진', anchor: 3, powerMultiplier: 0.5 },
      },
    );
    s.combat!.enemies[1]!.hp = sample.hp / 2;
    const first = step(ctx.commit(), defend, certain);
    expect(first.messages.map(forReader).join('\n')).toMatch(/예고.*다음 라운드.*일섬검/);
    const second = step(first.state, { type: 'attack', index: 0, target: 0 }, certain);
    expect(second.state.combat!.enemies[0].hp).toBe(0);
    expect(second.state.combat!.enemies[1]!.internalEnergy).toBe(sample.internalEnergy);
    expect(second.state.combat!.enemies[1]!.special?.round).toBeUndefined();
    const third = step(second.state, defend, certain);
    expect(third.messages.join('\n')).not.toContain(specialArt.name);
  });

  it('예고 뒤 기절시키면 초식이 끊기고 내력을 쓰지 않는다', () => {
    const warned = step(fight(75), defend, certain).state;
    const stun = {
      ...certain,
      martialArts: certain.martialArts.map((art) =>
        art.id === 'bare_hand'
          ? { ...art, onHit: { status: 'stun' as const, chance: 1, power: 1 } }
          : art,
      ),
    };
    const interrupted = step(warned, { type: 'attack', index: 0 }, stun);
    expect(interrupted.state.combat!.enemies[0].internalEnergy).toBe(
      warned.combat!.enemies[0].internalEnergy,
    );
    expect(interrupted.state.player.hp).toBe(warned.player.hp);
    expect(interrupted.messages.join('\n')).toContain(specialArt.name);
    expect(preparedSpecial(interrupted.state.combat!.enemies[0], 3)).toBeUndefined();
    expect(step(interrupted.state, defend, certain).messages.join('\n')).not.toContain(
      specialArt.name,
    );
  });

  it('동료를 공격하는 적도 먼저 예고하고 다음 라운드에 큰 초식을 쓴다', () => {
    const s = game();
    s.player.hp = 200;
    s.player.companions.push({ npcId: s.npcs.find((npc) => npc.alive)!.id, loyalty: 100 });
    const ctx = new Ctx(s, certain);
    const ordinary = { ...enemyFoe(getEnemy(content, 'nokrim_thug')), maxHp: 600 };
    startCombat(ctx, ordinary, { reinforcements: [enemyFoe(sample)] });
    s.combat!.enemies[1]!.hp = 75;
    const ally = s.combat!.allies[1]!;
    ally.hp = 200;
    const first = step(ctx.commit(), defend, certain);
    expect(first.messages.map(forReader).join('\n')).toMatch(/큰 초식 예고.*적 2번.*일섬검/);
    const second = step(first.state, defend, certain);
    expect(
      second.messages.some((line) => line.includes('동료 1번') && line.includes(specialArt.name)),
    ).toBe(true);
    expect(second.state.combat!.enemies[1]!.internalEnergy).toBe(
      first.state.combat!.enemies[1]!.internalEnergy - specialArt.internalCost,
    );
  });

  it('일반 초식과 겹치거나 공격할 수 없는 큰 초식 및 역순 단계는 검증에서 거부한다', () => {
    const phase = sample.phases![0]!;
    const withPhases = (phases: unknown[]) =>
      parseContent({
        ...content,
        enemies: content.enemies.map((enemy) =>
          enemy.id === sample.id ? { ...enemy, phases } : enemy,
        ),
      });
    expect(() =>
      withPhases([{ ...phase, special: { ...phase.special, artId: 'yeonu_geom' } }]),
    ).toThrow(/평상시 초식과 겹칩니다/);
    expect(() =>
      withPhases([{ ...phase, special: { ...phase.special, artId: 'unknown' } }]),
    ).toThrow(/사용할 수 있는 공격 초식/);
    expect(() => withPhases([phase, { ...phase, hpAtMost: 60 }])).toThrow(/높은 값부터/);
  });
});
