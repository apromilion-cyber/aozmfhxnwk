import type { Content } from '../content/schema.js';
import { writeCrashReport } from './crash.js';
import type { DisplayMode } from './display.js';
import { completeLine, runGame, type Host, type SlotStore } from './flow.js';
import { slotDir } from './paths.js';
import { Prompter } from './prompter.js';
import {
  hasSave,
  legacyPath,
  persistLifeChange,
  readHistory,
  readLegacy,
  readSave,
  readSettings,
  recoverLifeChange,
  savePath,
  slotSummary,
  writeHistory,
  writeSave,
  writeSettings,
} from './storage.js';

/**
 * 터미널 UI: 흐름(`flow.ts`)에 표준 입출력·칸 폴더의 파일·크래시 기록을 꽂는다.
 * 게임 규칙도 흐름도 두지 않는다.
 */
export interface TerminalOptions {
  seed?: string | undefined;
  /** 실행 인자·환경으로 정한 기본 표시 방식 (저장된 설정이 있으면 그쪽이 우선) */
  mode: DisplayMode;
  /** 실행 인자로 모드를 명시했으면 저장된 설정보다 우선한다 */
  modeForced: boolean;
  /** 세이브 칸 (`--slot N`). null이면 시작할 때 고른다 */
  slot: number | null;
}

/** 칸 폴더의 파일 (M20.3) */
function fileSlot(n: number): SlotStore {
  const dir = slotDir(n);
  return {
    hasSave: () => hasSave(savePath(dir)),
    readSave: (content) => readSave(content, savePath(dir)),
    writeSave: (state) => writeSave(state, savePath(dir)),
    readLegacy: () => readLegacy(legacyPath(dir)),
    persistLifeChange: (legacy, save) => persistLifeChange(legacy, save, dir),
    recover: (content) => recoverLifeChange(content, dir),
    summary: (content) => slotSummary(dir, content),
  };
}

export async function runTerminal(content: Content, opts: TerminalOptions): Promise<void> {
  const io = new Prompter({
    complete: (line) => completeLine(content, line),
    history: readHistory(),
  });
  const host: Host = {
    io: { ask: (prompt) => io.ask(prompt), print: (line) => console.log(line) },
    slot: fileSlot,
    readMode: () => readSettings().mode,
    writeMode: (mode) => writeSettings({ mode }),
    crash: ({ error, state, command }) =>
      writeCrashReport({ kind: 'step', error, state, command, recentInput: io.history() }),
  };
  try {
    await runGame(content, host, opts);
  } finally {
    const h = io.history();
    if (h.length) writeHistory(h);
    io.close();
  }
}
