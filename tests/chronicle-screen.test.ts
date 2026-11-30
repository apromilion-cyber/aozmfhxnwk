import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { buildSetup, defaultChoices, emptyLegacy, recordLife } from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { talk } from '../src/engine/social.js';
import { step } from '../src/engine/step.js';
import type { GameState, WorldEvent } from '../src/engine/state.js';
import { forReader } from '../src/ui/display.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

// M20.2: 이어 온 강호는 연대기 안내가 뒤에 붙으므로 화면만 본다
const screen = (s: GameState) =>
  step(s, parseCommand('연대기')!, content).messages.filter(
    (m) => !m.startsWith('[안내]') && m !== '',
  );

function ended(seed = 1, name = '갑'): GameState {
  const s = structuredClone(game(seed));
  s.player.name = name;
  s.status = 'dead';
  s.record.causeOfDeath = '객사';
  return s;
}
const heir = () => {
  const legacy = recordLife(emptyLegacy(), ended(), content).legacy;
  const choices = { ...defaultChoices(content), chronicle: true };
  return newGame(9, '을', 'farmer_son', content, buildSetup(legacy, choices, content).setup);
};

describe('M19.3 연대기 화면', () => {
  it('연대기·연표는 연표 화면, 전설은 그대로', () => {
    expect(parseCommand('연대기')).toEqual({ type: 'chronicle' });
    expect(parseCommand('연표')).toEqual({ type: 'chronicle' });
    expect(parseCommand('전설')).toEqual({ type: 'legends' });
  });

  it('새 강호에 큰일이 없으면 비어 있다고 말한다', () => {
    expect(screen(game(1))).toEqual([
      '강호 연표 (영화 37년)',
      '  이 강호의 연표에는 아직 적힌 것이 없다.',
    ]);
  });

  it('이어 온 강호는 지난 연표를 해마다 한 줄씩, 올해의 큰일은 (올해)로', () => {
    const s = heir();
    const fall: WorldEvent = {
      id: 0,
      kind: 'fall',
      factions: [s.factions[0]!.id],
      siteId: null,
      startDay: 1,
      endDay: 1,
      done: true,
      score: 0,
      winner: null,
      field: [],
      playerRound: -1,
    };
    s.events = [fall];
    const out = screen(s);
    expect(out[0]).toBe('강호 연표 (영화 57년)');
    const h = s.era.history!;
    expect(out.slice(1, 1 + h.length)).toEqual(h.map((x) => `  영화 ${x.year}년 — ${x.text}`));
    expect(out.at(-1)).toMatch(/^ {2}영화 57년\(올해\) — .*멸문했다$/);
    for (const line of out) expect(forReader(line)).toMatch(/영화 \d+년/);
  });
});

describe('M19.3 연표가 소문과 대사에', () => {
  it('이어 온 강호의 첫날 소문이 지난 세월의 마지막 줄을 전한다', () => {
    const s = heir();
    const last = s.era.history!.filter((h) => h.year < 57).at(-1)!;
    expect(s.rumors.some((r) => r.text.includes(last.text))).toBe(true);
    expect(s.rumors.some((r) => r.text.includes('0년 전'))).toBe(false);
  });

  it('새 강호의 첫날에는 연표 소문이 없다', () => {
    expect(game(1).rumors.some((r) => r.text.includes('영화'))).toBe(false);
  });

  /** 플레이어 칸에 낭인 하나만 */
  const alone = (s: GameState) => {
    for (const x of s.npcs) if (x.x === s.player.x && x.y === s.player.y) x.x += 1;
    const npc = s.npcs.find((x) => x.alive && !x.factionId)!;
    Object.assign(npc, { x: s.player.x, y: s.player.y, relation: 0, memory: [], ties: [] });
  };

  it('대화 소문에서 인물이 연표의 옛일 하나를 꺼낸다 (새 강호는 없음)', () => {
    const s = game(1);
    alone(s);
    s.era = {
      ...s.era,
      year: 57,
      history: [
        { year: 50, text: '무당파가 쇠락했다' },
        { year: 57, text: '올해 일' },
      ],
    };
    const ctx = ctxOf(s);
    talk(ctx, 0, 'rumor');
    expect(ctx.out.join('\n')).toContain('무당파가 쇠락했다');
    expect(ctx.out.join('\n')).toContain('영화 50년');
    const plain = game(1);
    alone(plain);
    const c2 = ctxOf(plain);
    talk(c2, 0, 'rumor');
    expect(c2.out.join('\n')).not.toContain('영화');
  });
});
