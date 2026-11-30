import { describe, expect, it } from 'vitest';
import { stripVTControlCharacters } from 'node:util';
import { COMMAND_WORDS } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { directionWord, siteListLines } from '../src/engine/explore.js';
import { step } from '../src/engine/step.js';
import { clockText } from '../src/engine/clock.js';
import { formatLine, forReader, highlight, parseMode, pickMode } from '../src/ui/display.js';
import { completeCommand } from '../src/ui/prompter.js';
import { statusBar } from '../src/ui/statusbar.js';
import { content, game, inCombat } from './helpers/fixtures.js';

const ANSI = new RegExp(String.fromCharCode(27) + '\\[');

describe('표시 모드', () => {
  it('color 는 색을 입히되 글자는 그대로다', () => {
    for (const line of ['═══ 환생 ═══', '[안내] 북으로', '삼재검이 적을 벤다. (12)', '수위 +5']) {
      const out = highlight(line);
      expect(out).toMatch(ANSI);
      expect(stripVTControlCharacters(out)).toBe(line);
    }
  });

  it('plain 은 손대지 않는다', () => {
    expect(formatLine('▲ 상극 · ⚠ 경고', 'plain')).toBe('▲ 상극 · ⚠ 경고');
  });

  it('reader 는 기호를 말로 바꾸고 장식 줄을 지운다', () => {
    expect(forReader('══════════')).toBeNull();
    expect(forReader('+-----+')).toBeNull();
    expect(forReader('')).toBe('');
    expect(forReader('1.삼재검▲(검법)')).toBe('1.삼재검(상극 유리)(검법)');
    expect(forReader('  ◆ 「은거」 — 출도 15일')).toBe('[가능] 은거, 출도 15일');
    expect(forReader('═══ 엔딩 「은거」 ═══')).toBe('엔딩 은거');
    const out = forReader('  ─ 【산적】 기혈 3/20 · 나 15');
    expect(out).toBe('산적 기혈 3/20, 나 15');
  });

  it('reader 출력에는 색 코드가 없다', () => {
    expect(formatLine('[안내] 북으로 가라', 'reader')).not.toMatch(ANSI);
  });

  it('reader 는 여러 방향의 위험 등급을 숫자와 말로 보여 준다', () => {
    const line = '북: 평야(위험 !) · 남: 산악(위험 !!! · 무모함) · 동: 마을(평온)';
    expect(formatLine(line, 'reader')).toBe(
      '북: 평야(위험 1단계), 남: 산악(위험 3단계, 무모함), 동: 마을(평온)',
    );
    expect(formatLine(line, 'plain')).toBe(line);
  });

  it('reader 는 계승 메뉴에서 고른 항목을 말로 표시한다', () => {
    expect(forReader('  ✔ 2. 묻어 둔 전낭 (8)')).toBe('선택됨: 2. 묻어 둔 전낭 (8)');
    expect(forReader('  ✔ 의뢰 완수: 서신 전달')).toBe('의뢰 완수: 서신 전달');
  });

  it('pickMode: 인자 > NO_COLOR > TTY 여부', () => {
    expect(pickMode(['--reader'], {}, true)).toBe('reader');
    expect(pickMode(['--plain'], {}, true)).toBe('plain');
    expect(pickMode([], { NO_COLOR: '1' }, true)).toBe('plain');
    expect(pickMode([], {}, false)).toBe('plain');
    expect(pickMode([], {}, true)).toBe('color');
    expect(pickMode(['--color'], { NO_COLOR: '1' }, false)).toBe('color');
  });

  it('parseMode 는 한국어 이름을 알아듣는다', () => {
    expect(parseMode('낭독')).toBe('reader');
    expect(parseMode('흑백')).toBe('plain');
    expect(parseMode('색')).toBe('color');
    expect(parseMode('???')).toBeNull();
  });
});

describe('상태바', () => {
  it('시각·기혈·내력·은자를 보여 준다', () => {
    const s = game(1);
    const bar = statusBar(s, content, 'plain');
    expect(bar).toContain(clockText(s.tick, content));
    expect(bar).toContain(`기혈 ${s.player.hp}/`);
    expect(bar).toContain(`은자 ${s.player.silver}`);
    expect(bar).not.toMatch(ANSI);
  });

  it('동료가 있으면 동료 수, 비경 안이면 비경 꼬리표 (M20.4)', () => {
    const s = game(1);
    expect(statusBar(s, content, 'reader')).not.toMatch(/동료|비경 안/);
    s.player.companions = [{ npcId: s.npcs[0]!.id, loyalty: 60 }];
    s.status = 'delve';
    s.delve = { id: 'x', siteId: 'x', room: 'x', from: null, visited: [] };
    for (const mode of ['plain', 'reader'] as const) {
      expect(statusBar(s, content, mode)).toContain('동료 1');
      expect(statusBar(s, content, mode)).toContain('비경 안');
    }
  });

  it('위급하면 색 없이도 "위급"이라고 적는다', () => {
    const s = game(1);
    s.player.hp = 1;
    expect(statusBar(s, content, 'plain')).toContain('위급');
    expect(statusBar(s, content, 'reader')).toContain('위급');
  });

  it('전투 중이면 상대와 기혈을 적는다', () => {
    const s = inCombat('nokrim_thug');
    expect(statusBar(s, content, 'reader')).toMatch(/교전: .+ \d+\/\d+/);
  });

  it('시진은 하루 12개를 돈다', () => {
    expect(clockText(0, content)).toBe('1일째 자시');
    expect(clockText(13, content)).toBe('2일째 축시');
  });
});

