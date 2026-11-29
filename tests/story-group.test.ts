import { describe, expect, it } from 'vitest';
import { getRegion } from '../src/content/lookup.js';
import { parseContent } from '../src/content/load.js';
import type { Content } from '../src/content/schema.js';
import { Ctx } from '../src/engine/context.js';
import { rollEncounter } from '../src/engine/encounter.js';
import { checkArrival } from '../src/engine/quests.js';
import { startNpcFight, storyGroup } from '../src/engine/story-group.js';
import type { GameState, Quest } from '../src/engine/state.js';
import type { Terrain } from '../src/content/schema.js';
import { content, game } from './helpers/fixtures.js';

const TRIGGERS = ['revenge', 'war', 'raid', 'brawl'] as const;
const tagged = content.encounters.filter((e) => e.kind === 'combat' && e.triggers);

/** 주어진 지형·위험도의 칸으로 주인공을 옮긴다 */
export function placeAt(s: GameState, terrain: Terrain, danger: number): void {
  const i = s.world.tiles.findIndex(
    (t) => t.terrain === terrain && getRegion(content, t.regionId).danger === danger,
  );
  if (i < 0) throw new Error(`${terrain} 위험도 ${danger} 칸이 없다`);
  s.player.x = i % s.world.width;
  s.player.y = Math.floor(i / s.world.width);
}

describe('서사 무리 전투: 데이터와 고르기', () => {
  it('장면마다 무리 인카운터가 있고, 무리 인카운터는 모두 장면용이다', () => {
    for (const t of TRIGGERS)
      expect(
        tagged.some((e) => e.kind === 'combat' && e.triggers?.includes(t)),
        t,
      ).toBe(true);
    const untaggedGroups = content.encounters.filter(
      (e) => e.kind === 'combat' && e.reinforcements && !e.triggers,
    );
    expect(untaggedGroups.map((e) => e.id)).toEqual([]);
  });

  it('무작위 굴림은 장면용 무리를 고르지 않는다', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = game(seed);
      placeAt(s, '산악', 6);
      // 산적의 습격(raid)은 따로 본다: 여기서는 무작위 후보만
      const ctx = new Ctx(s, {
        ...content,
        balance: {
          ...content.balance,
          storyGroups: { ...content.balance.storyGroups, raidChance: 0 },
        },
      });
      for (let i = 0; i < 10; i++) {
        ctx.s.status = 'exploring';
        ctx.s.combat = null;
        rollEncounter(ctx, 1, i % 2 === 0);
        const combat = ctx.s.combat as GameState['combat'];
        expect(combat?.enemies.length ?? 1, `seed ${seed}`).toBe(1);
      }
    }
  });

  it('storyGroup 은 장면·세력·위험도·지형으로 거르고, 없으면 null', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const ctx = new Ctx(s, content);
    const raid = storyGroup(ctx, 'raid');
    expect(raid?.kind === 'combat' && raid.triggers).toContain('raid');
    const heukrang = storyGroup(ctx, 'revenge', 'heukrang');
    expect(heukrang?.faction).toBe('heukrang');
    expect(storyGroup(ctx, 'revenge', 'no_such_faction')).toBeNull();
    placeAt(s, '평야', 1);
    expect(storyGroup(ctx, 'raid')).toBeNull();
  });

  it('복수·전쟁 무리에 세력이 없으면 데이터 검증에서 걸린다', () => {
    const raw = structuredClone(content) as unknown as {
      encounters: { id: string; faction?: string; triggers?: string[] }[];
    };
    const enc = raw.encounters.find((e) => e.triggers?.includes('revenge'))!;
    delete enc.faction;
    expect(() => parseContent(raw)).toThrow(/triggers/);
  });

  it('무리 전투를 끄면 storyGroup 은 늘 null', () => {
    const off: Content = {
      ...content,
      balance: {
        ...content.balance,
        storyGroups: { ...content.balance.storyGroups, enabled: false },
      },
    };
    const s = game();
    placeAt(s, '산악', 6);
    expect(storyGroup(new Ctx(s, off), 'raid')).toBeNull();
  });
});

