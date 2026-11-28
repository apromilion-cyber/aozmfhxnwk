import martialArts from '../../data/martial-arts.json' with { type: 'json' };
import regions from '../../data/regions.json' with { type: 'json' };
import { ContentSchema, type Content } from './schema.js';

/** data/*.json 을 스키마 검증 후 반환. 검증 실패 시 즉시 예외 (fail-fast). */
export function loadContent(): Content {
  const content = ContentSchema.parse({ martialArts, regions });
  assertUniqueIds('martialArts', content.martialArts);
  assertUniqueIds('regions', content.regions);
  return content;
}

function assertUniqueIds(kind: string, list: readonly { id: string }[]): void {
  const seen = new Set<string>();
  for (const { id } of list) {
    if (seen.has(id)) throw new Error(`[content] ${kind} 에 중복 id: ${id}`);
    seen.add(id);
  }
}
