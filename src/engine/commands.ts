export type Direction = 'n' | 's' | 'e' | 'w';

/** 엔진이 처리하는 명령. 저장/종료 같은 메타 명령은 UI 레이어가 처리한다. index 는 0-based. */
export type Command =
  | { type: 'look' }
  | { type: 'move'; dir: Direction }
  | { type: 'rest' }
  | { type: 'train'; index: number | null }
  | { type: 'status' }
  | { type: 'arts' }
  | { type: 'help'; topic?: string }
  | { type: 'map'; list: boolean; zones?: boolean }
  | { type: 'rep' }
  | { type: 'attack'; index: number; target?: number; targetOrArt?: true }
  | { type: 'combo'; index: number; target?: number; targetOrArt?: true }
  | { type: 'defend' }
  | { type: 'flee' }
  | { type: 'use'; index: number | null }
  | { type: 'inventory' }
  | { type: 'equipment' }
  | { type: 'equip'; index: number | null }
  | { type: 'unequip'; slot: string }
  | { type: 'sell'; index: number | null }
  | { type: 'fortunes' }
  | { type: 'talk'; index: number; topic?: TalkTopic }
  | { type: 'recruit'; index: number | null; confirm: boolean }
  | { type: 'marry'; index: number | null; confirm: boolean }
  | { type: 'disciple'; index: number | null; confirm: boolean }
  | { type: 'teach'; index: number }
  | { type: 'companions' }
  | { type: 'dismiss'; index: number }
  | { type: 'challenge'; index: number | null }
  | { type: 'apprentice'; index: number }
  | { type: 'master' }
  | { type: 'inn' }
  | { type: 'rumor' }
  | { type: 'shop' }
  | { type: 'buy'; index: number | null }
  | { type: 'board' }
  | { type: 'accept'; index: number | null }
  | { type: 'journal' }
  | { type: 'manuals' }
  | { type: 'decode'; index: number | null }
  | { type: 'appraise'; index: number | null }
  | { type: 'bookstall' }
  | { type: 'buybook'; index: number | null }
  | { type: 'sect' }
  | { type: 'join' }
  | { type: 'learn'; index: number | null }
  | { type: 'task' }
  | { type: 'leave' }
  | { type: 'choose'; index: number }
  | { type: 'retire'; confirm: boolean }
  | { type: 'found'; confirm: boolean; lead?: boolean }
  | { type: 'legends' }
  | { type: 'chronicle' }
  | { type: 'news' }
  | { type: 'tourney' }
  | { type: 'tutorial'; on: boolean | null }
  | { type: 'travel'; index: number | null }
  | { type: 'enter'; confirm: boolean }
  | { type: 'breakthrough'; confirm: boolean }
  | { type: 'heart'; index: number | null }
  | { type: 'create'; index: number | null }
  | { type: 'escape' }
  | { type: 'manage'; action: ManageAction; index?: number; members?: number[]; amount?: number }
  | { type: 'trade'; action: TradeAction; index?: number; qty?: number };

export type TradeAction = 'view' | 'buy' | 'sell';
const TRADE: Record<string, TradeAction> = {
  구매: 'buy',
  사기: 'buy',
  buy: 'buy',
  판매: 'sell',
  팔기: 'sell',
  sell: 'sell',
};

export type ManageAction =
  | 'view'
  | 'recruit'
  | 'train'
  | 'dispatch'
  | 'deploy'
  | 'duel'
  | 'build'
  | 'donate'
  | 'withdraw'
  | 'chief'
  | 'declare';