const withBalance = (patch: Partial<Content['balance']['storyGroups']>): Content => ({
  ...content,
  balance: { ...content.balance, storyGroups: { ...content.balance.storyGroups, ...patch } },
});
const RAID_LINES = content.worldText.groupRaid;

describe('서사 무리 전투: 산적의 습격', () => {
  it('산악의 기습은 raidChance 확률로 산적 무리가 되고, 이유를 알린다', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const ctx = new Ctx(s, withBalance({ raidChance: 1 }));
    expect(rollEncounter(ctx, 1, true)).toBe(true);
    const combat = ctx.s.combat as GameState['combat'];
    expect(combat!.enemies.length).toBeGreaterThan(1);
    expect(ctx.out.some((l) => RAID_LINES.some((t) => typeof t === 'string' && l === t))).toBe(
      true,
    );
  });

  it('raidChance 0 이거나 산악·산적 땅이 아니면 지금처럼 1:1', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const ctx = new Ctx(s, withBalance({ raidChance: 0 }));
    rollEncounter(ctx, 1, true);
    expect((ctx.s.combat as GameState['combat'])?.enemies.length ?? 1).toBe(1);
    const t = game();
    placeAt(t, '사막', 5);
    const ctx2 = new Ctx(t, withBalance({ raidChance: 1 }));
    if (ctx2.s.territory[t.player.y * t.world.width + t.player.x] === 'heukrang') return;
    rollEncounter(ctx2, 1, true);
    expect((ctx2.s.combat as GameState['combat'])?.enemies.length ?? 1).toBe(1);
  });
});

/** 같은 칸에 세력 인물들을 세운다 (앞의 n명을 옮겨 쓴다) */
function crowd(s: GameState, factionId: string | null, n: number) {
  const picked = s.npcs.filter((x) => x.alive).slice(0, n);
  for (const npc of picked) {
    npc.factionId = factionId;
    npc.x = s.player.x;
    npc.y = s.player.y;
    npc.relation = 0;
  }
  return picked;
}
const hostile = (s: GameState, id: string) => {
  const f = s.factions.find((x) => x.id === id);
  if (f) f.playerRep = -100;
};
const foes = (ctx: Ctx) => (ctx.s.combat as GameState['combat'])!.enemies;

describe('서사 무리 전투: 복수와 패싸움', () => {
  it('적대 세력 인물의 습격은 같은 세력 인물과 그 세력 무리를 데려온다 (최대 4명, 동료 제외)', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const [lead, mate, ally] = crowd(s, 'heukrang', 3);
    hostile(s, 'heukrang');
    s.player.companions = [{ npcId: ally!.id, loyalty: 60 }];
    const ctx = new Ctx(s, content);
    startNpcFight(ctx, lead!, 'ambush');
    const ids = foes(ctx).map((e) => e.snapshot.npcId);
    expect(ids[0]).toBe(lead!.id);
    expect(ids).toContain(mate!.id);
    expect(ids).not.toContain(ally!.id);
    expect(foes(ctx).length).toBeGreaterThan(2);
    expect(foes(ctx).length).toBeLessThanOrEqual(4);
    expect(ctx.out.some((l) => l.includes('흑랑채'))).toBe(true);
  });

  it('개인 원한만 있는 습격과 생사결투는 1:1', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const [lead] = crowd(s, null, 1);
    lead!.relation = -100;
    const ctx = new Ctx(s, content);
    startNpcFight(ctx, lead!, 'ambush');
    expect(foes(ctx).length).toBe(1);
    const t = game();
    placeAt(t, '산악', 6);
    const [duelist] = crowd(t, 'heukrang', 2);
    hostile(t, 'heukrang');
    const ctx2 = new Ctx(t, content);
    startNpcFight(ctx2, duelist!, 'duel');
    expect(foes(ctx2).length).toBe(1);
  });

  it('시비가 붙으면 같은 세력 인물이 가세한다 (패싸움)', () => {
    const s = game();
    placeAt(s, '평야', 2);
    const [lead, mate] = crowd(s, 'cheongun', 2);
    const ctx = new Ctx(s, content);
    startNpcFight(ctx, lead!, 'brawl');
    expect(foes(ctx).map((e) => e.snapshot.npcId)).toEqual([lead!.id, mate!.id]);
    expect(ctx.out.some((l) => /패거리|동패|패싸움/.test(l))).toBe(true);
  });

  it('무리 전투를 끄면 복수·패싸움도 1:1', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const [lead] = crowd(s, 'heukrang', 3);
    hostile(s, 'heukrang');
    const ctx = new Ctx(s, withBalance({ enabled: false }));
    startNpcFight(ctx, lead!, 'ambush');
    expect(foes(ctx).length).toBe(1);
  });
});

