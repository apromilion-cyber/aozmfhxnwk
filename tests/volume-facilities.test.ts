import { describe, expect, it } from 'vitest';
import { content } from './helpers/fixtures.js';

describe('문파 시설 볼륨', () => {
  const fs = content.facilities;

  it('시설 8, 시설마다 효과 하나 이상', () => {
    expect(fs).toHaveLength(8);
    for (const f of fs) expect(Object.keys(f.effects).length, f.id).toBeGreaterThan(0);
  });

  it('효과 칸 다섯이 모두 쓰인다', () => {
    const used = new Set(fs.flatMap((f) => Object.keys(f.effects)));
    expect([...used].sort()).toEqual(['income', 'maxMembers', 'missionOdds', 'trainExp', 'wage']);
  });

  it('가장 싼 시설은 연무장 하나 (봇 행동 고정)', () => {
    const min = Math.min(...fs.map((f) => f.cost));
    expect(fs.filter((f) => f.cost === min).map((f) => f.id)).toEqual(['training_hall']);
  });
});
