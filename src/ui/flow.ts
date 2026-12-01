import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { completeArg, resolveArgName } from '../engine/args.js';
import { COMMAND_WORDS, parseCommand, type Command } from '../engine/commands.js';
import { dayOf } from '../engine/clock.js';
import { SaveError, SaveVersionError } from '../engine/save.js';
import { withCreatedArts } from '../engine/family.js';
import { newGame } from '../engine/newgame.js';
import { rollStats, type GameState } from '../engine/state.js';
import { runSummary, step } from '../engine/step.js';
import { formatLine, paint, parseMode, type DisplayMode } from './display.js';
import { statusBar } from './statusbar.js';
import {
  buildSetup,
  chronicleLines,
  familyLines,
  familySectSeed,
  familyTreeLines,
  legacyGoalLines,
  defaultChoices,
  heirOption,
  inheritLine,
  LegacyError,
  recordLife,
  spend,
  unlockedContent,
  unlockText,
  type Legacy,
  type LifeChoices,
} from '../engine/legacy.js';
import { menuEntries, menuLines } from './legacy-menu.js';

/**
 * 게임 흐름 (M20.5에 terminal.ts에서 뗌): 칸 고르기 → 이어하기·환생 → 한 생애 → 결산.
 * node 를 쓰지 않는다. 입출력·칸 저장·설정·크래시 기록은 `Host`로 받아 터미널과 웹이 함께 쓴다.
 * 게임 규칙을 두지 않는다. 메타 명령(저장·종료·모드·다시)과 생애 사이의 흐름만.
 */
export interface GameIo {
  /** 한 줄 입력. 입력이 끝나면(EOF·창 닫기) null */
  ask(prompt: string): Promise<string | null>;
  /** 모드에 맞춰 꾸민 한 줄 */
  print(line: string): void;
}

/** 세이브 칸 하나의 저장소 (터미널: 칸 폴더의 파일, 웹: localStorage 키 하나) */
export interface SlotStore {
  hasSave(): boolean;
  readSave(content: Content): GameState;
  writeSave(state: GameState): void;
  readLegacy(): { legacy: Legacy; warning: string | null };
  /** 새 생애의 세이브와 지출, 또는 결산과 세이브 삭제(null)를 함께 확정 */
  persistLifeChange(legacy: Legacy, save: GameState | null): void;
  /** 중단된 생애 저장을 복구했으면 true */
  recover(content: Content): boolean;
  /** 칸 고르기 화면의 한 줄 */
  summary(content: Content): string;
}

export interface CrashInfo {
  error: unknown;
  state: GameState;
  command: Command;
}

export interface Host {
  io: GameIo;
  slot(n: number): SlotStore;
  readMode(): DisplayMode | null;
  writeMode(mode: DisplayMode): void;
  /** 엔진 예외의 재현 기록을 남기고 위치를 돌려준다 (남기지 못하면 null) */
  crash(info: CrashInfo): string | null;
}

export interface GameOptions {
  seed?: string | undefined;
  /** 실행 인자·환경으로 정한 기본 표시 방식 (저장된 설정이 있으면 그쪽이 우선) */
  mode: DisplayMode;
  /** 실행 인자로 모드를 명시했으면 저장된 설정보다 우선한다 */
  modeForced: boolean;
  /** 세이브 칸. null이면 시작할 때 고른다 */
  slot: number | null;
}

export const SLOT_COUNT = 3;

/** 칸 요약 한 줄: 비었음 / 생애 N번 · 진행 중 이름 N일째 */
export function slotLine(legacy: Legacy, save: GameState | null, content: Content): string {
  const parts: string[] = [];
  if (legacy.lives.length) parts.push(`생애 ${legacy.lives.length}번`);
  if (save) parts.push(`진행 중 ${save.player.name} ${dayOf(save.tick, content)}일째`);
  return parts.join(' · ') || '비었음';
}

