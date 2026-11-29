import { describe, expect, it } from 'vitest';
import { getArt } from '../src/content/lookup.js';
import { parseCommand } from '../src/engine/commands.js';
import { argOptions } from '../src/engine/args.js';
import { combineArts, creationOptions } from '../src/engine/create.js';
import { contentFor, FAMILY_SECT_ID } from '../src/engine/family.js';
import {
  buildSetup,
  defaultChoices,
  emptyLegacy,
  heirOption,
  recordLife,
  rememberedArts,
} from '../src/engine/legacy.js';
import { newGame } from '../src/engine/newgame.js';
import { deserialize, serialize } from '../src/engine/save.js';
import type { GameState } from '../src/engine/state.js';
import { step } from '../src/engine/step.js';
import { content, ctxOf, game } from './helpers/fixtures.js';

const art = (id: string) => getArt(content, id);
const b = content.balance.create;
const peakExp = content.realms[b.minRealm]!.expRequired;

/** 절정에 이르러 대성한 초식 무공 셋을 지니고 시작 마을에 선 상태 */
function master(seed = 1): GameState {
  const s = game(seed);
  s.player.exp = peakExp;
  s.player.insight = 30;
  s.player.arts = [
    { id: 'samjae_geom', stage: art('samjae_geom').maxStage, exp: 0 },
    { id: 'ohodan_do', stage: art('ohodan_do').maxStage, exp: 0 },
    { id: 'nakhwa_geom', stage: art('nakhwa_geom').maxStage, exp: 0 },
    { id: 'jikdo_chang', stage: 2, exp: 0 }, // 대성 전: 합칠 수 없다
  ];
  return s;
}

const go = (s: GameState, text: string) => step(s, parseCommand(text)!, content);

describe('자창무공 (M15.5)', () => {
  it('규칙: 같은 입력 → 같은 무공, 두 무공의 순서와 무관 · id·단계·위력·성질', () => {
    const a = combineArts(7, '서진', art('ohodan_do'), art('nakhwa_geom'), content, 30);
    expect(combineArts(7, '서진', art('nakhwa_geom'), art('ohodan_do'), content, 30)).toEqual(a);
    expect(a.id).toMatch(/^created_[a-z0-9]+$/);
    expect(a.tier).toBe(Math.min(6, Math.max(art('ohodan_do').tier, art('nakhwa_geom').tier) + 1));
    const [hi, lo] = [art('ohodan_do'), art('nakhwa_geom')].sort((x, y) => y.power - x.power);
    expect(a.style).toBe(hi!.style);
    expect(a.power).toBe(Math.round(hi!.power * 1.1 + lo!.power * 0.35));
    expect(a.nature).toBe('중정'); // 양강 + 음유
    expect(a.from).toEqual([hi!.id, lo!.id]);
    // 다른 사람·다른 시드는 다른 이름 (id 도 다르다)
    const other = combineArts(8, '서진', art('ohodan_do'), art('nakhwa_geom'), content, 30);
    expect(other.id).not.toBe(a.id);
  });

  it('창안: 대성한 초식 무공의 짝과 결과를 보이고, 절정 아래에서는 만들 수 없다', () => {
    const s = master();
    const list = go(s, '창안').messages.join('\n');
    expect(list).toContain('삼재검법 + 오호단문도');
    expect(list).toContain('창안 [번호]');
    expect(list).not.toContain('직도창');
    expect(creationOptions(ctxOf(s))).toHaveLength(3);
    expect(parseCommand('창안 2')).toEqual({ type: 'create', index: 1 });
    expect(argOptions(s, content, 'create')).toHaveLength(3);
    s.player.exp = 0;
    const r = go(s, '창안 1');
    expect(r.messages.join('\n')).toContain('경지는 되어야 한다');
    expect(r.state.player.createdArts).toEqual([]);
  });

  it('만들면 깨달음·시간을 쓰고 1성부터 익히며, 저장·불러오기·전투에서 그대로 쓴다', () => {
    const s = master();
    const r = go(s, '창안 1');
    const n = r.state;
    const made = n.player.createdArts[0]!;
    expect(made).toBeDefined();
    expect(n.player.insight).toBe(s.player.insight - b.insight);
    expect(n.tick).toBe(s.tick + b.ticks);
    expect(n.player.arts.at(-1)).toEqual({ id: made.id, stage: 1, exp: 0 });
    expect(r.messages.join('\n')).toContain(`「${made.name}」`);
    expect(go(s, '창안 1')).toEqual(r); // 결정론
    const loaded = deserialize(serialize(n), content);
    expect(loaded).toEqual(n);
    expect(go(loaded, '무공').messages.join('\n')).toContain(made.name);
    expect(getArt(contentFor(loaded, content), made.id).name).toBe(made.name);
    // 이미 만든 짝은 목록에서 빠진다
    expect(creationOptions(ctxOf(n)).some((o) => o.art.id === made.id)).toBe(false);
  });

  it('한 생애에 만들 수 있는 수 · 깨달음 · 장소', () => {
    let s = master();
    for (let i = 0; i < b.perLife; i++) s = go(s, '창안 1').state;
    expect(s.player.createdArts).toHaveLength(b.perLife);
    expect(go(s, '창안 1').messages.join('\n')).toContain('여기까지다');
    const poor = master();
    poor.player.insight = 0;
    expect(go(poor, '창안 1').messages.join('\n')).toContain('깨달음이 모자란다');
  });

  it('계승: 기록에 남고, 다음 생애의 전생 기억·가전무공·가문 문파 전수로 이어진다', () => {
    const s = go(master(), '창안 1').state;
    const made = s.player.createdArts[0]!;
    s.player.arts.find((a) => a.id === made.id)!.stage = 10; // 가장 깊이 익힌 무공으로
    s.status = 'ended';
    s.record.endingId = 'sect_founder';
    s.record.sectName = '서진검문';
    const { legacy } = recordLife(emptyLegacy(), s, content);
    expect(legacy.createdArts.map((a) => a.id)).toEqual([made.id]);
    expect(rememberedArts(legacy, content).some((m) => m.artId === made.id)).toBe(true);
    expect(heirOption(legacy, content)?.arts).toContain(made.id);
    const { setup } = buildSetup(legacy, { ...defaultChoices(content), heir: true }, content);
    expect(setup.familySect?.arts[0]).toBe(made.id);
    const next = newGame(5, '서하', 'farmer_son', content, setup);
    expect(next.player.createdArts.map((a) => a.id)).toEqual([made.id]);
    expect(next.player.arts.some((a) => a.id === made.id)).toBe(true); // 가전무공
    const sect = contentFor(next, content).factions.find((f) => f.id === FAMILY_SECT_ID)!;
    expect(sect.teachings.map((t) => t.artId)).toContain(made.id);
    // 물려받은 정의는 이번 생애의 창안 수에 들지 않는다
    expect(next.player.flags.filter((f) => f.startsWith('created:'))).toEqual([]);
    expect(deserialize(serialize(next), content)).toEqual(next);
  });
});
