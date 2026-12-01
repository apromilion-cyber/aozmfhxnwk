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

/** 가문이 이미 넘은 시련 경지를 다는 플레이어 깃발 접두 (사슬 길) */
export const WALL_OPEN = 'wall-open:';

/** 플레이어 깃발에서 열린 시련 경지 id 목록 */
export function openWalls(flags: readonly string[]): string[] {
  return flags.filter((f) => f.startsWith(WALL_OPEN)).map((f) => f.slice(WALL_OPEN.length));
}

/**
 * 돌파 시련이 막는 수위의 상한 (M15). 지금 수위보다 높은 경지 가운데 처음 만나는 시련 경지의
 * 문턱 바로 아래까지만 경험이 쌓인다. 시련을 넘으면(수위가 문턱에 닿으면) 다음 시련 경지까지 열린다.
 * 가문이 연 경지(`open`)는 벽이 아니다.
 */
export function expCap(c: Content, exp: number, open: readonly string[] = []): number {
  const wall = c.realms.find((r) => r.trial && !open.includes(r.id) && r.expRequired > exp);
  return wall ? wall.expRequired - 1 : Number.POSITIVE_INFINITY;
}

/** 수위가 막혀 다음 경지로 오르려면 돌파 시련이 필요한가: 막는 경지 (없으면 undefined) */
export function realmWall(
  c: Content,
  exp: number,
  open: readonly string[] = [],
): Realm | undefined {
  const next = c.realms.find((r) => r.expRequired > exp);
  return next?.trial && !open.includes(next.id) && exp >= next.expRequired - 1 ? next : undefined;
}

/** 이 수위에서 무공을 몇 성까지 익힐 수 있는가: 무공의 상한 + 경지의 덤 (M15, 초절정부터) */
export function artStageCap(c: Content, art: MartialArt, exp: number): number {
  return art.maxStage + (art.maxStage > 1 ? realmFor(c, exp).stageBonus : 0);
}

/** 경지 단계 (0 = 첫 경지) */
export function realmIndex(c: Content, realmId: string): number {
  return c.realms.findIndex((r) => r.id === realmId);
}
