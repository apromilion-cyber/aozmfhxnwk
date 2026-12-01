import type { Content } from '../content/schema.js';
import { siteAt, tileAt, zoneAt } from '../world/generate.js';
import { breakthrough } from './breakthrough.js';
import { heartLines, setHeart } from './heart.js';
import { createArt, createLines } from './create.js';
import { visitLandmark } from './landmark.js';
import { travel, travelLines, zoneEntryLines, zoneMapLines } from './travel.js';
import {
  clearDelveOnDeath,
  enterDelve,
  escapeDelve,
  getDelve,
  goExit,
  resumeDelve,
  showRoom,
} from './delve.js';
import { isGroupCombat } from './combat-participants.js';
import { maxHp, maxInternal } from './character.js';
import {
  combatMenu,
  foeTurn,
  playerAttack,
  playerDefend,
  playerFlee,
  playerStunned,
} from './combat.js';
import type { Command } from './commands.js';
import { companionsCommand, dismissCompanion, followPlayer, recruit } from './companions.js';
import { Ctx } from './context.js';
import { checkBondVisit } from './bonds.js';
import { trade } from './goods.js';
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
import {
  choose,
  fortuneLogLines,
  resumeAfterCombat,
  rollFortune,
  sagaFortune,
  showNode,
} from './fortune.js';
import { foundSect, retire } from './ending.js';
import { checkGrave, graveLine, legendLines } from './legends.js';
import { chronicleScreen } from './chronicle.js';
import { train } from './growth.js';
import { healInjury } from './injury.js';
import { appraise, bookstall, buyBook, decode, manualLines } from './manuals.js';
import { checkArrival } from './quests.js';
import { atOwnHq, join, leaveSect, learnFromSect, sectInfo, sectTask } from './sect.js';
import { apprentice, masterCmd } from './master.js';
import { marry } from './family-life.js';
import { manage } from './sect-manage.js';
import { takeDisciple, teach } from './disciples.js';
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
import { describeArts, describeHelp, describeRep, describeStatus } from './views.js';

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
  const ctx = new Ctx(cloneState(state), content);
  dispatch(ctx, cmd);
  if (ctx.s.player.x !== state.player.x || ctx.s.player.y !== state.player.y) followPlayer(ctx);
  resumeAfterCombat(ctx);
  resumeDelve(ctx, state.record.kills);
  clearDelveOnDeath(ctx);
  if (ctx.s.status !== 'dead' && ctx.s.status !== 'ended') advanceWorld(ctx);
  const moved = ctx.s.record.steps > state.record.steps;
  if (cmd.type === 'move' && moved && ctx.s.status === 'exploring') {
    // 자정에 인물이 이동할 수 있으므로 다음 명령이 사용할 번호를 보여 준다.
    ctx.say(...npcListLines(ctx.s, ctx.c));
  }
  if (cmd.type !== 'tutorial') tutorialHints(ctx);
  return { state: ctx.commit(), messages: ctx.out };
}

/**
 * 상태의 작업용 복사본 (M14.6). 지도 타일(`world.tiles`)은 강호가 생긴 뒤 바뀌지 않으므로
 * 복사하지 않고 같은 배열을 함께 쓴다 — 상태 크기의 대부분이 타일이라 step() 비용이 크게 준다.
 * 타일을 바꾸는 코드가 생기면 이전 상태까지 바뀌므로, 그런 변경은 세이브 변환에서만 한다
 * (`tests/perf.test.ts`가 얼린 타일로 봇을 돌려 지킨다).
 */
export function cloneState(state: GameState): GameState {
  const { world, ...rest } = state;
  const { tiles, ...map } = world;
  const copy = structuredClone({ ...rest, world: map }) as Omit<GameState, 'world'> & {
    world: Omit<GameState['world'], 'tiles'>;
  };
  return { ...copy, world: { ...copy.world, tiles } } as GameState;
}

