import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng.js';
import { deserialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { content, game } from './helpers/fixtures.js';

const NEW = ['jangang', 'bukhae', 'mandok'];

describe('M7 새 세력', () => {
  it('새 강호에는 세 세력의 본거지·세력 상태·문도가 있다', () => {
    const s = game(3);
    for (const id of NEW) {
      expect(
        s.world.sites.some((x) => x.factionId === id && x.kind === 'hq'),
        id,
      ).toBe(true);
      expect(
        s.factions.some((x) => x.id === id),
        id,
      ).toBe(true);
      expect(s.npcs.filter((n) => n.factionId === id).length, id).toBeGreaterThan(0);
    }
  });

  it('세력마다 소속 적이 있고, 입문하면 배울 무공이 있다', () => {
    for (const id of NEW) {
      expect(
        content.enemies.some((e) => e.factionId === id),
        id,
      ).toBe(true);
      const f = content.factions.find((x) => x.id === id);
      expect(f?.join).toBeDefined();
      expect(f?.teachings.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('새 세력이 생기기 전의 세이브도 v7 변환에서 본거지가 세워지고 문도가 생겨난다 (M9)', () => {
    const text = readFileSync(new URL('./fixtures/save-v5.json', import.meta.url), 'utf8');
    let s = deserialize(text, content);
    expect(deserialize(text, content)).toEqual(s); // 언제 변환해도 같은 강호
    for (const id of NEW) {
      expect(s.factions.some((f) => f.id === id)).toBe(true);
      const home = s.world.sites.find((x) => x.factionId === id);
      expect(home, id).toBeDefined();
      if (home?.kind === 'hq')
        expect(s.world.tiles[home.y * s.world.width + home.x]?.siteId).toBe(home.id);
    }
    const rng = new Rng(5);
    for (let i = 0; i < 400 && s.status !== 'dead' && s.status !== 'ended'; i++)
      s = step(s, heuristicCommand(s, content, rng), content).state;
    expect(s.npcs.some((n) => n.factionId !== null && NEW.includes(n.factionId))).toBe(true);
  });
});
