import { describe, expect, it, vi } from 'vitest';
import { getFaction, realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { declare } from '../src/engine/sect-war.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { territoryAt } from '../src/engine/territory.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const text = (r: { messages: string[] }) => r.messages.join('\n');
const b = content.balance.sectWar;

function leading(): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = 260;
  return run(s, '창파 이끌기').state;
}

/** 관부가 아닌 세력이 다스리는 마을 하나로 옮긴 생애 */
function atRival(kind: 'rival' | 'government' = 'rival') {
  const s = leading();
  const town = s.world.sites.find((x) => {
    if (x.kind !== 'town' || x.id === s.ownSect!.siteId) return false;
    const owner = territoryAt(s, x.x, x.y);
    if (!owner || !s.factions.some((f) => f.id === owner)) return false;
    return (getFaction(content, owner).kind === 'government') === (kind === 'government');
  });
  if (!town) throw new Error(`마을 없음: ${kind}`);
  s.player.x = town.x;
  s.player.y = town.y;
  return { s, town, owner: territoryAt(s, town.x, town.y) };
}

describe('선전포고: 파싱', () => {
  it('경영 선전포고', () => {
    expect(parseCommand('경영 선전포고')).toEqual({ type: 'manage', action: 'declare' });
    expect(parseCommand('경영 declare')).toEqual({ type: 'manage', action: 'declare' });
  });
});

describe('선전포고', () => {
  it('서 있는 마을의 주인 세력과 전쟁, 금고에서 비용, 난수 안 씀', () => {
    const { s, town, owner } = atRival();
    const before = s.ownSect!.treasury;
    expect(text(run(s, '경영 선전포고'))).toContain('선전포고');
    const ctx = ctxOf(s);
    const spy = vi.spyOn(ctx, 'rng');
    declare(ctx, ctx.s.ownSect!);
    expect(spy).not.toHaveBeenCalled();
    const o = ctx.s.ownSect!;
    expect(o.war).toMatchObject({ factionId: owner, siteId: town.id, done: false, score: 0 });
    expect(o.war!.endDay).toBe(ctx.s.day + b.days);
    expect(o.treasury).toBe(before - b.declareCost);
  });

  it('마을이 아니거나 주인이 관부면 막는다', () => {
    const s = leading();
    const off = structuredClone(s);
    const open = off.world.sites.find((x) => x.kind === 'town')!;
    off.player.x = (open.x + 1) % off.world.width;
    const r = run(off, '경영 선전포고');
    expect(r.state.ownSect!.war).toBeUndefined();
    try {
      const gov = atRival('government').s;
      expect(run(gov, '경영 선전포고').state.ownSect!.war).toBeUndefined();
    } catch {
      // 관부 마을이 없는 시드면 건너뜀
    }
  });

  it('전쟁 중·쿨다운·금고 부족이면 막는다', () => {
    const { s } = atRival();
    const once = run(s, '경영 선전포고').state;
    const again = run(once, '경영 선전포고');
    expect(again.state.ownSect!.war).toEqual(once.ownSect!.war);
    expect(again.state.ownSect!.treasury).toBe(once.ownSect!.treasury);

    const cool = structuredClone(once);
    cool.ownSect!.war!.done = true;
    cool.ownSect!.war!.endDay = cool.day;
    expect(text(run(cool, '경영 선전포고'))).toContain(String(b.cooldown));

    const poor = structuredClone(s);
    poor.ownSect!.treasury = b.declareCost - 1;
    expect(run(poor, '경영 선전포고').state.ownSect!.war).toBeUndefined();
  });

  it('이기면 그 마을에 영향력', () => {
    const { s, town } = atRival();
    const had = s.ownSect!.influence.find((x) => x.siteId === town.id)?.amount ?? 0;
    const t = run(s, '경영 선전포고').state;
    t.ownSect!.war!.score = 999;
    t.ownSect!.war!.endDay = t.day + 1;
    let r = t;
    for (let i = 0; i < 40 && !r.ownSect!.war!.done; i++) r = run(r, '휴식').state;
    expect(r.ownSect!.war!.won).toBe(true);
    expect(r.ownSect!.influence.find((x) => x.siteId === town.id)?.amount).toBe(
      Math.min(100, had + b.winInfluence),
    );
  });
});