const warQuest = (patch: Partial<Quest>): Quest => ({
  id: 'q-war',
  kind: 'bounty',
  siteId: 'x',
  title: '[전쟁] 시험 의뢰',
  targetNpcId: null,
  destSiteId: null,
  deadlineDay: null,
  rewardSilver: 10,
  rewardFame: 1,
  rewardFactionId: 'cheongun',
  rewardRep: 5,
  rewardInfamy: 0,
  enemyFactionId: 'heukrang',
  eventId: 1,
  ...patch,
});

describe('서사 무리 전투: 세력 전쟁', () => {
  it('전쟁 암살 표적과 싸우면 그 세력의 호위가 붙는다 (생사결투여도)', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const [target] = crowd(s, 'heukrang', 1);
    s.player.quests = [warQuest({ targetNpcId: target!.id })];
    const ctx = new Ctx(s, content);
    startNpcFight(ctx, target!, 'duel');
    expect(foes(ctx)[0]!.snapshot.npcId).toBe(target!.id);
    expect(foes(ctx).length).toBeGreaterThan(1);
    expect(ctx.out.some((l) => l.includes('호위'))).toBe(true);
  });

  it('전쟁이 아닌 현상수배 표적은 생사결투 1:1', () => {
    const s = game();
    placeAt(s, '산악', 6);
    const [target] = crowd(s, 'heukrang', 1);
    s.player.quests = [warQuest({ targetNpcId: target!.id, eventId: null })];
    const ctx = new Ctx(s, content);
    startNpcFight(ctx, target!, 'duel');
    expect(foes(ctx).length).toBe(1);
  });

  it('적 본거지 정탐을 완수하면 돌아서는 길에 순찰대가 막아선다', () => {
    const s = game();
    const hq = s.world.sites.find((x) => x.factionId === 'heukrang')!;
    s.player.x = hq.x;
    s.player.y = hq.y;
    s.player.quests = [warQuest({ kind: 'delivery', destSiteId: hq.id })];
    // 본거지의 위험도와 상관없이 순찰대가 있게 한다
    const c: Content = {
      ...content,
      encounters: content.encounters.map((e) =>
        e.kind === 'combat' && e.triggers?.includes('war')
          ? { ...e, minDanger: 0, maxDanger: 10, terrains: undefined }
          : e,
      ),
    };
    const ctx = new Ctx(s, c);
    expect(checkArrival(ctx, hq.id)).toBe(true);
    expect(ctx.s.player.quests).toEqual([]);
    expect(foes(ctx).length).toBeGreaterThan(1);
    expect(ctx.out.some((l) => l.includes('순찰대'))).toBe(true);
  });
});

describe('서사 무리 전투: 결정론', () => {
  it('같은 상태에서 같은 장면이면 같은 무리와 같은 문장', () => {
    const go = () => {
      const s = game(5);
      placeAt(s, '산악', 6);
      const [lead] = crowd(s, 'heukrang', 2);
      hostile(s, 'heukrang');
      const ctx = new Ctx(s, content);
      startNpcFight(ctx, lead!, 'ambush');
      rollEncounter(ctx, 0);
      return { out: ctx.out, combat: ctx.commit().combat };
    };
    expect(go()).toEqual(go());
  });
});
