import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lifeRecord, parseLegacy } from '../src/engine/legacy.js';
import { deserialize } from '../src/engine/save.js';
import { NpcSchema } from '../src/engine/state.js';
import { dailyTick } from '../src/engine/worldsim.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('M17.1 인연과 가문 상태', () => {
  it('새 게임은 은원·관계·혼인·자녀·제자가 빈 채로 시작한다', () => {
    const s = game();
    expect(s.npcs.every((n) => n.memory.length === 0 && n.ties.length === 0)).toBe(true);
    expect(s.player.spouse).toBeNull();
    expect(s.player.children).toEqual([]);
    expect(s.player.disciples).toEqual([]);
    expect(s.record.bonds).toEqual({ repaid: 0, avenged: 0, spread: 0 });
  });

  it('v12 세이브를 불러오면 새 칸은 빈 값이다', () => {
    const s = deserialize(fixture('save-v12.json'), content);
    expect(s.npcs.every((n) => n.memory.length === 0 && n.ties.length === 0)).toBe(true);
    expect(s.player.spouse).toBeNull();
    expect(s.player.children).toEqual([]);
    expect(s.player.disciples).toEqual([]);
    expect(s.record.bonds).toEqual({ repaid: 0, avenged: 0, spread: 0 });
  });

  it('계승 기록 v3 의 생애들은 배우자·자녀·제자가 없다', () => {
    const legacy = parseLegacy(fixture('legacy-v3.json'));
    for (const l of legacy.lives) {
      expect(l.spouse).toBeNull();
      expect(l.children).toEqual([]);
      expect(l.disciples).toEqual([]);
    }
  });

  it('은원 기억은 인물당 5개까지', () => {
    const npc = game().npcs[0]!;
    const m = { day: 1, kind: 'favor' as const, amount: 10, cause: '목숨을 구해 줌' };
    expect(NpcSchema.safeParse({ ...npc, memory: Array(5).fill(m) }).success).toBe(true);
    expect(NpcSchema.safeParse({ ...npc, memory: Array(6).fill(m) }).success).toBe(false);
  });

  it('생애 결산은 배우자·자녀·제자를 남긴다 (정리된 제자는 경지·세력 없이)', () => {
    const s = game();
    const [wife, pupil] = s.npcs;
    s.player.spouse = { npcId: wife!.id, name: wife!.name, sinceDay: 3 };
    s.player.children = [{ name: '아이', bornDay: 9 }];
    s.player.disciples = [
      { npcId: pupil!.id, name: pupil!.name, sinceDay: 4, artId: 'taejo_jangkwon', lessons: 2 },
      { npcId: 'npc_gone', name: '사라진 제자', sinceDay: 5, artId: 'taejo_jangkwon', lessons: 1 },
    ];
    s.status = 'dead';
    const r = lifeRecord(s, content);
    expect(r.spouse).toBe(wife!.name);
    expect(r.children).toEqual(['아이']);
    expect(r.disciples[0]).toMatchObject({
      name: pupil!.name,
      artId: 'taejo_jangkwon',
      factionId: pupil!.factionId,
    });
    expect(typeof r.disciples[0]!.realmId).toBe('string');
    expect(r.disciples[1]).toEqual({
      name: '사라진 제자',
      artId: 'taejo_jangkwon',
      realmId: null,
      factionId: null,
    });
  });

  it('인물 정리에서 죽은 배우자·제자는 남는다', () => {
    const s = game();
    const [wife, pupil, other] = s.npcs;
    for (const n of [wife!, pupil!, other!]) n.alive = false;
    s.player.spouse = { npcId: wife!.id, name: wife!.name, sinceDay: 0 };
    s.player.disciples = [
      { npcId: pupil!.id, name: pupil!.name, sinceDay: 0, artId: pupil!.artId, lessons: 0 },
    ];
    const filler = Array.from({ length: content.balance.npcCount * 2 }, (_, i) => ({
      ...other!,
      id: `npc_dead_${i}`,
    }));
    s.npcs.push(...filler);
    const ctx = ctxOf(s);
    dailyTick(ctx);
    const ids = new Set(ctx.s.npcs.map((n) => n.id));
    expect(ids.has(wife!.id)).toBe(true);
    expect(ids.has(pupil!.id)).toBe(true);
    expect(ids.has(other!.id)).toBe(false);
  });
});
