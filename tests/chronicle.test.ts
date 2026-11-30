import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getEnding } from '../src/content/lookup.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  LEGACY_VERSION,
  LegacyError,
  parseLegacy,
  recordLife,
  type Legacy,
} from '../src/engine/legacy.js';
import { FAMILY_SECT_ID } from '../src/engine/family.js';
import { newGame } from '../src/engine/newgame.js';
import { parseCommand } from '../src/engine/commands.js';
import { step } from '../src/engine/step.js';
import { deserialize } from '../src/engine/save.js';
import { SAVE_VERSION, type GameState } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('M19.1 세이브 v15 era', () => {
  it('새 강호는 영화 37년, 이어 온 강호가 아님', () => {
    expect(SAVE_VERSION).toBe(15);
    expect(game(1).era).toEqual({ year: content.balance.chronicle.startYear, chronicle: false });
    expect(content.balance.chronicle).toMatchObject({ startYear: 37, gapYears: 20 });
  });

  it('v14 세이브는 영화 37년 새 강호로 변환', () => {
    expect(deserialize(fixture('save-v14.json'), content).era).toEqual({
      year: 37,
      chronicle: false,
    });
  });
});

/** 끝난 생애 하나 (인물 하나는 죽은 채) */
function ended(seed = 1, name = '연호'): GameState {
  const s = structuredClone(game(seed));
  s.player.name = name;
  s.status = 'dead';
  s.record.causeOfDeath = '객사';
  s.npcs[0]!.alive = false;
  return s;
}

describe('M19.1 계승 기록 v5 chronicle', () => {
  it('v4 기록은 이을 강호 없이 변환', () => {
    expect(LEGACY_VERSION).toBe(5);
    expect(parseLegacy(fixture('legacy-v4.json')).chronicle).toBeNull();
    expect(emptyLegacy().chronicle).toBeNull();
  });

  it('생애 결산이 강호 스냅샷(살아 있는 인물만, 깊은 복사)과 연표 한 줄을 남긴다', () => {
    const s = ended();
    const { legacy, record } = recordLife(emptyLegacy(), s, content);
    const ch = legacy.chronicle!;
    expect(ch.year).toBe(37);
    expect(ch.snapshot.world.sites).toEqual(s.world.sites);
    expect(ch.snapshot.factions).toEqual(s.factions);
    expect(ch.snapshot.npcs).toEqual(s.npcs.filter((n) => n.alive));
    const ending = getEnding(content, record.endingId);
    expect(ch.timeline).toEqual([{ year: 37, text: `연호 — ${ending.name}` }]);
    s.world.sites[0]!.name = '바뀜';
    s.factions[0]!.power = -1;
    expect(ch.snapshot.world.sites[0]!.name).not.toBe('바뀜');
    expect(ch.snapshot.factions[0]!.power).not.toBe(-1);
  });

  it('이어 온 강호면 연표를 이어 붙이고, 새 강호면 새로 시작한다', () => {
    const first = recordLife(emptyLegacy(), ended(1, '갑'), content).legacy;
    const cont = ended(2, '을');
    cont.era = { year: 57, chronicle: true };
    const joined = recordLife(first, cont, content).legacy.chronicle!;
    expect(joined.year).toBe(57);
    expect(joined.timeline.map((t) => t.year)).toEqual([37, 57]);
    const fresh = recordLife(first, ended(3, '병'), content).legacy.chronicle!;
    expect(fresh.timeline.map((t) => t.text.split(' ')[0])).toEqual(['병']);
  });

  it('M19.2 생애 사이의 세월(era.history, M19.3부터 이 생애 앞의 연표 전부)이 이번 생애 줄 앞에 들어간다', () => {
    const first = recordLife(emptyLegacy(), ended(1, '갑'), content).legacy;
    const cont = ended(2, '을');
    const history = [...first.chronicle!.timeline, { year: 50, text: '무당파가 쇠락했다' }];
    cont.era = { year: 57, chronicle: true, history };
    const t = recordLife(first, cont, content).legacy.chronicle!.timeline;
    expect(t.map((x) => x.year)).toEqual([37, 50, 57]);
    expect(t[1]!.text).toBe('무당파가 쇠락했다');
  });
});

const chronicleChoices = () => ({ ...defaultChoices(content), chronicle: true });
const heirOf = (legacy: Legacy, seed = 9) =>
  newGame(
    seed,
    '후대',
    'farmer_son',
    content,
    buildSetup(legacy, chronicleChoices(), content).setup,
  );

