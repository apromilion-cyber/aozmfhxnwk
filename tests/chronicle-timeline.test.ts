import { describe, expect, it } from 'vitest';
import { applyJosa } from '../src/core/korean.js';
import { lifeHistory } from '../src/engine/chronicle.js';
import { contentFor } from '../src/engine/family.js';
import { buildSetup, defaultChoices, emptyLegacy, recordLife } from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import type { GameState, WorldEvent } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

const ev = (kind: WorldEvent['kind'], factions: string[], winner: string | null, done = true) =>
  ({
    id: 0,
    kind,
    factions,
    siteId: null,
    startDay: 1,
    endDay: 2,
    done,
    score: 0,
    winner,
    field: [],
    playerRound: -1,
  }) satisfies WorldEvent;

function ended(seed = 1, name = '연호'): GameState {
  const s = structuredClone(game(seed));
  s.player.name = name;
  s.status = 'dead';
  s.record.causeOfDeath = '객사';
  return s;
}

describe('M19.3 이번 생애의 큰일', () => {
  it('끝난 전쟁·멸문·아크 결말·창파만 그 해의 줄로 (수장 교체·동맹·대회·진행 중은 빼고)', () => {
    const s = ended();
    const [a, b] = [s.factions[0]!.id, s.factions[1]!.id];
    const name = (id: string) => content.factions.find((f) => f.id === id)!.name;
    s.events = [
      ev('war', [a, b], a),
      ev('war', [b, a], null, false),
      ev('fall', [b], null),
      ev('succession', [a], '누군가'),
      ev('alliance', [a, b, a], null),
      ev('tournament', [], '누군가'),
    ];
    s.arcs = [{ id: content.arcs[0]!.id, stage: 2, stageDay: 0, done: true, winner: '정파' }];
    s.record.sectName = '청운문';
    const lines = lifeHistory(s, contentFor(s, content));
    expect(lines.every((l) => l.year === s.era.year)).toBe(true);
    expect(lines.map((l) => l.text)).toEqual(
      [
        `${name(a)}과(와) ${name(b)}의 전쟁에서 ${name(a)}이(가) 이겼다`,
        `${name(b)}이(가) 멸문했다`,
        `${content.arcs[0]!.name} — 정파이(가) 이겼다`,
        '연호이(가) 청운문을(를) 세웠다',
      ].map(applyJosa),
    );
    expect(lines[0]!.text).not.toContain('(');
  });

  it('큰일이 없으면 줄이 없다', () => {
    expect(lifeHistory(ended(), content)).toEqual([]);
  });
});

describe('M19.3 era.history = 이 생애 앞의 연표 전부', () => {
  const chron = () => ({ ...defaultChoices(content), chronicle: true });

  it('이어 가기는 이전 연표 + 세월 압축 줄로 시작하고, 결산은 이전 연표를 한 번만 넣는다', () => {
    const first = recordLife(emptyLegacy(), ended(1, '갑'), content).legacy;
    const s = newGame(9, '을', 'farmer_son', content, buildSetup(first, chron(), content).setup);
    expect(s.era.history?.[0]).toEqual(first.chronicle!.timeline[0]);
    const end = structuredClone(s);
    end.status = 'dead';
    end.record.causeOfDeath = '객사';
    const t = recordLife(first, end, content).legacy.chronicle!.timeline;
    expect(t.filter((x) => x.text.startsWith('갑 — '))).toHaveLength(1);
    expect(t.at(-1)!.text.startsWith('을 — ')).toBe(true);
    expect(t.slice(0, -1)).toEqual(s.era.history);
  });

  it('history 가 없는 구 v15 생애는 계승 기록의 연표를 잇는다', () => {
    const first = recordLife(emptyLegacy(), ended(1, '갑'), content).legacy;
    const cont = ended(2, '을');
    cont.era = { year: 57, chronicle: true };
    const t = recordLife(first, cont, content).legacy.chronicle!.timeline;
    expect(t.map((x) => x.year)).toEqual([37, 57]);
  });

  it('이번 생애 큰일은 생애 줄 앞에 들어간다', () => {
    const s = ended(1, '갑');
    s.events = [ev('fall', [s.factions[0]!.id], null)];
    const t = recordLife(emptyLegacy(), s, content).legacy.chronicle!.timeline;
    expect(t.map((x) => x.text.endsWith('멸문했다') || x.text.startsWith('갑 — '))).toEqual([
      true,
      true,
    ]);
    expect(t[0]!.text).toContain('멸문했다');
  });
});
