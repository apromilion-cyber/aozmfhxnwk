import { describe, expect, it } from 'vitest';
import { getItem } from '../src/content/lookup.js';
import {
  armorValue,
  effectiveStats,
  evasion,
  maxInternal,
  weaponBonus,
} from '../src/engine/character.js';
import { resolveAttack } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { dropGear, foeTier, isGear, parseSlot, shopStock } from '../src/engine/equipment.js';
import { MIGRATIONS } from '../src/engine/migrations.js';
import { step } from '../src/engine/step.js';
import { Rng } from '../src/core/rng.js';
import type { GameState } from '../src/engine/state.js';
import { content, ctxOf, game, inCombat } from './helpers/fixtures.js';

const give = (s: GameState, id: string) => s.player.inventory.push({ id, qty: 1 });
const invIndex = (s: GameState, id: string) => s.player.inventory.findIndex((x) => x.id === id);
const run = (s: GameState, input: string) => {
  const cmd = parseCommand(input);
  if (!cmd) throw new Error(input);
  return step(s, cmd, content);
};

function inTown(): GameState {
  const s = game(1);
  const town = s.world.sites.find((x) => x.kind === 'town');
  if (!town) throw new Error('no town');
  s.player.x = town.x;
  s.player.y = town.y;
  return s;
}

describe('장비 데이터', () => {
  it('아이템 40종 이상, 장비는 슬롯마다 등급 1~5가 모두 있다', () => {
    expect(content.items.length).toBeGreaterThanOrEqual(40);
    for (const kind of ['weapon', 'armor', 'trinket'] as const)
      for (let t = 1; t <= 5; t++)
        expect(
          content.items.some((i) => i.kind === kind && i.tier === t),
          `${kind} ${t}품`,
        ).toBe(true);
  });

  it('상점에서 팔지 않는 소모품은 기연으로 얻을 수 있다 (장비는 전리품으로 모두 나온다)', () => {
    const fromFortune = new Set(
      content.fortunes.flatMap((f) =>
        Object.values(f.nodes).flatMap((n) =>
          n.choices.flatMap((ch) =>
            [ch.success, ch.failure].flatMap((o) => (o?.item ? [o.item] : [])),
          ),
        ),
      ),
    );
    const orphans = content.items
      .filter((i) => !i.shop && !isGear(i) && !fromFortune.has(i.id))
      .map((i) => i.id);
    expect(orphans).toEqual([]);
  });
});

describe('착용과 해제', () => {
  it('착용하면 능력치·방어·회피·내력이 오르고, 해제하면 돌아온다', () => {
    let s = game(1);
    const before = {
      stats: effectiveStats(s.player, content),
      eva: evasion(s.player, content),
      internal: maxInternal(s.player, content),
    };
    for (const id of ['chain_vest', 'wind_chaser_boots']) give(s, id);
    s = run(s, `착용 ${invIndex(s, 'chain_vest') + 1}`).state;
    s = run(s, `착용 ${invIndex(s, 'wind_chaser_boots') + 1}`).state;
    expect(s.player.equipment).toEqual({
      weapon: null,
      armor: 'chain_vest',
      trinket: 'wind_chaser_boots',
    });
    expect(s.player.inventory.some((x) => x.id === 'chain_vest')).toBe(false);
    expect(armorValue(s.player, content)).toBe(2);
    expect(effectiveStats(s.player, content).con).toBe(before.stats.con + 1);
    expect(effectiveStats(s.player, content).agi).toBe(before.stats.agi + 1);
    expect(evasion(s.player, content)).toBeCloseTo(before.eva + 0.02);

    s = run(s, '해제 장신구').state;
    expect(s.player.equipment.trinket).toBeNull();
    expect(invIndex(s, 'wind_chaser_boots')).toBeGreaterThanOrEqual(0);
    expect(maxInternal(s.player, content)).toBeGreaterThanOrEqual(before.internal);
  });

  it('같은 자리를 갈아 끼우면 이전 장비는 짐으로 돌아간다', () => {
    let s = game(1);
    give(s, 'leather_vest');
    give(s, 'rattan_armor');
    s = run(s, `착용 ${invIndex(s, 'leather_vest') + 1}`).state;
    s = run(s, `사용 ${invIndex(s, 'rattan_armor') + 1}`).state; // 사용도 착용으로
    expect(s.player.equipment.armor).toBe('rattan_armor');
    expect(invIndex(s, 'leather_vest')).toBeGreaterThanOrEqual(0);
  });

  it('소모품은 착용할 수 없고, 전투 중에는 장비를 바꿀 수 없다', () => {
    let s = game(1);
    give(s, 'wound_salve');
    const r = run(s, `착용 ${invIndex(s, 'wound_salve') + 1}`);
    expect(r.state.player.equipment.weapon).toBeNull();
    s = inCombat(content.enemies[0]?.id ?? '');
    give(s, 'rusty_sword');
    const r2 = run(s, `사용 ${invIndex(s, 'rusty_sword') + 1}`);
    expect(r2.state.player.equipment.weapon).toBeNull();
    expect(r2.state.combat?.round).toBe(s.combat?.round); // 턴을 쓰지 않는다
    expect(r2.messages.join('\n')).toContain('장비를 바꿀 수 없다');
  });

  it('슬롯 인자: 이름과 번호', () => {
    expect(parseSlot('무기')).toBe('weapon');
    expect(parseSlot('2')).toBe('armor');
    expect(parseSlot('방어구')).toBe('armor');
    expect(parseSlot('모자')).toBeNull();
  });
});

