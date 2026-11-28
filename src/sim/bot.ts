import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { attackArts, maxHp } from '../engine/character.js';
import type { Command, Direction } from '../engine/commands.js';
import { step } from '../engine/step.js';
import type { GameState } from '../engine/state.js';
import { getArt, getRegion, realmFor } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';

const DIRS: Direction[] = ['n', 's', 'e', 'w'];

/** 그럴듯하게 플레이하는 휴리스틱 봇. 밸런스 시뮬레이션용. */
export function heuristicCommand(s: GameState, c: Content, rng: Rng): Command {
  const p = s.player;
  const hpRatio = p.hp / maxHp(p, c);
  const salve = p.inventory.findIndex((x) => x.id === 'wound_salve');
  if (s.status === 'combat') {
    if (hpRatio < 0.3 && salve >= 0) return { type: 'use', index: salve };
    if (hpRatio < 0.25 && rng.chance(0.6)) return { type: 'flee' };
    const arts = attackArts(p, c);
    let best = arts.length - 1;
    arts.forEach(({ art, stage }, i) => {
      const cur = arts[best];
      if (!cur) return;
      const score = art.power * (1 + stage * 0.12);
      const curScore = cur.art.power * (1 + cur.stage * 0.12);
      if (art.internalCost <= p.internalEnergy && score > curScore) best = i;
    });
    return { type: 'attack', index: best };
  }
  const inTown = siteAt(s.world, p.x, p.y)?.kind === 'town';
  if (inTown && hpRatio < 0.7 && p.silver >= c.balance.innPrice) return { type: 'inn' };
  if (inTown && p.silver >= 30 && salve < 0) return { type: 'buy', index: 0 };
  if (hpRatio < 0.5) return { type: 'rest' };
  const trainable = p.arts
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.stage < getArt(c, a.id).maxStage);
  if (trainable.length && (p.insight > 0 || rng.chance(0.2))) {
    return { type: 'train', index: rng.pick(trainable).i };
  }
  return { type: 'move', dir: chooseDirection(s, c, rng) };
}

const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/** 위험 표시를 읽는 플레이어처럼: 감당할 수 있는 위험도의 칸을 우선한다. */
function chooseDirection(s: GameState, c: Content, rng: Rng): Direction {
  const realmIndex = c.realms.indexOf(realmFor(c, s.player.exp));
  const tolerance = 2 + realmIndex * 2;
  const safe = DIRS.filter((d) => {
    const tile = tileAt(s.world, s.player.x + DELTA[d][0], s.player.y + DELTA[d][1]);
    return tile && getRegion(c, tile.regionId).danger <= tolerance;
  });
  // 사방의 위험도가 보이므로, 사람처럼 대부분 안전한 쪽을 고른다
  return rng.pick(safe.length && rng.chance(0.95) ? safe : DIRS);
}

/** 무작위(유효하지 않은 것 포함) 명령 생성. 퍼징용. */
export function randomCommand(rng: Rng): Command {
  const roll = rng.int(0, 13);
  switch (roll) {
    case 10:
      return rng.pick<Command>([
        { type: 'map' },
        { type: 'rep' },
        { type: 'inventory' },
        { type: 'journal' },
        { type: 'inn' },
        { type: 'rumor' },
        { type: 'shop' },
        { type: 'board' },
      ]);
    case 11:
      return rng.pick<Command>([
        { type: 'buy', index: rng.chance(0.2) ? null : rng.int(0, 4) },
        { type: 'accept', index: rng.chance(0.2) ? null : rng.int(0, 3) },
        { type: 'use', index: rng.chance(0.2) ? null : rng.int(0, 3) },
      ]);
    case 12:
      return { type: 'talk', index: rng.int(-1, 3) };
    case 13:
      return { type: 'challenge', index: rng.chance(0.2) ? null : rng.int(0, 3) };
    case 0:
      return { type: 'look' };
    case 1:
    case 2:
      return { type: 'move', dir: rng.pick(DIRS) };
    case 3:
      return { type: 'rest' };
    case 4:
      return { type: 'train', index: rng.chance(0.2) ? null : rng.int(0, 4) };
    case 5:
      return rng.pick<Command>([{ type: 'status' }, { type: 'arts' }, { type: 'help' }]);
    case 6:
    case 7:
      return { type: 'attack', index: rng.int(-1, 4) };
    case 8:
      return { type: 'defend' };
    default:
      return { type: 'flee' };
  }
}

export interface SimResult {
  state: GameState;
  steps: number;
}

/** 봇으로 한 판을 끝까지(또는 maxSteps 까지) 진행 */
export function simulateRun(
  initial: GameState,
  c: Content,
  botSeed: number,
  maxSteps = 3000,
  policy: (s: GameState, c: Content, rng: Rng) => Command = heuristicCommand,
): SimResult {
  const rng = new Rng(botSeed);
  let state = initial;
  let steps = 0;
  while (state.status !== 'dead' && steps < maxSteps) {
    state = step(state, policy(state, c, rng), c).state;
    steps++;
  }
  return { state, steps };
}
