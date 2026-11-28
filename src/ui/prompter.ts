import { createInterface, type Interface } from 'node:readline';
import { stdin, stdout } from 'node:process';

export interface PrompterOptions {
  /** 줄 앞부분 → 후보 목록 (Tab 자동완성) */
  complete?: (line: string) => string[];
  /** 이전 실행의 입력 히스토리 (최근 것이 앞) */
  history?: string[];
  historySize?: number;
}

/**
 * 줄 단위 입력 큐. TTY 와 파이프 입력 모두에서 안정적으로 동작한다.
 * ask() 는 입력이 끝나면(EOF) null 을 반환한다.
 * TTY 에서는 ↑/↓ 히스토리와 Tab 자동완성을 지원한다.
 */
export class Prompter {
  private readonly rl: Interface;
  private readonly queue: string[] = [];
  private waiting: ((line: string | null) => void) | null = null;
  private closed = false;

  constructor(opts: PrompterOptions = {}) {
    const complete = opts.complete;
    this.rl = createInterface({
      input: stdin,
      output: stdout,
      terminal: stdin.isTTY,
      history: [...(opts.history ?? [])],
      historySize: opts.historySize ?? 200,
      removeHistoryDuplicates: true,
      ...(complete ? { completer: (line: string) => [complete(line), line] } : {}),
    });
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

  /** 지금까지의 입력 히스토리 (최근 것이 앞). TTY 가 아니면 비어 있다. */
  history(): string[] {
    const h: unknown = Reflect.get(this.rl, 'history');
    return Array.isArray(h) ? h.filter((x): x is string => typeof x === 'string') : [];
  }

  close(): void {
    this.rl.close();
  }
}

/**
 * 첫 단어 자동완성. 인자 단계(공백 뒤)는 완성하지 않는다.
 * 후보가 하나면 공백까지 붙여 바로 인자를 칠 수 있게 한다.
 */
export function completeCommand(words: readonly string[], line: string): string[] {
  if (/\s/.test(line.trimStart())) return [];
  const head = line.trimStart();
  const hits = words.filter((w) => w.startsWith(head));
  return hits.length === 1 ? [`${hits[0]} `] : hits;
}