/** 진행 중인 생애의 상태 (인자 자동완성용). 생애 밖에서는 null. */
let current: GameState | null = null;
export const currentState = () => current;

/**
 * 첫 단어 자동완성. 인자 단계(공백 뒤)는 완성하지 않는다.
 * 후보가 하나면 공백까지 붙여 바로 인자를 칠 수 있게 한다.
 */
export function completeCommand(words: readonly string[], line: string): string[] {
  if (/\s/.test(line.trimStart())) return [];
  const head = line.trimStart();
  const hits = words.filter((w) => w.startsWith(head));
  return hits.length === 1 ? [`${hits[0]} `] : hits;
}

/** Tab 완성 (터미널·웹 공용): 인자 단계는 지금 상태의 무공·소지품·진열 이름, 아니면 명령 */
export function completeLine(content: Content, line: string): string[] {
  if (current && /\S\s/.test(line)) {
    try {
      return completeArg(current, content, line);
    } catch {
      return [];
    }
  }
  return completeCommand([...COMMAND_WORDS, ...UI_WORDS], line);
}

let host: Host;
/** 지금 칸 (웹이 창을 닫을 때 저장하려고) */
let active: SlotStore | null = null;

/** 진행 중인 생애를 지금 칸에 저장한다 (웹: 창을 닫을 때). 생애 밖이면 false */
export function saveNow(): boolean {
  if (!current || !active) return false;
  active.writeSave(current);
  return true;
}

/** 현재 표시 방식. 게임 중 '모드' 명령으로 바뀐다. */
let mode: DisplayMode = 'color';
const tint = (color: Parameters<typeof paint>[1], text: string) => paint(mode, color, text);

export async function runGame(content: Content, h: Host, opts: GameOptions): Promise<void> {
  host = h;
  const io = h.io;
  const saved = h.readMode();
  mode = opts.modeForced || !saved ? opts.mode : saved;
  current = null;
  active = null;
  let fixedSeed = opts.seed ? Rng.hashSeed(opts.seed) : null;
  const slot = opts.slot ?? (await chooseSlot(io, content));
  if (slot === null) return;
  const store = h.slot(slot);
  active = store;
  if (store.recover(content)) print(['중단된 생애 기록을 복구했다.']);
  const loaded = store.readLegacy();
  if (loaded.warning) print([tint('red', loaded.warning)]);
  let legacy = loaded.legacy;
  for (;;) {
    let state = await tryContinue(io, content, store);
    if (!state) {
      const created = await createCharacter(io, content, legacy, fixedSeed);
      if (!created) return;
      ({ state, legacy } = created);
      store.persistLifeChange(legacy, state);
    }
    fixedSeed = null; // 고정 시드는 첫 판에만 적용
    const ended = await play(io, state, content, store);
    current = null;
    if (!ended) return;
    legacy = settleLife(legacy, ended, content, store);
    const again = await io.ask(tint('yellow', '\n다시 환생하겠는가? (y/n) '));
    if (again?.trim().toLowerCase() !== 'y') return;
  }
}

/** 끝난 생애를 계승 기록에 남기고 결과를 보여 준다 */
function settleLife(
  legacy: Legacy,
  { state, messages }: ReturnType<typeof step>,
  content: Content,
  store: SlotStore,
): Legacy {
  const { legacy: next, record, newlyUnlocked } = recordLife(legacy, state, content);
  store.persistLifeChange(next, null);
  const fresh = [
    ...newlyUnlocked.backgrounds.map((x) => `출신 「${x.name}」`),
    ...newlyUnlocked.perks.map((x) => `계승 특성 「${x.name}」`),
    ...newlyUnlocked.modifiers.map((x) => `수정자 「${x.name}」`),
    ...newlyUnlocked.starts.map((x) => `시작 지점 「${x.name}」`),
  ];
  print([
    ...messages,
    '',
    ...runSummary(state, content).map((l) => tint('yellow', l)),
    '',
    tint('magenta', `계승 포인트 +${record.points} (보유 ${next.points})`),
    ...fresh.map((f) => tint('magenta', `🔓 새로 열림: ${f}`)),
  ]);
  return next;
}

