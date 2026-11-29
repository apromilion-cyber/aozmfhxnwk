import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { styleScore, synergyMultiplier } from '../src/engine/character.js';
import { matchup, playerAttack, playerStunned, resolveAttack } from '../src/engine/combat.js';
import { npcFoe } from '../src/engine/npc.js';
import { step } from '../src/engine/step.js';
import { Rng } from '../src/core/rng.js';
import { content, ctxOf, game, inCombat } from './helpers/fixtures.js';

const b = content.balance;

describe('무공 데이터', () => {
  it('30종 이상, 공격 5계열·보조 2계열이 모두 있다', () => {
    expect(content.martialArts.length).toBeGreaterThanOrEqual(30);
    const styles = new Set(content.martialArts.map((a) => a.style));
    for (const st of ['검법', '도법', '권장', '창법', '암기', '신법', '내공'] as const)
      expect(styles.has(st)).toBe(true);
  });

  it('공격 계열 상성은 서로 물리는 순환이다 (각 계열이 하나를 이기고 하나에 진다)', () => {
    const attack = ['검법', '도법', '권장', '창법', '암기'] as const;
    for (const st of attack) {
      expect(content.styleMatchups[st]).toHaveLength(1);
      const beatenBy = attack.filter((o) => content.styleMatchups[o]?.includes(st));
      expect(beatenBy).toHaveLength(1);
    }
  });
});

describe('상성(자세)', () => {
  it('자세가 없으면 1, 상극이면 강해지고 피상극이면 약해진다', () => {
    expect(matchup(content, '권장', null)).toBe(1);
    expect(matchup(content, '권장', '도법')).toBe(b.counterMultiplier);
    expect(matchup(content, '도법', '권장')).toBe(b.counteredMultiplier);
    expect(matchup(content, '권장', '검법')).toBe(1);
  });

  it('배율은 피해량에 반영된다 (같은 난수에서 상극 > 중립 > 피상극)', () => {
    const art = getArt(content, 'samjae_geom');
    const base = {
      attacker: { str: 8, agi: 30, con: 5, wis: 5 },
      defender: { str: 5, agi: 1, con: 0, wis: 5 },
      defenderEvasion: 0,
      art,
      stage: 3,
      defending: false,
    };
    const dmg = (m: number) => resolveAttack(b, new Rng(42), { ...base, multiplier: m }).damage;
    expect(dmg(1.2)).toBeGreaterThan(dmg(1));
    expect(dmg(1)).toBeGreaterThan(dmg(0.9));
  });

  it('공격하면 내 자세가 그 계열이 되고, 상대도 자세를 잡는다', () => {
    const r = step(inCombat('nokrim_thug'), { type: 'attack', index: 0 }, content);
    if (r.state.combat) {
      expect(r.state.combat.allies[0].stance).toBe('권장');
      expect(r.state.combat.enemies[0].stance).toBe('도법');
    }
  });

  it('상대 자세가 보이면 초식 목록에 유불리가 표시된다', () => {
    const s = inCombat('nokrim_thug');
    s.combat!.enemies[0].stance = '도법';
    const r = step(s, { type: 'look' }, content);
    expect(r.messages.join('\n')).toMatch(/태조장권▲/);
  });
});

describe('연계(synergy)', () => {
  it('신법 성취가 쌓일수록 청운유수검의 위력이 오른다', () => {
    const s = game(1);
    const art = getArt(content, 'cheongun_geom');
    s.player.arts = [{ id: 'cheongun_geom', stage: 1, exp: 0 }];
    const without = synergyMultiplier(s.player, content, art);
    s.player.arts.push({ id: 'yeonhwa_bo', stage: 5, exp: 0 });
    expect(without).toBe(1);
    expect(synergyMultiplier(s.player, content, art)).toBeCloseTo(
      1 + 0.03 * styleScore(s.player, content, '신법'),
    );
    expect(styleScore(s.player, content, '신법')).toBeCloseTo(5 * (1 + b.passiveTierWeight));
  });
});

describe('타격 효과', () => {
  it('출혈은 라운드가 끝날 때마다 피해를 주고 정해진 라운드 뒤 멎는다', () => {
    let s = inCombat('wild_dog');
    s.combat!.enemies[0].status = { bleed: b.bleedRounds, bleedDmg: 3, stunned: false };
    s.combat!.enemies[0].hp = 999;
    s.player.hp = 999;
    for (let i = 0; i < b.bleedRounds; i++) {
      const before = s.combat!.enemies[0].hp;
      s = step(s, { type: 'defend' }, content).state;
      expect(s.combat!.enemies[0].hp).toBe(before - 3);
    }
    expect(s.combat!.enemies[0].status.bleed).toBe(0);
    const before = s.combat!.enemies[0].hp;
    s = step(s, { type: 'defend' }, content).state;
    expect(s.combat!.enemies[0].hp).toBe(before);
  });

  it('기절한 플레이어는 한 번 행동을 잃는다', () => {
    const s = inCombat('wild_dog');
    s.combat!.allies[0].status.stunned = true;
    const ctx = ctxOf(s);
    expect(playerStunned(ctx)).toBe(true);
    expect(ctx.s.combat?.allies[0].status.stunned ?? false).toBe(false);
    expect(playerStunned(ctx)).toBe(false);
  });

  it('기절한 상대는 차례를 건너뛴다', () => {
    const s = inCombat('wild_dog');
    s.combat!.enemies[0].status.stunned = true;
    s.combat!.enemies[0].hp = 999;
    const hp = s.player.hp;
    const ctx = ctxOf(s);
    playerAttack(ctx, 0);
    expect(ctx.s.player.hp).toBe(hp);
  });

  it('내상을 입히는 초식에 맞으면 내상이 쌓인다', () => {
    let s = inCombat('black_assassin');
    s.player.hp = 9999;
    for (let i = 0; i < 40 && s.player.injury === 0 && s.status === 'combat'; i++) {
      s.combat!.enemies[0].hp = 999;
      s.combat!.enemies[0].internalEnergy = 999; // 계속 흑살장을 쓰게
      s = step(s, { type: 'defend' }, content).state;
    }
    expect(s.player.injury).toBeGreaterThan(0);
  });
});

describe('NPC 무공', () => {
  it('고수 NPC 는 소속 세력의 상승 무공도 펼친다', () => {
    const s = game(1);
    const npc = s.npcs.find((n) => n.factionId === 'cheongun')!;
    npc.artId = 'samjae_geom';
    npc.exp = 0;
    expect(npcFoe(npc, content).arts).not.toContain('cheongun_geom');
    const low = npcFoe(npc, content).arts.length;
    npc.exp = 600;
    expect(npcFoe(npc, content).arts.length).toBeGreaterThan(low);
    expect(npcFoe(npc, content).arts).toContain('cheongun_geom');
  });
});
