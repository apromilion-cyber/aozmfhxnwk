/**
 * 장기 사건 아크 (M18.4): 두 성향 진영 사이에서 몇 주에 걸쳐 단계별로 진행되는 큰 사건.
 * 정의는 data/arcs.json. 시작 판정은 시드·날짜 해시라 world 난수를 쓰지 않는다
 * (전쟁 단계만 기존 startWar 를 거쳐 world 난수를 쓴다).
 */
import type { Arc, ArcStage } from '../content/schema.js';
import { Rng } from '../core/rng.js';
import type { Ctx } from './context.js';
import { startWar } from './events.js';
import { announce, relation, setRelation } from './events-util.js';
import { activeWars } from './quests.js';
import { foundFaction } from './seat.js';
import { arcSectResult, arcSectWar } from './sect-war.js';
import type { FactionState } from './state.js';

/** 두 진영: 강호에 있는 그 성향 세력들 (가문 문파 포함, ctx.c 기준) */
export function arcSides(ctx: Ctx, def: Arc): [FactionState[], FactionState[]] {
  const of = (al: string) =>
    ctx.s.factions.filter((f) => ctx.c.factions.find((d) => d.id === f.id)?.alignment === al);
  return [of(def.sides[0]), of(def.sides[1])];
}

const names = (ctx: Ctx, fs: FactionState[]) =>
  fs.map((f) => ctx.c.factions.find((d) => d.id === f.id)?.name ?? f.id).join('·');
const total = (fs: FactionState[]) => fs.reduce((sum, f) => sum + f.power, 0);
const strongest = (fs: FactionState[]) => [...fs].sort((p, q) => q.power - p.power)[0];

/** 아크를 시작한다 (단계 0 효과·알림) */
export function startArc(ctx: Ctx, def: Arc): void {
  const arc = { id: def.id, stage: 0, stageDay: ctx.s.day, done: false, winner: null };
  ctx.s.arcs = [...(ctx.s.arcs ?? []), arc];
  applyStage(ctx, def, arc);
}

type ArcState = NonNullable<Ctx['s']['arcs']>[number];

/** 이 아크가 시작된 뒤 두 진영 사이에 일어난 전쟁들 (오래된 순). 결말 전까지는 기다림 없이 넘어가므로 시작일이 정확하다 */
function sideWars(ctx: Ctx, def: Arc, arc: ArcState) {
  const before = def.stages.slice(0, arc.stage).reduce((sum, x) => sum + x.days, 0);
  const from = arc.stageDay - before;
  const [as, bs] = arcSides(ctx, def).map((fs) => new Set(fs.map((f) => f.id)));
  const [fa, fb] = [as!, bs!];
  return ctx.s.events.filter(
    (e) =>
      e.kind === 'war' &&
      e.startDay >= from &&
      e.factions.some((id) => fa.has(id)) &&
      e.factions.some((id) => fb.has(id)),
  );
}

