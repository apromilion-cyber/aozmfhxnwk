import { describe, expect, it } from 'vitest';
import { parseCommand } from '../src/engine/commands.js';
import { dailyCompanions } from '../src/engine/companions.js';
import { Ctx } from '../src/engine/context.js';
import { archetypeWage, npcArchetype, npcsHere } from '../src/engine/npc.js';
import { npcListLines } from '../src/engine/social.js';
import { step } from '../src/engine/step.js';
import { content, game } from './helpers/fixtures.js';

const contract = content.balance.companions;
// 꼬리표·인사·배율 테스트는 표본 셋만 고른 콘텐츠로 본다(볼륨이 늘면 같은 협의에 원형이 여럿)
const SAMPLE = ['gallant', 'drifter', 'thug'];
const sample = { ...content, archetypes: content.archetypes.filter((a) => SAMPLE.includes(a.id)) };
const byId = (id: string) => content.archetypes.find((a) => a.id === id)!;

function meeting(honor: number) {
  const s = game(3);
  const npc = s.npcs.find((n) => n.alive)!;
  Object.assign(npc, {
    x: s.player.x,
    y: s.player.y,
    factionId: null,
    exp: 0,
    honor,
    relation: contract.minRelation,
  });
  s.player.silver = 500;
  return { s, npc, index: npcsHere(s).indexOf(npc) };
}

describe('인물 원형', () => {
  it('표본 원형이 협의 −1~1을 빈틈없이 덮는다', () => {
    for (let h = -1; h <= 1.0001; h += 0.05) {
      const fit = content.archetypes.filter(
        (a) => h >= a.honor[0] - 1e-9 && h <= a.honor[1] + 1e-9,
      );
      expect(fit.length, `협의 ${h}`).toBeGreaterThan(0);
    }
  });

  it('같은 시드·인물이면 같은 원형이고, 협의 범위 안의 원형이다', () => {
    const s = game(11);
    for (const npc of s.npcs) {
      const a = npcArchetype(s.seed, npc, content);
      expect(a).not.toBeNull();
      expect(npc.honor).toBeGreaterThanOrEqual(a!.honor[0]);
      expect(npc.honor).toBeLessThanOrEqual(a!.honor[1]);
      expect(npcArchetype(s.seed, { ...npc }, content)?.id).toBe(a!.id);
    }
  });

  it('맞는 원형이 없으면 null이고 보수 배율은 1', () => {
    const s = game(11);
    const npc = s.npcs[0]!;
    const none = { ...content, archetypes: [] };
    expect(npcArchetype(s.seed, npc, none)).toBeNull();
    expect(archetypeWage(s.seed, npc, none)).toBe(1);
  });

  it('인물 목록에 원형 이름을 붙인다', () => {
    const { s, npc } = meeting(0.8);
    expect(npcListLines(s, sample).join('\n')).toContain(`${npc.name} · 협객`);
  });

  it('대화 인사는 원형의 말씨를 쓴다', () => {
    const { s, npc, index } = meeting(-0.8);
    s.player.virtue = 0;
    const out = step(s, parseCommand(`대화 ${index + 1}`)!, sample).messages.join('\n');
    const lines = byId('thug').greetNeutral.map((t) =>
      (t as string).replace('{name}이(가)', '').trim().slice(0, 6),
    );
    expect(
      lines.some((l) => out.includes(l)),
      out,
    ).toBe(true);
    expect(out).toContain(npc.name);
  });

  it('착수금과 자정 보수가 원형 배율을 따른다', () => {
    const { s, npc, index } = meeting(-0.8);
    s.player.virtue = 0;
    const fee = Math.round(contract.hireFee * byId('thug').wage);
    const wage = Math.round(contract.dailyWage * byId('thug').wage);
    const preview = step(s, parseCommand(`동행 ${index + 1}`)!, sample).messages.join('\n');
    expect(preview).toContain(`착수금 ${fee}냥`);
    const hired = step(s, parseCommand(`동행 ${index + 1} 확정`)!, sample).state;
    expect(hired.player.silver).toBe(500 - fee);
    expect(hired.player.companions.map((x) => x.npcId)).toContain(npc.id);
    const ctx = new Ctx(hired, sample);
    dailyCompanions(ctx);
    expect(ctx.s.player.silver).toBe(500 - fee - wage);
  });

  it('볼륨: 원형 25, 어느 협의에도 셋 이상, 인사 각 3변주', () => {
    expect(content.archetypes).toHaveLength(25);
    expect(new Set(content.archetypes.map((a) => a.id)).size).toBe(25);
    for (let h = -1; h <= 1.0001; h += 0.05) {
      const fit = content.archetypes.filter(
        (a) => h >= a.honor[0] - 1e-9 && h <= a.honor[1] + 1e-9,
      );
      expect(fit.length, `협의 ${h}`).toBeGreaterThanOrEqual(3);
    }
    for (const a of content.archetypes) {
      expect(a.greetFriendly.length, a.id).toBeGreaterThanOrEqual(3);
      expect(a.greetNeutral.length, a.id).toBeGreaterThanOrEqual(3);
    }
  });
});
