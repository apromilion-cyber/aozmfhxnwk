export type Direction = 'n' | 's' | 'e' | 'w';

/** 엔진이 처리하는 명령. 저장/종료 같은 메타 명령은 UI 레이어가 처리한다. */
export type Command =
  | { type: 'look' }
  | { type: 'move'; dir: Direction }
  | { type: 'rest' }
  | { type: 'train'; index: number | null } // 0-based, null 이면 목록 표시
  | { type: 'status' }
  | { type: 'arts' }
  | { type: 'help' }
  | { type: 'attack'; index: number } // 0-based
  | { type: 'defend' }
  | { type: 'flee' };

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

const VERBS: Record<string, Command['type']> = {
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
  a: 'attack',
  attack: 'attack',
  공격: 'attack',
  d: 'defend',
  defend: 'defend',
  방어: 'defend',
  f: 'flee',
  flee: 'flee',
  도주: 'flee',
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

  switch (VERBS[verb]) {
    case 'look':
      return { type: 'look' };
    case 'rest':
      return { type: 'rest' };
    case 'train':
      return { type: 'train', index: toIndex(arg) };
    case 'status':
      return { type: 'status' };
    case 'arts':
      return { type: 'arts' };
    case 'help':
      return { type: 'help' };
    case 'attack':
      return { type: 'attack', index: arg ? (toIndex(arg) ?? -1) : 0 };
    case 'defend':
      return { type: 'defend' };
    case 'flee':
      return { type: 'flee' };
    default:
      return null;
  }
}
