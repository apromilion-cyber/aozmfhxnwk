import { describe, expect, it } from 'vitest';
import { getEnemy } from '../src/content/lookup.js';
import { Rng } from '../src/core/rng.js';
import { completeArg, resolveArgName } from '../src/engine/args.js';
import { enemyFoe, startCombat } from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { dailyCompanions, recruitBlock } from '../src/engine/companions.js';
import { Ctx } from '../src/engine/context.js';
import { NPC_GRUDGE_THRESHOLD, npcsHere } from '../src/engine/npc.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { dailyTick } from '../src/engine/worldsim.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { content as baseContent, game } from './helpers/fixtures.js';

// 원형 보수 배율(2026-12)은 tests/npc-archetypes.test.ts에서 본다. 여기서는 기본 계약만 보도록 배율 1로 고정
const content = {
  ...baseContent,
  archetypes: baseContent.archetypes.map((a) => ({ ...a, wage: 1 })),
};

const contract = content.balance.companions;
const hiringCash = contract.hireFee + 4 * contract.dailyWage + content.balance.innPrice;
const disabled = { ...content, balance: { ...content.balance, companionsEnabled: false } };
const hitContent = {
  ...content,
  balance: {
    ...content.balance,
    minHitChance: 1,
    maxHitChance: 1,
    damageVariance: 0,
    critChance: 0,
  },
};
const play = (s: ReturnType<typeof game>, cmd: string, c = content) =>
  step(s, parseCommand(cmd)!, c);

function meeting(seed = 3) {
  const s = game(seed);
  const npc = s.npcs.find((n) => n.alive)!;
  Object.assign(npc, {
    x: s.player.x,
    y: s.player.y,
    factionId: null,
    exp: 0,
    honor: 0,
    relation: contract.minRelation,
  });
  s.player.silver = hiringCash;
  const index = npcsHere(s).indexOf(npc);
  return { s, npc, index, command: `동행 ${index + 1} 확정` };
}