function applyStage(ctx: Ctx, def: Arc, arc: ArcState): void {
  const st: ArcStage | undefined = def.stages[arc.stage];
  if (!st) return;
  const b = ctx.c.balance;
  if (st.found) foundFaction(ctx, st.found); // 진영을 셈하기 전에 세워 이 단계의 관계·전쟁에 든다
  const [as, bs] = arcSides(ctx, def);
  const vars: Record<string, string> = { a: names(ctx, as), b: names(ctx, bs) };
  if (st.relation)
    for (const fa of as) for (const fb of bs) setRelation(fa, fb, relation(fa, fb) + st.relation);
  if (st.power) {
    const [da, db] = st.power;
    for (const [fs, d] of [
      [as, da],
      [bs, db],
    ] as const)
      for (const f of fs)
        f.power = Math.max(b.factionMinPower, Math.min(b.factionMaxPower, f.power + d));
  }
  const ending =
    st.resolve !== undefined
      ? def.endings?.find((e) => ctx.s.player.flags.includes(e.flag))
      : undefined;
  if (ending) {
    // M19.4: 플레이어가 고른 길의 결말 — 전쟁 승패·세력값 합 대신
    const [win, lose] = ending.winner === 0 ? [as, bs] : [bs, as];
    for (const [fs, d] of [
      [as, ending.power[0]],
      [bs, ending.power[1]],
    ] as const)
      for (const f of fs)
        f.power = Math.max(b.factionMinPower, Math.min(b.factionMaxPower, f.power + d));
    arc.winner = def.sides[ending.winner];
    arc.ending = ending.id;
    vars.winner = names(ctx, win);
    vars.loser = names(ctx, lose);
    vars.player = ctx.s.player.name;
  } else if (st.resolve !== undefined) {
    // 아크 동안 두 진영이 싸운 전쟁이 있으면 마지막 전쟁의 승자, 없으면 세력값 합
    const w = sideWars(ctx, def, arc).at(-1)?.winner;
    const aWins = w ? as.some((f) => f.id === w) : total(as) >= total(bs);
    const [win, lose] = aWins ? [as, bs] : [bs, as];
    for (const f of win) f.power = Math.min(b.factionMaxPower, f.power + st.resolve);
    for (const f of lose) f.power = Math.max(b.factionMinPower, f.power - st.resolve);
    arc.winner = aWins ? def.sides[0] : def.sides[1];
    vars.winner = names(ctx, win);
    vars.loser = names(ctx, lose);
  }
  announce(ctx, `【${def.name} · ${st.name}】 ${ctx.compose([ending?.text ?? st.text], vars)}`);
  // 알림 뒤에 전쟁을 열어 "전쟁 발발" 소식이 단계 소식 다음에 온다
  const att = strongest(as);
  const dfn = strongest(bs);
  if (st.war && att && dfn && activeWars(ctx).length === 0) startWar(ctx, att, dfn);
  if (st.war) arcSectWar(ctx, def.name, def.sides);
  if (arc.winner) arcSectResult(ctx, def.name, def.sides, arc.winner);
  if (arc.stage === def.stages.length - 1 && st.days === 0) arc.done = true;
}

/** 자정: 진행 중 아크를 넘기거나, 없으면 새 아크를 시작한다 (한 번에 하나, 한 생애에 아크마다 한 번) */
export function dailyArcs(ctx: Ctx): void {
  const s = ctx.s;
  const live = (s.arcs ?? []).find((a) => !a.done);
  if (live) {
    const def = ctx.c.arcs.find((d) => d.id === live.id);
    const st = def?.stages[live.stage];
    if (!def || !st) {
      live.done = true;
      return;
    }
    if (s.day - live.stageDay < st.days) return;
    if (live.stage + 1 >= def.stages.length) {
      live.done = true;
      return;
    }
    // 결말은 아크가 연 전쟁이 끝날 때까지 기다린다
    if (
      def.stages[live.stage + 1]?.resolve !== undefined &&
      sideWars(ctx, def, live).some((e) => !e.done)
    )
      return;
    live.stage += 1;
    live.stageDay = s.day;
    applyStage(ctx, def, live);
    return;
  }
  const seen = new Set((s.arcs ?? []).map((a) => a.id));
  for (const def of ctx.c.arcs) {
    if (seen.has(def.id) || s.day < def.minDay) continue;
    const [as, bs] = arcSides(ctx, def);
    if (!as.length || !bs.length) continue;
    if (!new Rng(Rng.hashSeed(`${s.seed}:arc:${def.id}:${s.day}`)).chance(def.chance)) continue;
    startArc(ctx, def);
    return;
  }
}

/** '정세'의 아크 줄 */
export function arcNewsLines(ctx: Ctx): string[] {
  const lines: string[] = [];
  for (const arc of ctx.s.arcs ?? []) {
    const def = ctx.c.arcs.find((d) => d.id === arc.id);
    if (!def) continue;
    if (arc.done) {
      const end = def.endings?.find((e) => e.id === arc.ending);
      const result = arc.winner ? `${arc.winner} 승리` : '흐지부지';
      lines.push(`  📜 지난 아크: ${def.name} — ${end ? `${end.name} (${result})` : result}`);
      continue;
    }
    const st = def.stages[arc.stage];
    lines.push(
      `  📜 ${def.name} — ${arc.stage + 1}/${def.stages.length} ${st?.name ?? '?'} (${arc.stageDay + 1}일째부터, ${def.sides[0]} 대 ${def.sides[1]})`,
    );
  }
  return lines;
}
