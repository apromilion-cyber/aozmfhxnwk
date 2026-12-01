import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { completeArg, resolveArgName } from '../engine/args.js';
import { COMMAND_WORDS, parseCommand, type Command } from '../engine/commands.js';
import { SaveError, SaveVersionError } from '../engine/save.js';
import { withCreatedArts } from '../engine/family.js';
import { newGame } from '../engine/newgame.js';
import { rollStats, type GameState } from '../engine/state.js';
import { runSummary, step } from '../engine/step.js';
import { completeCommand, Prompter } from './prompter.js';
import {
  hasSave,
  persistLifeChange,
  readHistory,
  readLegacy,
  readSave,
  readSettings,
  recoverLifeChange,
  writeHistory,
  writeSave,
  writeSettings,
} from './storage.js';
import { formatLine, paint, parseMode, type DisplayMode } from './display.js';
import { statusBar } from './statusbar.js';
import { writeCrashReport } from './crash.js';
import {
  buildSetup,
  chronicleLines,
  familyLines,
  familySectSeed,
  familyTreeLines,
  legacyGoalLines,
  defaultChoices,
  heirCandidates,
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
 * 터미널 UI: 입력을 받아 엔진에 전달하고 결과를 출력만 한다. 게임 규칙을 두지 않는다.
 * 저장/종료 같은 메타 명령과 런 사이의 흐름(환생)만 담당한다.
 */
export interface TerminalOptions {
  seed?: string | undefined;
  /** 실행 인자·환경으로 정한 기본 표시 방식 (저장된 설정이 있으면 그쪽이 우선) */
  mode: DisplayMode;
  /** 실행 인자로 모드를 명시했으면 저장된 설정보다 우선한다 */
  modeForced: boolean;
}

/** 진행 중인 생애의 상태 (인자 자동완성용). 생애 밖에서는 null. */
let current: GameState | null = null;

/** 현재 표시 방식. 게임 중 '모드' 명령으로 바뀐다. */
let mode: DisplayMode = 'color';
const tint = (color: Parameters<typeof paint>[1], text: string) => paint(mode, color, text);

export async function runTerminal(content: Content, opts: TerminalOptions): Promise<void> {
  const saved = readSettings().mode;
  mode = opts.modeForced || !saved ? opts.mode : saved;
  const io = new Prompter({
    complete: (line) => {
      // 인자 단계: 지금 상태의 무공·소지품·진열 이름으로 완성한다
      if (current && /\S\s/.test(line)) {
        try {
          return completeArg(current, content, line);
        } catch {
          return [];
        }
      }
      return completeCommand([...COMMAND_WORDS, ...UI_WORDS], line);
    },
    history: readHistory(),
  });
  const seedArg = opts.seed;
  try {
    let fixedSeed = seedArg ? Rng.hashSeed(seedArg) : null;
    if (recoverLifeChange(content)) print(['중단된 생애 기록을 복구했다.']);
    const loaded = readLegacy();
    if (loaded.warning) print([tint('red', loaded.warning)]);
    let legacy = loaded.legacy;
    for (;;) {
      let state = await tryContinue(io, content);
      if (!state) {
        const created = await createCharacter(io, content, legacy, fixedSeed);
        if (!created) return;
        ({ state, legacy } = created);
        persistLifeChange(legacy, state);
      }
      fixedSeed = null; // 고정 시드는 첫 판에만 적용
      const ended = await play(io, state, content);
      if (!ended) return;
      legacy = settleLife(legacy, ended, content);
      const again = await io.ask(tint('yellow', '\n다시 환생하겠는가? (y/n) '));
      if (again?.trim().toLowerCase() !== 'y') return;
    }
  } finally {
    const h = io.history();
    if (h.length) writeHistory(h);
    io.close();
  }
}

/** 끝난 생애를 계승 기록에 남기고 결과를 보여 준다 */
function settleLife(
  legacy: Legacy,
  { state, messages }: ReturnType<typeof step>,
  content: Content,
): Legacy {
  const { legacy: next, record, newlyUnlocked } = recordLife(legacy, state, content);
  persistLifeChange(next, null);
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

async function tryContinue(io: Prompter, content: Content): Promise<GameState | null> {
  if (!hasSave()) return null;
  try {
    const state = readSave(content);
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
  io: Prompter,
  content: Content,
  legacy: Legacy,
  fixedSeed: number | null,
): Promise<{ state: GameState; legacy: Legacy } | null> {
  print(['', tint('bold', '═══ 환생 ═══')]);
  if (legacy.lives.length > 0) {
    print(['전생의 기록', ...chronicleLines(legacy, content, 5), `계승 포인트 ${legacy.points}`]);
    if (
      familyLines(legacy).length ||
      familySectSeed(legacy, content) ||
      legacy.lives.some(({ kinship }) => kinship.spouse || kinship.children.length)
    )
      print(['', '가문 계보', ...familyTreeLines(legacy, content)]);
    const goals = legacyGoalLines(legacy, content);
    if (goals.length) print(['', '아직 열리지 않은 것', ...goals]);
  }
  let choices = defaultChoices(content);
  let defaultName = '무명소졸';
  const heirs = heirCandidates(legacy, content);
  const heir = heirs[0];
  if (heir) {
    const known = withCreatedArts(content, legacy.createdArts); // 자창무공(M15.5)도 이름으로
    const arts = heir.arts.map((id) => known.martialArts.find((a) => a.id === id)?.name ?? id);
    print([
      '',
      `${heir.family}가(家)의 ${heir.generation}대손으로 태어날 수 있다.`,
      `  가전무공 ${arts.join('·') || '없음'} · 물려받은 은자 ${heir.silver}냥 · 가문의 명성 ${heir.fame}`,
    ]);
    if (heir.child) {
      print(['  0. 새 인물', ...heirs.map(({ child }, i) => `  ${i + 1}. ${child?.name}`)]);
      for (;;) {
        const ans = await io.ask('어느 자녀로 태어나겠는가? (기본: 0) > ');
        if (ans === null) return null;
        const answer = ans.trim();
        if (!answer || answer === '0') break;
        const child = /^\d+$/.test(answer) ? heirs[Number(answer) - 1]?.child : undefined;
        if (child) {
          choices = { ...choices, heir: true, heirChildId: child.id };
          defaultName = child.name;
          break;
        }
        print(['목록의 번호를 고른다.']);
      }
    } else {
      const ans = await io.ask('가문을 잇겠는가? (y/n) ');
      if (ans === null) return null;
      choices = { ...choices, heir: ans.trim().toLowerCase() === 'y' };
    }
  }
  const name = (await io.ask(`이름을 정하라 (기본: ${defaultName}) > `))?.trim();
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
  const state = newGame(seed, name || defaultName, background.id, content, { ...setup, tutorial });
  print(['', tint('dim', `시드 ${seed} · 도움말: h · 전설(연대기)`)]);
  return { state, legacy: spend(legacy, cost) };
}

/** 계승 메뉴: 번호로 토글, Enter 로 확정. 첫 생애에는 고를 것이 없어 건너뛴다. */
async function chooseLegacy(
  io: Prompter,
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
const UI_WORDS = ['save', '저장', 'quit', '종료', 'mode', '모드', '화면', '다시'];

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
  writeSettings({ mode });
  print([`화면을 ${MODE_NAME[mode]}(으)로 바꿨다.`]);
}

const MODE_NAME: Record<DisplayMode, string> = {
  color: '색',
  plain: '흑백',
  reader: '낭독',
};

/** 한 생애를 진행한다. 끝나면(사망·엔딩) 마지막 상태, 중단하면 null. */
async function play(
  io: Prompter,
  initial: GameState,
  content: Content,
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
      const path = writeCrashReport({
        kind: 'step',
        error: err,
        state,
        command: cmd,
        recentInput: io.history(),
      });
      writeSave(state);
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
      writeSave(state);
      print(['생애를 기록해 두고 강호를 떠난다... (다음 실행 시 이어하기)']);
      return null;
    }
    if (META_SAVE.has(word)) {
      writeSave(state);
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
    if (out !== null) console.log(out);
  }
}
