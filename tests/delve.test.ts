import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { delveCleared } from '../src/engine/delve.js';
import { deserialize, serialize } from '../src/engine/save.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { Rng } from '../src/core/rng.js';
import { zoneAt } from '../src/world/generate.js';
import { content, game } from './helpers/fixtures.js';

const delve = content.delves[0]!;

/** 비경 입구에 선 상태 (튼튼하게) */
function atDelve(seed = 1, strong = true): GameState {
  const s = game(seed);
  const site = s.world.sites.find((x) => x.kind === 'delve' && x.refId === delve.id)!;
  s.player.x = site.x;
  s.player.y = site.y;
  if (strong) {
    s.player.exp = 2000;
    s.player.baseStats = { str: 30, agi: 30, con: 30, wis: 30 };
    s.player.hp = 999;
  }
  return s;
}

const run = (s: GameState, ...cmds: string[]) => {
  let out: string[] = [];
  for (const c of cmds) {
    const r = step(s, parseCommand(c)!, content);
    s = r.state;
    out = r.messages;
  }
  return { s, out };
};

describe('비경 (M14.4)', () => {
  it('비경마다 강호에 입구가 하나, 정해진 권역에 선다', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = game(seed);
      for (const d of content.delves) {
        const sites = s.world.sites.filter((x) => x.kind === 'delve' && x.refId === d.id);
        expect(sites).toHaveLength(1);
        if (d.zone) expect(zoneAt(s.world, sites[0]!.x, sites[0]!.y)).toBe(d.zone);
      }
    }
  });

  it('들어가기 전에 수호자의 위협과 함정을 알리고, 확정해야 들어간다', () => {
    const weak = atDelve(1, false);
    const { s, out } = run(weak, '들어가기');
    expect(s.status).toBe('exploring');
    const text = out.join('\n');
    expect(text).toContain('수호자');
    expect(text).toContain('감당할 수 없음'); // 갓 출도한 몸에게 능묘 수호대는
    expect(text).toContain('함정');
    expect(text).toContain('들어가기 확정');
    const inside = run(weak, '들어가기 확정').s;
    expect(inside.status).toBe('delve');
    expect(inside.delve?.room).toBe(delve.start);
  });

  it('안에서 저장하고 불러와도 그대로 이어진다', () => {
    const inside = run(atDelve(), '들어가기 확정', '1').s;
    const loaded = deserialize(serialize(inside), content);
    expect(loaded).toEqual(inside);
    expect(step(loaded, { type: 'choose', index: 0 }, content)).toEqual(
      step(inside, { type: 'choose', index: 0 }, content),
    );
  });

  it('끝까지 밟으면 보물을 거두고 정복한다. 다시 들어가도 끝낸 방은 그대로다', () => {
    let s = run(atDelve(), '들어가기 확정').s;
    const rng = new Rng(7);
    for (let i = 0; i < 200 && s.status !== 'exploring'; i++) {
      s = step(s, heuristicCommand(s, content, rng), content).state;
      expect(s.status).not.toBe('dead');
    }
    expect(s.status).toBe('exploring');
    expect(s.delve).toBeNull();
    expect(delveCleared(s, delve)).toBe(true);
    const rooms = Object.keys(delve.rooms).filter((id) => {
      const r = delve.rooms[id]!;
      return r.treasure || r.guardian || r.trap;
    });
    for (const id of rooms) expect(s.record.delveRooms).toContain(`${delve.id}:${id}`);
    const silver = s.player.silver;
    const again = run(s, '들어가기');
    expect(again.out.join('\n')).toContain('이미 가장 깊은 곳까지');
    expect(again.out.join('\n')).toContain('수호자: 남아 있지 않다');
    // 끝낸 보물은 다시 나오지 않는다
    let t = run(s, '들어가기 확정').s;
    for (let i = 0; i < 200 && t.status !== 'exploring'; i++)
      t = step(t, heuristicCommand(t, content, rng), content).state;
    expect(t.player.silver).toBe(silver);
  });

  it('중간 탈출: 깊이 들어와 있으면 시간이 들고, 입구면 바로 나온다', () => {
    const inside = run(atDelve(), '들어가기 확정', '1').s;
    const out = step(inside, { type: 'escape' }, content).state;
    expect(out.status).toBe('exploring');
    expect(out.delve).toBeNull();
    expect(out.tick - inside.tick).toBe(content.balance.delveEscapeTicks);
    const atGate = run(atDelve(), '들어가기 확정').s;
    expect(step(atGate, { type: 'escape' }, content).state.tick).toBe(atGate.tick);
  });

  it('깊은 곳에서는 쉴 수 없고, 걸어 다닐 수도 없다', () => {
    const inside = run(atDelve(), '들어가기 확정', '1').s;
    const r = step(inside, { type: 'rest' }, content);
    expect(r.state.tick).toBe(inside.tick);
    expect(r.messages.join('\n')).toContain('운기조식할 수 없다');
    const m = step(inside, { type: 'move', dir: 'n' }, content).state;
    expect(m.player.x).toBe(inside.player.x);
    expect(m.status).toBe('delve');
  });

  it('수호자에게서 도망치면 직전 방으로 물러난다', () => {
    let s = run(atDelve(1, false), '들어가기 확정').s;
    s.player.hp = 999;
    // 수호자 방까지 곧장
    const path = ['corridor', 'fork', 'robber_den'];
    for (const to of path) {
      const room = s.delve!.room;
      const i = delve.rooms[room]!.exits.findIndex((e) => e.to === to);
      s = step(s, { type: 'choose', index: i }, content).state;
    }
    expect(s.status).toBe('combat');
    for (let i = 0; i < 30 && s.status === 'combat'; i++)
      s = step(s, { type: 'flee' }, content).state;
    if (s.status === 'dead') return; // 도망치다 죽을 수도 있다 (결정론이므로 시드에 따라)
    expect(s.status).toBe('delve');
    expect(s.delve?.room).toBe('fork');
    expect(s.record.delveRooms).not.toContain(`${delve.id}:robber_den`);
  });

  it('비경 안에서 죽으면 비경 상태가 지워진다', () => {
    let s = run(atDelve(1, false), '들어가기 확정').s;
    s.player.hp = 1;
    const path = ['corridor', 'fork', 'robber_den', 'antechamber'];
    for (const to of path) {
      if (s.status !== 'delve') break;
      const i = delve.rooms[s.delve!.room]!.exits.findIndex((e) => e.to === to);
      s = step(s, { type: 'choose', index: i }, content).state;
    }
    for (let i = 0; i < 50 && s.status === 'combat'; i++)
      s = step(s, { type: 'defend' }, content).state;
    expect(s.status).toBe('dead');
    expect(s.delve).toBeNull();
  });
});
