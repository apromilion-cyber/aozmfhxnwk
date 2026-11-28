import martialArts from '../../data/martial-arts.json' with { type: 'json' };
import regions from '../../data/regions.json' with { type: 'json' };
import backgrounds from '../../data/backgrounds.json' with { type: 'json' };
import realms from '../../data/realms.json' with { type: 'json' };
import enemies from '../../data/enemies.json' with { type: 'json' };
import encounters from '../../data/encounters.json' with { type: 'json' };
import balance from '../../data/balance.json' with { type: 'json' };
import narration from '../../data/narration.json' with { type: 'json' };
import { ContentSchema, type Content } from './schema.js';

/** 원시 데이터를 스키마·참조 무결성 검증 후 반환. 실패 시 즉시 예외 (fail-fast). */
export function parseContent(raw: unknown): Content {
  const c = ContentSchema.parse(raw);
  assertUniqueIds('martialArts', c.martialArts);
  assertUniqueIds('regions', c.regions);
  assertUniqueIds('backgrounds', c.backgrounds);
  assertUniqueIds('realms', c.realms);
  assertUniqueIds('enemies', c.enemies);
  assertUniqueIds('encounters', c.encounters);

  const artIds = new Set(c.martialArts.map((a) => a.id));
  const enemyIds = new Set(c.enemies.map((e) => e.id));
  const ref = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(`[content] 잘못된 참조: ${msg}`);
  };

  ref(artIds.has('bare_hand'), "martialArts 에 'bare_hand' 가 필요합니다");
  for (const b of c.backgrounds)
    for (const a of b.startingArts) ref(artIds.has(a), `backgrounds.${b.id} → ${a}`);
  for (const e of c.enemies) for (const a of e.arts) ref(artIds.has(a), `enemies.${e.id} → ${a}`);
  for (const e of c.encounters) {
    ref(e.minDanger <= e.maxDanger, `encounters.${e.id} minDanger > maxDanger`);
    if (e.kind === 'combat') ref(enemyIds.has(e.enemyId), `encounters.${e.id} → ${e.enemyId}`);
  }
  ref(c.realms[0]?.expRequired === 0, 'realms[0].expRequired 는 0 이어야 합니다');
  for (let i = 1; i < c.realms.length; i++) {
    const prev = c.realms[i - 1];
    const cur = c.realms[i];
    ref(!!prev && !!cur && cur.expRequired > prev.expRequired, 'realms 는 expRequired 오름차순');
  }
  return c;
}

export function loadContent(): Content {
  return parseContent({
    martialArts,
    regions,
    backgrounds,
    realms,
    enemies,
    encounters,
    balance,
    narration,
  });
}

function assertUniqueIds(kind: string, list: readonly { id: string }[]): void {
  const seen = new Set<string>();
  for (const { id } of list) {
    if (seen.has(id)) throw new Error(`[content] ${kind} 에 중복 id: ${id}`);
    seen.add(id);
  }
}
