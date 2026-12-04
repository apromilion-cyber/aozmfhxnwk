import { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { artMultiplier, attackArts, maxHp } from '../engine/character.js';
import { assessCombatThreat, assessThreat, enemyFoe, matchup } from '../engine/combat.js';
import { isCompanion, recruitBlock } from '../engine/companions.js';
import { firstEnemy } from '../engine/combat-participants.js';
import { activeFormation } from '../engine/formation.js';
import { bigIsLethal, bigStrikeDamage, chargingEnemies } from '../engine/pattern.js';
import { delveCleared } from '../engine/delve.js';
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
import { contentFor, FAMILY_SECT_ID } from '../engine/family.js';
import { dangerLevel } from '../engine/explore.js';
import { isGear, shopStock } from '../engine/equipment.js';
import { itemPrice } from '../engine/town.js';
import { currentTournament } from '../engine/events.js';
import { apprenticeRefusal, lessonReady } from '../engine/master.js';
import { NPC_GRUDGE_THRESHOLD, npcFoe, npcRealmIndex, npcsHere } from '../engine/npc.js';
import type { Command, Direction } from '../engine/commands.js';
import { step } from '../engine/step.js';
import { MAX_COMPANIONS } from '../engine/state.js';
import type { CombatState, GameState, Npc, Player } from '../engine/state.js';
import { marryBlock } from '../engine/family-life.js';
import { discipleBlock } from '../engine/disciples.js';
import {
  dispatchable,
  buildBlock,
  readyMembers,
  recruitBlock as sectRecruitBlock,
  trainBlock,
} from '../engine/sect-manage.js';
import {
  artStageCap,
  getArt,
  getEnemy,
  getFaction,
  getItem,
  getRegion,
  realmFor,
  openWalls,
  realmWall,
} from '../content/lookup.js';
import { siteAt, steps, tileAt } from '../world/generate.js';
import { routesFrom } from '../engine/travel.js';
import { trialOdds } from '../engine/breakthrough.js';
import { heartOptions } from '../engine/heart.js';
import { createdThisLife, creationOptions } from '../engine/create.js';

const DIRS: Direction[] = ['n', 's', 'e', 'w'];
/** 바꿀 만한 심법의 번호 (지금이 가장 낫거나 고를 것이 없으면 null) */
function bestHeart(p: GameState['player'], c: Content): number | null {
  const options = heartOptions(p, c);
  if (!options.length) return null;
  const fit = (h: (typeof options)[number]) =>
    attackArts(p, c).reduce((sum, { art }) => {
      if (!art.nature || !h.nature) return sum;
      if (art.nature === h.nature) return sum + 3;
      if (art.nature === '중정' || h.nature === '중정') return sum + 1;
      return sum - 3;
    }, 0);
  let best = 0;
  options.forEach((h, i) => {
    if (fit(h) > fit(options[best]!)) best = i;
  });
  const cur = options.findIndex((h) => h.id === p.heart);
  if (fit(options[best]!) <= 0) return cur >= 0 && fit(options[cur]!) < 0 ? cur : null; // 해로우면 거둔다
  return cur >= 0 && fit(options[cur]!) >= fit(options[best]!) ? null : best;
}

/** 봇이 폐관에 드는 성공률의 하한 */
const BOT_TRIAL_CHANCE = 0.5;

/** 봇의 성향 (M13.5). 기본은 지금까지의 봇, LONG_BOT 은 후반 곡선을 재는 "오래 버티는" 봇 */
export interface BotStyle {
  /** 은거·창파를 스스로 고르는가 (false 면 엔딩을 고르지 않고 계속 산다) */
  voluntaryEnds: boolean;
  /** 전투 첫 라운드에 "감당할 수 없는 상대"를 보면 도망칠 확률 */
  fleeDeadly: number;
}

export const DEFAULT_BOT: BotStyle = { voluntaryEnds: true, fleeDeadly: 0.8 };
export const LONG_BOT: BotStyle = { voluntaryEnds: false, fleeDeadly: 1 };

/** 그럴듯하게 플레이하는 휴리스틱 봇. 밸런스 시뮬레이션용. */
/** 예고된 큰 초식이 막지 않으면 치명적이고, 막으면 산다 (M16.5) */
function bracesForBig(p: Player, c: Content, combat: CombatState): boolean {
  return chargingEnemies(combat).some(
    (enemy) =>
      bigIsLethal(p, c, combat, enemy) && bigStrikeDamage(p, c, combat, enemy, true) < p.hp,
  );
}

export function heuristicCommand(
  s: GameState,
  raw: Content,
  rng: Rng,
  style: BotStyle = DEFAULT_BOT,
): Command {
  const c = contentFor(s, raw);
  const p = s.player;
  const hpRatio = p.hp / maxHp(p, c);
  const salve = p.inventory.findIndex((x) => x.id === 'wound_salve');
  if (s.status === 'event') {
    const n = availableChoices(new Ctx(s, c)).length;
    return { type: 'choose', index: rng.int(0, Math.max(0, n - 1)) };
  }
  if (s.status === 'delve') return delveCommand(s, c, hpRatio, salve);
  if (s.status === 'combat') {
    if (s.combat && bracesForBig(p, c, s.combat)) return { type: 'defend' };
    if (hpRatio < 0.3 && salve >= 0) return { type: 'use', index: salve };
    if (hpRatio < 0.25 && rng.chance(0.6)) return { type: 'flee' };
    // 사람처럼: 전투 시작 시 "감당할 수 없는 상대" 경고를 보면 대개 도망친다
    const combat = s.combat;
    if (
      combat?.round === 1 &&
      assessCombatThreat(p, combat, c) === 'deadly' &&
      rng.chance(style.fleeDeadly)
    )
      return { type: 'flee' };
    return combatAttack(s, c, rng);
  }
  // 엔딩: 큰 엔딩은 조건이 되면 바로, 은거는 오래 산 뒤 가끔
  // 엔딩을 고르지 않는 봇(LONG_BOT)도 문파는 이끈다 — 맺지 않고 끝까지 (M18.7)
  if (s.status === 'exploring') {
    const site = siteAt(s.world, p.x, p.y);
    const topRank = (sect: NonNullable<typeof p.sect>) =>
      sect.rank >= getFaction(c, sect.factionId).ranks.length - 1;
    if (s.ownSect) {
      if (style.voluntaryEnds && s.day - s.ownSect.foundedDay >= BOT_LEAD_DAYS)
        return { type: 'found', confirm: true };
    } else if (site?.kind === 'town' && (!p.sect || topRank(p.sect)) && bestEnding(s, c, 'found'))
      return !style.voluntaryEnds || leadsSect(s)
        ? { type: 'found', confirm: false, lead: true }
        : { type: 'found', confirm: true };
  }
  if (s.status === 'exploring' && style.voluntaryEnds) {
    const retire = bestEnding(s, c, 'retire');
    const days = s.tick / c.balance.ticksPerDay;
    if (retire && (retire.priority >= 30 || (days >= 45 && rng.chance(0.01))))
      return { type: 'retire', confirm: true };
  }
  const today = Math.floor(s.tick / c.balance.ticksPerDay);
  const here = siteAt(s.world, p.x, p.y);
  // 무림대회: 그날 그 마을에 있으면 기혈을 채우고 비무대에 오른다
  const tour = currentTournament(new Ctx(s, c));
  const rounds = c.balance.tournamentFame.length;
  const atTour = !!tour && here?.id === tour.siteId && today === tour.startDay;
  if (tour && atTour && tour.playerRound >= 0 && tour.playerRound < rounds) {
    if (hpRatio < 0.9 && p.silver >= c.balance.innPrice) return { type: 'inn' };
    if (hpRatio < 0.9) return { type: 'rest' };
    return { type: 'tourney' };
  }
  // 사부: 곁에 있으면 하루 한 번 가르침 (원수를 갚았으면 비전)
  const m = p.master;
  const teacher = m ? s.npcs.find((n) => n.id === m.npcId && n.alive) : undefined;
  if (m && teacher && teacher.x === p.x && teacher.y === p.y) {
    if ((m.avenged && !m.secretTaught) || lessonReady(new Ctx(s, c))) return { type: 'master' };
  }
  // 사사: 받아 줄 인물(낭인·문파 사람)이면 청하고, 경지 높은 낭인과는 친분을 쌓는다
  if (!teacher) {
    const bctx = new Ctx(s, c);
    const people = npcsHere(s);
    const ready = people.findIndex((n) => apprenticeRefusal(bctx, n) === null);
    if (ready >= 0) return { type: 'apprentice', index: ready };
    const myRealm = c.realms.indexOf(realmFor(c, p.exp));
    const friend = people.findIndex(
      (n) =>
        n.factionId === null &&
        n.relation > NPC_GRUDGE_THRESHOLD &&
        n.relation < c.balance.masterRelation &&
        npcRealmIndex(n, c) > Math.max(1, myRealm),
    );
    if (friend >= 0 && rng.chance(0.8)) return talkTo(s, c, people, friend);
  }
  // 문파 경영(M18.2): 파견 → 모집 → 수련 (시간이 들지 않는 명령)
  const manage = sectCommand(s, c);
  if (manage) return manage;
  // 인연(M17.7): 혼인·구애·제자·가르침 — 플레이어와 같은 판정을 쓴다
  const bonds = bondCommand(s, c);
  if (bonds) return bonds;
  // 다음 사흘의 보수와 객잔비를 남길 수 있으면, 같은 칸의 인물에게 동행을 청한다.
  const contract = c.balance.companions;
  const reserveDays = 3;
  const hireReserve =
    contract.hireFee +
    c.balance.innPrice +
    reserveDays * contract.dailyWage * (p.companions.length + 1);
  if (
    c.balance.companionsEnabled &&
    p.companions.length < MAX_COMPANIONS &&
    p.silver >= hireReserve &&
    hpRatio >= 0.75
  ) {
    const bctx = new Ctx(s, c);
    const candidates = npcsHere(s).map((npc) => {
      const wanted =
        p.quests.some((quest) => quest.targetNpcId === npc.id) ||
        (m?.enemyNpcId === npc.id && !m.avenged);
      return wanted ? 'wanted' : recruitBlock(bctx, npc);
    });
    const ready = candidates.indexOf(null);
    if (ready >= 0) return { type: 'recruit', index: ready, confirm: true };
    const friend = candidates.indexOf('affinity');
    if (friend >= 0) return { type: 'talk', index: friend };
  }
  // 악인의 길: 같은 칸의 협객을 감당할 만하면 친다
  const villain = isVillain(s);
  const party = { s, c };
  if (villain) {
    const mark = npcsHere(s).findIndex((n) => {
      const align = n.factionId ? c.factions.find((f) => f.id === n.factionId)?.alignment : null;
      const good = align === '정파' || (n.factionId === null && n.honor > 0.3);
      return good && !isCompanion(party, n.id) && assessThreat(p, npcFoe(n, c), c) === 'trivial';
    });
    if (mark >= 0 && hpRatio >= 0.7) return { type: 'challenge', index: mark };
  }
  // 수배 대상과 마주치면 (감당할 만할 때) 친다
  const targets = new Set(p.quests.map((q) => q.targetNpcId).filter(Boolean));
  if (m?.enemyNpcId && !m.avenged) targets.add(m.enemyNpcId);
  const quarry = npcsHere(s).findIndex(
    (n) => targets.has(n.id) && !isCompanion(party, n.id) && easy(assessThreat(p, npcFoe(n, c), c)),
  );
  if (quarry >= 0 && hpRatio >= 0.6) return { type: 'challenge', index: quarry };
  // 의뢰: 마을 게시판에서 감당할 만한 것을 맡는다
  if (here?.kind === 'town' && p.quests.length < c.balance.maxActiveQuests) {
    const myRealm = c.realms.indexOf(realmFor(c, p.exp));
    const board = s.questBoard.filter((q) => q.siteId === here.id);
    const pick = board.findIndex((q) => {
      const evil = q.rewardInfamy > 0;
      if (evil !== villain) return false;
      if (q.kind === 'delivery') {
        // 먼 길은 맡지 않는다: 목적지까지 감당할 만한 땅으로만 걸을 수 있을 때
        const dest = s.world.sites.find((x) => x.id === q.destSiteId);
        return !!dest && steps(dest, p) <= 10;
      }
      const t = s.npcs.find((n) => n.id === q.targetNpcId);
      // 평판 화면을 보는 사람처럼: 그 세력과 원수가 될 만한 목은 사지 않는다 (악인은 개의치 않는다)
      const rep = s.factions.find((f) => f.id === t?.factionId)?.playerRep ?? 0;
      return (
        !!t &&
        !isCompanion(party, t.id) &&
        (villain || rep > -20) &&
        npcRealmIndex(t, c) <= myRealm &&
        easy(assessThreat(p, npcFoe(t, c), c))
      );
    });
    if (pick >= 0) return { type: 'accept', index: pick };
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
  // 심법 (M15.3): 초식과 가장 잘 어울리는 심법을 운용한다 (시간이 들지 않는다)
  const heart = bestHeart(p, c);
  if (heart !== null) return { type: 'heart', index: heart };
  const town = siteAt(s.world, p.x, p.y);
  const inTown = town?.kind === 'town';
  if (town && inTown && p.silver >= 50) {
    const stock = shopStock(ctx, town);
    const want = stock.findIndex(
      (it) =>
        isGear(it) &&
        it.tier > gearTier(it.kind) &&
        itemPrice(ctx, it.price, town) + 30 <= p.silver,
    );
    if (want >= 0) return { type: 'buy', index: want };
  }
  if (inTown && (hpRatio < 0.7 || p.injury >= 20) && p.silver >= c.balance.innPrice)
    return { type: 'inn' };
  if (inTown && p.silver >= 30 && salve < 0) return { type: 'buy', index: 0 };
  if (inTown && p.silver >= 60 && rng.chance(0.5)) return { type: 'buybook', index: rng.int(0, 1) };
  if (hpRatio < 0.5) return { type: 'rest' };
  // 자창무공 (M15.5): 만들 수 있는 짝이 있으면 깨달음을 아껴 두었다가 마을·본산에서 가장 센 짝으로 세운다
  const canCreate =
    createdThisLife(p) < c.balance.create.perLife &&
    c.realms.indexOf(realmFor(c, p.exp)) >= c.balance.create.minRealm;
  const creations = canCreate ? creationOptions(ctx) : [];
  if (
    creations.length &&
    (town?.kind === 'town' || town?.kind === 'hq') &&
    p.insight >= c.balance.create.insight
  ) {
    let best = 0;
    creations.forEach((o, i) => {
      if (o.art.power > (creations[best]?.art.power ?? 0)) best = i;
    });
    return { type: 'create', index: best };
  }
  // 돌파 (M15.2): 벽에 막혔으면 깨달음을 아껴 두었다가, 마을·본산에서 해볼 만할 때 폐관한다
  const walled = realmWall(c, p.exp, openWalls(p.flags));
  if (walled) {
    const odds = trialOdds(ctx);
    const ready = !p.trial || p.trial.realmId !== walled.id || p.trial.nextDay <= s.day;
    if (odds && ready && !odds.fatal && hpRatio >= 0.9 && odds.chance >= BOT_TRIAL_CHANCE)
      if (town?.kind === 'town' || town?.kind === 'hq')
        return { type: 'breakthrough', confirm: true };
  }
  const trainable = p.arts
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.stage < artStageCap(c, getArt(c, a.id), p.exp));
  // 깨달음을 아끼는 중(벽·자창무공)이면 깨달음이 없을 때만 가끔 수련한다 (수련은 깨달음을 함께 쓴다)
  const saving = !!walled || creations.length > 0;
  if (
    trainable.length &&
    (saving ? p.insight === 0 && rng.chance(0.2) : p.insight > 0 || rng.chance(0.2))
  ) {
    // 자창무공을 세울 수 있는 경지인데 대성한 짝이 없으면, 대성에 가장 가까운 초식 무공부터
    const pending = canCreate && creations.length === 0;
    const near = pending
      ? trainable
          .map((t) => ({ ...t, art: getArt(c, t.a.id) }))
          .filter(({ art }) => art.power > 0 && !art.id.startsWith('created_') && art.maxStage > 1)
          .sort((x, y) => y.a.stage / y.art.maxStage - x.a.stage / x.art.maxStage || x.i - y.i)[0]
      : undefined;
    return { type: 'train', index: near?.i ?? rng.pick(trainable).i };
  }
  // 비경 (M14.4): 입구의 경고를 읽고, 수호자가 모두 해볼 만하면 들어간다
  if (here?.kind === 'delve' && hpRatio >= 0.9 && delveWorth(s, c))
    return { type: 'enter', confirm: true };
  // 먼 길 (M14.3): 역참·나루에서 감당할 만한 곳이면 아직 못 가 본 권역으로 떠난다
  if (hpRatio >= 0.8) {
    const ride = travelPick(s, c, rng);
    if (ride !== null) return { type: 'travel', index: ride };
  }
  // 갈 곳: 무림대회 → 의뢰 목적지·수배 대상 → 발길 닿는 대로
  const goal = travelGoal(s, c, today);
  if (goal && rng.chance(0.8)) {
    const d = toward(s, c, goal, rng);
    if (d) return { type: 'move', dir: d };
  }
  return { type: 'move', dir: chooseDirection(s, c, rng) };
}

const easy = (t: string) => t === 'trivial';

/** 악인의 길을 걷는 봇: 시드로 다섯 중 하나 */
/** 말을 건다. 비밀을 들을 만큼 가까운데 아직 못 들었으면 비밀 화제로 */
function talkTo(s: GameState, c: Content, people: Npc[], index: number): Command {
  const npc = people[index];
  const secret =
    !!npc &&
    npc.relation >= c.balance.talk.secretRelation &&
    !s.player.flags.includes(`secret:${npc.id}`);
  return secret ? { type: 'talk', index, topic: 'secret' } : { type: 'talk', index };
}

/** 인연(M17.7): 예물 뒤에도 객잔비가 남으면 혼인, 동행 동료에게 구애, 제자 들이기·하루 한 번 가르침 */
function bondCommand(s: GameState, c: Content): Command | null {
  const p = s.player;
  const ctx = new Ctx(s, c);
  const people = npcsHere(s);
  const f = c.balance.family;
  if (!p.spouse && p.silver >= f.marrySilver + c.balance.innPrice) {
    const bride = people.findIndex((n) => marryBlock(ctx, n) === null);
    if (bride >= 0) return { type: 'marry', index: bride, confirm: true };
    const suitor = people.findIndex(
      (n) => isCompanion(ctx, n.id) && marryBlock(ctx, n) === 'affinity',
    );
    if (suitor >= 0) return talkTo(s, c, people, suitor);
  }
  const pupil = people.findIndex((n) => discipleBlock(ctx, n) === null);
  if (pupil >= 0) return { type: 'disciple', index: pupil, confirm: true };
  const lesson = people.findIndex(
    (n) =>
      p.disciples.some((d) => d.npcId === n.id) && !p.flags.includes(`lesson:${n.id}:${s.day}`),
  );
  if (lesson >= 0) return { type: 'teach', index: lesson };
  return null;
}

/** 봇이 문파를 세운 뒤 창파 엔딩으로 맺기까지의 날수 */
// M18.7: 기본 봇은 기준선(생존 중앙값·창파 엔딩 비율)을 지키려 20일 그대로. 경영 지표는 끝까지 이끄는 LONG_BOT으로 본다
const BOT_LEAD_DAYS = 20;

/** 창파 조건이 되면 이 시드의 봇은 엔딩 대신 문파를 이끈다 (절반) */
export function leadsSect(s: GameState): boolean {
  return Rng.hashSeed(`${s.seed}:lead`) % 2 === 0;
}

/** 전쟁 중이면 대기 문도 배치(M18.5), 녹봉 두 주치를 남기고 모집·시설(가장 싼 것), 한 주치를 남기고 수련. 파견은 보상이 가장 큰 임무 */
function sectCommand(s: GameState, c: Content): Command | null {
  const o = s.ownSect;
  if (!o) return null;
  if (o.war && !o.war.done && readyMembers(o, s.day).length)
    return { type: 'manage', action: 'deploy' };
  // 결전: 다툼 마을에서 기혈을 채우고 치른다. 위험하면 첫 라운드의 도주 판정이 거른다
  const duelSite = duelTarget(s);
  if (duelSite && siteAt(s.world, s.player.x, s.player.y)?.id === duelSite.id) {
    if (s.player.hp >= maxHp(s.player, c) * 0.9) return { type: 'manage', action: 'duel' };
    return s.player.silver >= c.balance.innPrice ? { type: 'inn' } : { type: 'rest' };
  }
  const ctx = new Ctx(s, c);
  const b = c.balance.sectManage;
  const best = dispatchable(ctx).sort(
    (x, y) => c.missions[y]!.silver - c.missions[x]!.silver || x - y,
  )[0];
  if (best !== undefined) return { type: 'manage', action: 'dispatch', index: best };
  const wage = (n: number) => n * b.wage;
  if (!sectRecruitBlock(ctx) && o.treasury >= b.recruitCost + 2 * wage(o.members.length + 1))
    return { type: 'manage', action: 'recruit' };
  const build = c.facilities
    .map((f, i) => ({ f, i }))
    .filter(({ f, i }) => !buildBlock(ctx, i) && o.treasury >= f.cost + 2 * wage(o.members.length))
    .sort((x, y) => x.f.cost - y.f.cost || x.i - y.i)[0];
  if (build) return { type: 'manage', action: 'build', index: build.i };
  if (!trainBlock(ctx) && o.treasury >= b.trainCost + wage(o.members.length))
    return { type: 'manage', action: 'train' };
  return null;
}

/** 결전을 치를 다툼 마을: 전쟁 중 · 아직 안 치름 · 맞설 적 세력 인물이 살아 있음 */
function duelTarget(s: GameState): { id: string; x: number; y: number } | null {
  const war = s.ownSect?.war;
  if (!war || war.done || war.duel) return null;
  if (!s.npcs.some((n) => n.alive && n.factionId === war.factionId)) return null;
  return s.world.sites.find((x) => x.id === war.siteId) ?? null;
}

export function isVillain(s: GameState): boolean {
  return Rng.hashSeed(`${s.seed}:villain`) % 5 === 0;
}

/** 화면에 보이는 정보(정세·대회 안내·일지)로 정한 목적지 */
function travelGoal(s: GameState, c: Content, today: number): { x: number; y: number } | null {
  const tour = currentTournament(new Ctx(s, c));
  if (tour && tour.playerRound === 0 && today <= tour.startDay) {
    const site = s.world.sites.find((x) => x.id === tour.siteId);
    // 하루에 대여섯 걸음은 쉬어 가며 걸을 수 있다
    if (site && steps(site, s.player) <= (tour.startDay - today + 1) * 6) return site;
  }
  // 지휘 전쟁의 결전: 다툼 마을이 가까우면 그리로
  const duelSite = duelTarget(s);
  if (duelSite && steps(duelSite, s.player) <= 6) return duelSite;
  // 문파(M18.2): 모집할 돈이 있으면 가까운 본산으로 돌아간다
  const o = s.ownSect;
  const sm = c.balance.sectManage;
  if (o && o.members.length < sm.maxMembers) {
    const hq = s.world.sites.find((x) => x.id === o.siteId);
    const reserve = sm.recruitCost + 2 * (o.members.length + 1) * sm.wage;
    if (hq && o.treasury >= reserve && steps(hq, s.player) <= 6) return hq;
  }
  // 사부를 찾아가 가르침을 받는다 (가까울 때)
  const m = s.player.master;
  const teacher = m ? s.npcs.find((n) => n.id === m.npcId && n.alive) : undefined;
  if (m && teacher && (lessonReady(new Ctx(s, c)) || (m.avenged && !m.secretTaught)))
    if (steps(teacher, s.player) <= 5) return teacher;
  // 사람처럼: 사문 없이 다니다 받아 줄 문파의 본산이 가까우면 찾아가 입문한다
  // (가문의 문파(M11)는 조금 멀어도 찾아간다)
  if (!s.player.sect) {
    const ctx = new Ctx(s, c);
    const hq = s.world.sites
      .filter((x) => x.kind === 'hq' && x.factionId)
      .filter((x) => steps(x, s.player) <= (x.factionId === FAMILY_SECT_ID ? 6 : 4))
      .filter((x) => !joinBlocker(ctx, getFaction(ctx.c, x.factionId ?? '')))
      .sort((a, b) => steps(a, s.player) - steps(b, s.player) || a.id.localeCompare(b.id))[0];
    if (hq) return hq;
  }
  for (const q of s.player.quests) {
    if (q.kind === 'delivery') {
      const d = s.world.sites.find((x) => x.id === q.destSiteId);
      if (d) return d;
    } else {
      const n = s.npcs.find((x) => x.id === q.targetNpcId && x.alive);
      if (n) return n;
    }
  }
  // 넓은 강호 (M14.3): 삼류를 넘고 노자가 있으면, 가 보지 않은 권역이 남아 있을 때 가까운 역참·나루로
  const p = s.player;
  const unseen = s.world.zones.some((z) => !s.record.zones.includes(z.id));
  if (unseen && c.realms.indexOf(realmFor(c, p.exp)) >= 1 && p.silver >= 60) {
    const w = s.world;
    const port = w.sites
      .filter(
        (x) =>
          (x.kind === 'station' || x.kind === 'ferry') &&
          w.sites.filter((y) => y.kind === x.kind).length > 1,
      )
      .filter((x) => s.explored[x.y * w.width + x.x])
      .filter((x) => steps(x, p) <= 14)
      .sort((a, b) => steps(a, p) - steps(b, p) || a.id.localeCompare(b.id))[0];
    if (port) return port;
  }
  return null;
}

/** 비경에 들어갈 만한가: 정복하지 않았고, 남은 수호자가 모두 해볼 만한 상대 */
function delveWorth(s: GameState, c: Content): boolean {
  const site = siteAt(s.world, s.player.x, s.player.y);
  const d = c.delves.find((x) => x.id === site?.refId);
  if (!d || delveCleared(s, d)) return false;
  return Object.entries(d.rooms).every(
    ([id, r]) =>
      !r.guardian ||
      s.record.delveRooms.includes(`${d.id}:${id}`) ||
      ['trivial', 'even'].includes(assessThreat(s.player, enemyFoe(getEnemy(c, r.guardian)), c)),
  );
}

/** 비경 안: 기혈이 모자라면 탈출, 아니면 가 보지 않은 방으로, 다 봤으면 밖으로 */
function delveCommand(s: GameState, c: Content, hpRatio: number, salve: number): Command {
  const dv = s.delve;
  const d = dv ? c.delves.find((x) => x.id === dv.id) : undefined;
  const room = d && dv ? d.rooms[dv.room] : undefined;
  if (!dv || !d || !room) return { type: 'escape' };
  if (hpRatio < 0.35 && salve >= 0) return { type: 'use', index: salve };
  if (hpRatio < 0.35) return { type: 'escape' };
  const fresh = room.exits.findIndex((e) => !dv.visited.includes(e.to));
  if (fresh >= 0) return { type: 'choose', index: fresh };
  // 지나온 방들을 되짚어, 아직 안 가 본 길이 남은 방으로 (사람이 기억하는 만큼만: 가 본 방)
  const open = (id: string) => d.rooms[id]?.exits.some((e) => !dv.visited.includes(e.to)) ?? false;
  const first = new Map<string, number>();
  const queue: string[] = [];
  room.exits.forEach((e, i) => {
    if (dv.visited.includes(e.to) && !first.has(e.to)) {
      first.set(e.to, i);
      queue.push(e.to);
    }
  });
  while (queue.length) {
    const id = queue.shift() as string;
    if (open(id)) return { type: 'choose', index: first.get(id) ?? 0 };
    for (const e of d.rooms[id]?.exits ?? [])
      if (dv.visited.includes(e.to) && !first.has(e.to) && e.to !== dv.room) {
        first.set(e.to, first.get(id) ?? 0);
        queue.push(e.to);
      }
  }
  return { type: 'escape' };
}

/** 역참·나루에서 떠날 곳: 못 가 본 권역을 먼저, 길과 도착지가 감당할 만할 때만 (없으면 null) */
function travelPick(s: GameState, c: Content, rng: Rng): number | null {
  const routes = routesFrom(s, c);
  if (!routes.length) return null;
  const p = s.player;
  const ok = routes
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => {
      const tile = tileAt(s.world, r.site.x, r.site.y);
      return (
        r.fare + 20 <= p.silver &&
        r.incident <= 0.4 &&
        dangerLevel(p, c, r.maxDanger) <= 1 &&
        !!tile &&
        dangerLevel(p, c, getRegion(c, tile.regionId).danger) === 0
      );
    });
  const fresh = ok.filter(({ r }) => !s.record.zones.includes(r.zoneId));
  if (fresh.length && rng.chance(0.7)) return rng.pick(fresh).i;
  if (ok.length && rng.chance(0.05)) return rng.pick(ok).i;
  return null;
}

