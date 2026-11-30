import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { realmIndex } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { lifeRecord } from '../src/engine/legacy.js';
import { deserialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { GameStateSchema, SAVE_VERSION } from '../src/engine/state.js';
import { content, game } from './helpers/fixtures.js';

const fixture = (v: number) =>
  readFileSync(new URL(`./fixtures/save-v${v}.json`, import.meta.url), 'utf8');

describe('M18.1 문파 상태', () => {
  it('세이브 v14+, 새 게임과 v13 변환은 문파가 없다', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(14);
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

/** 창파 조건(일류·명성 60·은자 200)을 갖추고 시작 마을에 선 생애 */
function ready(silver = 260): GameState {
  const s = structuredClone(game(1));
  s.player.exp = content.realms[realmIndex(content, 'first_rate')]!.expRequired;
  s.player.fame = 60;
  s.player.silver = silver;
  return s;
}
const run = (s: GameState, input: string) => step(s, parseCommand(input)!, content);
const lead = (s: GameState) => run(s, '창파 이끌기').state;

describe('M18.1 창파 이끌기', () => {
  it('파서: 이끌기·계속은 lead, 확정은 confirm', () => {
    expect(parseCommand('창파 이끌기')).toEqual({ type: 'found', confirm: false, lead: true });
    expect(parseCommand('창파 계속')).toEqual({ type: 'found', confirm: false, lead: true });
    expect(parseCommand('창파 확정')).toEqual({ type: 'found', confirm: true });
    expect(parseCommand('창파')).toEqual({ type: 'found', confirm: false });
  });

  it('미리보기는 두 길을 알린다', () => {
    const text = run(ready(), '창파').messages.join('\n');
    expect(text).toContain('창파 확정');
    expect(text).toContain('창파 이끌기');
  });

  it('은자 200이 금고가 되고, 본산 영향권 20, 생애는 계속된다', () => {
    const s = lead(ready());
    expect(s.status).toBe('exploring');
    expect(s.player.silver).toBe(60);
    expect(s.ownSect).toMatchObject({ treasury: 200, members: [], facilities: [], missions: [] });
    expect(s.ownSect!.influence).toEqual([{ siteId: s.ownSect!.siteId, amount: 20 }]);
    expect(s.record.sectName).toBe(s.ownSect!.name);
    expect(lead(ready()).ownSect).toEqual(s.ownSect); // 결정론
  });

  it('조건이 모자라면 세우지 않고, 이미 이끌면 다시 세우지 않는다', () => {
    expect(lead(ready(100)).ownSect).toBeNull();
    const s = lead(ready());
    const again = run(s, '창파 이끌기');
    expect(again.state.ownSect).toEqual(s.ownSect);
    expect(again.state.player.silver).toBe(s.player.silver);
    expect(again.messages.join('\n')).toContain('이미');
  });

  it('이끄는 중에는 은자 없이 창파 엔딩을 맺는다', () => {
    const s = lead(ready());
    s.player.silver = 0;
    const end = run(s, '창파 확정').state;
    expect(end.status).toBe('ended');
    expect(end.record.endingId).toBe('sect_founder');
    expect(end.player.silver).toBe(0);
  });

  it('이끄는 중 객사해도 계승 기록에 문파가 남는다', () => {
    const s = lead(ready());
    s.status = 'dead';
    expect(lifeRecord(s, content).founded?.name).toBe(s.ownSect!.name);
  });

  it('상태 화면에 문파 줄', () => {
    const s = lead(ready());
    expect(run(s, '상태').messages.join('\n')).toContain(`문파 「${s.ownSect!.name}」`);
  });
});