const MANAGE: Record<string, ManageAction> = {
  모집: 'recruit',
  recruit: 'recruit',
  수련: 'train',
  train: 'train',
  파견: 'dispatch',
  배치: 'deploy',
  결전: 'duel',
  dispatch: 'dispatch',
  건설: 'build',
  build: 'build',
  헌납: 'donate',
  donate: 'donate',
  인출: 'withdraw',
  withdraw: 'withdraw',
  수제자: 'chief',
  chief: 'chief',
  선전포고: 'declare',
  declare: 'declare',
};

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
  // 한글 자판 상태로 영문 단축키를 친 경우 (두벌식)
  ㅜ: 'n',
  ㄴ: 's',
  ㄷ: 'e',
  ㅈ: 'w',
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
  도움말: 'help',
  map: 'map',
  지도: 'map',
  rep: 'rep',
  평판: 'rep',
  a: 'attack',
  attack: 'attack',
  공격: 'attack',
  co: 'combo',
  combo: 'combo',
  협공: 'combo',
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
  eq: 'equipment',
  gear: 'equipment',
  장비: 'equipment',
  wear: 'equip',
  equip: 'equip',
  착용: 'equip',
  unequip: 'unequip',
  remove: 'unequip',
  해제: 'unequip',
  sell: 'sell',
  판매: 'sell',
  fortunes: 'fortunes',
  기연록: 'fortunes',
  recruit: 'recruit',
  동행: 'recruit',
  영입: 'recruit',
  companions: 'companions',
  동료: 'companions',
  dismiss: 'dismiss',
  작별: 'dismiss',
  talk: 'talk',
  대화: 'talk',
  fight: 'challenge',
  challenge: 'challenge',
  도전: 'challenge',
  혼인: 'marry',
  청혼: 'marry',
  marry: 'marry',
  제자: 'disciple',
  문하: 'disciple',
  disciple: 'disciple',
  가르침: 'teach',
  가르치기: 'teach',
  teach: 'teach',
  사사: 'apprentice',
  배사: 'apprentice',
  apprentice: 'apprentice',
  사부: 'master',
  master: 'master',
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
  b: 'manuals',
  books: 'manuals',
  비급: 'manuals',
  decode: 'decode',
  해독: 'decode',
  appraise: 'appraise',
  감정: 'appraise',
  bookstall: 'bookstall',
  서책: 'bookstall',
  buybook: 'buybook',
  서책구매: 'buybook',
  sect: 'sect',
  문파: 'sect',
  사문: 'sect',
  경영: 'manage',
  교역: 'trade',
  trade: 'trade',
  manage: 'manage',
  join: 'join',
  입문: 'join',
  learn: 'learn',
  배움: 'learn',
  task: 'task',
  과제: 'task',
  leave: 'leave',
  탈문: 'leave',
  c: 'choose',
  choose: 'choose',
  선택: 'choose',
  retire: 'retire',
  은거: 'retire',
  found: 'found',
  창파: 'found',
  legends: 'legends',
  전설: 'legends',
  chronicle: 'chronicle',
  연대기: 'chronicle',
  연표: 'chronicle',
  news: 'news',
  정세: 'news',
  tourney: 'tourney',
  대회: 'tourney',
  무림대회: 'tourney',
  비무대회: 'tourney',
  tutorial: 'tutorial',
  travel: 'travel',
  enter: 'enter',
  들어가기: 'enter',
  진입: 'enter',
  escape: 'escape',
  breakthrough: 'breakthrough',
  heart: 'heart',
  create: 'create',
  창안: 'create',
  심법: 'heart',
  돌파: 'breakthrough',
  폐관: 'breakthrough',
  탈출: 'escape',
  여정: 'travel',
  역마: 'travel',
  승선: 'travel',
  안내: 'tutorial',
  튜토리얼: 'tutorial',
  // 한글 자판 상태로 친 단축키 (두벌식: l=ㅣ r=ㄱ t=ㅅ m=ㅡ h=ㅗ a=ㅁ d=ㅇ f=ㄹ u=ㅕ i=ㅑ j=ㅓ b=ㅠ c=ㅊ)
  ㅣ: 'look',
  ㄱ: 'rest',
  ㅅ: 'train',
  ㄴㅅ: 'status',
  ㅡ: 'arts',
  ㅗ: 'help',
  ㅁ: 'attack',
  ㅇ: 'defend',
  ㄹ: 'flee',
  ㅕ: 'use',
  ㅑ: 'inventory',
  ㅓ: 'journal',
  ㅠ: 'manuals',
  ㅊ: 'choose',
};

/** 자동완성 후보: 사람이 읽을 수 있는 명령어 (한 글자 단축키·자모 제외) */
export const COMMAND_WORDS: readonly string[] = [
  ...new Set([...Object.keys(VERBS), ...Object.keys(DIR_ALIASES), '이동', 'go']),
]
  .filter((w) => w.length > 1 && !/^[ㄱ-ㅣ]+$/.test(w))
  .sort((a, b) => a.localeCompare(b));

const ON = new Set(['on', '켜기', '켬', '켜']);
const OFF = new Set(['off', '끄기', '끔', '꺼']);
const LIST = new Set(['list', '목록', 'l']);
const ZONES = new Set(['zone', 'zones', '권역']);

const CONFIRM = new Set(['확정', 'y', 'yes', 'confirm']);
/** 창파 이끌기 (M18.1): 엔딩 대신 문파를 이끌며 계속한다 */
const LEAD = new Set(['이끌기', '계속', 'lead']);

/** M17.3 대화 화제 */
export type TalkTopic = 'rumor' | 'request' | 'secret';
export const TOPICS: Record<string, TalkTopic> = {
  소문: 'rumor',
  부탁: 'request',
  비밀: 'secret',
  '1': 'rumor',
  '2': 'request',
  '3': 'secret',
};

/** "3" → 2 (1-based 입력을 0-based 로). 숫자가 아니면 null */
function toIndex(arg: string): number | null {
  if (!/^\d+$/.test(arg)) return null;
  const n = Number(arg);
  return n >= 1 ? n - 1 : null;
}

