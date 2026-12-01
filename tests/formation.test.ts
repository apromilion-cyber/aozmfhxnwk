import { describe, expect, it } from 'vitest';
import { parseContent } from '../src/content/load.js';
import { type Formation } from '../src/content/schema.js';
import { Rng } from '../src/core/rng.js';
import { startCombat } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { deserialize, serialize } from '../src/engine/save.js';
import type { Foe } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { forReader } from '../src/ui/display.js';
import { content, game } from './helpers/fixtures.js';

const certain = {
  ...content,
  balance: {
    ...content.balance,
    minHitChance: 1,
    maxHitChance: 1,
    damageVariance: 0,
    critChance: 0,
  },
};
const encirclement = {
  name: '고갯길 포위진',
  kind: 'encirclement',
  anchor: 2,
  powerMultiplier: 1.5,
} satisfies Formation;
const rotation = {
  name: '차륜진',
  kind: 'rotation',
  anchor: 2,
  powerMultiplier: 0.5,
} satisfies Formation;
const foe: Foe = {
  name: '산적',
  description: '맨손의 산적이다.',
  maxHp: 500,
  internalEnergy: 0,
  arts: ['bare_hand'],
  artStage: 1,
  stats: { str: 12, agi: 1, con: 1, wis: 1 },
  gear: [],
  exp: 0,
  silver: [0, 0],
  factionId: null,
  npcId: null,
};

function fight(formation?: Formation, companionCount = 0, attackers = 2) {
  const s = game();
  s.player.arts = [];
  const ctx = new Ctx(s, certain);
  s.player.companions = s.npcs
    .filter((npc) => npc.alive)
    .slice(0, companionCount)
    .map((npc) => ({ npcId: npc.id, loyalty: 100 }));
  startCombat(ctx, foe, {
    reinforcements: Array.from({ length: attackers - 1 }, () => foe),
    ...(formation ? { formation } : {}),
  });
  const [, ...allies] = s.combat!.allies;
  for (const ally of allies) {
    ally.snapshot.arts = ['nokrim_do'];
    ally.internalEnergy = 10;
  }
  return ctx.commit();
}

const attackSecond = parseCommand('공격 2 1')!;
const defend = parseCommand('방어')!;