describe('M19.1 같은 강호의 N년 뒤로 이어 가기', () => {
  it('이을 강호가 없으면 고를 수 없다, 기본은 새 강호', () => {
    expect(defaultChoices(content).chronicle).toBe(false);
    expect(buildSetup(emptyLegacy(), defaultChoices(content), content).setup.chronicle).toBeNull();
    expect(() => buildSetup(emptyLegacy(), chronicleChoices(), content)).toThrow(LegacyError);
  });

  it('지도를 잇고 세월을 압축해 돌린 세력·인물로 20년 뒤, 인물은 새 주인공을 모른다', () => {
    const last = ended();
    last.npcs[1]!.relation = 60;
    last.npcs[1]!.memory.push({ kind: 'favor', amount: 30, cause: '은혜', day: 1 });
    last.factions[0]!.power = 77;
    last.factions[0]!.playerRep = 40;
    const legacy = recordLife(emptyLegacy(), last, content).legacy;
    const setup = buildSetup(legacy, chronicleChoices(), content).setup;
    expect(setup.chronicle?.year).toBe(57);
    expect(setup.disciples).toEqual([]);
    const s = heirOf(legacy);
    expect(s.era).toMatchObject({ year: 57, chronicle: true });
    expect(s.world.start).toEqual(last.world.start);
    expect(s.world.sites).toEqual(last.world.sites);
    expect(s.factions[0]).toMatchObject({ id: last.factions[0]!.id, playerRep: 0 });
    expect(s.factions.map((f) => f.power)).not.toEqual(last.factions.map((f) => f.power));
    const alive = new Set(last.npcs.filter((n) => n.alive).map((n) => n.id));
    const kept = s.npcs.filter((n) => alive.has(n.id)).length;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(alive.size);
    expect(s.era.history?.every((h) => h.year >= 37 && h.year <= 57)).toBe(true);
    expect(s.npcs.filter((n) => !alive.has(n.id)).every((n) => n.relation === 0)).toBe(true);
    expect(s.npcs.every((n) => n.relation === 0 && n.memory.length === 0)).toBe(true);
    expect(s.player.name).toBe('후대');
    expect(heirOf(legacy)).toEqual(s);
  });

  it('이어 받은 인물의 관계는 강호에 남은 인물만 가리킨다 (죽은 이의 id는 리스폰이 다시 쓴다)', () => {
    const last = ended();
    const dead = last.npcs[0]!.id;
    last.npcs[1]!.ties = [
      { npcId: dead, bond: 'kin' },
      { npcId: last.npcs[2]!.id, bond: 'friend' },
    ];
    const s = heirOf(recordLife(emptyLegacy(), last, content).legacy);
    // 세월 압축(M19.2) 동안 죽은 이도 있다: 남은 인물의 관계는 모두 남은 인물을 가리킨다
    const ids = new Set(s.npcs.map((n) => n.id));
    expect(ids.has(dead)).toBe(false);
    expect(s.npcs.every((n) => n.ties.every((t) => ids.has(t.npcId)))).toBe(true);
  });

  it('스냅샷에 없던 가문 문파는 이어 간 강호에 본거지를 세운다', () => {
    const last = ended();
    last.record.sectName = '청운문';
    const legacy = recordLife(emptyLegacy(), last, content).legacy;
    expect(legacy.chronicle!.snapshot.factions.some((f) => f.id === FAMILY_SECT_ID)).toBe(false);
    const s = heirOf(legacy);
    expect(s.factions.some((f) => f.id === FAMILY_SECT_ID)).toBe(true);
    expect(s.world.sites.some((x) => x.kind === 'hq' && x.factionId === FAMILY_SECT_ID)).toBe(true);
  });

  it('군림한 전생의 노마두는 스냅샷의 옛 노마두와 id가 겹치지 않는다', () => {
    const legacy = recordLife(emptyLegacy(), ended(), content).legacy;
    legacy.lives.at(-1)!.endingId = 'demon_lord';
    const old = { ...legacy.chronicle!.snapshot.npcs[0]!, id: 'legend_0', name: '노마두 옛사람' };
    legacy.chronicle!.snapshot.npcs.push(old);
    const s = heirOf(legacy);
    const ids = s.npcs.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(s.npcs.find((n) => n.id === 'legend_0')?.name).toBe('노마두 연호');
  });

  it('새 강호 모드는 스냅샷이 있어도 지금처럼 새로 만든다', () => {
    const legacy = recordLife(emptyLegacy(), ended(), content).legacy;
    const { setup } = buildSetup(legacy, defaultChoices(content), content);
    expect(newGame(9, '후대', 'farmer_son', content, setup).era.chronicle).toBe(false);
  });
});

describe('M19.1 상태 화면의 해', () => {
  const status = (st: GameState) => step(st, parseCommand('상태')!, content).messages.join('\n');
  it('새 강호는 영화 37년, 이어 온 강호는 그 해와 표시', () => {
    expect(status(game(1))).toContain('영화 37년 · 강호 출도 1일째');
    expect(status(game(1))).not.toContain('이어 온 강호');
    const s = heirOf(recordLife(emptyLegacy(), ended(), content).legacy);
    expect(status(s)).toContain('영화 57년 (이어 온 강호) · 강호 출도 1일째');
  });
});