describe('자동완성', () => {
  it('첫 단어만 완성하고, 후보가 하나면 공백을 붙인다', () => {
    expect(completeCommand(COMMAND_WORDS, '객')).toEqual(['객잔 ']);
    expect(completeCommand(COMMAND_WORDS, '서')).toEqual(
      expect.arrayContaining(['서책', '서책구매']),
    );
    expect(completeCommand(COMMAND_WORDS, '수련 1')).toEqual([]);
  });

  it('후보에는 자모 단축키·한 글자 단축키가 없다', () => {
    expect(COMMAND_WORDS.every((w) => w.length > 1 && !/^[ㄱ-ㅣ]+$/.test(w))).toBe(true);
    expect(COMMAND_WORDS).toContain('안내');
  });
});

describe('지도 목록', () => {
  it('방향 말', () => {
    expect(directionWord(0, -3)).toBe('북쪽');
    expect(directionWord(2, 2)).toBe('남동쪽');
    expect(directionWord(-1, 0)).toBe('서쪽');
    expect(directionWord(0, 0)).toBe('여기');
  });

  it('아는 마을을 가까운 순으로 보여 준다 (시작 마을이 맨 앞)', () => {
    const lines = siteListLines(new Ctx(game(1), content));
    const head = lines.findIndex((l) => l.includes('가까운 순'));
    expect(head).toBeGreaterThan(0);
    expect(lines[head + 1]).toContain('지금 있는 곳');
    expect(lines.length).toBeGreaterThan(head + 1);
  });
});

describe('첫 생애 안내', () => {
  const tutored = () => {
    const s = game(1);
    s.tutorial = { on: true, seen: [] };
    return s;
  };
  const hints = (msgs: string[]) => msgs.filter((m) => m.startsWith('[안내]'));

  it('꺼져 있으면 아무것도 띄우지 않는다', () => {
    expect(hints(step(game(1), { type: 'look' }, content).messages)).toEqual([]);
  });

  it('첫 명령에 시작 안내, 같은 안내는 다시 나오지 않는다', () => {
    const r1 = step(tutored(), { type: 'look' }, content);
    expect(hints(r1.messages).length).toBeGreaterThan(0);
    expect(r1.state.tutorial.seen).toEqual(['start']);
    const r2 = step(r1.state, { type: 'look' }, content);
    expect(r2.state.tutorial.seen.filter((x) => x === 'start')).toHaveLength(1);
  });

  it('한 번에 안내는 하나씩', () => {
    let s = tutored();
    for (let i = 0; i < 5; i++) {
      const before = s.tutorial.seen.length;
      s = step(s, { type: 'look' }, content).state;
      expect(s.tutorial.seen.length - before).toBeLessThanOrEqual(1);
    }
  });

  it('시작 마을에서는 두 번째로 마을 안내가 나온다', () => {
    let s = step(tutored(), { type: 'look' }, content).state;
    s = step(s, { type: 'look' }, content).state;
    expect(s.tutorial.seen).toEqual(['start', 'town']);
  });

  it('전투가 벌어지면 전투 안내', () => {
    const s = inCombat('nokrim_thug');
    s.tutorial = { on: true, seen: ['start', 'town'] };
    const r = step(s, { type: 'look' }, content);
    expect(r.state.tutorial.seen).toContain('combat');
  });

  it('안내 끄기·켜기', () => {
    const off = step(tutored(), { type: 'tutorial', on: false }, content);
    expect(off.state.tutorial.on).toBe(false);
    expect(hints(off.messages)).toEqual([]);
    expect(hints(step(off.state, { type: 'look' }, content).messages)).toEqual([]);
    const on = step(off.state, { type: 'tutorial', on: true }, content);
    expect(on.state.tutorial.on).toBe(true);
  });

  it('안내는 게임 결과(난수·시간)를 바꾸지 않는다', () => {
    const a = step(tutored(), { type: 'look' }, content).state;
    const b = step(game(1), { type: 'look' }, content).state;
    expect(a.rngs).toEqual(b.rngs);
    expect(a.tick).toBe(b.tick);
  });
});