describe('M16.4 적 진법', () => {
  it('적이 둘 미만이거나 중심 번호가 범위를 벗어난 인카운터를 거부한다', () => {
    const encounter = {
      id: 'formation_test',
      kind: 'combat',
      minDanger: 4,
      maxDanger: 6,
      weight: 1,
      text: ['가', '나', '다'],
      enemyId: 'nokrim_thug',
    };
    expect(() =>
      parseContent({ ...content, encounters: [{ ...encounter, formation: encirclement }] }),
    ).toThrow(/encounters\.formation_test\.formation/);
    expect(() =>
      parseContent({
        ...content,
        encounters: [
          {
            ...encounter,
            reinforcements: ['mountain_dart_thrower'],
            formation: { ...encirclement, anchor: 3 },
          },
        ],
      }),
    ).toThrow(/encounters\.formation_test\.formation/);
  });

  it('포위진은 주인공과 동료가 받는 피해를 높이고, 활성 상태를 저장하며 봇도 중심을 겨눈다', () => {
    const s = fight(encirclement, 1);
    const loaded = deserialize(serialize(s), certain);
    expect(loaded).toEqual(s);
    const action = heuristicCommand(loaded, certain, new Rng(1), {
      voluntaryEnds: false,
      fleeDeadly: 0,
    });
    expect(action).toEqual({ type: 'attack', index: 0, target: 1 });
    const active = step(loaded, defend, certain);
    expect(active).toEqual(step(s, defend, certain));
    const plain = step(fight(undefined, 1), defend, certain);
    expect(active.state.player.hp).toBeLessThan(plain.state.player.hp);
    expect(active.state.combat!.allies[1]!.hp).toBeLessThan(plain.state.combat!.allies[1]!.hp);
    const look = step(loaded, { type: 'look' }, certain);
    expect(look.messages.map(forReader).join('\n')).toContain('진의 중심은 적 2번 산적');
  });

  it('차륜진은 주인공과 동료의 피해를 낮추며 중심을 쓰러뜨리면 바로 풀린다', () => {
    const s = fight(rotation, 1, 3);
    const guarded = step(s, attackSecond, certain);
    const plain = step(fight(undefined, 1, 3), attackSecond, certain);
    expect(guarded.state.combat!.enemies[1]!.hp).toBeGreaterThan(
      plain.state.combat!.enemies[1]!.hp,
    );
    const alone = step(fight(rotation, 0, 3), attackSecond, certain);
    const unguardedAlone = step(fight(undefined, 0, 3), attackSecond, certain);
    const combinedDamage =
      alone.state.combat!.enemies[1]!.hp - guarded.state.combat!.enemies[1]!.hp;
    const plainAllyDamage =
      unguardedAlone.state.combat!.enemies[1]!.hp - plain.state.combat!.enemies[1]!.hp;
    expect(combinedDamage).toBeLessThan(plainAllyDamage);

    s.combat!.enemies[1]!.hp = 1;
    const broken = step(s, attackSecond, certain);
    expect(broken.state.combat!.enemies.filter((enemy) => enemy.hp > 0)).toHaveLength(2);
    expect(broken.messages.join('\n')).toContain(rotation.name);
    expect(deserialize(serialize(broken.state), certain).combat?.formation).toBeUndefined();
  });

  it('차륜진에서 번호 순으로 한 명씩 공격하고 다음 차례를 알린다', () => {
    const s = fight(rotation);
    const first = step(s, defend, certain);
    expect(first.state.combat!.enemies.map((enemy) => enemy.stance)).toEqual(['권장', null]);
    expect(first.messages.map(forReader).join('\n')).toContain('지금은 적 2번 산적이 나선다');
    const second = step(first.state, defend, certain);
    expect(second.state.combat!.enemies.map((enemy) => enemy.stance)).toEqual(['권장', '권장']);
    expect(second.messages.map(forReader).join('\n')).toContain('지금은 적 1번 산적이 나선다');
  });

  it('중심이 기절하면 반격 전에 진이 풀리고, 출혈로 적이 하나만 남아도 풀린다', () => {
    const stunned = {
      ...certain,
      martialArts: certain.martialArts.map((art) =>
        art.id === 'bare_hand'
          ? { ...art, onHit: { status: 'stun' as const, chance: 1, power: 1 } }
          : art,
      ),
    };
    const s = fight(encirclement);
    const interrupted = step(s, attackSecond, stunned);
    expect(interrupted.state.combat?.formation).toBeUndefined();
    expect(interrupted.state.player.hp).toBe(step(fight(), attackSecond, stunned).state.player.hp);
    expect(interrupted.state.combat!.enemies[1]!.hp).toBeGreaterThan(0);

    const other = s.combat!.enemies[0];
    other.hp = 1;
    other.status = { bleed: 1, bleedDmg: 1, stunned: false };
    const bled = step(s, defend, certain);
    expect(bled.state.combat!.enemies[0].hp).toBe(0);
    expect(bled.state.combat?.formation).toBeUndefined();
  });
});

describe('M16.4 동료 협공', () => {
  it('다른 계열 동료 한 명만 지정한 적에게 후속타를 더 강하게 넣는다', () => {
    const s = fight(undefined, 2);
    const result = step(s, attackSecond, certain);
    const regularPower = {
      ...certain,
      balance: {
        ...certain.balance,
        companions: { ...certain.balance.companions, followUpMultiplier: 1 },
      },
    };
    const compare = step(s, attackSecond, regularPower);
    expect(result).toEqual(step(s, attackSecond, certain));
    expect(result.state.combat!.enemies[1]!.hp).toBeLessThan(compare.state.combat!.enemies[1]!.hp);
    expect(result.state.combat!.enemies[0].hp).toBe(compare.state.combat!.enemies[0].hp);
    const lines = result.messages.map(forReader).filter((line) => line?.includes('협공'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('동료 1번');
    expect(lines[0]).toContain('적 2번');
  });

  it('공격 실패, 기절 또는 같은 계열이면 협공이 일어나지 않는다', () => {
    const s = fight(undefined, 1);
    const misses = {
      ...certain,
      balance: { ...certain.balance, minHitChance: 0, maxHitChance: 0 },
    };
    const missed = step(s, attackSecond, misses);
    expect(missed.state.combat!.enemies[1]!.hp).toBe(foe.maxHp);

    const ally = s.combat!.allies[1]!;
    ally.status.stunned = true;
    const stunned = step(s, attackSecond, certain);
    ally.status.stunned = false;
    ally.snapshot.arts = ['bare_hand'];
    const sameStyle = step(s, attackSecond, certain);
    expect(stunned.state.combat!.enemies[1]!.hp).toBe(sameStyle.state.combat!.enemies[1]!.hp);
    for (const result of [missed, stunned, sameStyle])
      expect(result.messages.some((line) => line.includes('협공'))).toBe(false);
  });
});
