import type { Content } from '../content/schema.js';
import { getArt, getBackground, getFaction, realmFor } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';
import { effectiveStats, maxHp, maxInternal } from './character.js';
import { combatMenu, foeTurn, playerAttack, playerDefend, playerFlee } from './combat.js';
import type { Command } from './commands.js';
import { Ctx } from './context.js';
import { checkNpcAmbush, currentDanger, moveEncounterChance, rollEncounter } from './encounter.js';
import { locationLines, mapLines, revealAround } from './explore.js';
import { train } from './growth.js';
import { checkArrival } from './quests.js';
import { repLabel, title } from './reputation.js';
import { challenge, npcListLines, talk } from './social.js';
import type { GameState } from './state.js';
import {
  accept,
  board,
  buy,
  hearRumors,
  inn,
  inventoryLines,
  journal,
  shop,
  useItem,
} from './town.js';
import { advanceWorld } from './worldsim.js';

export interface StepResult {
  state: GameState;
  messages: string[];
}

const DELTA = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/**
 * 게임 로직의 단일 진입점. 순수 함수: (상태, 명령) → (새 상태, 출력 메시지).
 * 입력 상태를 변경하지 않으며(깊은 복사 후 작업), IO를 수행하지 않는다.
 * 행동으로 시간이 흐르면 그만큼 월드 시뮬레이션이 진행된다.
 */
export function step(state: GameState, cmd: Command, content: Content): StepResult {
  const ctx = new Ctx(structuredClone(state), content);
  dispatch(ctx, cmd);
  if (ctx.s.status !== 'dead') advanceWorld(ctx);
  return { state: ctx.commit(), messages: ctx.out };
}

function dispatch(ctx: Ctx, cmd: Command): void {
  // 언제든 가능한 조회 명령
  switch (cmd.type) {
    case 'status':
      return describeStatus(ctx);
    case 'arts':
      return describeArts(ctx);
    case 'help':
      return describeHelp(ctx);
    case 'map':
      return ctx.say(...mapLines(ctx));
    case 'rep':
      return describeRep(ctx);
    case 'inventory':
      return ctx.say(...inventoryLines(ctx));
    case 'journal':
      return journal(ctx);
  }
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
    case 'use':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      if (useItem(ctx, cmd.index)) foeTurn(ctx, false);
      return;
    case 'look': {
      const combat = ctx.s.combat;
      if (combat) ctx.say(`【${combat.foe.name}】 기혈 ${combat.hp}/${combat.foe.maxHp}`);
      return ctx.say(...combatMenu(ctx.s.player, ctx.c));
    }
    default:
      return ctx.say('싸우는 중이다! (공격 a · 방어 d · 도주 f · 사용 u)');
  }
}

function describeHere(ctx: Ctx): void {
  ctx.say(...locationLines(ctx), ...npcListLines(ctx.s, ctx.c));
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
      revealAround(ctx);
      describeHere(ctx);
      const site = siteAt(ctx.s.world, p.x, p.y);
      if (site?.kind === 'town') checkArrival(ctx, site.id);
      if (!checkNpcAmbush(ctx)) rollEncounter(ctx, moveEncounterChance(ctx));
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

    case 'use':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      useItem(ctx, cmd.index);
      return;
    case 'talk':
      return talk(ctx, cmd.index);
    case 'challenge':
      if (cmd.index === null)
        return ctx.say(...npcListLines(ctx.s, ctx.c), '도전할 상대의 번호를 고르라.');
      return challenge(ctx, cmd.index);
    case 'inn':
      return inn(ctx);
    case 'rumor':
      return hearRumors(ctx);
    case 'shop':
      return shop(ctx);
    case 'buy':
      if (cmd.index === null) return shop(ctx);
      return buy(ctx, cmd.index);
    case 'board':
      return board(ctx);
    case 'accept':
      if (cmd.index === null) return board(ctx);
      return accept(ctx, cmd.index);

    case 'attack':
    case 'defend':
    case 'flee':
      return ctx.say('주위에 적이 없다.');
  }
}

function describeStatus(ctx: Ctx): void {
  const { s, c } = ctx;
  const p = s.player;
  const st = effectiveStats(p, c);
  const day = Math.floor(s.tick / c.balance.ticksPerDay) + 1;
  const lean = p.virtue >= 20 ? '정(正)' : p.virtue <= -20 ? '사(邪)' : '중립';
  ctx.say(
    `【${p.name}】 「${title(p)}」 ${getBackground(c, p.backgroundId).name} · 경지 ${realmFor(c, p.exp).name} (수위 ${p.exp})`,
    `기혈 ${p.hp}/${maxHp(p, c)} · 내력 ${p.internalEnergy}/${maxInternal(p, c)} · 은자 ${p.silver}냥 · 깨달음 ${p.insight}`,
    `근력 ${st.str} · 민첩 ${st.agi} · 체질 ${st.con} · 오성 ${st.wis}`,
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${lean}(${p.virtue})`,
    `강호 출도 ${day}일째 · 처치 ${s.record.kills} · 완수한 의뢰 ${s.record.questsDone}`,
  );
  if (s.combat) ctx.say(`상대: 【${s.combat.foe.name}】 기혈 ${s.combat.hp}/${s.combat.foe.maxHp}`);
}

function describeRep(ctx: Ctx): void {
  ctx.say(
    '강호 세력과의 관계',
    ...ctx.s.factions.map((f) => {
      const def = getFaction(ctx.c, f.id);
      return `  ${def.name} [${def.alignment}] 세력 ${Math.round(f.power)} · 평판 ${repLabel(f.playerRep)}(${f.playerRep})`;
    }),
  );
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
    '탐험: 보기(l) · 북/남/동/서(n/s/e/w) · 휴식(r) · 수련 [번호](t) · 지도(map)',
    '인물: 대화 [번호](talk) · 도전 [번호](fight)',
    '마을: 객잔(inn) · 소문(rumor) · 상점(shop) · 구매 [번호](buy) · 의뢰(board) · 수락 [번호](accept)',
    '전투: 공격 [번호](a, 또는 숫자만) · 방어(d) · 도주(f) · 사용 [번호](u)',
    '정보: 상태(st) · 무공(m) · 소지품(i) · 일지(j) · 평판(rep)',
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
    `${getBackground(content, p.backgroundId).name} 출신 「${title(p)}」 ${p.name}`,
    `강호 출도 ${day}일 · 경지 ${realmFor(content, p.exp).name} · 처치 ${state.record.kills} · 의뢰 ${state.record.questsDone}`,
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${p.virtue}`,
    best ? `가장 깊이 익힌 무공: ${getArt(content, best.id).name} ${best.stage}성` : '',
    `사인: ${state.record.causeOfDeath ?? '알 수 없음'}`,
    `시드: ${state.seed}`,
    '══════════════════════════════',
  ].filter(Boolean);
}