/** 칸 고르기 (M20.3): 칸마다 세이브·계승 기록이 따로다. Enter는 1칸 */
async function chooseSlot(io: GameIo, content: Content): Promise<number | null> {
  print(['', '어느 칸에서 하겠는가? (칸마다 가문과 강호가 따로다)']);
  for (let n = 1; n <= SLOT_COUNT; n++) print([`  ${n}. ${host.slot(n).summary(content)}`]);
  for (;;) {
    const ans = await io.ask('칸 번호 (Enter: 1) > ');
    if (ans === null) return null;
    const n = ans.trim() === '' ? 1 : Number(ans.trim());
    if (Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT) return n;
  }
}

async function tryContinue(
  io: GameIo,
  content: Content,
  store: SlotStore,
): Promise<GameState | null> {
  if (!store.hasSave()) return null;
  try {
    const state = store.readSave(content);
    const ans = await io.ask('저장된 생애가 있다. 이어서 하겠는가? (y/n) ');
    return ans?.trim().toLowerCase() === 'y' ? state : null;
  } catch (err) {
    if (!(err instanceof SaveError) || err instanceof SaveVersionError) throw err;
    print([tint('red', err.message)]);
    return null;
  }
}

const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

async function createCharacter(
  io: GameIo,
  content: Content,
  legacy: Legacy,
  fixedSeed: number | null,
): Promise<{ state: GameState; legacy: Legacy } | null> {
  print(['', tint('bold', '═══ 환생 ═══')]);
  if (legacy.lives.length > 0) {
    print(['전생의 기록', ...chronicleLines(legacy, content, 5), `계승 포인트 ${legacy.points}`]);
    // 가문 계보 (M11): 대를 이은 가문이나 가문의 문파가 있을 때만
    if (familyLines(legacy).length || familySectSeed(legacy, content))
      print(['', '가문 계보', ...familyTreeLines(legacy, content)]);
    const goals = legacyGoalLines(legacy, content);
    if (goals.length) print(['', '아직 열리지 않은 것', ...goals]);
  }
  let choices = defaultChoices(content);
  // M19.1 연대기: 마지막 생애의 강호를 이어 갈 수 있다
  if (legacy.chronicle) {
    const { year } = legacy.chronicle;
    const gap = content.balance.chronicle.gapYears;
    print([
      '',
      `영화 ${year}년, 전생이 떠난 강호가 남아 있다. ${gap}년 뒤(영화 ${year + gap}년)의 그 강호로 태어날 수 있다.`,
      `  세력의 판도와 살아남은 인물이 그대로다. 아니면 새 강호(영화 ${content.balance.chronicle.startYear}년)가 열린다.`,
    ]);
    const ans = await io.ask('같은 강호를 이어 가겠는가? (y/n) ');
    if (ans === null) return null;
    choices = { ...choices, chronicle: ans.trim().toLowerCase() === 'y' };
  }
  const heir = heirOption(legacy, content);
  if (heir) {
    const known = withCreatedArts(content, legacy.createdArts); // 자창무공(M15.5)도 이름으로
    const arts = heir.arts.map((id) => known.martialArts.find((a) => a.id === id)?.name ?? id);
    print([
      '',
      `${heir.family}가(家)의 ${heir.generation}대손으로 태어날 수 있다.`,
      ...(heir.child ? [`  전생의 맏이 ${heir.child}(으)로 태어난다.`] : []),
      `  가전무공 ${arts.join('·') || '없음'} · 물려받은 은자 ${heir.silver}냥 · 가문의 명성 ${heir.fame}`,
    ]);
    const ans = await io.ask('가문을 잇겠는가? (y/n) ');
    if (ans === null) return null;
    choices = { ...choices, heir: ans.trim().toLowerCase() === 'y' };
  }
  // shortcut: 자녀가 여럿이어도 기본 이름은 맏이, 다른 자녀는 이름을 직접 쳐서 고른다 — 고르는 메뉴가 필요하면 그때
  const fallback = (choices.heir && heir?.child) || '무명소졸';
  const name = (await io.ask(`이름을 정하라 (기본: ${fallback}) > `))?.trim();
  if (name === undefined) return null;

  const open = unlockedContent(legacy, content);
  print(['', '어떤 출신으로 태어나겠는가?']);
  content.backgrounds.forEach((b, i) => {
    const locked = !open.backgrounds.includes(b);
    print([
      locked
        ? tint('dim', `  ${i + 1}. 🔒 ${b.name} — ${unlockText(b.unlock, content)}`)
        : `  ${i + 1}. ${b.name} — ${b.description}`,
    ]);
  });
  let background = undefined as (typeof content.backgrounds)[number] | undefined;
  while (!background) {
    const ans = await io.ask('번호 > ');
    if (ans === null) return null;
    const pick = content.backgrounds[Number(ans.trim()) - 1];
    if (pick && open.backgrounds.includes(pick)) background = pick;
  }

  let seed = fixedSeed ?? randomSeed();
  for (;;) {
    const st = rollStats(seed, background.id, content);
    print([`타고난 자질 — 근력 ${st.str} · 민첩 ${st.agi} · 체질 ${st.con} · 오성 ${st.wis}`]);
    const ans = await io.ask('이대로 태어나겠는가? (y: 시작 / r: 다시 굴리기) ');
    if (ans === null) return null;
    if (ans.trim().toLowerCase() === 'r') {
      seed = randomSeed();
      continue;
    }
    break;
  }
  const chosen = await chooseLegacy(io, content, legacy, choices);
  if (!chosen) return null;
  const { setup, cost } = buildSetup(legacy, chosen, content);
  // 첫 생애에는 안내(튜토리얼)를 켠다. 게임 중 '안내 끄기'로 끌 수 있다.
  const tutorial = legacy.lives.length === 0;
  const state = newGame(seed, name || fallback, background.id, content, { ...setup, tutorial });
  const inherit = inheritLine(setup, content);
  if (inherit) print([inherit]);
  print(['', tint('dim', `시드 ${seed} · 도움말: h · 전설(연대기)`)]);
  return { state, legacy: spend(legacy, cost) };
}

