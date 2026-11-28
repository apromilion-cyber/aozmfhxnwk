import type { Content } from '../content/schema.js';
import { contentFor } from './family.js';
import { getArt, getBackground, getFaction, getItem, realmFor } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';
import { effectiveStats, maxHp, maxInternal } from './character.js';
import {
  combatMenu,
  foeTurn,
  playerAttack,
  playerDefend,
  playerFlee,
  playerStunned,
} from './combat.js';
import type { Command } from './commands.js';
import { Ctx } from './context.js';
import { checkNpcAmbush, currentDanger, moveEncounterChance, rollEncounter } from './encounter.js';
import {
  dangerShiftWarning,
  locationLines,
  mapLines,
  revealAround,
  siteListLines,
} from './explore.js';
import { equip, equipmentLines, parseSlot, unequip } from './equipment.js';
import { newsLines, tournament } from './events.js';
import { choose, fortuneLogLines, resumeAfterCombat, rollFortune, showNode } from './fortune.js';
import { endingHint, endingName, foundSect, resolveEnding, retire } from './ending.js';
import { checkGrave, graveLine, legendLines } from './legends.js';
import { train } from './growth.js';
import { deviationChance, healInjury, injuryLabel } from './injury.js';
import { appraise, bookstall, buyBook, decode, manualLines } from './manuals.js';
import { checkArrival } from './quests.js';
import { repLabel, title } from './reputation.js';
import { atOwnHq, join, leaveSect, learnFromSect, sectInfo, sectTask } from './sect.js';
import { apprentice, masterCmd } from './master.js';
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
  sellItem,
} from './town.js';
import { tutorialCommand, tutorialHints } from './tutorial.js';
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
  resumeAfterCombat(ctx);
  if (ctx.s.status !== 'dead' && ctx.s.status !== 'ended') advanceWorld(ctx);
  const moved = ctx.s.record.steps > state.record.steps;
  if (cmd.type === 'move' && moved && ctx.s.status === 'exploring') {
    // 자정에 인물이 이동할 수 있으므로 다음 명령이 사용할 번호를 보여 준다.
    ctx.say(...npcListLines(ctx.s, ctx.c));
  }
  if (cmd.type !== 'tutorial') tutorialHints(ctx);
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
      return ctx.say(...(cmd.list ? siteListLines(ctx) : mapLines(ctx)));
    case 'rep':
      return describeRep(ctx);
    case 'inventory':
      return ctx.say(...inventoryLines(ctx));
    case 'equipment':
      return ctx.say(...equipmentLines(ctx.s.player, ctx.c));
    case 'fortunes':
      return ctx.say(...fortuneLogLines(ctx));
    case 'journal':
      return journal(ctx);
    case 'manuals':
      return ctx.say(...manualLines(ctx));
    case 'legends':
      return ctx.say(...legendLines(ctx));
    case 'news':
      return ctx.say(...newsLines(ctx));
    case 'tutorial':
      return tutorialCommand(ctx, cmd.on);
  }
  switch (ctx.s.status) {
    case 'dead':
      return ctx.say('이미 숨이 끊어졌다.');
    case 'ended':
      return ctx.say('이 생애는 이미 막을 내렸다.');
    case 'combat':
      return dispatchCombat(ctx, cmd);
    case 'event':
      return dispatchEvent(ctx, cmd);
    case 'exploring':
      return dispatchExplore(ctx, cmd);
  }
}

function dispatchEvent(ctx: Ctx, cmd: Command): void {
  switch (cmd.type) {
    case 'choose':
    case 'attack': // 숫자만 입력한 경우
      return choose(ctx, cmd.index);
    default:
      ctx.say('지금은 선택을 내려야 한다.');
      return showNode(ctx);
  }
}

function dispatchCombat(ctx: Ctx, cmd: Command): void {
  const acts = cmd.type === 'attack' || cmd.type === 'defend' || cmd.type === 'flee';
  if ((acts || (cmd.type === 'use' && cmd.index !== null)) && playerStunned(ctx)) return;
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
      return ctx.say(...combatMenu(ctx.s.player, ctx.c, combat));
    }
    case 'equip':
    case 'unequip':
      return ctx.say('싸우는 중에는 장비를 바꿀 수 없다.');
    default:
      return ctx.say('싸우는 중이다! (공격 a · 방어 d · 도주 f · 사용 u)');
  }
}

function describeHere(ctx: Ctx): void {
  const grave = graveLine(ctx);
  ctx.say(...locationLines(ctx), ...(grave ? [grave] : []));
}