/** 사용자 입력 문자열 → Command. 파싱 실패 시 null. */
export function parseCommand(input: string): Command | null {
  const [verb = '', arg = '', second = '', extra = ''] = input.trim().toLowerCase().split(/\s+/);
  const dir = DIR_ALIASES[verb];
  if (dir) return { type: 'move', dir };
  if (verb === 'go' || verb === 'move' || verb === '이동') {
    const d = DIR_ALIASES[arg];
    return d ? { type: 'move', dir: d } : null;
  }
  // 숫자만 입력하면 전투 중엔 해당 초식으로 공격, 기연 중엔 선택지 (step 이 상태에 맞게 해석)
  const bare = toIndex(verb);
  if (bare !== null) return { type: 'attack', index: bare };

  const type = VERBS[verb];
  // `문파 경영 …` 은 `경영 …` 과 같다 (M18.2)
  if (type === 'sect' && arg === '경영')
    return parseCommand(input.trim().split(/\s+/).slice(1).join(' '));
  const index = toIndex(arg);
  switch (type) {
    case undefined:
      return null;
    case 'attack':
    case 'combo':
      if (extra) return null;
      if (second) return { type, index: toIndex(second) ?? -1, target: index ?? -1 };
      // 한 숫자를 붙인 공격은 적이 여럿이면 대상, 그 밖에는 초식 번호다.
      return arg ? { type, index: index ?? -1, targetOrArt: true } : { type, index: 0 };
    case 'recruit':
    case 'marry':
    case 'disciple':
      if (extra || (second && !CONFIRM.has(second))) return null;
      return { type, index: arg ? (index ?? -1) : null, confirm: CONFIRM.has(second) };
    case 'dismiss':
      return { type, index: index ?? -1 };
    case 'talk': {
      if (extra || (second && !TOPICS[second])) return null;
      const topic = TOPICS[second];
      return { type, index: arg ? (index ?? -1) : 0, ...(topic ? { topic } : {}) };
    }
    case 'apprentice':
    case 'teach':
      return { type, index: arg ? (index ?? -1) : 0 };
    case 'choose':
      return { type, index: index ?? -1 };
    case 'found':
      return LEAD.has(arg)
        ? { type, confirm: false, lead: true }
        : { type, confirm: CONFIRM.has(arg) };
    case 'retire':
    case 'enter':
    case 'breakthrough':
      return { type, confirm: CONFIRM.has(arg) };
    case 'map':
      return ZONES.has(arg) ? { type, list: false, zones: true } : { type, list: LIST.has(arg) };
    case 'manage': {
      if (!arg) return { type, action: 'view' };
      const action = MANAGE[arg];
      if (action === 'donate' || action === 'withdraw') {
        const amount = /^\d+$/.test(second) ? Number(second) : 0;
        return amount > 0 && !extra ? { type, action, amount } : null;
      }
      if (action === 'dispatch' && extra) {
        // 경영 파견 [임무] [문도 번호…]
        const picks = input.trim().split(/\s+/).slice(3).map(toIndex);
        if (picks.some((x) => x === null)) return null;
        return { type, action, index: toIndex(second) ?? -1, members: picks as number[] };
      }
      const numbered = action === 'dispatch' || action === 'build' || action === 'chief';
      if (!action || extra || (second && !numbered)) return null;
      return numbered ? { type, action, index: toIndex(second) ?? -1 } : { type, action };
    }
    case 'trade': {
      // 교역 · 교역 구매 N [수량] · 교역 판매 N [수량]
      if (!arg) return { type, action: 'view' };
      const action = TRADE[arg];
      const at = toIndex(second);
      const qty = extra ? (/^\d+$/.test(extra) ? Number(extra) : 0) : 1;
      if (!action || at === null || qty < 1 || input.trim().split(/\s+/).length > 4) return null;
      return { type, action, index: at, qty };
    }
    case 'master':
    case 'companions':
    case 'escape':
      return { type }; // (기본 분기의 유니온이 TS 판별 한도 25개를 넘지 않도록 따로)
    case 'help':
      return arg ? { type, topic: arg } : { type };
    case 'unequip':
      return { type, slot: arg };
    case 'tutorial':
      return { type, on: ON.has(arg) ? true : OFF.has(arg) ? false : null };
    case 'train':
    case 'decode':
    case 'appraise':
    case 'buybook':
    case 'learn':
    case 'use':
    case 'challenge':
    case 'buy':
    case 'accept':
    case 'equip':
    case 'sell':
    case 'travel':
    case 'heart':
    case 'create':
      return { type, index };
    case 'chronicle': // 인자 없는 명령이 25개를 넘으면 TS가 default 의 { type } 을 좁히지 못한다
      return { type };
    default:
      return { type };
  }
}
