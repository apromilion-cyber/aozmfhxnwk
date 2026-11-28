import { createInterface, type Interface } from 'node:readline';
import { stdin, stdout } from 'node:process';

/**
 * 줄 단위 입력 큐. TTY 와 파이프 입력 모두에서 안정적으로 동작한다.
 * ask() 는 입력이 끝나면(EOF) null 을 반환한다.
 */
export class Prompter {
  private readonly rl: Interface;
  private readonly queue: string[] = [];
  private waiting: ((line: string | null) => void) | null = null;
  private closed = false;

  constructor() {
    this.rl = createInterface({ input: stdin, output: stdout, terminal: stdin.isTTY });
    this.rl.on('line', (line) => {
      if (this.waiting) {
        const resolve = this.waiting;
        this.waiting = null;
        resolve(line);
      } else this.queue.push(line);
    });
    this.rl.on('close', () => {
      this.closed = true;
      this.waiting?.(null);
      this.waiting = null;
    });
  }

  ask(prompt: string): Promise<string | null> {
    stdout.write(prompt);
    const queued = this.queue.shift();
    if (queued !== undefined) {
      if (!stdin.isTTY) stdout.write(queued + '\n'); // 파이프 입력 시 에코
      return Promise.resolve(queued);
    }
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.waiting = (line) => {
        if (line !== null && !stdin.isTTY) stdout.write(line + '\n');
        resolve(line);
      };
    });
  }

  close(): void {
    this.rl.close();
  }
}
