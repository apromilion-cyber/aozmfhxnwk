import { loadContent } from '../../src/content/load.js';
import { startCombat } from '../../src/engine/combat.js';
import { Ctx } from '../../src/engine/context.js';
import { newGame, type GameState } from '../../src/engine/state.js';

export const content = loadContent();

export function game(seed = 1, backgroundId = 'farmer_son'): GameState {
  return newGame(seed, '테스트', backgroundId, content);
}

/** 지정한 적과 전투 중인 상태를 만든다 */
export function inCombat(enemyId: string, seed = 1, backgroundId = 'farmer_son'): GameState {
  const ctx = new Ctx(structuredClone(game(seed, backgroundId)), content);
  startCombat(ctx, enemyId);
  return ctx.commit();
}