describe('전투 반영', () => {
  it('무기는 같은 계열 초식에만 위력을 더한다 (계열 없는 무기는 모두)', () => {
    const s = game(1);
    const sword = content.martialArts.find((a) => a.style === '검법');
    const saber = content.martialArts.find((a) => a.style === '도법');
    if (!sword || !saber) throw new Error('arts');
    s.player.equipment.weapon = 'blue_steel_sword';
    expect(weaponBonus(s.player, content, sword)).toBe(3);
    expect(weaponBonus(s.player, content, saber)).toBe(0);
    s.player.equipment.weapon = 'iron_fan';
    expect(weaponBonus(s.player, content, saber)).toBe(2);
  });

  it('무기 위력과 방어구가 피해 공식에 들어간다', () => {
    const art = content.martialArts.find((a) => a.power > 0);
    if (!art) throw new Error('art');
    const base = {
      attacker: { str: 5, agi: 30, con: 5, wis: 5 },
      defender: { str: 5, agi: 0, con: 0, wis: 5 },
      defenderEvasion: 0,
      art,
      stage: 1,
      defending: false,
    };
    const b = { ...content.balance, critChance: 0, damageVariance: 0, maxHitChance: 1 };
    const plain = resolveAttack(b, new Rng(1), base).damage;
    expect(resolveAttack(b, new Rng(1), { ...base, bonus: 4 }).damage).toBe(plain + 4);
    expect(resolveAttack(b, new Rng(1), { ...base, armor: 3 }).damage).toBe(plain - 3);
  });
});

describe('상점·판매·전리품', () => {
  it('진열은 소모품 전부 + 등급 제한 안의 장비 몇 가지, 같은 주에는 같다', () => {
    const s = inTown();
    const ctx = ctxOf(s);
    const town = s.world.sites.find((x) => x.kind === 'town');
    if (!town) throw new Error('town');
    const stock = shopStock(ctx, town);
    expect(stock[0]?.id).toBe('wound_salve');
    const gear = stock.filter(isGear);
    expect(gear.length).toBe(content.balance.shopGearCount);
    expect(gear.every((g) => g.shop && g.tier <= content.balance.shopMaxTier)).toBe(true);
    expect(shopStock(ctxOf(structuredClone(s)), town)).toEqual(stock);
  });

  it('장비를 사고, 되팔면 정가의 일부를 받는다', () => {
    let s = inTown();
    s.player.silver = 1000;
    const town = s.world.sites.find((x) => x.kind === 'town');
    if (!town) throw new Error('town');
    const stock = shopStock(ctxOf(s), town);
    const gi = stock.findIndex(isGear);
    const item = stock[gi];
    if (!item) throw new Error('gear');
    s = run(s, `구매 ${gi + 1}`).state;
    const idx = invIndex(s, item.id);
    expect(idx).toBeGreaterThanOrEqual(0);
    const silver = s.player.silver;
    s = run(s, `판매 ${idx + 1}`).state;
    expect(s.player.silver).toBe(
      silver + Math.floor(getItem(content, item.id).price * content.balance.sellRatio),
    );
  });

  it('적의 강함에 맞는 등급의 장비가 떨어진다', () => {
    const weak = content.enemies.reduce((a, e) => (e.exp < a.exp ? e : a));
    const strong = content.enemies.reduce((a, e) => (e.exp > a.exp ? e : a));
    expect(foeTier({ exp: weak.exp } as never)).toBe(1);
    expect(foeTier({ exp: strong.exp } as never)).toBeGreaterThanOrEqual(4);
    const ctx = ctxOf(game(1));
    let dropped = 0;
    for (let i = 0; i < 200; i++) {
      const before = ctx.s.player.inventory.length;
      dropGear(ctx, { exp: weak.exp, npcId: null, name: weak.name } as never);
      if (ctx.s.player.inventory.length > before) dropped++;
    }
    expect(dropped).toBeGreaterThan(0);
    expect(dropped).toBeLessThan(60);
    expect(ctx.s.player.inventory.every((x) => getItem(content, x.id).tier <= 1)).toBe(true);
  });
});

describe('세이브 v5 → v6', () => {
  it('장비 칸을 빈손으로 채운다', () => {
    const migrate = MIGRATIONS[5];
    if (!migrate) throw new Error('migration');
    const out = migrate({ player: { name: 'x' } }, content) as {
      player: { equipment: unknown };
    };
    expect(out.player.equipment).toEqual({ weapon: null, armor: null, trinket: null });
  });
});
