import { describe, expect, it } from 'vitest';
import { emptyLegacy, type Legacy } from '../src/engine/legacy.js';
import type { GameState } from '../src/engine/state.js';
import { highlight } from '../src/ui/display.js';
import { runGame, saveNow, slotLine, type Host, type SlotStore } from '../src/ui/flow.js';
import { content, game, inCombat } from './helpers/fixtures.js';

/** 메모리 칸 하나 + 각본 입력 */
function memoryHost(answers: string[], save: GameState | null) {
  const slot = { legacy: emptyLegacy() as Legacy, save };
  const out: string[] = [];
  const store: SlotStore = {
    hasSave: () => slot.save !== null,
    readSave: () => structuredClone(slot.save!),
    writeSave: (s) => void (slot.save = s),
    readLegacy: () => ({ legacy: slot.legacy, warning: null }),
    persistLifeChange: (legacy, s) => {
      slot.legacy = legacy;
      slot.save = s;
    },
    recover: () => false,
    summary: () => slotLine(slot.legacy, slot.save, content),
  };
  const host: Host = {
    io: {
      ask: (prompt) => {
        out.push(prompt);
        return Promise.resolve(answers.shift() ?? null);
      },
      print: (line) => void out.push(line),
    },
    slot: () => store,
    readMode: () => null,
    writeMode: () => undefined,
    crash: () => null,
  };
  return { host, slot, out };
}

describe('M20.5 흐름은 node 없이 주입한 입출력·칸으로 돈다', () => {
  it('저장된 빈사 생애를 이어 죽을 때까지 싸우면 결산하고 칸의 세이브가 지워진다', async () => {
    const dying = inCombat('nokrim_chief');
    dying.player.hp = 1;
    const answers = ['y', ...Array<string>(40).fill('공격'), 'n'];
    const { host, slot, out } = memoryHost(answers, dying);
    await runGame(content, host, { mode: 'plain', modeForced: true, slot: 1 });
    expect(slot.save).toBeNull();
    expect(slot.legacy.lives).toHaveLength(1);
    expect(out.some((l) => l.startsWith('계승 포인트 +'))).toBe(true);
  });

  it('칸이 없으면 칸 요약을 보이고 고른다, 입력이 끝나면 조용히 멈춘다', async () => {
    const { host, out } = memoryHost([], null);
    await runGame(content, host, { mode: 'plain', modeForced: true, slot: null });
    expect(out).toContain('  1. 비었음');
  });

  it('칸 요약 줄', () => {
    const s = game(42);
    s.player.name = '을';
    expect(slotLine(emptyLegacy(), null, content)).toBe('비었음');
    expect(slotLine(emptyLegacy(), s, content)).toBe('진행 중 을 1일째');
  });

  it('색은 node 없이 같은 ANSI 코드', () => {
    const E = String.fromCharCode(27);
    expect(highlight('[안내] x')).toBe(`${E}[36m[안내] x${E}[39m`);
    expect(highlight('═══ 환생 ═══')).toBe(`${E}[1m${E}[33m═══ 환생 ═══${E}[39m${E}[22m`);
  });
});

describe('M20.5 창을 닫을 때 저장', () => {
  it('saveNow 는 진행 중인 생애를 지금 칸에 쓴다, 생애 밖이면 false', async () => {
    expect(saveNow()).toBe(false);
    const { host, slot } = memoryHost(['y', '휴식'], game(5));
    let saved: boolean | null = null;
    const ask = host.io.ask;
    host.io.ask = (prompt) => {
      if (prompt.includes('명령') || prompt.includes('기혈')) {
        slot.save = null;
        saved ??= saveNow();
      }
      return ask(prompt);
    };
    await runGame(content, host, { mode: 'plain', modeForced: true, slot: 1 });
    expect(saved).toBe(true);
    expect(slot.save).not.toBeNull();
  });
});
