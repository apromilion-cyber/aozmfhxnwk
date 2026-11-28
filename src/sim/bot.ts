import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { attackArts, maxHp, synergyMultiplier } from '../engine/character.js';
import { assessThreat, matchup } from '../engine/combat.js';
import { Ctx } from '../engine/context.js';
import { availableChoices } from '../engine/fortune.js';
import { bestEnding } from '../engine/ending.js';
import {
  choicesCost,
  defaultChoices,
  heirOption,
  pastSects,
  rememberedArts,
  unlockedContent,
  type Legacy,
  type LifeChoices,
} from '../engine/legacy.js';
import { atOwnHq, hqHere, joinBlocker } from '../engine/sect.js';
import { dangerLevel } from '../engine/explore.js';
import { isGear, shopStock } from '../engine/equipment.js';
import { itemPrice } from '../engine/town.js';
import type { Command, Direction } from '../engine/commands.js';
import { step } from '../engine/step.js';
import type { GameState } from '../engine/state.js';
import { getArt, getItem, getRegion } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';

const DIRS: Direction[] = ['n', 's', 'e', 'w'];

/** 그럴듯하게 플레이하는 휴리스틱 봇. 밸런스 시뮬레이션용. */
export function heuristicCommand(s: GameState, c: Content, rng: Rng): Command {
  const p = s.player;
  const hpRatio = p.hp / maxHp(p, c);
  const salve = p.inventory.findIndex((x) => x.id === 'wound_salve');
  if (s.status === 'event') {
    const n = availableChoices(new Ctx(s, c)).length;
    return { type: 'choose', index: rng.int(0, Math.max(0, n - 1)) };
  }
  if (s.status === 'combat') {
    if (hpRatio < 0.3 && salve >= 0) return { type: 'use', index: salve };
    if (hpRatio < 0.25 && rng.chance(0.6)) return { type: 'flee' };
    // 사람처럼: 전투 시작 시 "감당할 수 없는 상대" 경고를 보면 대개 도망친다
    const combat = s.combat;
    if (combat?.round === 1 && assessThreat(p, combat.foe, c) === 'deadly' && rng.chance(0.8))
      return { type: 'flee' };
    const arts = attackArts(p, c);
    const stance = s.combat?.foeStance ?? null;
    const score = (i: number) => {
      const a = arts[i];
      if (!a || a.art.internalCost > p.internalEnergy) return -1;
      return (
        a.art.power *
        (1 + a.stage * 0.12) *
        matchup(c, a.art.style, stance) *
        synergyMultiplier(p, c, a.art)
      );
    };
    let best = arts.length - 1;
    arts.forEach((_, i) => {
      if (score(i) > score(best)) best = i;
    });
    return { type: 'attack', index: best };
  }
  // 엔딩: 큰 엔딩은 조건이 되면 바로, 은거는 오래 산 뒤 가끔
  if (s.status === 'exploring') {
    const site = siteAt(s.world, p.x, p.y);
    if (site?.kind === 'town' && !p.sect && bestEnding(s, c, 'found'))
      return { type: 'found', confirm: true };
    const retire = bestEnding(s, c, 'retire');
    const days = s.tick / c.balance.ticksPerDay;
    if (retire && (retire.priority >= 30 || (days >= 45 && rng.chance(0.01))))
      return { type: 'retire', confirm: true };
  }
  // 비급 해독
  const readable = p.manuals.findIndex((m) => {
    const def = c.manuals.find((x) => x.id === m.manualId);
    return def && m.fragments >= def.fragments;
  });
  if (readable >= 0 && hpRatio >= 0.5) return { type: 'decode', index: readable };
  // 문파
  const ctx = new Ctx(s, c);
  const hq = hqHere(ctx);
  if (hq && !p.sect && !joinBlocker(ctx, hq)) return { type: 'join' };
  if (p.sect && atOwnHq(ctx)) {
    const f = c.factions.find((x) => x.id === p.sect?.factionId);
    const t = f?.teachings.findIndex(
      (x) =>
        x.merit <= (p.sect?.merit ?? 0) &&
        x.rank <= (p.sect?.rank ?? 0) &&
        !p.arts.some((a) => a.id === x.artId),
    );
    if (t !== undefined && t >= 0) return { type: 'learn', index: t };
    if (!p.sect.task || p.sect.task.done) return { type: 'task' };
  }
  // 장비: 짐에 더 좋은 것이 있으면 갖추고, 마을에서 여유가 있으면 한 단계 위를 산다
  const gearTier = (slot: 'weapon' | 'armor' | 'trinket') => {
    const id = p.equipment[slot];
    return id ? getItem(c, id).tier : 0;
  };
  const upgrade = p.inventory.findIndex((x) => {
    const it = getItem(c, x.id);
    return isGear(it) && it.tier > gearTier(it.kind);
  });
  if (upgrade >= 0) return { type: 'equip', index: upgrade };
  const town = siteAt(s.world, p.x, p.y);
  const inTown = town?.kind === 'town';
  if (town && inTown && p.silver >= 50) {
    const stock = shopStock(ctx, town);
    const want = stock.findIndex(
      (it) =>
        isGear(it) && it.tier > gearTier(it.kind) && itemPrice(ctx, it.price) + 30 <= p.silver,
    );
    if (want >= 0) return { type: 'buy', index: want };
  }
  if (inTown && (hpRatio < 0.7 || p.injury >= 20) && p.silver >= c.balance.innPrice)
    return { type: 'inn' };
  if (inTown && p.silver >= 30 && salve < 0) return { type: 'buy', index: 0 };
  if (inTown && p.silver >= 60 && rng.chance(0.5)) return { type: 'buybook', index: rng.int(0, 1) };
  if (hpRatio < 0.5) return { type: 'rest' };
  const trainable = p.arts
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.stage < getArt(c, a.id).maxStage);
  if (trainable.length && (p.insight > 0 || rng.chance(0.2))) {
    return { type: 'train', index: rng.pick(trainable).i };
  }
  return { type: 'move', dir: chooseDirection(s, c, rng) };
}

