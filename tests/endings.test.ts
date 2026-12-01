import { describe, expect, it } from 'vitest';
import type { Ending } from '../src/content/schema.js';
import { loadContent, parseContent } from '../src/content/load.js';
import { bestEnding, meetsEnding, requirementText, resolveEnding } from '../src/engine/ending.js';
import { lifePoints } from '../src/engine/legacy.js';
import type { GameState } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

const end = (require: Ending['require']): Ending => ({
  id: 'x',
  name: 'x',
  trigger: 'retire',
  priority: 1,
  require,
  bonus: 0,
  multiplier: 1,
  text: ['a', 'b', 'c'],
  legend: ['a', 'b', 'c'],
});

describe('M19.5 엔딩 조건 칸', () => {
  it('세력 평판 rep: 미달은 거부, 경계는 통과', () => {
    const e = end({ rep: { faction: 'murimmaeng', min: 60 } });
    const s = game();
    const f = s.factions.find((x) => x.id === 'murimmaeng')!;
    f.playerRep = 59;
    expect(meetsEnding(s, content, e)).toBe(false);
    f.playerRep = 60;
    expect(meetsEnding(s, content, e)).toBe(true);
  });

  it('상태에 없는 세력은 평판 0으로 본다', () => {
    const s = game();
    s.factions = s.factions.filter((x) => x.id !== 'murimmaeng');
    expect(meetsEnding(s, content, end({ rep: { faction: 'murimmaeng', min: 1 } }))).toBe(false);
    expect(meetsEnding(s, content, end({ rep: { faction: 'murimmaeng', min: 0 } }))).toBe(true);
  });

  it('명성 상한 maxFame: 넘으면 거부, 같으면 통과', () => {
    const e = end({ maxFame: 50 });
    const s = game();
    s.player.fame = 51;
    expect(meetsEnding(s, content, e)).toBe(false);
    s.player.fame = 50;
    expect(meetsEnding(s, content, e)).toBe(true);
  });

  it('조건 안내 글', () => {
    const text = requirementText(
      end({ rep: { faction: 'murimmaeng', min: 60 }, maxFame: 50 }),
      content,
    );
    expect(text).toContain('무림맹 평판 60');
    expect(text).toContain('명성 50 이하');
  });

  it('없는 세력을 가리키는 rep은 로더가 거부한다', () => {
    const c = structuredClone(loadContent());
    c.legacy.endings[0]!.require.rep = { faction: 'ghost', min: 1 };
    expect(() => parseContent(c)).toThrow(/잘못된 참조/);
  });
});

const DAY = content.balance.ticksPerDay;
const exp = (id: string) => content.realms.find((r) => r.id === id)!.expRequired;
const rep = (s: GameState, id: string, v: number) => {
  s.factions.find((f) => f.id === id)!.playerRep = v;
};
/** 새 엔딩마다 조건을 딱 갖춘 상태 */
const ready: Record<string, () => GameState> = {
  murim_lord: () => {
    const s = game();
    s.player.exp = exp('peak');
    s.player.fame = 100;
    s.player.virtue = 20;
    rep(s, 'murimmaeng', 60);
    return s;
  },
  cult_master: () => {
    const s = game();
    s.player.exp = exp('first_rate');
    s.player.infamy = 40;
    rep(s, 'jeogyeom', 50);
    return s;
  },
  imperial_officer: () => {
    const s = game();
    s.player.exp = exp('first_rate');
    s.player.fame = 40;
    rep(s, 'eorimwi', 50);
    return s;
  },
  hidden_master: () => {
    const s = game();
    s.player.exp = exp('peak');
    s.player.fame = 50;
    s.tick = 40 * DAY;
    return s;
  },
  ascension: () => {
    const s = game();
    s.player.exp = exp('life_death');
    return s;
  },
};

describe('M19.5 새 엔딩 다섯', () => {
  it('엔딩 11종', () => {
    expect(content.legacy.endings).toHaveLength(11);
    for (const id of [...Object.keys(ready), 'martyr'])
      expect(content.legacy.endings.some((e) => e.id === id)).toBe(true);
  });

  it.each(Object.keys(ready))('%s: 조건을 갖추면 은거가 그 엔딩', (id) => {
    expect(bestEnding(ready[id]!(), content, 'retire')?.id).toBe(id);
  });

  it('하나만 모자라도 그 엔딩은 아니다', () => {
    const lord = ready.murim_lord!();
    rep(lord, 'murimmaeng', 59);
    expect(bestEnding(lord, content, 'retire')?.id).not.toBe('murim_lord');
    const hidden = ready.hidden_master!();
    hidden.player.fame = 51;
    expect(bestEnding(hidden, content, 'retire')?.id).not.toBe('hidden_master');
  });

  it('더 어려운 기존 엔딩이 앞선다 (천하제일인 > 무림맹주, 마두로 군림 > 교주)', () => {
    const peak = ready.murim_lord!();
    peak.player.fame = 120;
    expect(bestEnding(peak, content, 'retire')?.id).toBe('heaven_peak');
    const demon = ready.cult_master!();
    demon.player.infamy = 80;
    demon.player.virtue = -40;
    expect(bestEnding(demon, content, 'retire')?.id).toBe('demon_lord');
  });

  it('우화등선: 생사경이면 다른 은거 엔딩보다 앞서고, 현경으로는 닿지 않는다', () => {
    const s = ready.ascension!();
    s.player.fame = 200;
    rep(s, 'murimmaeng', 100);
    s.player.virtue = 50;
    expect(bestEnding(s, content, 'retire')?.id).toBe('ascension');
    s.player.exp = exp('life_death') - 1;
    expect(bestEnding(s, content, 'retire')?.id).toBe('heaven_peak');
    expect(
      requirementText(
        content.legacy.endings.find((e) => e.id === 'ascension')!,
        content,
      ),
    ).toBe('생사경 이상');
  });

  it('순의: 이름 높은 협객이 죽으면 객사 대신', () => {
    const s = game();
    s.status = 'dead';
    expect(resolveEnding(s, content)).toBe('death');
    s.player.fame = 60;
    s.player.virtue = 30;
    expect(resolveEnding(s, content)).toBe('martyr');
  });

  it('새 엔딩의 계승 포인트는 객사보다 크다', () => {
    for (const id of [...Object.keys(ready), 'martyr']) {
      const s = id === 'martyr' ? game() : ready[id]!();
      expect(lifePoints(s, content, id)).toBeGreaterThan(lifePoints(s, content, 'death'));
    }
  });

  it('조건 안내에 세력 이름이 나온다', () => {
    const lord = content.legacy.endings.find((e) => e.id === 'murim_lord')!;
    expect(requirementText(lord, content)).toContain('무림맹 평판 60');
  });
});