function dispatch(ctx: Ctx, cmd: Command): void {
  // 언제든 가능한 조회 명령
  switch (cmd.type) {
    case 'status':
      return describeStatus(ctx);
    case 'companions':
      return companionsCommand(ctx);
    case 'arts':
      return describeArts(ctx);
    case 'help':
      return describeHelp(ctx, cmd.topic);
    case 'map':
      if (cmd.zones) return ctx.say(...zoneMapLines(ctx));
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
    case 'chronicle':
      return ctx.say(...chronicleScreen(ctx.s, ctx.c));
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
    case 'delve':
      return dispatchDelve(ctx, cmd);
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

/** 비경 안 (M14.4): 번호로 나아가고, 탈출하고, 소지품을 쓴다 */
function dispatchDelve(ctx: Ctx, cmd: Command): void {
  switch (cmd.type) {
    case 'choose':
    case 'attack': // 숫자만 입력한 경우
      return goExit(ctx, cmd.index);
    case 'look':
      return showRoom(ctx);
    case 'escape':
      return escapeDelve(ctx);
    case 'use':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      useItem(ctx, cmd.index);
      return;
    case 'equip':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      equip(ctx, cmd.index);
      return;
    case 'unequip':
      return unequip(ctx, parseSlot(cmd.slot));
    case 'rest':
      if (ctx.s.delve?.room === getDelve(ctx.c, ctx.s.delve?.id ?? '').start) {
        ctx.say('입구의 빛 아래에서 숨을 고른다.');
        return dispatchExplore(ctx, cmd);
      }
      return ctx.say(
        '비경 깊은 곳에서는 마음 놓고 운기조식할 수 없다. (입구로 돌아가거나 탈출하라)',
      );
    default:
      ctx.say('비경 안이다. (번호로 나아가기 · 보기 · 사용 · 탈출)');
      return showRoom(ctx);
  }
}

function dispatchCombat(ctx: Ctx, cmd: Command): void {
  const combat = ctx.s.combat;
  const duelAttack =
    (cmd.type === 'attack' || cmd.type === 'combo') && combat && !isGroupCombat(combat);
  const acts = duelAttack || cmd.type === 'defend' || cmd.type === 'flee';
  if ((acts || (cmd.type === 'use' && cmd.index !== null)) && playerStunned(ctx)) return;
  switch (cmd.type) {
    case 'attack':
      if (cmd.targetOrArt && combat && combat.enemies.length > 1)
        return playerAttack(ctx, 0, cmd.index);
      return playerAttack(ctx, cmd.index, cmd.target);
    case 'combo':
      if (cmd.targetOrArt && combat && combat.enemies.length > 1)
        return playerAttack(ctx, 0, cmd.index, true);
      return playerAttack(ctx, cmd.index, cmd.target, true);
    case 'defend':
      return playerDefend(ctx);
    case 'flee':
      return playerFlee(ctx);
    case 'use':
      if (cmd.index === null) return ctx.say(...inventoryLines(ctx));
      if (useItem(ctx, cmd.index)) foeTurn(ctx, false);
      return;
    case 'look': {
      const enemy = combat?.enemies[0];
      if (combat && enemy && !isGroupCombat(combat))
        ctx.say(`【${enemy.snapshot.name}】 기혈 ${enemy.hp}/${enemy.snapshot.maxHp}`);
      return ctx.say(...combatMenu(ctx.s.player, ctx.c, combat));
    }
    case 'equip':
    case 'unequip':
      return ctx.say('싸우는 중에는 장비를 바꿀 수 없다.');
    default:
      return ctx.say('싸우는 중이다! (공격 a · 협공 co · 방어 d · 도주 f · 사용 u)');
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
      const beforeZone = zoneAt(ctx.s.world, p.x, p.y);
      p.x += dx;
      p.y += dy;
      ctx.s.tick += 1;
      ctx.s.record.steps += 1;
      revealAround(ctx);
      ctx.say(...zoneEntryLines(ctx, beforeZone));
      describeHere(ctx);
      const warning = dangerShiftWarning(ctx, beforeDanger);
      if (warning) ctx.say(warning);
      const site = siteAt(ctx.s.world, p.x, p.y);
      if (site && checkArrival(ctx, site.id)) return;
      if (checkGrave(ctx)) return;
      if (visitLandmark(ctx)) return;
      if (checkBondVisit(ctx)) return;
      if (sagaFortune(ctx)) return;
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
      return foundSect(ctx, cmd.confirm, cmd.lead ?? false);
    case 'tourney':
      return tournament(ctx);
    case 'travel':
      if (cmd.index === null) return ctx.say(...travelLines(ctx));
      return travel(ctx, cmd.index);
    case 'enter':
      return enterDelve(ctx, cmd.confirm);
    case 'escape':
      return ctx.say('빠져나올 곳이 없다.');
    case 'breakthrough':
      return breakthrough(ctx, cmd.confirm);
    case 'heart':
      if (cmd.index === null) return ctx.say(...heartLines(ctx));
      return setHeart(ctx, cmd.index);
    case 'create':
      if (cmd.index === null) return ctx.say(...createLines(ctx));
      return createArt(ctx, cmd.index);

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
      return talk(ctx, cmd.index, cmd.topic);
    case 'recruit':
      return recruit(ctx, cmd.index, cmd.confirm);
    case 'dismiss':
      return dismissCompanion(ctx, cmd.index);
    case 'apprentice':
      return apprentice(ctx, cmd.index);
    case 'marry':
      return marry(ctx, cmd.index, cmd.confirm);
    case 'manage':
      return manage(ctx, cmd.action, cmd.index, cmd.members, cmd.amount);
    case 'trade':
      return trade(ctx, cmd.action, cmd.index, cmd.qty);
    case 'disciple':
      return takeDisciple(ctx, cmd.index, cmd.confirm);
    case 'teach':
      return teach(ctx, cmd.index);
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
    case 'combo':
    case 'defend':
    case 'flee':
      return ctx.say('주위에 적이 없다.');
  }
}

export { runSummary } from './views.js';