const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/** 위험 표시를 읽는 플레이어처럼: 감당할 수 있는 위험도의 칸을 우선한다. */
function chooseDirection(s: GameState, c: Content, rng: Rng): Direction {
  // 화면에 보이는 경지 기준 평가("버거움"·"무모함")를 읽고 감당할 만한 칸을 고른다
  const safe = DIRS.filter((d) => {
    const tile = tileAt(s.world, s.player.x + DELTA[d][0], s.player.y + DELTA[d][1]);
    return tile && dangerLevel(s.player, c, getRegion(c, tile.regionId).danger) === 0;
  });
  // 사방의 위험도가 보이므로, 사람처럼 대부분 안전한 쪽을 고른다
  return rng.pick(safe.length && rng.chance(0.95) ? safe : DIRS);
}

/** 무작위(유효하지 않은 것 포함) 명령 생성. 퍼징용. */
export function randomCommand(rng: Rng): Command {
  const roll = rng.int(0, 15);
  switch (roll) {
    case 14:
      return rng.pick<Command>([
        { type: 'manuals' },
        { type: 'decode', index: rng.chance(0.2) ? null : rng.int(0, 2) },
        { type: 'appraise', index: rng.chance(0.2) ? null : rng.int(0, 2) },
        { type: 'bookstall' },
        { type: 'buybook', index: rng.chance(0.2) ? null : rng.int(0, 2) },
      ]);
    case 15:
      return rng.pick<Command>([
        { type: 'sect' },
        { type: 'join' },
        { type: 'learn', index: rng.chance(0.2) ? null : rng.int(0, 5) },
        { type: 'task' },
        { type: 'leave' },
        { type: 'choose', index: rng.int(-1, 3) },
      ]);
    case 10:
      return rng.pick<Command>([
        { type: 'map', list: false },
        { type: 'rep' },
        { type: 'inventory' },
        { type: 'equipment' },
        { type: 'fortunes' },
        { type: 'equip', index: rng.chance(0.2) ? null : rng.int(0, 4) },
        { type: 'unequip', slot: rng.pick(['무기', '호신구', '장신구', '3', '모자']) },
        { type: 'sell', index: rng.chance(0.2) ? null : rng.int(0, 4) },
        { type: 'journal' },
        { type: 'inn' },
        { type: 'rumor' },
        { type: 'shop' },
        { type: 'board' },
      ]);
    case 11:
      return rng.pick<Command>([
        { type: 'buy', index: rng.chance(0.2) ? null : rng.int(0, 4) },
        { type: 'accept', index: rng.chance(0.2) ? null : rng.int(0, 3) },
        { type: 'use', index: rng.chance(0.2) ? null : rng.int(0, 3) },
      ]);
    case 12:
      return { type: 'talk', index: rng.int(-1, 3) };
    case 13:
      return { type: 'challenge', index: rng.chance(0.2) ? null : rng.int(0, 3) };
    case 0:
      return { type: 'look' };
    case 1:
    case 2:
      return { type: 'move', dir: rng.pick(DIRS) };
    case 3:
      return { type: 'rest' };
    case 4:
      return { type: 'train', index: rng.chance(0.2) ? null : rng.int(0, 4) };
    case 5:
      return rng.pick<Command>([{ type: 'status' }, { type: 'arts' }, { type: 'help' }]);
    case 6:
    case 7:
      return { type: 'attack', index: rng.int(-1, 4) };
    case 8:
      return { type: 'defend' };
    default:
      return { type: 'flee' };
  }
}

