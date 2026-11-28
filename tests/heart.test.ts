import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { artMultiplier, heartAffinity, synergyMultiplier } from '../src/engine/character.js';
import { parseCommand } from '../src/engine/commands.js';
import { argOptions } from '../src/engine/args.js';
import { heartOptions } from '../src/engine/heart.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { threatNotes } from '../src/engine/threat.js';
import { enemyFoe } from '../src/engine/combat.js';
import { getEnemy } from '../src/content/lookup.js';
import { content, game } from './helpers/fixtures.js';

const h = content.balance.heart;
const art = (id: string) => getArt(content, id);

/** 양강 심법(청운심법)·음유 심법(빙심결)·중정 심법(토납심법)과 성질이 다른 초식들을 익힌 상태 */
function learned(): GameState {
  const s = game(1);
  s.player.arts = [
    { id: 'ohodan_do', stage: 3, exp: 0 }, // 양강
    { id: 'nakhwa_geom', stage: 3, exp: 0 }, // 음유
    { id: 'samjae_geom', stage: 3, exp: 0 }, // 중정
    { id: 'nangin_geom', stage: 3, exp: 0 }, // 성질 없음
    { id: 'cheongun_simbeop', stage: 1, exp: 0 },
    { id: 'bingsim_gyeol', stage: 1, exp: 0 },
    { id: 'toenap_simbeop', stage: 1, exp: 0 },
    { id: 'honwon_gigong', stage: 1, exp: 0 }, // 성질 없는 내공: 심법으로 못 쓴다
  ];
  return s;
}

const go = (s: GameState, text: string) => step(s, parseCommand(text)!, content);

describe('심법 (M15.3)', () => {
  it('표본 심법 3개: 양강·음유·중정', () => {
    const hearts = content.martialArts.filter((a) => a.style === '내공' && a.nature);
    expect(new Set(hearts.map((a) => a.nature))).toEqual(new Set(['양강', '음유', '중정']));
  });

  it('성질 있는 내공 무공만 심법으로 고를 수 있다 (명령·이름 완성)', () => {
    const s = learned();
    expect(heartOptions(s.player, content).map((a) => a.id)).toEqual([
      'cheongun_simbeop',
      'bingsim_gyeol',
      'toenap_simbeop',
    ]);
    expect(parseCommand('심법 2')).toEqual({ type: 'heart', index: 1 });
    expect(parseCommand('심법')).toEqual({ type: 'heart', index: null });
    expect(argOptions(s, content, 'heart')).toEqual(['청운심법', '빙심결', '토납심법']);
  });

  it('심법 없이는 궁합이 없다 (위력 그대로)', () => {
    const s = learned();
    for (const id of ['ohodan_do', 'nakhwa_geom', 'samjae_geom']) {
      expect(heartAffinity(s.player, content, art(id))).toBe('none');
      expect(artMultiplier(s.player, content, art(id))).toBe(
        synergyMultiplier(s.player, content, art(id)),
      );
    }
  });

  it('궁합: 같은 성질은 오르고, 상극은 줄고, 중정이 끼면 조금 오르며, 성질 없는 초식은 그대로', () => {
    const s = go(learned(), '심법 1').state; // 청운심법(양강)
    expect(s.player.heart).toBe('cheongun_simbeop');
    const p = s.player;
    const base = (id: string) => synergyMultiplier(p, content, art(id));
    expect(heartAffinity(p, content, art('ohodan_do'))).toBe('match');
    expect(artMultiplier(p, content, art('ohodan_do'))).toBeCloseTo(
      base('ohodan_do') * (1 + h.match),
    );
    expect(heartAffinity(p, content, art('nakhwa_geom'))).toBe('clash');
    expect(artMultiplier(p, content, art('nakhwa_geom'))).toBeCloseTo(
      base('nakhwa_geom') * (1 - h.clash),
    );
    expect(heartAffinity(p, content, art('samjae_geom'))).toBe('balanced');
    expect(heartAffinity(p, content, art('nangin_geom'))).toBe('none');
    // 중정 심법은 누구와도 상극이 아니다
    const t = go(learned(), '심법 3').state;
    for (const id of ['ohodan_do', 'nakhwa_geom'])
      expect(heartAffinity(t.player, content, art(id))).toBe('balanced');
  });

  it('같은 번호를 다시 고르면 운용을 거둔다. 시간은 흐르지 않는다', () => {
    const s = learned();
    const a = go(s, '심법 2').state;
    expect(a.player.heart).toBe('bingsim_gyeol');
    expect(a.tick).toBe(s.tick);
    expect(go(a, '심법 2').state.player.heart).toBeNull();
  });

  it('궁합이 무공 목록·초식 목록·위협도 설명에 글로 나온다', () => {
    const s = go(learned(), '심법 1').state;
    const arts = go(s, '무공').messages.join('\n');
    expect(arts).toContain('주 심법');
    expect(arts).toContain('심법과 상극');
    expect(arts).toContain('심법과 같은 성질');
    expect(arts).toContain('[도법·양강]');
    expect(go(s, '심법').messages.join('\n')).toContain('운용 중');
    // 상극 초식만 남기면 위협도 설명이 이유를 붙인다
    s.player.arts = s.player.arts.filter(
      (a) => a.id !== 'ohodan_do' && a.id !== 'samjae_geom' && a.id !== 'nangin_geom',
    );
    const foe = enemyFoe(getEnemy(content, content.enemies[0]!.id));
    expect(threatNotes(s.player, foe, content).join('\n')).toContain('상극');
  });

  it('상극 초식을 펼치면 내상을 입을 수 있다 (같은 상태 → 같은 결과)', () => {
    let hurt = 0;
    for (let g = 1; g < 60; g++) {
      const s = go(learned(), '심법 1').state;
      s.player.arts = s.player.arts.filter(
        (a) => a.id === 'nakhwa_geom' || a.id === 'cheongun_simbeop',
      );
      s.player.hp = 999;
      s.player.internalEnergy = 999;
      const r0 = go(s, '보기').state;
      const ctxState = { ...r0 };
      ctxState.rngs = { ...r0.rngs, combat: { s: g } };
      const enemy = content.enemies.find((e) => e.id === 'wolf') ?? content.enemies[0]!;
      ctxState.status = 'combat';
      ctxState.combat = {
        foe: enemyFoe(getEnemy(content, enemy.id)),
        hp: 9999,
        internalEnergy: 0,
        round: 1,
        playerStance: null,
        foeStance: null,
        playerStatus: { bleed: 0, stun: 0 },
        foeStatus: { bleed: 0, stun: 0 },
        bout: null,
        revenge: null,
      } as never;
      const a = step(ctxState, { type: 'attack', index: 0 }, content);
      expect(step(ctxState, { type: 'attack', index: 0 }, content)).toEqual(a);
      if (a.messages.join('\n').includes('기운이 엇갈려')) {
        hurt++;
        expect(a.state.player.injury).toBeGreaterThanOrEqual(
          ctxState.player.injury + h.clashInjury,
        );
      }
    }
    expect(hurt).toBeGreaterThan(0);
  });
});
