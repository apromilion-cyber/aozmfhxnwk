import { describe, expect, it } from 'vitest';
import {
  checkCondition,
  checkTemplate,
  chooseVariant,
  renderTemplate,
  TemplateError,
  testCondition,
} from '../src/core/template.js';
import { parseContent } from '../src/content/load.js';
import { Ctx } from '../src/engine/context.js';
import { content, game } from './helpers/fixtures.js';

describe('템플릿 문법', () => {
  it('변수를 치환하고 없는 변수는 남긴다', () => {
    expect(renderTemplate('{a}이(가) {b}', { a: '검' })).toBe('검이(가) {b}');
  });

  it('인라인 변주는 pick 이 고른 것을 쓴다', () => {
    expect(renderTemplate('[가|나|다]', {}, () => 2)).toBe('다');
    expect(renderTemplate('[가|나|다]')).toBe('가');
  });

  it('조건 분기: 참/거짓/비교', () => {
    const t = '{?low:빈사|멀쩡}';
    expect(renderTemplate(t, { low: true })).toBe('빈사');
    expect(renderTemplate(t, { low: false })).toBe('멀쩡');
    expect(renderTemplate('{?!low:멀쩡}', {})).toBe('멀쩡');
    expect(renderTemplate('{?dmg>=10:강타}', { dmg: 10 })).toBe('강타');
    expect(renderTemplate('{?dmg>=10:강타}', { dmg: 9 })).toBe('');
    expect(renderTemplate('{?style=검법:검광|기세}', { style: '검법' })).toBe('검광');
    expect(renderTemplate('{?style!=검법:기세}', { style: '도법' })).toBe('기세');
  });

  it('중첩: 분기 안의 변수·변주', () => {
    const t = '{?crit:[번뜩!|섬광!] {art}의 일격|{art}}';
    expect(renderTemplate(t, { crit: true, art: '삼재검' }, () => 1)).toBe('섬광! 삼재검의 일격');
    expect(renderTemplate(t, { crit: false, art: '삼재검' })).toBe('삼재검');
  });

  it('조사 괄호·한자 괄호는 일반 문자로 남는다', () => {
    expect(renderTemplate('운기조식(運氣調息) — {x}을(를)', { x: '내공' })).toBe(
      '운기조식(運氣調息) — 내공을(를)',
    );
  });

  it('`|` 없는 대괄호는 글자 그대로', () => {
    expect(renderTemplate('수락 [번호]', {})).toBe('수락 [번호]');
  });

  it('문법 오류는 TemplateError', () => {
    for (const bad of ['[가|나', '{?x 가}', '{?x:a', '닫힘]', '{?a b c:x}']) {
      expect(() => checkTemplate(bad), bad).toThrow(TemplateError);
    }
  });

  it('checkTemplate 은 쓰인 변수 이름을 돌려준다', () => {
    expect(checkTemplate('{a} [{b}|c] {?d>1:{e}}')).toEqual(['a', 'b', 'd', 'e']);
  });

  it('독립 조건식', () => {
    expect(testCondition('hpPct<30', { hpPct: 20 })).toBe(true);
    expect(testCondition('hpPct<30', {})).toBe(false);
    expect(testCondition('big', { big: true })).toBe(true);
  });
});

