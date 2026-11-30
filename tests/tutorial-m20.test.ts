import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { Ctx } from '../src/engine/context.js';
import { emptyLegacy, recordLife } from '../src/engine/legacy.js';
import { buildSetup, defaultChoices } from '../src/engine/legacy-setup.js';
import { emptySetup } from '../src/engine/legacy-setup.js';
import { newGame } from '../src/engine/newgame.js';
import { Rng } from '../src/core/rng.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { TUTORIAL_PREFIX, tutorialHints } from '../src/engine/tutorial.js';
import { content, game, inCombat } from './helpers/fixtures.js';

const NEW = ['road', 'group', 'companion', 'wall', 'sect', 'chronicle'];

/** id 하나만 남기고 나머지 안내는 본 것으로 둔 채 안내 판정을 돌린다: 그 안내가 떴는가 */
function fires(s: GameState, id: string): boolean {
  s.tutorial = { on: true, seen: content.tutorial.map((t) => t.id).filter((x) => x !== id) };
  const ctx = new Ctx(s, content);
  tutorialHints(ctx);
  return ctx.s.tutorial.seen.includes(id);
}

describe('M20.2 새 시스템 안내', () => {
  it('데이터에 새 안내 6개가 같은 id의 트리거로 있다', () => {
    for (const id of NEW) expect(content.tutorial.find((t) => t.id === id)?.trigger).toBe(id);
  });

  it('첫날 시작 마을에서는 새 안내가 하나도 뜨지 않는다', () => {
    for (const id of NEW) expect(fires(game(1), id)).toBe(false);
  });

  it('관문·역참·나루에 서면 먼 길 안내', () => {
    for (const kind of ['gate', 'station', 'ferry'] as const) {
      const s = game(1);
      const site = s.world.sites.find((x) => x.kind === kind)!;
      expect(site).toBeDefined();
      s.player.x = site.x;
      s.player.y = site.y;
      expect(fires(s, 'road')).toBe(true);
    }
  });

  it('살아 있는 적이 둘 이상이면 무리 싸움 안내, 하나면 아님', () => {
    const one = inCombat('nokrim_thug');
    expect(fires(structuredClone(one), 'group')).toBe(false);
    const two = structuredClone(one);
    const foe = structuredClone(two.combat!.enemies[0]!);
    two.combat!.enemies.push(foe);
    expect(fires(two, 'group')).toBe(true);
    two.combat!.enemies[1]!.hp = 0;
    expect(fires(two, 'group')).toBe(false);
  });

  it('동료가 생기면 동료 안내', () => {
    const s = game(1);
    s.player.companions = [{ npcId: s.npcs[0]!.id, loyalty: 60 }];
    expect(fires(s, 'companion')).toBe(true);
  });

  it('수위가 돌파 시련 앞에서 막히면 돌파 안내', () => {
    const s = game(1);
    const wall = content.realms.find((r) => r.trial)!;
    s.player.exp = wall.expRequired - 2;
    expect(fires(structuredClone(s), 'wall')).toBe(false);
    s.player.exp = wall.expRequired - 1;
    expect(fires(s, 'wall')).toBe(true);
  });

  it('문파를 이끌면 경영 안내', () => {
    const s = structuredClone(game(1));
    s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
    s.player.fame = 60;
    s.player.silver = 260;
    const led = step(s, parseCommand('창파 이끌기')!, content).state;
    expect(led.ownSect).not.toBeNull();
    expect(fires(led, 'sect')).toBe(true);
  });

  it('이어 온 강호면 연대기 안내', () => {
    const s = game(1);
    s.era.chronicle = true;
    expect(fires(s, 'chronicle')).toBe(true);
  });
});

describe('M20.2 연대기 생애의 안내', () => {
  const legacy = () => {
    const last = structuredClone(game(1));
    last.status = 'dead';
    last.record.causeOfDeath = '녹림도';
    return recordLife(emptyLegacy(), last, content).legacy;
  };
  const born = (chronicle: boolean) =>
    newGame(
      9,
      '후대',
      'farmer_son',
      content,
      buildSetup(legacy(), { ...defaultChoices(content), chronicle }, content).setup,
    );

  it('이어 온 강호면 안내가 켜지고 연대기 안내만 남는다', () => {
    const s = born(true);
    expect(s.tutorial.on).toBe(true);
    const left = content.tutorial.filter((t) => !s.tutorial.seen.includes(t.id));
    expect(left.map((t) => t.id)).toEqual(['chronicle']);
    const r = step(s, { type: 'look' }, content);
    expect(r.messages.filter((m) => m.startsWith('[안내]')).join('\n')).toContain('연대기');
    expect(r.state.tutorial.seen).toContain('chronicle');
  });

  it('새 강호로 태어난 2생째는 안내가 꺼져 있다', () => {
    expect(born(false).tutorial).toEqual({ on: false, seen: [] });
  });
});

describe('M20.2 첫 생애 봇 시뮬: 안내는 시스템마다 한 번', () => {
  /** 안내를 켠 첫 생애를 봇으로 끝까지: 안내 첫 줄이 뜬 횟수 (id별) */
  function run(i: number, on: boolean) {
    let s = newGame(
      i + 1,
      'bot',
      content.backgrounds[i % content.backgrounds.length]!.id,
      content,
      {
        ...emptySetup(),
        tutorial: on,
      },
    );
    const rng = new Rng(i + 1000);
    const shown: Record<string, number> = {};
    for (let n = 0; n < 3000 && s.status !== 'dead' && s.status !== 'ended'; n++) {
      const r = step(s, heuristicCommand(s, content, rng), content);
      for (const t of content.tutorial)
        if (r.messages.includes(`${TUTORIAL_PREFIX} ${t.lines[0]}`))
          shown[t.id] = (shown[t.id] ?? 0) + 1;
      s = r.state;
    }
    return { s, shown };
  }

  it('12판: 어떤 안내도 두 번 뜨지 않고, 새 시스템 안내가 뜬다, 안내는 결과를 바꾸지 않는다', () => {
    const total: Record<string, number> = {};
    for (let i = 0; i < 12; i++) {
      const on = run(i, true);
      for (const [id, n] of Object.entries(on.shown)) {
        expect(n, `${i}판 ${id}`).toBe(1);
        total[id] = (total[id] ?? 0) + 1;
      }
      if (i < 2) {
        const off = run(i, false);
        expect({ ...on.s, tutorial: null, textMemory: null }).toEqual({
          ...off.s,
          tutorial: null,
          textMemory: null,
        });
      }
    }
    for (const id of ['road', 'group', 'companion']) expect(total[id], id).toBeGreaterThan(0);
  }, 60_000);
});
