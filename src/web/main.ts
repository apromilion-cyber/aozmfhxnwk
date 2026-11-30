/// <reference lib="dom" />
import { loadContent } from '../content/load.js';
import { completeLine, runGame, saveNow, SLOT_COUNT, type Host } from '../ui/flow.js';
import { ansiToHtml } from './ansi.js';
import { readWebMode, webSlot, writeWebMode } from './store.js';

/**
 * 웹 터미널 (M20.5): 터미널과 같은 흐름(`ui/flow.ts`)에 DOM 입출력과 localStorage 칸을 꽂는다.
 * 출력은 줄 단위 `<div>`, 입력은 한 줄. ↑↓ 입력 기록, Tab 완성.
 */
const out = document.getElementById('out') as HTMLElement;
const promptEl = document.getElementById('prompt') as HTMLElement;
const input = document.getElementById('in') as HTMLInputElement;

function addLine(text: string): void {
  const div = document.createElement('div');
  div.innerHTML = ansiToHtml(text) || '&#8203;';
  out.append(div);
  div.scrollIntoView({ block: 'end' });
}

let waiting: ((line: string) => void) | null = null;
const history: string[] = [];
let cursor = -1;

function ask(prompt: string): Promise<string | null> {
  const lines = prompt.split('\n');
  const last = lines.pop() ?? '';
  for (const l of lines) addLine(l);
  promptEl.innerHTML = ansiToHtml(last);
  input.focus();
  return new Promise((resolve) => {
    waiting = (line) => {
      addLine(last + line);
      promptEl.textContent = '';
      resolve(line);
    };
  });
}

const content = loadContent();

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const line = input.value;
    input.value = '';
    if (line.trim() && history[0] !== line) history.unshift(line);
    cursor = -1;
    const resolve = waiting;
    waiting = null;
    resolve?.(line);
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    cursor = Math.max(-1, Math.min(history.length - 1, cursor + (e.key === 'ArrowUp' ? 1 : -1)));
    input.value = cursor < 0 ? '' : (history[cursor] ?? '');
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const hits = completeLine(content, input.value);
    if (hits.length === 1) input.value = hits[0] ?? input.value;
    else if (hits.length > 1) addLine(hits.join('  '));
  }
});
document.addEventListener('click', () => {
  if (!window.getSelection()?.toString()) input.focus();
});
// 창을 닫거나 다른 탭으로 가면 진행 중인 생애를 저장한다
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});
window.addEventListener('pagehide', () => saveNow());

const host: Host = {
  io: { ask, print: addLine },
  slot: (n) => webSlot(localStorage, n),
  readMode: () => readWebMode(localStorage),
  writeMode: (mode) => writeWebMode(localStorage, mode),
  crash: ({ error }) => {
    console.error(error);
    return null;
  },
};

const params = new URLSearchParams(location.search);
const slotParam = Number(params.get('slot'));
const slot =
  Number.isInteger(slotParam) && slotParam >= 1 && slotParam <= SLOT_COUNT ? slotParam : null;
const reader = params.has('reader');

async function main(): Promise<void> {
  addLine(reader ? '무림 로그. 화면낭독기 모드로 시작합니다.' : '=== 무림 로그 ===');
  addLine('브라우저 판: 세이브는 이 브라우저에만 남는다. 창을 닫으면 그때까지 저장한다.');
  for (;;) {
    await runGame(content, host, {
      seed: params.get('seed') ?? undefined,
      mode: reader ? 'reader' : 'color',
      modeForced: reader,
      slot,
    });
    await ask('\n— Enter: 처음으로 — ');
  }
}

main().catch((err: unknown) => {
  console.error(err);
  addLine(`⚠ 예기치 못한 오류로 멈췄다: ${err instanceof Error ? err.message : String(err)}`);
  addLine('  세이브는 마지막으로 저장한 시점에 남아 있다. 새로 고치면 다시 시작한다.');
});
