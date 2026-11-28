import type { Rng } from '../core/rng.js';
import type { Region } from '../content/schema.js';

export interface Tile {
  x: number;
  y: number;
  regionId: string;
}

export interface WorldMap {
  width: number;
  height: number;
  tiles: Tile[]; // row-major: index = y * width + x
}

/** 시드 기반 월드 생성. 동일 시드 → 동일 월드 (결정론). */
export function generateWorld(
  rng: Rng,
  regions: readonly Region[],
  width = 8,
  height = 8,
): WorldMap {
  const table = regions.map((r) => ({ item: r.id, weight: r.weight }));
  const tiles: Tile[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      tiles.push({ x, y, regionId: rng.weighted(table) });
    }
  }
  return { width, height, tiles };
}

export function tileAt(world: WorldMap, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return undefined;
  return world.tiles[y * world.width + x];
}
