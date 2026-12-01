import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Ctx } from '../src/engine/context.js';
import { emptyLegacy, parseLegacy, recordLife } from '../src/engine/legacy.js';
import { deserialize, SaveError, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { dailyTick } from '../src/engine/worldsim.js';
import { content, game } from './helpers/fixtures.js';

const fixture = (file: string) =>
  readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8');
const save = () => deserialize(fixture('save-v13.json'), content);

describe('M17.1 인연과 가문 상태', () => {
  it('새 생애는 빈 기록을 쓰고 v12 전투를 같은 상태에서 이어 간다', () => {
    const defaults = { kinship: { spouse: null, children: [] }, disciples: [] };
    const fresh = game();
    expect(fresh.player).toMatchObject(defaults);
    expect(fresh.relationships).toEqual([]);

    const text = fixture('save-v12.json');
    const old = JSON.parse(text);
    const state = deserialize(text, content);
    expect(state).toEqual({
      ...old,
      version: 13,
      player: { ...old.player, ...defaults },
      relationships: [],
    });
    const cmd = { type: 'defend' } as const;
    expect(step(state, cmd, content)).toEqual(step(deserialize(text, content), cmd, content));
  });

  it('양방향 은원과 가족·제자 상태가 저장과 일반 명령을 거쳐 보존된다', () => {
    const before = save();
    expect(before.relationships.map(({ from, toward }) => [from.kind, toward.kind])).toEqual([
      ['npc', 'player'],
      ['player', 'npc'],
      ['npc', 'npc'],
    ]);
    expect(before.relationships[2]?.heardFromNpcId).toBeTruthy();
    expect(before.player.kinship.spouse).not.toBeNull();
    expect(before.player.kinship.children).toHaveLength(1);
    expect(before.player.disciples).toHaveLength(1);
    const cmd = { type: 'rest' } as const;
    const result = step(before, cmd, content);
    expect(step(save(), cmd, content)).toEqual(result);
    const loaded = deserialize(serialize(result.state), content);
    expect(loaded.relationships).toEqual(result.state.relationships);
    expect(loaded.relationships.slice(0, before.relationships.length)).toEqual(
      before.relationships,
    );
    expect(loaded.player.kinship).toEqual(before.player.kinship);
    expect(loaded.player.disciples).toEqual(before.player.disciples);
  });

  it('스스로를 향한 기억, 범위 밖 강도, 중복 자녀와 제자를 거부한다', () => {
    const initial = save();
    const invalid = [
      (s: typeof initial) => {
        s.relationships[0]!.toward = s.relationships[0]!.from;
      },
      (s: typeof initial) => {
        s.relationships[0]!.strength = 0;
      },
      (s: typeof initial) => {
        s.relationships[0]!.strength = 101;
      },
      (s: typeof initial) => {
        s.player.kinship.children.push(s.player.kinship.children[0]!);
      },
      (s: typeof initial) => {
        s.player.disciples.push(s.player.disciples[0]!);
      },
    ];
    for (const change of invalid) {
      const state = structuredClone(initial);
      change(state);
      expect(() => deserialize(serialize(state), content)).toThrow(SaveError);
    }
  });

  it('인물 목록을 정리해도 가족, 제자, 은원과 소문의 인물 id가 남는다', () => {
    const s = save();
    const [spouse, disciple, witness, traveler, merchant, informer, unrelated] = s.npcs;
    for (const npc of s.npcs) npc.alive = false;
    const extra = content.balance.npcCount * 2 - s.npcs.length + 1;
    for (let i = 0; i < extra; i++) s.npcs.push({ ...unrelated!, id: `npc_${1000 + i}` });
    const ctx = new Ctx(s, content);
    dailyTick(ctx);
    for (const related of [spouse, disciple, witness, traveler, merchant, informer]) {
      expect(s.npcs.find(({ id }) => id === related!.id)).toMatchObject({
        name: related!.name,
        alive: false,
      });
    }
    expect(s.npcs.some(({ id }) => id === unrelated!.id)).toBe(false);
  });

  it('v3 계승 기록을 보존하며 결산은 가족과 제자의 독립된 기록을 남긴다', () => {
    const raw = JSON.parse(fixture('legacy-v3.json'));
    const migrated = parseLegacy(JSON.stringify(raw));
    expect(migrated).toEqual({
      ...raw,
      version: 4,
      lives: raw.lives.map((life: object) => ({
        ...life,
        kinship: { spouse: null, children: [] },
        disciples: [],
      })),
    });
    expect(() => parseLegacy('{"version":3,"points":80,"lives":{},"createdArts":[]}')).toThrow(
      /생애 목록/,
    );

    const s = save();
    s.status = 'dead';
    s.player.hp = 0;
    s.npcs.find(({ id }) => id === s.player.disciples[0]?.npcId)!.alive = false;
    const { record, legacy } = recordLife(emptyLegacy(), s, content);
    expect(record.kinship).toEqual(s.player.kinship);
    expect(record.disciples).toEqual([{ ...s.player.disciples[0], alive: false }]);
    s.player.kinship.children[0]!.name = '바뀐 이름';
    s.player.disciples[0]!.artIds.length = 0;
    expect(record.kinship.children[0]?.name).toBe('소담');
    expect(record.disciples[0]?.artIds).toEqual(['taejo_jangkwon']);
    expect(parseLegacy(JSON.stringify(legacy))).toEqual(legacy);
    expect(parseLegacy(fixture('legacy-v4.json')).lives[0]?.disciples[0]?.alive).toBe(true);
  });
});
