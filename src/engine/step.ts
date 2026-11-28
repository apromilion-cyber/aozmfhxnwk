import type { Content } from '../content/schema.js';
import { tileAt } from '../world/generate.js';
import type { Command } from './commands.js';
import type { GameState } from './state.js';

export interface StepResult {
  state: GameState;
  messages: string[];
}

const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/**
 * 게임 로직의 단일 진입점. 순수 함수: (상태, 명령) → (새 상태, 출력 메시지).
 * 입력 상태를 변경하지 않으며, IO를 수행하지 않는다.
 */
export function step(state: GameState, cmd: Command, content: Content): StepResult {
  switch (cmd.type) {
    case 'look':
      return { state, messages: describeHere(state, content) };

    case 'move': {
      const [dx, dy] = DELTA[cmd.dir];
      const nx = state.player.x + dx;
      const ny = state.player.y + dy;
      if (!tileAt(state.world, nx, ny)) {
        return { state, messages: ['더 이상 갈 수 없는 곳이다.'] };
      }
      const next: GameState = {
        ...state,
        tick: state.tick + 1,
        player: { ...state.player, x: nx, y: ny },
      };
      return { state: next, messages: describeHere(next, content) };
    }

    case 'rest': {
      const p = state.player;
      const next: GameState = {
        ...state,
        tick: state.tick + 2,
        player: { ...p, hp: Math.min(p.maxHp, p.hp + 20) },
      };
      return { state: next, messages: ['가부좌를 틀고 운기조식한다. 기혈이 회복된다.'] };
    }

    case 'status': {
      const p = state.player;
      const arts = p.martialArts
        .map((a) => `${content.martialArts.find((m) => m.id === a.id)?.name ?? a.id} ${a.stage}성`)
        .join(', ');
      return {
        state,
        messages: [
          `【${p.name}】 기혈 ${p.hp}/${p.maxHp} · 내력 ${p.internalEnergy}`,
          `무공: ${arts || '없음'}`,
          `경과: ${Math.floor(state.tick / 12)}일 ${state.tick % 12}시진`,
        ],
      };
    }

    case 'help':
      return {
        state,
        messages: ['명령: 보기(l) · 북/남/동/서(n/s/e/w) · 휴식(r) · 상태(st) · 종료(q)'],
      };

    case 'quit':
      return { state, messages: ['강호를 떠난다...'] };
  }
}

function describeHere(state: GameState, content: Content): string[] {
  const tile = tileAt(state.world, state.player.x, state.player.y);
  const region = content.regions.find((r) => r.id === tile?.regionId);
  if (!region) return ['알 수 없는 곳이다.'];
  return [`[${region.name}] (${state.player.x}, ${state.player.y})`, region.description];
}