/** 계승 메뉴: 번호로 토글, Enter 로 확정. 첫 생애에는 고를 것이 없어 건너뛴다. */
async function chooseLegacy(
  io: GameIo,
  content: Content,
  legacy: Legacy,
  initial: LifeChoices,
): Promise<LifeChoices | null> {
  let ch = initial;
  if (legacy.lives.length === 0) return ch;
  print([
    '',
    tint('bold', '═══ 계승 ═══'),
    '전생에서 무엇을 가져가겠는가? (번호: 선택/해제 · Enter: 확정)',
  ]);
  for (;;) {
    print(menuLines(legacy, content, ch));
    const ans = await io.ask('> ');
    if (ans === null) return null;
    if (ans.trim() === '') {
      try {
        buildSetup(legacy, ch, content);
        return ch;
      } catch (err) {
        print([tint('red', err instanceof LegacyError ? err.message : String(err))]);
        continue;
      }
    }
    const entry = menuEntries(legacy, content, ch)[Number(ans.trim()) - 1];
    if (entry) ch = entry.toggle(ch);
  }
}

const META_SAVE = new Set(['save', '저장']);
const META_QUIT = new Set(['q', 'quit', '종료', 'ㅂ']);
const META_MODE = new Set(['mode', '모드', '화면']);
const META_REPEAT = new Set(['.', '다시']);
/** 엔진이 아니라 UI 가 처리하는 명령 (자동완성 후보) */
export const UI_WORDS = ['save', '저장', 'quit', '종료', 'mode', '모드', '화면', '다시'];

