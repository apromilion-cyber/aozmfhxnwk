import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserialize } from '../src/engine/save.js';
import { GameStateSchema, SAVE_VERSION } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

const fixture = (v: number) =>
  readFileSync(new URL(`./fixtures/save-v${v}.json`, import.meta.url), 'utf8');

describe('M18.1 문파 상태', () => {
  it('세이브 v14, 새 게임과 v13 변환은 문파가 없다', () => {
    expect(SAVE_VERSION).toBe(14);
    expect(game(1).ownSect).toBeNull();
    expect(deserialize(fixture(13), content).ownSect).toBeNull();
  });

  it('v14 픽스처의 문파를 그대로 읽고, 범위 밖 충성은 거부한다', () => {
    const s = deserialize(fixture(14), content);
    expect(s.ownSect?.members.length).toBe(2);
    expect(s.ownSect?.missions.length).toBe(1);
    const bad = structuredClone(s);
    bad.ownSect!.members[0]!.loyalty = 101;
    expect(GameStateSchema.safeParse(bad).success).toBe(false);
  });
});
