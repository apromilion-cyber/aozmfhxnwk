/** ANSI 여닫는 코드 (node 의 styleText 와 같은 바이트, 브라우저에서도 돈다 — M20.5) */
const ANSI: Record<ColorName, [number, number]> = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  magenta: [35, 39],
  cyan: [36, 39],
  white: [37, 39],
};

/** 스트림 검사 없이 항상 색을 입힌다 (모드 판단은 pickMode 가 한다) */
function styleText(color: Color, text: string): string {
  const names = typeof color === 'string' ? [color] : color;
  const esc = (n: number) => `\x1b[${n}m`;
  const open = names.map((n) => esc(ANSI[n][0])).join('');
  const close = [...names]
    .reverse()
    .map((n) => esc(ANSI[n][1]))
    .join('');
  return open + text + close;
}

/**
 * 화면 표시 방식. 엔진은 평문만 내보내고, 꾸밈은 전부 여기서 한다.
 * - color : 색 하이라이트 (기본, TTY)
 * - plain : 색 없음 (NO_COLOR · 파이프 출력). 기호는 그대로 둔다.
 * - reader: 화면낭독기 모드. 색 없음, 장식 기호를 말로 바꾸고 테두리 줄을 지운다.
 * 색은 의미를 덧칠할 뿐이고, 모든 의미는 기호나 단어로도 전달된다 (접근성).
 */
export type DisplayMode = 'color' | 'plain' | 'reader';
export const DISPLAY_MODES: readonly DisplayMode[] = ['color', 'plain', 'reader'];

type ColorName = 'bold' | 'dim' | 'red' | 'green' | 'yellow' | 'magenta' | 'cyan' | 'white';
type Color = ColorName | readonly ColorName[];

/** 줄 전체에 적용하는 규칙: 먼저 맞는 것 하나 */
const LINE_RULES: readonly { test: RegExp; color: Color }[] = [
  { test: /^═+|═+$/, color: ['bold', 'yellow'] },
  { test: /^\s*\[안내\]/, color: 'cyan' },
  { test: /^\s*\[전설\]|^✧|^🔓/, color: 'magenta' },
  { test: /주화입마|내상을 입었다|내상 \+|⚠|감당할 수 없는/, color: 'red' },
  { test: /^\s*─ 【/, color: 'dim' },
  { test: /^\[[^\]]+\] \(\d+, \d+\)/, color: ['bold', 'white'] },
];

/** 줄 안의 조각에 적용하는 규칙 */
const SPAN_RULES: readonly { re: RegExp; color: Color }[] = [
  { re: /▲/g, color: 'green' },
  { re: /▼/g, color: 'red' },
  { re: /\((\d+)\)$/g, color: 'bold' },
  {
    re: /(?:수위|명성|깨달음|공적|계승 포인트|은자) \+\d+|은자 \d+냥을 (?:챙겼다|찾았다)/g,
    color: 'green',
  },
  { re: /악명 \+\d+/g, color: 'red' },
  { re: /위험 !+/g, color: 'yellow' },
];

export function highlight(line: string): string {
  const whole = LINE_RULES.find((r) => r.test.test(line));
  if (whole) return styleText(whole.color, line);
  let out = line;
  for (const { re, color } of SPAN_RULES) out = out.replace(re, (m) => styleText(color, m));
  return out;
}

/** 화면낭독기용 치환: 기호 → 말 */
const READER_WORDS: readonly [RegExp, string][] = [
  [/▲/g, '(상극 유리)'],
  [/▼/g, '(상극 불리)'],
  [/◆/g, '[가능]'],
  [/◇/g, '[미달]'],
  [/⚠/g, '경고: '],
  [/✧\s*/g, ''],
  [/🔒\s*/g, '잠김: '],
  [/🔓\s*/g, '해금: '],
  [/^✔\s+(?=\d+\.)/g, '선택됨: '],
  [/⚔\s*/g, '교전 '],
  // M20.4: 뜻이 기호에만 있으면 말로
  [/★\s*/g, '성취: '],
  [/☆\s*/g, '경지: '],
  [/‼\s*/g, '예고: '],
  [/⚡\s*/g, '큰 초식: '],
  [/▷\s*/g, '선택: '],
  [/↑\/↓/g, '위·아래 화살표'],
  [/↔/g, '·'],
  [/×(\d+)/g, '$1개'],
  [/±/g, '플러스마이너스 '],
  [/[−–]/g, '-'],
  [/\|/g, ' 또는 '],
  // 뜻이 글에 이미 있는 장식은 지운다 (궁합 기호 ◎○✕ 뒤에는 늘 말이 붙는다)
  [/[✔✘✖⚑▶✦◎○✕]\s*|🏆\s*|📜\s*/gu, ''],
  [/【|】|〔|〕/g, ''],
  [/「|」/g, ''],
  [/^—\s*|\s*—$/g, ''],
  [/\s*—\s*/g, ', '],
  [/ · /g, ', '],
  [/^\s*─\s*/g, ''],
];

/** 장식뿐인 줄 (테두리) */
const DECOR_ONLY = /^[\s═─+\-|]*$/;

export function forReader(line: string): string | null {
  if (line !== '' && DECOR_ONLY.test(line)) return null;
  let out = line
    .replace(/═+/g, '')
    .replace(/위험 (!+)/g, (_match, marks: string) => `위험 ${marks.length}단계`)
    .trim();
  for (const [re, word] of READER_WORDS) out = out.replace(re, word);
  return out;
}

/** 한 줄을 모드에 맞게. null 이면 출력하지 않는다. */
export function formatLine(line: string, mode: DisplayMode): string | null {
  switch (mode) {
    case 'color':
      return highlight(line);
    case 'plain':
      return line;
    case 'reader':
      return forReader(line);
  }
}

/** UI 자체 문구(프롬프트·안내)에 색을 입힌다. color 모드가 아니면 그대로. */
export function paint(mode: DisplayMode, color: Color, text: string): string {
  if (mode !== 'color') return mode === 'reader' ? (forReader(text) ?? '') : text;
  return styleText(color, text);
}

/** 실행 인자·환경으로 기본 모드를 정한다 */
export function pickMode(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  tty: boolean,
): DisplayMode {
  if (args.includes('--reader') || args.includes('--screen-reader')) return 'reader';
  if (args.includes('--plain') || args.includes('--no-color')) return 'plain';
  if (args.includes('--color')) return 'color';
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return 'plain';
  return tty ? 'color' : 'plain';
}

export function parseMode(word: string): DisplayMode | null {
  const w = word.trim().toLowerCase();
  if (w === 'color' || w === '색' || w === '컬러') return 'color';
  if (w === 'plain' || w === '흑백' || w === '평문') return 'plain';
  if (w === 'reader' || w === '낭독' || w === '스크린리더') return 'reader';
  return null;
}
