import type {
  Background,
  Content,
  Ending,
  Enemy,
  Faction,
  Fortune,
  Item,
  Manual,
  MartialArt,
  Realm,
  Region,
} from './schema.js';

function find<T extends { id: string }>(kind: string, list: readonly T[], id: string): T {
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`[content] 존재하지 않는 ${kind} id: ${id}`);
  return found;
}

export const getArt = (c: Content, id: string): MartialArt => find('무공', c.martialArts, id);
export const getRegion = (c: Content, id: string): Region => find('지역', c.regions, id);
export const getEnemy = (c: Content, id: string): Enemy => find('적', c.enemies, id);
export const getFaction = (c: Content, id: string): Faction => find('세력', c.factions, id);
export const getItem = (c: Content, id: string): Item => find('아이템', c.items, id);
export const getManual = (c: Content, id: string): Manual => find('비급', c.manuals, id);
export const getFortune = (c: Content, id: string): Fortune => find('기연', c.fortunes, id);
export const getEnding = (c: Content, id: string): Ending => find('엔딩', c.legacy.endings, id);
export const getBackground = (c: Content, id: string): Background =>
  find('출신', c.backgrounds, id);

/** 누적 경험치에 해당하는 경지 (오름차순 정렬 보장은 로더가 검증) */
export function realmFor(c: Content, exp: number): Realm {
  let current = c.realms[0] as Realm;
  for (const r of c.realms) if (exp >= r.expRequired) current = r;
  return current;
}

/** 경지 단계 (0 = 첫 경지) */
export function realmIndex(c: Content, realmId: string): number {
  return c.realms.findIndex((r) => r.id === realmId);
}
