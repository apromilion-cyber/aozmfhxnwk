import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { styleText } from 'node:util';
import { parseCommand } from '../engine/commands.js';
import { step } from '../engine/step.js';
import type { GameState } from '../engine/state.js';
import type { Content } from '../content/schema.js';

/** 터미널 UI: 입력을 받아 엔진에 전달하고 결과를 출력만 한다. 게임 규칙을 두지 않는다. */
export async function runTerminal(initial: GameState, content: Content): Promise<void> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY });
  rl.setPrompt(styleText('cyan', '\n> '));
  let state = initial;
  print(step(state, { type: 'look' }, content).messages);
  rl.prompt();
  for await (const line of rl) {
    const cmd = parseCommand(line);
    if (!cmd) {
      print(['알 수 없는 명령이다. (도움말: h)']);
    } else {
      const result = step(state, cmd, content);
      state = result.state;
      print(result.messages);
      if (cmd.type === 'quit') break;
    }
    rl.prompt();
  }
  rl.close();
}

function print(lines: string[]): void {
  for (const line of lines) console.log(line);
}