function dispatchExplore(ctx: Ctx, cmd: Command): void {
  const b = ctx.c.balance;
  const p = ctx.s.player;
  switch (cmd.type) {
    case 'look':
      describeHere(ctx);
      return ctx.say(...npcListLines(ctx.s, ctx.c));

    case 'move': {
      const [dx, dy] = DELTA[cmd.dir];
      if (!tileAt(ctx.s.world, p.x + dx, p.y + dy)) return ctx.say('더 이상 갈 수 없는 곳이다.');
      const beforeDanger = currentDanger(ctx);
      p.x += dx;
      p.y += dy;
      ctx.s.tick += 1;
      ctx.s.record.steps += 1;
      revealAround(ctx);
      describeHere(ctx);
      const warning = dangerShiftWarning(ctx, beforeDanger);
      if (warning) ctx.say(warning);
      const site = siteAt(ctx.s.world, p.x, p.y);
      if (site) checkArrival(ctx, site.id);
      if (checkGrave(ctx)) return;
      if (!checkNpcAmbush(ctx) && !rollFortune(ctx)) rollEncounter(ctx, moveEncounterChance(ctx));
      return;
    }

    case 'rest': {
      // 사문의 본산에서는 기습 걱정 없이 두 배로 회복한다
      const home = atOwnHq(ctx);
      const mult = home ? 2 : 1;
      ctx.s.tick += b.restTicks;
      const healed = healInjury(ctx, b.restInjuryHeal * mult);
      p.hp = Math.min(maxHp(p, ctx.c), p.hp + Math.ceil(maxHp(p, ctx.c) * b.restHealRatio * mult));
      p.internalEnergy = Math.min(
        maxInternal(p, ctx.c),
        p.internalEnergy + Math.ceil(maxInternal(p, ctx.c) * b.restInternalRatio * mult),
      );
      ctx.say(
        home
          ? '사문의 정실(靜室)에서 마음 놓고 운기조식한다. 기혈과 내력이 깊이 회복된다.'
          : '가부좌를 틀고 운기조식한다. 기혈과 내력이 회복된다.',
      );
      if (healed > 0) ctx.say(`(내상 -${healed}, 남은 내상 ${p.injury})`);
      if (!home) rollEncounter(ctx, currentDanger(ctx) * b.ambushPerDangerOnRest, true);
      return;
    }

    case 'decode':
      if (cmd.index === null) return ctx.say(...manualLines(ctx));
      if (decode(ctx, cmd.index) && ctx.s.status === 'exploring' && !atOwnHq(ctx)) {
        rollEncounter(ctx, currentDanger(ctx) * b.ambushPerDangerOnRest, true);
      }
      return;
    case 'appraise':
      if (cmd.index === null) return ctx.say(...manualLines(ctx));
      return appraise(ctx, cmd.index);
    case 'bookstall':
      return bookstall(ctx);
    case 'buybook':
      if (cmd.index === null) return bookstall(ctx);
      return buyBook(ctx, cmd.index);
    case 'sect':
      return sectInfo(ctx);
    case 'join':
      return join(ctx);
    case 'learn':
      if (cmd.index === null) return sectInfo(ctx);
      return learnFromSect(ctx, cmd.index);
    case 'task':
      return sectTask(ctx);
    case 'leave':
      return leaveSect(ctx);
    case 'choose':
      return ctx.say('고를 것이 없다.');
    case 'retire':
      return retire(ctx, cmd.confirm);
    case 'found':
      return foundSect(ctx, cmd.confirm);
    case 'tourney':
      return tournament(ctx);

    case 'train':
      if (cmd.index === null) return describeArts(ctx, '수련할 무공 번호를 고르라. 예) 수련 1');
      if (train(ctx, cmd.index) && ctx.s.status === 'exploring' && !atOwnHq(ctx)) {
        rollEncounter(ctx, currentDanger(ctx) * b.ambushPerDangerOnRest, true);
      }
      return;

    case 'use':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      useItem(ctx, cmd.index);
      return;
    case 'talk':
      return talk(ctx, cmd.index);
    case 'apprentice':
      return apprentice(ctx, cmd.index);
    case 'master':
      return masterCmd(ctx);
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
    case 'equip':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      equip(ctx, cmd.index);
      return;
    case 'unequip':
      return unequip(ctx, parseSlot(cmd.slot));
    case 'sell':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      return sellItem(ctx, cmd.index);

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
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${lean}(${p.virtue}) · 내상 ${injuryLabel(p.injury, c)}(${p.injury})`,
    p.sect
      ? `사문: ${getFaction(c, p.sect.factionId).name} ${getFaction(c, p.sect.factionId).ranks[p.sect.rank] ?? ''} · 공적 ${p.sect.merit}`
      : '사문: 없음',
    `장비: ${(['weapon', 'armor', 'trinket'] as const).map((k) => (p.equipment[k] ? getItem(c, p.equipment[k]).name : '-')).join(' · ')}`,
    `강호 출도 ${day}일째 · 처치 ${s.record.kills} · 완수한 의뢰 ${s.record.questsDone}`,
  );
  const extra = [
    s.run.lineage ? `가문: ${s.run.lineage.family}가(家) ${s.run.lineage.generation}대손` : '',
    s.run.modifiers.length
      ? `수정자: ${s.run.modifiers.map((id) => c.legacy.modifiers.find((m) => m.id === id)?.name ?? id).join(' · ')}`
      : '',
    endingHint(s, c),
  ].filter(Boolean);
  if (extra.length) ctx.say(...extra);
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
      const risk = deviationChance(ctx.s.player, art, Math.min(ctx.s.player.insight, 3), ctx.c);
      const warn = risk >= 0.05 ? ` · ⚠주화입마 ${Math.round(risk * 100)}%` : '';
      return `  ${i + 1}. ${art.name} [${art.style}] ${progress}${warn}`;
    }),
  );
}

function describeHelp(ctx: Ctx): void {
  ctx.say(
    '탐험: 보기(l) · 북/남/동/서(n/s/e/w) · 휴식(r) · 수련 [번호](t) · 지도(map)',
    '인물: 대화 [번호](talk) · 도전 [번호](fight) · 사사 [번호](경지 높은 낭인에게 사사) · 사부(사부의 거처·가르침)',
    '마을: 객잔(inn) · 소문(rumor) · 상점(shop) · 구매 [번호](buy) · 판매 [번호](sell) · 의뢰(board) · 수락 [번호](accept)',
    '장비: 장비(eq) · 착용 [소지품 번호](wear) · 해제 [무기/호신구/장신구]',
    '전투: 공격 [번호](a, 또는 숫자만) · 방어(d) · 도주(f) · 사용 [번호](u)',
    '비급: 비급(b) · 해독 [번호] · 서책(마을 노점) · 서책구매 [번호] · 감정 [번호](마을)',
    '문파: 문파(sect) · 입문(본산) · 배움 [번호] · 과제 · 탈문',
    '기연: 숫자 또는 선택 [번호]',
    '생애: 은거 [확정] · 창파 [확정](마을) · 전설(연대기)',
    '강호: 정세(news, 전쟁·대회·수장) · 대회(무림대회 안내·참가)',
    '정보: 상태(st) · 무공(m) · 소지품(i) · 장비(eq) · 일지(j) · 평판(rep) · 기연록',
    '지도: 지도(map) · 지도 목록(주변 지형·아는 장소를 글로)',
    '기타: 저장(save) · 종료(q, 자동 저장) · 안내 [켜기/끄기] · 모드 [색/흑백/낭독] · .(직전 명령 반복)',
    '팁: Tab 자동완성 · ↑/↓ 이전 명령 · 한글 자판 상태의 단축키(ㅣ=l, ㅁ=a …)도 알아듣는다',
  );
}

/** 생애가 끝났을 때(사망·엔딩) 요약 */
export function runSummary(state: GameState, raw: Content): string[] {
  const content = contentFor(state, raw);
  const p = state.player;
  const day = Math.floor(state.tick / content.balance.ticksPerDay) + 1;
  const best = [...p.arts].sort((a, b) => b.stage - a.stage || a.id.localeCompare(b.id))[0];
  return [
    '══════════ 생애 기록 ══════════',
    `${getBackground(content, p.backgroundId).name} 출신 「${title(p)}」 ${p.name}`,
    `강호 출도 ${day}일 · 경지 ${realmFor(content, p.exp).name} · 처치 ${state.record.kills} · 의뢰 ${state.record.questsDone}`,
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${p.virtue}`,
    best ? `가장 깊이 익힌 무공: ${getArt(content, best.id).name} ${best.stage}성` : '',
    `익힌 무공 ${p.arts.length}종${p.sect ? ` · 사문 ${getFaction(content, p.sect.factionId).name}` : ''}${p.formerSects.length ? ` · 파문 ${p.formerSects.length}회` : ''}`,
    `엔딩: 「${endingName(content, resolveEnding(state, content))}」${state.status === 'dead' ? ` · 사인: ${state.record.causeOfDeath ?? '알 수 없음'}` : ''}`,
    state.run.lineage
      ? `가문: ${state.run.lineage.family}가(家) ${state.run.lineage.generation}대손`
      : '',
    `시드: ${state.seed}`,
    '══════════════════════════════',
  ].filter(Boolean);
}