/** 화면 모드 명령: 인자가 없으면 현재 모드와 사용법 */
function switchMode(arg: string): void {
  const next = parseMode(arg);
  if (!next) {
    print([
      `지금 화면: ${MODE_NAME[mode]}`,
      '모드 색 · 모드 흑백 · 모드 낭독(화면낭독기: 기호를 말로, 장식 줄 생략)',
    ]);
    return;
  }
  mode = next;
  host.writeMode(mode);
  print([`화면을 ${MODE_NAME[mode]}(으)로 바꿨다.`]);
}

const MODE_NAME: Record<DisplayMode, string> = {
  color: '색',
  plain: '흑백',
  reader: '낭독',
};

/** 한 생애를 진행한다. 끝나면(사망·엔딩) 마지막 상태, 중단하면 null. */
async function play(
  io: GameIo,
  initial: GameState,
  content: Content,
  store: SlotStore,
): Promise<ReturnType<typeof step> | null> {
  let state = initial;
  let last: Command | null = null;
  /**
   * 엔진 한 걸음. 엔진 버그로 예외가 나면 명령 직전 상태(멀쩡하다)를 저장하고
   * 재현용 크래시 기록을 남긴 뒤 null 을 돌려준다. 게임은 계속된다.
   */
  const safeStep = (cmd: Command) => {
    try {
      return step(state, cmd, content);
    } catch (err) {
      const path = host.crash({ error: err, state, command: cmd });
      store.writeSave(state);
      print([
        tint('red', '⚠ 예기치 못한 오류로 이 명령을 처리하지 못했다. 직전 상태로 되돌려 저장했다.'),
        tint('red', path ? `  오류 기록: ${path}` : '  오류 기록을 남기지 못했다.'),
        '  (기록은 이 컴퓨터에만 남는다. 버그 제보 때 파일을 첨부해 주면 그대로 재현할 수 있다.)',
      ]);
      return null;
    }
  };
  /** 상태바가 실패해도 입력은 받을 수 있어야 한다 */
  const prompt = () => {
    try {
      return statusBar(state, content, mode);
    } catch {
      return '> ';
    }
  };
  const first = safeStep({ type: 'look' }); // 첫 안내도 여기서 기록된다
  if (first) {
    state = first.state;
    print(first.messages);
  }
  for (;;) {
    current = state;
    const raw = await io.ask('\n' + prompt());
    let line = raw;
    try {
      if (raw !== null) line = resolveArgName(state, content, raw); // "착용 청강검" → "착용 3"
    } catch {
      line = raw;
    }
    const [word = '', arg = ''] = (line ?? '').trim().toLowerCase().split(/\s+/);
    if (line === null || META_QUIT.has(word)) {
      store.writeSave(state);
      print(['생애를 기록해 두고 강호를 떠난다... (다음 실행 시 이어하기)']);
      return null;
    }
    if (META_SAVE.has(word)) {
      store.writeSave(state);
      print(['생애를 기록했다.']);
      continue;
    }
    if (META_MODE.has(word)) {
      switchMode(arg);
      continue;
    }
    const cmd: Command | null = META_REPEAT.has(word) ? last : parseCommand(line);
    if (!cmd) {
      print([META_REPEAT.has(word) ? '되풀이할 명령이 없다.' : '알 수 없는 명령이다. (도움말: h)']);
      continue;
    }
    last = cmd;
    const result = safeStep(mode === 'reader' && cmd.type === 'map' ? { ...cmd, list: true } : cmd);
    if (!result) continue;
    state = result.state;
    if (state.status === 'dead' || state.status === 'ended') return result;
    print(result.messages);
  }
}

function print(lines: string[]): void {
  for (const line of lines) {
    const out = formatLine(line, mode);
    if (out !== null) host.io.print(out);
  }
}
