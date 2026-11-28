import { loadContent } from './content/load.js';
import { pickMode } from './ui/display.js';
import { runTerminal } from './ui/terminal.js';

// 사용법: npm start -- [시드] [--plain | --reader | --color]
const args = process.argv.slice(2);
const seed = args.find((a) => !a.startsWith('--'));
const mode = pickMode(args, process.env, !!process.stdout.isTTY);
const modeForced = args.some((a) =>
  ['--plain', '--no-color', '--reader', '--screen-reader', '--color'].includes(a),
);
if (mode !== 'reader') console.log('=== 무림 로그 ===');
else console.log('무림 로그. 화면낭독기 모드로 시작합니다.');
await runTerminal(loadContent(), { seed, mode, modeForced });