describe('변주 고르기', () => {
  const vs = ['a', 'b', { text: 'c', when: 'big' }];

  it('조건이 맞지 않는 변주는 고르지 않는다', () => {
    for (let r = 0; r < 1; r += 0.05) expect(chooseVariant(vs, {}, r, undefined)).not.toBe(2);
  });

  it('직전 변주를 피한다 (후보가 하나뿐이면 예외)', () => {
    for (let r = 0; r < 1; r += 0.05) expect(chooseVariant(vs, {}, r, 0)).toBe(1);
    expect(chooseVariant(['only'], {}, 0.5, 0)).toBe(0);
  });

  it('가중치만큼 자주 고른다', () => {
    const w = ['a', { text: 'b', weight: 3 }];
    let b = 0;
    for (let i = 0; i < 100; i++) if (chooseVariant(w, {}, i / 100, undefined) === 1) b++;
    expect(b).toBe(75);
  });

  it('Ctx.narrate 는 같은 문장을 연달아 내지 않는다', () => {
    const ctx = new Ctx(game(1), content);
    let prev = '';
    for (let i = 0; i < 40; i++) {
      ctx.narrate('defend');
      const line = ctx.out[ctx.out.length - 1] ?? '';
      expect(line).not.toBe(prev);
      prev = line;
    }
  });

  it('같은 상태에서는 같은 문장 (결정론)', () => {
    const run = () => {
      const ctx = new Ctx(game(2), content);
      for (let i = 0; i < 10; i++) ctx.narrate('playerHit', { art: '검', target: '적', dmg: 5 });
      return ctx.out;
    };
    expect(run()).toEqual(run());
  });
});

describe('콘텐츠 검증', () => {
  it('조건 없는 변주가 3개 미만이면 거부한다', () => {
    const raw = structuredClone(content) as unknown as { narration: { defend: unknown[] } };
    raw.narration.defend = ['a', 'b', { text: 'c', when: 'x' }];
    expect(() => parseContent(raw)).toThrow();
  });

  it('템플릿 문법 오류를 경로와 함께 알린다', () => {
    const raw = structuredClone(content) as unknown as { narration: { defend: unknown[] } };
    raw.narration.defend = ['a', 'b', '[c'];
    expect(() => parseContent(raw)).toThrow(/narration\.defend\[2\]/);
  });
});

describe('서술 데이터의 변수', () => {
  const PLAYER = ['art', 'target', 'dmg', 'style', 'heavy', 'low', 'lethal', 'first'];
  const ENEMY = ['attacker', 'art', 'dmg', 'style', 'heavy', 'low', 'lethal', 'defending'];
  const ALLOWED: Record<string, string[]> = {
    playerHit: PLAYER,
    playerCrit: PLAYER,
    playerMiss: PLAYER,
    enemyHit: ENEMY,
    enemyCrit: ENEMY,
    enemyMiss: ENEMY,
    groupHit: ['attacker', 'target', 'art', 'dmg', 'critical'],
    groupMiss: ['attacker', 'target', 'art'],
    groupDefeat: ['target'],
    companionFollowUp: ['attacker', 'target', 'art'],
    formationBreak: ['formation'],
    enemyPrepare: ['attacker', 'art'],
    enemyInterrupt: ['attacker', 'art'],
    defend: ['low'],
    fleeSuccess: ['low'],
    fleeFail: ['attacker'],
    victory: ['target', 'quick', 'close', 'named'],
    death: [],
    counter: ['art', 'target', 'stance'],
    countered: ['art', 'target', 'stance'],
    bleed: ['target', 'dmg'],
    stun: ['target'],
    stunned: ['target'],
    injuryInflicted: ['dmg'],
    qiDeviation: [],
    gearDrop: ['target', 'item'],
    gearTaken: ['target', 'item'],
    travelHorse: ['dest', 'fare'],
    travelBoat: ['dest', 'fare'],
    travelAmbushRoad: ['dest'],
    travelAmbushRiver: ['dest'],
    zoneBorder: ['zone'],
    delveEnter: ['name'],
    delveEscape: ['name'],
    delveClear: ['name'],
  };

  it('전투 서술은 엔진이 넘기는 변수만 쓴다', () => {
    for (const [key, variants] of Object.entries(content.narration)) {
      const allowed = ALLOWED[key];
      expect(allowed, `ALLOWED 에 ${key} 추가 필요`).toBeDefined();
      for (const v of variants) {
        const used =
          typeof v === 'string'
            ? checkTemplate(v)
            : [...checkTemplate(v.text), ...(v.when ? [checkCondition(v.when)] : [])];
        for (const name of used) expect(allowed, `${key}: {${name}}`).toContain(name);
      }
    }
  });
});
