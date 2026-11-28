import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { maxInternal } from '../src/engine/character.js';
import { addInjury, deviationChance, qiDeviation } from '../src/engine/injury.js';
import { step } from '../src/engine/step.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const b = content.balance;

describe('내상', () => {
  it('내상은 내력의 그릇을 좁힌다', () => {
    const s = game(1);
    const full = maxInternal(s.player, content);
    s.player.injury = b.injuryMax / 2;
    expect(maxInternal(s.player, content)).toBeLessThan(full);
  });

  it('경고선을 넘으면 경고하고, 최대치에 이르면 죽는다', () => {
    const ctx = ctxOf(game(1));
    expect(addInjury(ctx, b.injuryWarn, '시험')).toBe(false);
    expect(ctx.out.join('\n')).toMatch(/목숨이 위태롭다/);
    expect(addInjury(ctx, b.injuryMax, '시험')).toBe(true);
    expect(ctx.s.status).toBe('dead');
    expect(ctx.s.player.injury).toBe(b.injuryMax);
    expect(ctx.s.record.causeOfDeath).toBe('시험');
  });

  it('운기조식과 객잔은 내상을 다스린다', () => {
    const s = game(1);
    s.player.injury = 40;
    const rested = step(s, { type: 'rest' }, content).state;
    expect(rested.player.injury).toBe(40 - b.restInjuryHeal);
    s.player.silver = 100;
    const slept = step(s, { type: 'inn' }, content).state; // 시작점은 마을
    expect(slept.player.injury).toBe(40 - b.innInjuryHeal);
  });

  it('청심환은 내상을 줄인다', () => {
    const s = game(1);
    s.player.injury = 40;
    s.player.inventory = [{ id: 'clear_heart_pill', qty: 1 }];
    expect(step(s, { type: 'use', index: 0 }, content).state.player.injury).toBe(10);
  });
});

describe('주화입마', () => {
  it('내공이 아닌 무공은 위험이 없고, 내상·깨달음·마공일수록 위험하다', () => {
    const p = game(1).player;
    const sword = getArt(content, 'samjae_geom');
    const basic = getArt(content, 'toenap_simbeop');
    const demonic = getArt(content, 'hyeolma_gong');
    expect(deviationChance(p, sword, 3, content)).toBe(0);
    const calm = deviationChance(p, basic, 0, content);
    expect(deviationChance(p, basic, 3, content)).toBeGreaterThan(calm);
    expect(deviationChance(p, demonic, 0, content)).toBeGreaterThan(calm);
    p.injury = 60;
    expect(deviationChance(p, basic, 0, content)).toBeGreaterThan(calm);
  });

  it('주화입마는 범위 안의 내상을 입힌다', () => {
    const ctx = ctxOf(game(1));
    qiDeviation(ctx);
    const [lo, hi] = b.deviationInjury;
    expect(ctx.s.player.injury).toBeGreaterThanOrEqual(lo);
    expect(ctx.s.player.injury).toBeLessThanOrEqual(hi);
  });

  it('위험한 내공은 무공 목록에 경고가 붙는다', () => {
    const s = game(1);
    s.player.arts.push({ id: 'hyeolma_gong', stage: 1, exp: 0 });
    const out = step(s, { type: 'arts' }, content).messages.join('\n');
    expect(out).toMatch(/혈마공.*주화입마/);
  });

  it('주화입마가 잦은 상태로 수련을 반복하면 결국 내상이 쌓인다 (결정론)', () => {
    const run = () => {
      let s = game(3);
      s.player.arts.push({ id: 'hyeolma_gong', stage: 1, exp: 0 });
      s.player.injury = 45;
      const idx = s.player.arts.length - 1;
      for (let i = 0; i < 30 && s.status === 'exploring'; i++) {
        s.player.hp = 999;
        s = step(s, { type: 'train', index: idx }, content).state;
        if (s.status === 'combat') s.status = 'exploring'; // 기습은 무시
        s.combat = null;
      }
      return s.player.injury;
    };
    expect(run()).toBe(run());
  });
});
