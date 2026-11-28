import { styleText } from 'node:util';
import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { parseCommand } from '../engine/commands.js';
import { SaveError } from '../engine/save.js';
import { newGame } from '../engine/newgame.js';
import { rollStats, type GameState } from '../engine/state.js';
import { runSummary, step } from '../engine/step.js';
import { Prompter } from './prompter.js';
import { deleteSave, hasSave, readLegacy, readSave, writeLegacy, writeSave } from './storage.js';
import {
  buildSetup,
  chronicleLines,
  defaultChoices,
  heirOption,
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
export async function runTerminal(content: Content, seedArg?: string): Promise<void> {
  const io = new Prompter();
  try {
    let fixedSeed = seedArg ? Rng.hashSeed(seedArg) : null;
    const loaded = readLegacy();
    if (loaded.warning) print([styleText('red', loaded.warning)]);
    let legacy = loaded.legacy;
    for (;;) {
      let state = await tryContinue(io, content);
      if (!state) {
        const created = await createCharacter(io, content, legacy, fixedSeed);
        if (!created) return;
        ({ state, legacy } = created);
        writeLegacy(legacy); // 쓴 계승 포인트는 생애를 시작하는 순간 확정된다
      }
      fixedSeed = null; // 고정 시드는 첫 판에만 적용
      const ended = await play(io, state, content);
      if (!ended) return;
      legacy = settleLife(legacy, ended, content);
      const again = await io.ask(styleText('yellow', '\n다시 환생하겠는가? (y/n) '));
      if (again?.trim().toLowerCase() !== 'y') return;
    }
  } finally {
    io.close();
  }
}

/** 끝난 생애를 계승 기록에 남기고 결과를 보여 준다 */
function settleLife(legacy: Legacy, state: GameState, content: Content): Legacy {
  const { legacy: next, record, newlyUnlocked } = recordLife(legacy, state, content);
  writeLegacy(next);
  const fresh = [
    ...newlyUnlocked.backgrounds.map((x) => `출신 「${x.name}」`),
    ...newlyUnlocked.perks.map((x) => `계승 특성 「${x.name}」`),
    ...newlyUnlocked.modifiers.map((x) => `수정자 「${x.name}」`),
    ...newlyUnlocked.starts.map((x) => `시작 지점 「${x.name}」`),
  ];
  print([
    '',
    styleText('magenta', `계승 포인트 +${record.points} (보유 ${next.points})`),
    ...fresh.map((f) => styleText('magenta', `🔓 새로 열림: ${f}`)),
  ]);
  return next;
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
  legacy: Legacy,
  fixedSeed: number | null,
): Promise<{ state: GameState; legacy: Legacy } | null> {
  print(['', styleText('bold', '═══ 환생 ═══')]);
  if (legacy.lives.length > 0) {
    print(['전생의 기록', ...chronicleLines(legacy, content, 5), `계승 포인트 ${legacy.points}`]);
  }
  let choices = defaultChoices(content);
  const heir = heirOption(legacy, content);
  if (heir) {
    const arts = heir.arts.map((id) => content.martialArts.find((a) => a.id === id)?.name ?? id);
    print([
      '',
      `${heir.family}가(家)의 ${heir.generation}대손으로 태어날 수 있다.`,
      `  가전무공 ${arts.join('·') || '없음'} · 물려받은 은자 ${heir.silver}냥 · 가문의 명성 ${heir.fame}`,
    ]);
    const ans = await io.ask('가문을 잇겠는가? (y/n) ');
    if (ans === null) return null;
    choices = { ...choices, heir: ans.trim().toLowerCase() === 'y' };
  }
  const name = (await io.ask('이름을 정하라 (기본: 무명소졸) > '))?.trim();
  if (name === undefined) return null;

  const open = unlockedContent(legacy, content);
  print(['', '어떤 출신으로 태어나겠는가?']);
  content.backgrounds.forEach((b, i) => {
    const locked = !open.backgrounds.includes(b);
    print([
      locked
        ? styleText('dim', `  ${i + 1}. 🔒 ${b.name} — ${unlockText(b.unlock, content)}`)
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
  const state = newGame(seed, name || '무명소졸', background.id, content, setup);
  print(['', styleText('dim', `시드 ${seed} · 도움말: h · 전설(연대기)`)]);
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
    styleText('bold', '═══ 계승 ═══'),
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
        print([styleText('red', err instanceof LegacyError ? err.message : String(err))]);
        continue;
      }
    }
    const entry = menuEntries(legacy, content, ch)[Number(ans.trim()) - 1];
    if (entry) ch = entry.toggle(ch);
  }
}

const META_SAVE = new Set(['save', '저장']);
const META_QUIT = new Set(['q', 'quit', '종료']);

/** 한 생애를 진행한다. 끝나면(사망·엔딩) 마지막 상태, 중단하면 null. */
async function play(io: Prompter, initial: GameState, content: Content): Promise<GameState | null> {
  let state = initial;
  print(step(state, { type: 'look' }, content).messages);
  for (;;) {
    const line = await io.ask(styleText('cyan', `\n${statusBar(state)}> `));
    if (line === null || META_QUIT.has(line.trim().toLowerCase())) {
      writeSave(state);
      print(['생애를 기록해 두고 강호를 떠난다... (다음 실행 시 이어하기)']);
      return null;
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
    if (state.status === 'dead' || state.status === 'ended') {
      deleteSave(); // 영구 죽음 — 살아서 맺은 생애도 다시 이어 할 수는 없다
      print(['', ...runSummary(state, content).map((l) => styleText('yellow', l))]);
      return state;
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