/** 목적지 쪽으로 감당할 만한 칸만 골라 한 걸음 (없으면 null) */
function toward(
  s: GameState,
  c: Content,
  goal: { x: number; y: number },
  rng: Rng,
): Direction | null {
  const p = s.player;
  const now = steps(goal, p);
  if (now === 0) return null;
  const ok = DIRS.filter((d) => {
    const x = p.x + DELTA[d][0];
    const y = p.y + DELTA[d][1];
    const tile = tileAt(s.world, x, y);
    return (
      tile &&
      steps(goal, { x, y }) < now &&
      dangerLevel(p, c, getRegion(c, tile.regionId).danger) === 0
    );
  });
  return ok.length ? rng.pick(ok) : null;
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
        { type: 'news' },
        { type: 'chronicle' },
        { type: 'tourney' },
        { type: 'inn' },
        { type: 'rumor' },
        { type: 'shop' },
        { type: 'board' },
        { type: 'travel', index: rng.chance(0.3) ? null : rng.int(0, 3) },
        { type: 'map', list: false, zones: true },
        { type: 'enter', confirm: rng.chance(0.5) },
        { type: 'escape' },
        { type: 'breakthrough', confirm: rng.chance(0.5) },
        { type: 'heart', index: rng.chance(0.3) ? null : rng.int(0, 2) },
        { type: 'create', index: rng.chance(0.3) ? null : rng.int(0, 2) },
      ]);
    case 11:
      return rng.pick<Command>([
        { type: 'buy', index: rng.chance(0.2) ? null : rng.int(0, 4) },
        { type: 'accept', index: rng.chance(0.2) ? null : rng.int(0, 3) },
        { type: 'use', index: rng.chance(0.2) ? null : rng.int(0, 3) },
      ]);
    case 12:
      return rng.pick<Command>([
        { type: 'talk', index: rng.int(-1, 3) },
        { type: 'talk', index: rng.int(0, 2), topic: rng.pick(['rumor', 'request', 'secret']) },
        { type: 'apprentice', index: rng.int(-1, 3) },
        { type: 'master' },
        { type: 'recruit', index: rng.int(-1, 3), confirm: rng.chance(0.5) },
        { type: 'marry', index: rng.int(-1, 3), confirm: rng.chance(0.5) },
        { type: 'disciple', index: rng.int(-1, 3), confirm: rng.chance(0.5) },
        { type: 'teach', index: rng.int(-1, 3) },
        { type: 'dismiss', index: rng.int(-1, 2) },
        { type: 'companions' },
        { type: 'found', confirm: false, lead: true },
        {
          type: 'manage',
          action: rng.pick(['view', 'recruit', 'train', 'deploy', 'duel', 'declare'] as const),
        },
        { type: 'manage', action: 'dispatch', index: rng.int(-1, 3) },
        { type: 'manage', action: 'build', index: rng.int(-1, 3) },
        { type: 'manage', action: 'chief', index: rng.int(-1, 3) },
        { type: 'manage', action: 'dispatch', index: rng.int(-1, 3), members: [rng.int(-1, 3)] },
        {
          type: 'manage',
          action: rng.pick(['donate', 'withdraw'] as const),
          amount: rng.int(1, 50),
        },
        {
          type: 'trade',
          action: rng.pick(['view', 'buy', 'sell'] as const),
          index: rng.int(-1, 2),
          qty: rng.int(1, 4),
        },
      ]);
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
    case 7: {
      const index = rng.int(-1, 4);
      return rng.chance(0.25)
        ? { type: rng.pick(['attack', 'combo'] as const), index, target: rng.int(-1, 4) }
        : { type: rng.chance(0.15) ? 'combo' : 'attack', index };
    }
    case 8:
      return { type: 'defend' };
    default:
      return { type: 'flee' };
  }
}

