import type { Content } from '../content/schema.js';
import { distance } from '../world/generate.js';
import { factionHome } from './npc.js';
import type { GameState } from './state.js';

/**
 * 타일별 지배 세력 계산. 세력 본거지에서의 거리와 세력 크기로 영향력을 구하고,
 * 가장 큰 영향력이 임계값을 넘으면 그 세력의 영역이 된다. ('' = 무주지)
 */
export function computeTerritory(s: GameState, c: Content): string[] {
  const b = c.balance;
  const homes = s.factions
    .map((f) => ({ f, home: factionHome(s.world, f.id) }))
    .filter(
      (h): h is { f: (typeof s.factions)[number]; home: NonNullable<typeof h.home> } => !!h.home,
    );
  return s.world.tiles.map((t) => {
    let best = '';
    let bestInfluence = b.territoryMinInfluence;
    for (const { f, home } of homes) {
      const influence = f.power * Math.exp(-distance(t, home) / b.territoryRadius);
      if (influence > bestInfluence || (influence === bestInfluence && f.id < best)) {
        best = f.id;
        bestInfluence = influence;
      }
    }
    return best;
  });
}

export function territoryAt(s: GameState, x: number, y: number): string {
  return s.territory[y * s.world.width + x] ?? '';
}
