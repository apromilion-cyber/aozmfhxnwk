import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { parseCommand } from '../src/engine/commands.js';
import { emptySetup } from '../src/engine/legacy-setup.js';
import { newGame } from '../src/engine/newgame.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { forReader } from '../src/ui/display.js';
import { content } from './helpers/fixtures.js';

/** 화면낭독기가 그대로 읽는 글자: 한글·한자·영숫자·기본 문장부호 */
const READABLE = /^[\p{Script=Hangul}\p{Script=Han}A-Za-z0-9\s.,:;!?()[\]'"%+\-/~…·=<>→*#&_]*$/u;

/** 정보 화면. 지도는 낭독 모드에서 터미널이 '지도 목록'으로 바꾸므로 목록만 본다 */
const SCREENS = [
  '상태',
  '무공',
  '도움 전체',
  '지도 목록',
  '지도 권역',
  '정세',
  '연대기',
  '전설',
  '동료',
  '일지',
  '평판',
  '소지품',
  '장비',
  '기연록',
  '비급',
  '문파',
  '경영',
  '상점',
  '의뢰',
  '소문',
  '객잔',
  '서책',
  '대회',
  '사부',
  '심법',
  '창안',
  '여정',
];

describe('M20.4 낭독 모드로 모든 화면이 읽힌다', () => {
  it('뜻이 기호에만 있으면 말로, 장식은 지운다', () => {
    expect(forReader('★ 태조장권이 2성의 경지에 이르렀다!')).toBe(
      '성취: 태조장권이 2성의 경지에 이르렀다!',
    );
    expect(forReader('☆ 벽을 넘었다!')).toBe('경지: 벽을 넘었다!');
    expect(forReader('‼ 두목의 어깨에 힘이 몰린다.')).toBe('예고: 두목의 어깨에 힘이 몰린다.');
    expect(forReader('⚡ 두목이 기를 터뜨린다!')).toBe('큰 초식: 두목이 기를 터뜨린다!');
    expect(forReader('▷ 덫을 풀어 준다')).toBe('선택: 덫을 풀어 준다');
    expect(forReader('1. 백년 산삼 ×1, 되팔면 18냥')).toBe('1. 백년 산삼 1개, 되팔면 18냥');
    expect(forReader('〔황릉 현실 — 무너진 봉분〕')).toBe('황릉 현실, 무너진 봉분');
    expect(forReader('⚑ 강호 소식 — 9일째')).toBe('강호 소식, 9일째');
    expect(forReader('생애: 창파 [확정|이끌기]')).toBe('생애: 창파 [확정 또는 이끌기]');
  });

  it('봇 여러 판의 모든 출력과 정보 화면이 읽을 수 있는 글자만 남긴다', () => {
    const bad = new Map<string, string>();
    for (let i = 0; i < 8; i++) {
      let s = newGame(
        i + 1,
        'bot',
        content.backgrounds[i % content.backgrounds.length]!.id,
        content,
        {
          ...emptySetup(),
          tutorial: true,
        },
      );
      const rng = new Rng(i);
      for (let n = 0; n < 2000 && s.status !== 'dead' && s.status !== 'ended'; n++) {
        const r = step(s, heuristicCommand(s, content, rng), content);
        const lines = [...r.messages];
        if (n % 150 === 0)
          for (const sc of SCREENS)
            lines.push(...step(r.state, parseCommand(sc)!, content).messages);
        for (const line of lines) {
          const out = forReader(line);
          if (out && !READABLE.test(out))
            bad.set(
              [...out].find((ch) => !READABLE.test(ch))!,
              out,
            );
        }
        s = r.state;
      }
    }
    expect([...bad].map(([ch, line]) => `${ch} | ${line}`)).toEqual([]);
  }, 60_000);
});
