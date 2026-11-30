import { describe, expect, it } from 'vitest';
import { content } from './helpers/fixtures.js';

const sagaArcs = content.arcs.filter((a) => a.endings);

describe('M19.6 볼륨', () => {
  it('대사건(결말 있는 아크) 4, 단계 0·1마다 사가 기연, 결말마다 판도가 다르다', () => {
    expect(sagaArcs.map((a) => a.id)).toEqual([
      'blood_revival',
      'manual_scramble',
      'blood_pact',
      'poison_plague',
    ]);
    for (const a of sagaArcs) {
      const stages = content.fortunes.filter((f) => f.saga?.arc === a.id).map((f) => f.saga!.stage);
      expect(stages.sort(), a.id).toEqual([0, 1]);
      const outcomes = a.endings!.map((e) => JSON.stringify([e.power, e.winner]));
      expect(new Set(outcomes).size, a.id).toBe(a.endings!.length);
      expect(a.endings!.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('엔딩 10종 모두 서술·전설 5변주', () => {
    expect(content.legacy.endings).toHaveLength(10);
    for (const e of content.legacy.endings) {
      expect(e.text, e.id).toHaveLength(5);
      expect(e.legend, e.id).toHaveLength(5);
    }
  });

  it('연대기·후대 소문 변주 7', () => {
    const w = content.worldText as Record<string, unknown[]>;
    for (const k of ['chronicleRumor', 'chronicleTalk', 'familySect'])
      expect(w[k], k).toHaveLength(7);
  });

  it('출신 12, 해금 있는 출신 6', () => {
    expect(content.backgrounds).toHaveLength(12);
    expect(content.backgrounds.filter((b) => b.unlock)).toHaveLength(6);
  });
});
