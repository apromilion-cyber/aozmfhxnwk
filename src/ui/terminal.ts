import { styleText } from 'node:util';
import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { parseCommand } from '../engine/commands.js';
import { SaveError } from '../engine/save.js';
import { newGame } from '../engine/newgame.js';
import { rollStats, type GameState } from '../engine/state.js';
import { runSummary, step } from '../engine/step.js';
import { Prompter } from './prompter.js';
import { deleteSave, hasSave, readSave, writeSave } from './storage.js';

/**
 * 터미널 UI: 입력을 받아 엔진에 전달하고 결과를 출력만 한다. 게임 규칙을 두지 않는다.
 * 저장/종료 같은 메타 명령과 런 사이의 흐름(환생)만 담당한다.
 */
export async function runTerminal(content: Content, seedArg?: string): Promise<void> {
  const io = new Prompter();
  try {
    let fixedSeed = seedArg ? Rng.hashSeed(seedArg) : null;
    for (;;) {
      const state =
        (await tryContinue(io, content)) ?? (await createCharacter(io, content, fixedSeed));
      fixedSeed = null; // 고정 시드는 첫 판에만 적용
      if (!state) return;
      const outcome = await play(io, state, content);
      if (outcome !== 'dead') return;
      const again = await io.ask(styleText('yellow', '\n다시 환생하겠는가? (y/n) '));
      if (again?.trim().toLowerCase() !== 'y') return;
    }
  } finally {
    io.close();
  }
}

async function tryContinue(io: Prompter, content: Content): Promise<GameState | null> {
  if (!hasSave()) return null;
  const ans = await io.ask('저장된 생애가 있다. 이어서 하겠는가? (y/n) ');
  if (ans?.trim().toLowerCase() !== 'y') return null;
  try {
    return readSave(content);
  } catch (err) {
    print([styleText('red', err instanceof SaveError ? err.message : String(err))]);
    return null;
  }
}

const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

async function createCharacter(
  io: Prompter,
  content: Content,
  fixedSeed: number | null,
): Promise<GameState | null> {
  print(['', styleText('bold', '═══ 환생 ═══')]);
  const name = (await io.ask('이름을 정하라 (기본: 무명소졸) > '))?.trim();
  if (name === undefined) return null;

  print(['', '어떤 출신으로 태어나겠는가?']);
  content.backgrounds.forEach((b, i) => print([`  ${i + 1}. ${b.name} — ${b.description}`]));
  let bgIndex = -1;
  while (!content.backgrounds[bgIndex]) {
    const ans = await io.ask('번호 > ');
    if (ans === null) return null;
    bgIndex = Number(ans.trim()) - 1;
  }
  const background = content.backgrounds[bgIndex];
  if (!background) return null;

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
  const state = newGame(seed, name || '무명소졸', background.id, content);
  print(['', styleText('dim', `시드 ${seed} · 도움말: h`)]);
  return state;
}

const META_SAVE = new Set(['save', '저장']);
const META_QUIT = new Set(['q', 'quit', '종료']);

async function play(io: Prompter, initial: GameState, content: Content): Promise<'dead' | 'quit'> {
  let state = initial;
  print(step(state, { type: 'look' }, content).messages);
  for (;;) {
    const line = await io.ask(styleText('cyan', `\n${statusBar(state)}> `));
    if (line === null || META_QUIT.has(line.trim().toLowerCase())) {
      writeSave(state);
      print(['생애를 기록해 두고 강호를 떠난다... (다음 실행 시 이어하기)']);
      return 'quit';
    }
    if (META_SAVE.has(line.trim().toLowerCase())) {
      writeSave(state);
      print(['생애를 기록했다.']);
      continue;
    }
    const cmd = parseCommand(line);
    if (!cmd) {
      print(['알 수 없는 명령이다. (도움말: h)']);
      continue;
    }
    const result = step(state, cmd, content);
    state = result.state;
    print(result.messages);
    if (state.status === 'dead') {
      deleteSave(); // 영구 죽음
      print(['', ...runSummary(state, content).map((l) => styleText('yellow', l))]);
      return 'dead';
    }
  }
}

function statusBar(s: GameState): string {
  const p = s.player;
  const tag =
    s.status === 'combat' && s.combat ? `⚔${s.combat.hp} ` : s.status === 'event' ? '✧선택 ' : '';
  const injury = p.injury > 0 ? ` 내상 ${p.injury}` : '';
  return `[기혈 ${p.hp} 내력 ${p.internalEnergy}${injury}] ${tag}`;
}

function print(lines: string[]): void {
  for (const line of lines) console.log(line);
}