describe('동료 영입과 이탈', () => {
  it('조건과 위험을 미리 보여 주고 확정할 때만 보수를 받는다', () => {
    const { s, npc, index, command } = meeting();
    const preview = play(s, `동행 ${index + 1}`);
    expect(preview.state).toEqual(s);
    expect(preview.messages.join('\n')).toContain(`착수금 ${contract.hireFee}냥`);
    expect(preview.messages.join('\n')).toContain('충성도 0이면 떠난다');
    expect(preview.messages.join('\n')).toContain('이 생애 동안 다시 살아나지 않는다');
    expect(completeArg(s, content, '동행 ')).toContain(`동행 ${npc.name}`);
    expect(resolveArgName(s, content, `동행 ${npc.name} 확정`)).toBe(command);

    const recruited = play(s, command);
    expect(play(s, command)).toEqual(recruited);
    expect(recruited.state.player.companions).toEqual([
      { npcId: npc.id, loyalty: contract.startingLoyalty },
    ]);
    expect(recruited.state.player.silver).toBe(s.player.silver - contract.hireFee);
    expect(play(recruited.state, command).state).toEqual(recruited.state);
    expect(play(s, command, disabled).state).toEqual(s);
    expect(play(recruited.state, '작별 1').state.player.companions).toEqual([]);
  });

  it('평판, 성향, 호감, 자금과 최대 인원을 같은 규칙으로 판정한다', () => {
    const { s, npc } = meeting();
    const ctx = new Ctx(s, content);
    s.player.silver = contract.hireFee - 1;
    expect(recruitBlock(ctx, npc)).toBe('silver');
    s.player.silver += 1;
    npc.relation -= 1;
    expect(recruitBlock(ctx, npc)).toBe('affinity');
    npc.relation += 1;
    npc.honor = contract.opposedHonor;
    s.player.virtue = -contract.opposedVirtue;
    expect(recruitBlock(ctx, npc)).toBe('virtue');
    s.player.virtue = 0;
    const faction = s.factions[0]!;
    npc.factionId = faction.id;
    faction.playerRep = contract.minFactionRep - 1;
    expect(recruitBlock(ctx, npc)).toBe('reputation');
    faction.playerRep = contract.minFactionRep;
    expect(recruitBlock(ctx, npc)).toBeNull();
    const otherIds = s.npcs
      .filter((n) => n !== npc)
      .slice(0, 2)
      .map((n) => n.id);
    s.player.companions = otherIds.map((npcId) => ({ npcId, loyalty: 50 }));
    expect(recruitBlock(ctx, npc)).toBe('full');
  });

  it('동행은 이동을 따라가고 다음 날 보수를 받고도 같은 자리에 있다', () => {
    const { s, npc, command } = meeting();
    const home = play(s, command).state;
    home.tick = (home.day + 1) * content.balance.ticksPerDay - 1;
    const dir = home.player.x < home.world.width - 1 ? '동' : '서';
    const moved = play(home, dir).state;
    expect(moved.day).toBe(home.day + 1);
    expect(moved.npcs.find((n) => n.id === npc.id)).toMatchObject({
      x: moved.player.x,
      y: moved.player.y,
      alive: true,
    });
    expect(moved.player.silver).toBe(home.player.silver - contract.dailyWage);
    expect(moved.player.companions[0]?.loyalty).toBe(
      contract.startingLoyalty + contract.dailyRecovery,
    );
  });

  it('체불과 성향 충돌을 알리고 충성도가 0이면 전투 명단에서도 떠난다', () => {
    const { s, npc, command } = meeting();
    const recruited = play(s, command).state;
    const follower = recruited.npcs.find((n) => n.id === npc.id)!;
    follower.honor = contract.opposedHonor;
    recruited.player.virtue = -contract.opposedVirtue;
    recruited.player.silver = 0;
    recruited.player.companions[0]!.loyalty = contract.unpaidLoss + contract.conflictLoss + 1;
    const ctx = new Ctx(recruited, content);
    startCombat(ctx, enemyFoe(getEnemy(content, 'nokrim_thug')));
    dailyCompanions(ctx);
    expect(recruited.player.companions[0]?.loyalty).toBe(1);
    expect(ctx.out.join('\n')).toMatch(/보수 체불.*성향 충돌.*충성도 1/);
    dailyCompanions(ctx);
    expect(ctx.out.join('\n')).toMatch(/보수 체불.*성향 충돌.*충성도 0/);
    expect(recruited.player.companions).toEqual([]);
    expect(recruited.combat?.allies).toHaveLength(1);
    expect(follower.alive).toBe(true);
  });

  it('악랄한 동료는 충성도가 다하면 먼저 떠나고 뒤에 원한을 품는다', () => {
    const { s, npc, command } = meeting();
    const recruited = play(s, command).state;
    const follower = recruited.npcs.find((n) => n.id === npc.id)!;
    follower.honor = -contract.opposedHonor;
    recruited.player.silver = 0;
    recruited.player.companions[0]!.loyalty = contract.unpaidLoss;
    dailyCompanions(new Ctx(recruited, content));
    expect(recruited.status).toBe('exploring');
    expect(recruited.player.companions).toEqual([]);
    expect(follower.relation).toBe(NPC_GRUDGE_THRESHOLD);
    recruited.player.silver = hiringCash;
    expect(recruitBlock(new Ctx(recruited, content), follower)).toBe('grudge');
    const index = npcsHere(recruited).indexOf(follower);
    expect(heuristicCommand(recruited, content, new Rng(3))).not.toEqual({ type: 'talk', index });
  });

  it.each(['타격', '출혈'])(
    '%s으로 전사한 동료는 저장이나 NPC 정리 후에도 돌아오지 않는다',
    (cause) => {
      const { s, npc, command } = meeting();
      const recruited = play(s, command).state;
      const ctx = new Ctx(recruited, hitContent);
      const foe = { ...enemyFoe(getEnemy(content, 'nokrim_thug')), maxHp: 999 };
      startCombat(ctx, foe, { reinforcements: [foe] });
      const ally = recruited.combat!.allies[1]!;
      ally.hp = 1;
      if (cause === '출혈') {
        ally.status.bleed = 1;
        ally.status.bleedDmg = 1;
        for (const enemy of recruited.combat!.enemies) enemy.status.stunned = true;
      }

      const fight = play(ctx.commit(), '방어', hitContent);
      expect(fight.state.player.companions).toEqual([]);
      expect(fight.state.combat?.allies[1]?.hp).toBe(0);
      expect(fight.messages.join('\n')).toContain(npc.name);
      const loaded = deserialize(serialize(fight.state), hitContent);
      const corpse = loaded.npcs.find((n) => n.id === npc.id)!;
      expect(corpse).toMatchObject({ alive: false, fellAsCompanion: true });
      expect(recruitBlock(new Ctx(loaded, hitContent), corpse)).toBe('away');

      for (const other of loaded.npcs) other.alive = false;
      dailyTick(
        new Ctx(loaded, { ...hitContent, balance: { ...hitContent.balance, npcCount: 1 } }),
      );
      expect(loaded.npcs.filter((n) => n.id === npc.id)).toEqual([corpse]);
      expect(corpse.alive).toBe(false);
    },
  );

  it('봇이 영입 명령을 내리고 플레이어와 같은 착수금을 낸다', () => {
    const { s, npc, index } = meeting();
    const cmd = heuristicCommand(s, content, new Rng(3));
    expect(cmd).toEqual({ type: 'recruit', index, confirm: true });
    const bot = step(s, cmd, content).state;
    expect(bot.player.companions.map((c) => c.npcId)).toEqual([npc.id]);
    expect(bot.player.silver).toBe(s.player.silver - contract.hireFee);
  });
});
