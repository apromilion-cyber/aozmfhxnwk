import { Rng } from './core/rng.js';
import { loadContent } from './content/load.js';
import { newGame } from './engine/state.js';
import { runTerminal } from './ui/terminal.js';

// 사용법: npm start -- [시드]
const seedArg = process.argv[2];
const seed = seedArg ? Rng.hashSeed(seedArg) : (Math.random() * 2 ** 32) >>> 0;

const content = loadContent();
const state = newGame(seed, '무명소졸', content);
console.log(`=== 무림 로그 · 시드 ${seed} ===`);
await runTerminal(state, content);
