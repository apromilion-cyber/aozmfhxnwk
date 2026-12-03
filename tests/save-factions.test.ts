import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../src/engine/save.js';
import { zoneAt } from '../src/world/generate.js';
import { content, game } from './helpers/fixtures.js';

const NEW = ['murimmaeng', 'eorimwi', 'sahae', 'hyeolyeong'];
const v14 = readFileSync(new URL('./fixtures/save-v14.json', import.meta.url), 'utf8');

describe('M18.6 구 세이브에 새 세력', () => {
  it('v14 세이브를 불러오면 빠진 세력의 상태와 본거지가 생긴다', () => {
    expect(JSON.parse(v14).factions.some((f: { id: string }) => f.id === 'sahae')).toBe(false);
    const s = deserialize(v14, content);
    for (const id of NEW) {
      const f = s.factions.find((x) => x.id === id)!;
      expect(f).toMatchObject({ playerRep: 0 });
      expect(f.leader).toBeTruthy();
      expect(s.world.sites.some((x) => x.id === `hq_${id}`)).toBe(true);
    }
    const hq = s.world.sites.find((x) => x.id === 'hq_sahae')!;
    expect(zoneAt(s.world, hq.x, hq.y)).toBe('seoyeok');
  });

  it('같은 세이브는 언제 불러도 같은 자리', () => {
    const a = deserialize(v14, content).world.sites;
    const b = deserialize(v14, content).world.sites;
    expect(b).toEqual(a);
  });

  it('새 세력이 이미 있는 세이브는 그대로', () => {
    const s = game(1);
    for (const id of NEW) expect(s.factions.some((f) => f.id === id)).toBe(true);
    expect(deserialize(serialize(s), content)).toEqual(s);
  });
});

describe('M18.6 볼륨', () => {
  it('세력 13 · 장기 아크 3 · 임무 15', () => {
    expect(content.factions.filter((f) => !f.dormant)).toHaveLength(13); // 잠든 세력(아크가 세움)은 따로
    expect(content.arcs.filter((a) => !a.endings)).toHaveLength(3); // M19.4부터 대사건(결말 있는 아크)은 따로
    expect(content.missions).toHaveLength(15);
  });
});
