export type Direction = 'n' | 's' | 'e' | 'w';

/** 엔진이 처리하는 명령. 저장/종료 같은 메타 명령은 UI 레이어가 처리한다. index 는 0-based. */
export type Command =
  | { type: 'look' }
  | { type: 'move'; dir: Direction }
  | { type: 'rest' }
  | { type: 'train'; index: number | null }
  | { type: 'status' }
  | { type: 'arts' }
  | { type: 'help' }
  | { type: 'map' }
  | { type: 'rep' }
  | { type: 'attack'; index: number }
  | { type: 'defend' }
  | { type: 'flee' }
  | { type: 'use'; index: number | null }
  | { type: 'inventory' }
  | { type: 'talk'; index: number }
  | { type: 'challenge'; index: number | null }
  | { type: 'inn' }
  | { type: 'rumor' }
  | { type: 'shop' }
  | { type: 'buy'; index: number | null }
  | { type: 'board' }
  | { type: 'accept'; index: number | null }
  | { type: 'journal' };

const DIR_ALIASES: Record<string, Direction> = {
  n: 'n',
  north: 'n',
  북: 'n',
  s: 's',
  south: 's',
  남: 's',
  e: 'e',
  east: 'e',
  동: 'e',
  w: 'w',
  west: 'w',
  서: 'w',
};

type Verb = Exclude<Command['type'], 'move'>;

const VERBS: Record<string, Verb> = {
  l: 'look',
  look: 'look',
  보기: 'look',
  r: 'rest',
  rest: 'rest',
  휴식: 'rest',
  t: 'train',
  train: 'train',
  수련: 'train',
  st: 'status',
  status: 'status',
  상태: 'status',
  m: 'arts',
  arts: 'arts',
  무공: 'arts',
  h: 'help',
  help: 'help',
  '?': 'help',
  도움: 'help',
  map: 'map',
  지도: 'map',
  rep: 'rep',
  평판: 'rep',
  a: 'attack',
  attack: 'attack',
  공격: 'attack',
  d: 'defend',
  defend: 'defend',
  방어: 'defend',
  f: 'flee',
  flee: 'flee',
  도주: 'flee',
  u: 'use',
  use: 'use',
  사용: 'use',
  i: 'inventory',
  inv: 'inventory',
  소지품: 'inventory',
  talk: 'talk',
  대화: 'talk',
  fight: 'challenge',
  challenge: 'challenge',
  도전: 'challenge',
  inn: 'inn',
  객잔: 'inn',
  rumor: 'rumor',
  소문: 'rumor',
  shop: 'shop',
  상점: 'shop',
  buy: 'buy',
  구매: 'buy',
  board: 'board',
  의뢰: 'board',
  accept: 'accept',
  수락: 'accept',
  j: 'journal',
  journal: 'journal',
  일지: 'journal',
};

/** "3" → 2 (1-based 입력을 0-based 로). 숫자가 아니면 null */
function toIndex(arg: string): number | null {
  if (!/^\d+$/.test(arg)) return null;
  const n = Number(arg);
  return n >= 1 ? n - 1 : null;
}

/** 사용자 입력 문자열 → Command. 파싱 실패 시 null. */
export function parseCommand(input: string): Command | null {
  const [verb = '', arg = ''] = input.trim().toLowerCase().split(/\s+/);
  const dir = DIR_ALIASES[verb];
  if (dir) return { type: 'move', dir };
  if (verb === 'go' || verb === 'move' || verb === '이동') {
    const d = DIR_ALIASES[arg];
    return d ? { type: 'move', dir: d } : null;
  }
  // 전투 중 숫자만 입력하면 해당 초식으로 공격
  const bare = toIndex(verb);
  if (bare !== null) return { type: 'attack', index: bare };

  const type = VERBS[verb];
  const index = toIndex(arg);
  switch (type) {
    case undefined:
      return null;
    case 'attack':
      return { type, index: arg ? (index ?? -1) : 0 };
    case 'talk':
      return { type, index: arg ? (index ?? -1) : 0 };
    case 'train':
    case 'use':
    case 'challenge':
    case 'buy':
    case 'accept':
      return { type, index };
    default:
      return { type };
  }
}