export interface SimResult {
  state: GameState;
  steps: number;
}

/** 봇으로 한 판을 끝까지(또는 maxSteps 까지) 진행 */
export function simulateRun(
  initial: GameState,
  c: Content,
  botSeed: number,
  maxSteps = 3000,
  policy: (s: GameState, c: Content, rng: Rng) => Command = heuristicCommand,
  observe?: (s: GameState) => void,
): SimResult {
  const rng = new Rng(botSeed);
  let state = initial;
  let steps = 0;
  while (state.status !== 'dead' && state.status !== 'ended' && steps < maxSteps) {
    state = step(state, policy(state, c, rng), c).state;
    steps++;
    observe?.(state);
  }
  return { state, steps };
}

/** 봇의 계승 선택: 후손이 될 수 있으면 잇고, 전생 기억 → 계승 특성 순으로 포인트를 쓴다 */
export function botChoices(legacy: Legacy, c: Content, rng: Rng): LifeChoices {
  const open = unlockedContent(legacy, c);
  const ch = defaultChoices(c);
  ch.heir = !!heirOption(legacy, c) && rng.chance(0.7);
  const afford = (extra: Partial<LifeChoices>) =>
    choicesCost({ ...ch, ...extra }, legacy, c) <= legacy.points;
  for (const m of rememberedArts(legacy, c, ch.heir)) {
    if (afford({ memories: [...ch.memories, m.artId] })) ch.memories.push(m.artId);
  }
  for (const perk of [...open.perks].sort((a, b) => b.cost - a.cost || a.id.localeCompare(b.id))) {
    if (afford({ perks: [...ch.perks, perk.id] })) ch.perks.push(perk.id);
  }
  for (const mod of open.modifiers) if (rng.chance(0.3)) ch.modifiers.push(mod.id);
  const sects = pastSects(legacy);
  const gate = open.starts.find((st) => st.kind === 'hq');
  if (gate && sects[0] && rng.chance(0.25)) {
    ch.startId = gate.id;
    ch.startFactionId = sects[0];
  }
  return ch;
}
