import { describe, expect, it } from 'vitest';
import { getEnemy, getRegion } from '../src/content/lookup.js';
import { completeArg, resolveArgName } from '../src/engine/args.js';
import { assessCombatThreat, assessThreat, enemyFoe, startCombat } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { rollEncounter } from '../src/engine/encounter.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { forReader } from '../src/ui/display.js';
import { statusBar } from '../src/ui/statusbar.js';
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
const bandit = enemyFoe(getEnemy(content, 'nokrim_thug'));
const thrower = enemyFoe(getEnemy(content, 'mountain_dart_thrower'));
const fight = (cmd: string) => parseCommand(cmd)!;

describe('M16.2 무리 전투', () => {
  it('산악 인카운터가 실제로 적 둘을 부르고, 공격을 받기 전에 둘의 위협을 알린다', () => {
    const sample = content.encounters.find((enc) => enc.id === 'enc_mountain_bandit_group')!;
    const s = game();
    const tile = s.world.tiles.findIndex((t) => {
      const danger = getRegion(content, t.regionId).danger;
      return t.terrain === '산악' && danger >= sample.minDanger && danger <= sample.maxDanger;
    });
    expect(tile).toBeGreaterThanOrEqual(0);
    s.player.x = tile % s.world.width;
    s.player.y = Math.floor(tile / s.world.width);
    const hp = s.player.hp;
    const rng = structuredClone(s.rngs.combat);
    const ctx = new Ctx(s, { ...content, encounters: [sample] });
    expect(rollEncounter(ctx, 1)).toBe(true);
    expect(s.combat?.enemies.map((enemy) => enemy.snapshot.name)).toEqual([
      bandit.name,
      thrower.name,
    ]);
    expect(ctx.out.some((line) => /무리 위협도.*적 2명/.test(line))).toBe(true);
    const opening = ctx.out.map(forReader).join('\n');
    expect(opening).toContain('고갯길 포위진');
    expect(opening).toContain(`진의 중심은 적 2번 ${thrower.name}`);
    expect(opening).toContain('쓰러뜨리거나 기절시키면 진이 깨진다');
    expect(s.player.hp).toBe(hp);
    expect(ctx.commit().rngs.combat).toEqual(rng);
  });

  it('공격 2는 2번 적을 겨누고, 쓰러진 적의 번호와 보상을 저장하고 이어 간다', () => {
    const ctx = new Ctx(game(), certain);
    startCombat(ctx, bandit, { reinforcements: [thrower] });
    const s = ctx.commit();
    const [first, second] = s.combat!.enemies;
    first.status.stunned = true;
    second!.hp = 1;
    expect(completeArg(s, certain, '공격 산')).toContain(`공격 ${thrower.name}`);
    expect(resolveArgName(s, certain, `공격 ${thrower.name}`)).toBe('공격 2');

    const hit = step(s, fight('공격 2'), certain);
    expect(hit.state.status).toBe('combat');
    expect(hit.state.combat!.enemies.map((enemy) => enemy.hp)).toEqual([first.hp, 0]);
    expect(hit.state.record.kills).toBe(s.record.kills + 1);
    expect(
      hit.messages
        .map(forReader)
        .some((line) => line?.includes('적 2번') && line?.includes(s.player.name)),
    ).toBe(true);

    const loaded = deserialize(serialize(hit.state), certain);
    expect(loaded).toEqual(hit.state);
    const invalid = step(loaded, fight('공격 2'), certain);
    expect(invalid.state).toEqual(loaded);
    expect(invalid.messages).toContain('공격할 수 있는 적 번호가 아니다.');
    expect(completeArg(loaded, certain, '공격 산')).toEqual([]);

    loaded.combat!.enemies[0].hp = 1;
    const ended = step(loaded, fight('공격 1 1'), certain).state;
    expect(ended.status).toBe('exploring');
    expect(ended.combat).toBeNull();
    expect(ended.record.kills).toBe(s.record.kills + 2);
  });

  it('한 라운드의 동료와 각 적의 행동 및 낭독 출력을 같은 상태에서 재현한다', () => {
    const s = game();
    const npc = s.npcs.find((n) => n.alive)!;
    s.player.companions.push({ npcId: npc.id, loyalty: 100 });
    const ctx = new Ctx(s, certain);
    startCombat(
      ctx,
      { ...bandit, maxHp: 999 },
      {
        reinforcements: [{ ...thrower, maxHp: 999 }],
      },
    );
    expect(s.combat?.allies[1]?.snapshot.npcId).toBe(npc.id);
    const defend = fight('방어');
    const result = step(s, defend, certain);
    expect(step(s, defend, certain)).toEqual(result);
    const out = result.messages.map(forReader);
    expect(
      out.some(
        (line) =>
          line?.includes(`동료 1번 ${npc.name}`) &&
          line?.includes(`적 1번 ${bandit.name}`) &&
          line?.includes('피해'),
      ),
    ).toBe(true);
    expect(
      out.some(
        (line) =>
          line?.includes(`적 2번 ${thrower.name}`) &&
          line?.includes(`동료 1번 ${npc.name}`) &&
          line?.includes('피해'),
      ),
    ).toBe(true);
    expect(
      out.some(
        (line) =>
          line?.includes(`적 1번 ${bandit.name}`) &&
          line?.includes(s.player.name) &&
          line?.includes('피해'),
      ),
    ).toBe(true);
    expect(result.state.combat?.allies[1]?.hp).toBeLessThan(s.combat!.allies[1]!.hp);
    expect(result.state.combat?.enemies[0].hp).toBeLessThan(s.combat!.enemies[0].hp);
    expect(statusBar(result.state, certain, 'reader')).toContain('남은 적 2명');
  });

  it('동료 기능을 끄거나 비무가 1:1이면 동료가 참가하지 않는다', () => {
    const s = game();
    s.player.companions.push({ npcId: s.npcs.find((n) => n.alive)!.id, loyalty: 100 });
    const disabled = new Ctx(structuredClone(s), {
      ...certain,
      balance: { ...certain.balance, companionsEnabled: false },
    });
    startCombat(disabled, bandit, { reinforcements: [thrower] });
    expect(disabled.s.combat?.allies).toHaveLength(1);
    const bout = new Ctx(s, certain);
    startCombat(bout, bandit, { solo: true });
    expect(bout.s.combat?.allies).toHaveLength(1);
    expect(bout.s.combat?.enemies).toHaveLength(1);
  });

  it('4번 적이 치명적인 경우에도 공격 전에 경고하고, 쓰러진 적은 위협에서 뺀다', () => {
    const s = game();
    const weak = {
      ...bandit,
      maxHp: 1,
      stats: { str: 1, agi: 1, con: 1, wis: 1 },
      arts: ['bare_hand'],
    };
    const lethal = { ...thrower, stats: { ...thrower.stats, str: 1000 }, name: '산적 두목' };
    const ctx = new Ctx(s, certain);
    expect(assessThreat(s.player, weak, certain)).toBe('trivial');
    startCombat(ctx, weak, { reinforcements: [weak, weak, lethal] });
    expect(ctx.out.some((line) => /무리 위협도.*목숨이 위태롭다.*적 4명/.test(line))).toBe(true);
    const combat = s.combat!;
    expect(assessCombatThreat(s.player, combat, certain)).toBe('deadly');
    const delta = step(s, fight('방어'), certain);
    expect(delta.state.status).toBe('dead');
    expect(delta.state.record.killer?.name).toBe(lethal.name);
    combat.enemies[3]!.hp = 0;
    expect(assessCombatThreat(s.player, combat, certain)).not.toBe('deadly');
  });
});