/**
 * 봇의 공격: 진법이 서 있으면 진안을 노리고 깨는 계열에 무게를 둔다 (M16.4).
 * 동료가 살아 있고 내력이 넉넉하면 협공한다 (진법이 있으면 늘, 없으면 반쯤).
 */
function combatAttack(s: GameState, c: Content, rng: Rng): Command {
  const p = s.player;
  const combat = s.combat;
  const formation = activeFormation(c, combat);
  const eye = combat?.formation ? combat.enemies[combat.formation.eye] : undefined;
  const target = eye && eye.hp > 0 ? eye : combat ? firstEnemy(combat) : undefined;
  const targetIndex = combat && target ? combat.enemies.indexOf(target) : -1;
  const stance = target?.stance ?? null;
  const arts = attackArts(p, c);
  const score = (i: number) => {
    const a = arts[i];
    if (!a || a.art.internalCost > p.internalEnergy) return -1;
    const breaks = target === eye && formation?.breakStyle === a.art.style ? BOT_BREAK_WEIGHT : 1;
    return (
      a.art.power *
      (1 + a.stage * 0.12) *
      matchup(c, a.art.style, stance) *
      artMultiplier(p, c, a.art) *
      breaks
    );
  };
  let best = arts.length - 1;
  arts.forEach((_, i) => {
    if (score(i) > score(best)) best = i;
  });
  const partners = combat?.allies.slice(1).some((ally) => 'hp' in ally && ally.hp > 0) ?? false;
  const cost = (arts[best]?.art.internalCost ?? 0) + c.balance.combo.internalCost;
  const combo = partners && p.internalEnergy >= cost && (!!formation || rng.chance(0.5));
  const type = combo ? 'combo' : 'attack';
  if (combat && combat.enemies.length > 1 && targetIndex >= 0)
    return { type, index: best, target: targetIndex };
  return { type, index: best };
}

/** 진안을 깨는 계열 초식에 더하는 무게 */
const BOT_BREAK_WEIGHT = 1.5;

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
  /** 참이면 그 자리에서 멈춘다 (예: 100일째) */
  stop?: (s: GameState) => boolean,
): SimResult {
  const rng = new Rng(botSeed);
  let state = initial;
  let steps = 0;
  while (
    state.status !== 'dead' &&
    state.status !== 'ended' &&
    steps < maxSteps &&
    !stop?.(state)
  ) {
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
  // 옛 사문의 그늘: 가문의 문파가 전생의 사문이면 그쪽을 먼저
  const sects = pastSects(legacy);
  const home = sects.includes(FAMILY_SECT_ID) ? FAMILY_SECT_ID : sects[0];
  const gate = open.starts.find((st) => st.kind === 'hq');
  if (gate && home && rng.chance(0.25)) {
    ch.startId = gate.id;
    ch.startFactionId = home;
  }
  return ch;
}
