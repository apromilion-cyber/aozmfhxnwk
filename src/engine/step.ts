import type { Content } from '../content/schema.js';
import { getArt, getBackground, getEnemy, getRegion, realmFor } from '../content/lookup.js';
import { tileAt } from '../world/generate.js';
import { effectiveStats, maxHp, maxInternal } from './character.js';
import { combatMenu, playerAttack, playerDefend, playerFlee } from './combat.js';
import type { Command } from './commands.js';
import { Ctx } from './context.js';
import { currentDanger, rollEncounter } from './encounter.js';
import { train } from './growth.js';
import type { GameState } from './state.js';

export interface StepResult {
  state: GameState;
  messages: string[];
}

const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/**
 * 게임 로직의 단일 진입점. 순수 함수: (상태, 명령) → (새 상태, 출력 메시지).
 * 입력 상태를 변경하지 않으며(깊은 복사 후 작업), IO를 수행하지 않는다.
 */
export function step(state: GameState, cmd: Command, content: Content): StepResult {
  const ctx = new Ctx(structuredClone(state), content);
  dispatch(ctx, cmd);
  return { state: ctx.commit(), messages: ctx.out };
}

function dispatch(ctx: Ctx, cmd: Command): void {
  // 상태와 무관한 조회 명령
  if (cmd.type === 'status') return describeStatus(ctx);
  if (cmd.type === 'arts') return describeArts(ctx);
  if (cmd.type === 'help') return describeHelp(ctx);

  switch (ctx.s.status) {
    case 'dead':
      return ctx.say('이미 숨이 끊어졌다.');
    case 'combat':
      return dispatchCombat(ctx, cmd);
    case 'exploring':
      return dispatchExplore(ctx, cmd);
  }
}

function dispatchCombat(ctx: Ctx, cmd: Command): void {
  switch (cmd.type) {
    case 'attack':
      return playerAttack(ctx, cmd.index);
    case 'defend':
      return playerDefend(ctx);
    case 'flee':
      return playerFlee(ctx);
    case 'look': {
      const combat = ctx.s.combat;
      if (combat) ctx.say(`【${getEnemy(ctx.c, combat.enemyId).name}】 기혈 ${combat.hp}`);
      return ctx.say(...combatMenu(ctx.s.player, ctx.c));
    }
    default:
      return ctx.say('싸우는 중이다! (공격 a · 방어 d · 도주 f)');
  }
}

function dispatchExplore(ctx: Ctx, cmd: Command): void {
  const b = ctx.c.balance;
  const p = ctx.s.player;
  switch (cmd.type) {
    case 'look':
      return describeHere(ctx);

    case 'move': {
      const [dx, dy] = DELTA[cmd.dir];
      if (!tileAt(ctx.s.world, p.x + dx, p.y + dy)) return ctx.say('더 이상 갈 수 없는 곳이다.');
      p.x += dx;
      p.y += dy;
      ctx.s.tick += 1;
      ctx.s.record.steps += 1;
      describeHere(ctx);
      rollEncounter(ctx, b.encounterBaseChance + currentDanger(ctx) * b.encounterPerDanger);
      return;
    }

    case 'rest': {
      ctx.s.tick += b.restTicks;
      p.hp = Math.min(maxHp(p, ctx.c), p.hp + Math.ceil(maxHp(p, ctx.c) * b.restHealRatio));
      p.internalEnergy = Math.min(
        maxInternal(p, ctx.c),
        p.internalEnergy + Math.ceil(maxInternal(p, ctx.c) * b.restInternalRatio),
      );
      ctx.say('가부좌를 틀고 운기조식한다. 기혈과 내력이 회복된다.');
      rollEncounter(ctx, currentDanger(ctx) * b.ambushPerDangerOnRest, true);
      return;
    }

    case 'train':
      if (cmd.index === null) return describeArts(ctx, '수련할 무공 번호를 고르라. 예) 수련 1');
      if (train(ctx, cmd.index)) {
        rollEncounter(ctx, currentDanger(ctx) * b.ambushPerDangerOnRest, true);
      }
      return;

    case 'attack':
    case 'defend':
    case 'flee':
      return ctx.say('주위에 적이 없다.');
  }
}

function describeHere(ctx: Ctx): void {
  const tile = tileAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (!tile) return ctx.say('알 수 없는 곳이다.');
  const region = getRegion(ctx.c, tile.regionId);
  const danger = region.danger === 0 ? '평온' : '위험 ' + '!'.repeat(Math.ceil(region.danger / 2));
  ctx.say(`[${region.name}] (${tile.x}, ${tile.y}) · ${danger}`, region.description);
}

function describeStatus(ctx: Ctx): void {
  const { s, c } = ctx;
  const p = s.player;
  const st = effectiveStats(p, c);
  const day = Math.floor(s.tick / c.balance.ticksPerDay) + 1;
  ctx.say(
    `【${p.name}】 ${getBackground(c, p.backgroundId).name} · 경지 ${realmFor(c, p.exp).name} (수위 ${p.exp})`,
    `기혈 ${p.hp}/${maxHp(p, c)} · 내력 ${p.internalEnergy}/${maxInternal(p, c)} · 은자 ${p.silver}냥 · 깨달음 ${p.insight}`,
    `근력 ${st.str} · 민첩 ${st.agi} · 체질 ${st.con} · 오성 ${st.wis}`,
    `강호 출도 ${day}일째 · 처치 ${s.record.kills}`,
  );
  if (s.combat) ctx.say(`상대: 【${getEnemy(c, s.combat.enemyId).name}】 기혈 ${s.combat.hp}`);
}

function describeArts(ctx: Ctx, header = '익힌 무공'): void {
  const per = ctx.c.balance.artExpPerStage;
  ctx.say(
    header,
    ...ctx.s.player.arts.map((a, i) => {
      const art = getArt(ctx.c, a.id);
      const progress =
        a.stage >= art.maxStage
          ? '대성'
          : `${a.stage}/${art.maxStage}성 (${a.exp}/${a.stage * per})`;
      return `  ${i + 1}. ${art.name} [${art.style}] ${progress}`;
    }),
  );
}

function describeHelp(ctx: Ctx): void {
  ctx.say(
    '탐험: 보기(l) · 북/남/동/서(n/s/e/w) · 휴식(r) · 수련 [번호](t) · 무공(m) · 상태(st)',
    '전투: 공격 [번호](a, 또는 숫자만) · 방어(d) · 도주(f)',
    '기타: 저장(save) · 종료(q, 자동 저장)',
  );
}

/** 사망 시 런 요약 */
export function runSummary(state: GameState, content: Content): string[] {
  const p = state.player;
  const day = Math.floor(state.tick / content.balance.ticksPerDay) + 1;
  const best = [...p.arts].sort((a, b) => b.stage - a.stage || a.id.localeCompare(b.id))[0];
  return [
    '══════════ 생애 기록 ══════════',
    `${getBackground(content, p.backgroundId).name} 출신 ${p.name}`,
    `강호 출도 ${day}일 · 경지 ${realmFor(content, p.exp).name} · 처치 ${state.record.kills} · 인연 ${state.record.encounters}`,
    best ? `가장 깊이 익힌 무공: ${getArt(content, best.id).name} ${best.stage}성` : '',
    `사인: ${state.record.causeOfDeath ?? '알 수 없음'}`,
    `시드: ${state.seed}`,
    '══════════════════════════════',
  ].filter(Boolean);
}
