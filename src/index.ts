import { loadContent } from './content/load.js';
import { runTerminal } from './ui/terminal.js';

// 사용법: npm start -- [시드]
console.log('=== 무림 로그 ===');
await runTerminal(loadContent(), process.argv[2]);
