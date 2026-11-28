export type Direction = 'n' | 's' | 'e' | 'w';

export type Command =
  | { type: 'look' }
  | { type: 'move'; dir: Direction }
  | { type: 'rest' }
  | { type: 'status' }
  | { type: 'help' }
  | { type: 'quit' };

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

/** 사용자 입력 문자열 → Command. 파싱 실패 시 null. */
export function parseCommand(input: string): Command | null {
  const [verb = '', arg = ''] = input.trim().toLowerCase().split(/\s+/);
  if (verb in DIR_ALIASES) return { type: 'move', dir: DIR_ALIASES[verb] as Direction };
  switch (verb) {
    case 'l':
    case 'look':
    case '보기':
      return { type: 'look' };
    case 'go':
    case 'move':
    case '이동': {
      const dir = DIR_ALIASES[arg];
      return dir ? { type: 'move', dir } : null;
    }
    case 'r':
    case 'rest':
    case '휴식':
      return { type: 'rest' };
    case 'st':
    case 'status':
    case '상태':
      return { type: 'status' };
    case 'h':
    case 'help':
    case '?':
    case '도움':
      return { type: 'help' };
    case 'q':
    case 'quit':
    case '종료':
      return { type: 'quit' };
    default:
      return null;
  }
}
