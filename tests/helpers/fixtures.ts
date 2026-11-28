import { loadContent } from '../../src/content/load.js';
import { getEnemy } from '../../src/content/lookup.js';
import { enemyFoe, startCombat } from '../../src/engine/combat.js';
import { Ctx } from '../../src/engine/context.js';
import { newGame } from '../../src/engine/newgame.js';
import type { GameState } from '../../src/engine/state.js';

export const content = loadContent();

/** newGame 은 월드·NPC 생성 비용이 있으므로 시드별로 캐시하고 복사본을 돌려준다 */
const cache = new Map<string, GameState>();

export function game(seed = 1, backgroundId = 'farmer_son'): GameState {
  const key = `${seed}:${backgroundId}`;
  let s = cache.get(key);
  if (!s) {
    s = newGame(seed, '테스트', backgroundId, content);
    cache.set(key, s);
  }
  return structuredClone(s);
}

/** 상태를 직접 조작하는 테스트용 컨텍스트 */
export function ctxOf(s: GameState): Ctx {
  return new Ctx(s, content);
}

/** 지정한 적과 전투 중인 상태를 만든다 */
export function inCombat(enemyId: string, seed = 1, backgroundId = 'farmer_son'): GameState {
  const ctx = ctxOf(game(seed, backgroundId));
  startCombat(ctx, enemyFoe(getEnemy(content, enemyId)));
  return ctx.commit();
}
