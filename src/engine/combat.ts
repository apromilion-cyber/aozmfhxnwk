import type {
  Balance,
  Content,
  Enemy,
  MartialArt,
  MartialStyle,
  Stats,
} from '../content/schema.js';
import { getArt, getRegion } from '../content/lookup.js';
import type { Rng } from '../core/rng.js';
import { siteAt, tileAt } from '../world/generate.js';
import {
  armorValue,
  foeArmor,
  foeEvasion,
  foeWeaponBonus,
  attackArts,
  effectiveStats,
  evasion,
  maxHp,
  maxInternal,
  synergyMultiplier,
  weaponBonus,
} from './character.js';
import type { Ctx } from './context.js';
import { gainArtExp, gainExp } from './growth.js';
import { boutLost, boutWon } from './events.js';
import { checkBounty } from './quests.js';
import { onFoeDefeated } from './reputation.js';
import { addInjury } from './injury.js';
import { dropFoeGear } from './equipment.js';
import { avengeGrave } from './legends.js';
import { onMasterKill } from './master.js';
import { dropFragment } from './manuals.js';
import { addRumor } from './rumor.js';
import { onSectKill } from './sect.js';
import { noStatus, type CombatState, type CombatStatus, type Foe, type Player } from './state.js';

export interface AttackInput {
  attacker: Stats;
  defender: Stats;
  defenderEvasion: number;
  art: MartialArt;
  stage: number;
  defending: boolean;
  /** 상성·연계 배율 (기본 1) */
  multiplier?: number;
  /** 무기 고정 피해 (배율 전에 더한다) */
  bonus?: number;
  /** 방어구 고정 감쇄 */
  armor?: number;
}

export interface AttackOutcome {
  hit: boolean;
  crit: boolean;
  damage: number;
}

export function hitChance(
  b: Balance,
  attacker: Stats,
  defender: Stats,
  defEvasion: number,
): number {
  const p = b.baseHitChance + (attacker.agi - defender.agi) * b.hitPerAgiDiff - defEvasion;
  return Math.max(b.minHitChance, Math.min(b.maxHitChance, p));
}

/** 공격 1회 판정. 순수 함수 (난수는 인자로 받은 rng 에서만). */
export function resolveAttack(b: Balance, rng: Rng, input: AttackInput): AttackOutcome {
  const { attacker, defender, art, stage } = input;
  if (!rng.chance(hitChance(b, attacker, defender, input.defenderEvasion))) {
    return { hit: false, crit: false, damage: 0 };
  }
  const crit = rng.chance(b.critChance);
  const variance = 1 + (rng.next() * 2 - 1) * b.damageVariance;
  let dmg =
    (art.power * (1 + stage * b.artStageDamageBonus) + attacker.str + (input.bonus ?? 0)) *
    variance;
  dmg *= input.multiplier ?? 1;
  dmg -= defender.con * b.defenseReductionPerCon + (input.armor ?? 0);
  if (crit) dmg *= b.critMultiplier;
  if (input.defending) dmg *= b.defendDamageMultiplier;
  return { hit: true, crit, damage: Math.max(1, Math.round(dmg)) };
}

/**
 * 계열 상성 배율. 상대의 현재 자세(마지막으로 펼친 계열)를 깨뜨리면 강해지고,
 * 상대 자세가 내 계열을 깨뜨리는 상극이면 약해진다.
 */
export function matchup(c: Content, attack: MartialStyle, stance: MartialStyle | null): number {
  if (!stance) return 1;
  if (c.styleMatchups[attack]?.includes(stance)) return c.balance.counterMultiplier;
  if (c.styleMatchups[stance]?.includes(attack)) return c.balance.counteredMultiplier;
  return 1;
}

/** 데이터 정의 적을 전투 상대 스냅샷으로 */
export function enemyFoe(enemy: Enemy): Foe {
  return {
    name: enemy.name,
    description: enemy.description,
    stats: enemy.stats,
    maxHp: enemy.hp,
    internalEnergy: enemy.internalEnergy,
    arts: enemy.arts,
    artStage: enemy.artStage,
    exp: enemy.exp,
    silver: enemy.silver,
    factionId: enemy.factionId ?? null,
    npcId: null,
    gear: [...enemy.gear],
  };
}

/** 기대 피해량 (난수 없이 평균값). 위협도 판정용. */
function expectedDamage(b: Balance, input: AttackInput): number {
  const { attacker, defender, art, stage } = input;
  const hit = hitChance(b, attacker, defender, input.defenderEvasion);
  const raw =
    (art.power * (1 + stage * b.artStageDamageBonus) + attacker.str + (input.bonus ?? 0)) *
    (input.multiplier ?? 1);
  const dmg = Math.max(1, raw - defender.con * b.defenseReductionPerCon - (input.armor ?? 0));
  return hit * dmg * (1 + b.critChance * (b.critMultiplier - 1));
}

export type Threat = 'trivial' | 'even' | 'dangerous' | 'deadly';

/** 출혈의 라운드당 기대 피해: 자주 맞힐수록 출혈이 끊이지 않는다 (겹치지 않고 갱신된다) */
function expectedBleed(b: Balance, art: MartialArt, hit: number): number {
  const fx = art.onHit;
  if (fx?.status !== 'bleed') return 0;
  return fx.power * Math.min(1, hit * fx.chance * b.bleedRounds);
}

/** 이 초식이 상대를 기절시켜 다음 행동을 빼앗을 확률 */
function stunChance(art: MartialArt, hit: number): number {
  return art.onHit?.status === 'stun' ? hit * art.onHit.chance : 0;
}

interface Swing {
  art: MartialArt;
  /** 라운드당 기대 피해 (출혈 포함) */
  dpr: number;
  /** 상대를 기절시킬 확률 */
  stun: number;
}

function playerSwing(
  p: Player,
  c: Content,
  foe: Foe,
  foeStance: MartialStyle | null,
): Swing | null {
  const b = c.balance;
  const me = effectiveStats(p, c);
  const hit = hitChance(b, me, foe.stats, foeEvasion(foe.gear, c));
  const swings = attackArts(p, c)
    .filter(({ art }) => art.internalCost <= p.internalEnergy)
    .map(({ art, stage }) => ({
      art,
      stun: stunChance(art, hit),
      dpr:
        expectedDamage(b, {
          attacker: me,
          defender: foe.stats,
          defenderEvasion: foeEvasion(foe.gear, c),
          art,
          stage,
          defending: false,
          multiplier: matchup(c, art.style, foeStance) * synergyMultiplier(p, c, art),
          bonus: weaponBonus(p, c, art),
          armor: foeArmor(foe.gear, c),
        }) + expectedBleed(b, art, hit),
    }))
    .sort((x, y) => y.dpr - x.dpr || x.art.id.localeCompare(y.art.id));
  return swings[0] ?? null;
}

function foeSwing(p: Player, c: Content, foe: Foe, playerStance: MartialStyle | null): Swing {
  const b = c.balance;
  const me = effectiveStats(p, c);
  const art = foeChooseArt(foe, foe.internalEnergy, playerStance, c);
  const hit = hitChance(b, foe.stats, me, evasion(p, c));
  return {
    art,
    stun: stunChance(art, hit),
    dpr:
      expectedDamage(b, {
        attacker: foe.stats,
        defender: me,
        defenderEvasion: evasion(p, c),
        art,
        stage: foe.artStage,
        defending: false,
        multiplier: matchup(c, art.style, playerStance),
        armor: armorValue(p, c),
        bonus: foeWeaponBonus(foe.gear, c, art),
      }) + expectedBleed(b, art, hit),
  };
}

/**
 * 첫 몇 합의 예상 흐름: 내가 가장 센 초식을 펼치고, 상대는 그 자세를 보고 초식을 고르고,
 * 나는 다시 상대 자세에 맞춰 고른다. 상성·출혈·기절을 모두 반영한다.
 */
function expectedExchange(p: Player, foe: Foe, c: Content): { mine: Swing | null; theirs: Swing } {
  const opening = playerSwing(p, c, foe, null);
  const theirs = foeSwing(p, c, foe, opening?.art.style ?? null);
  return { mine: playerSwing(p, c, foe, theirs.art.style) ?? opening, theirs };
}

/**
 * 위협 비율: (내가 적을 쓰러뜨리는 데 걸리는 턴) / (적이 나를 쓰러뜨리는 데 걸리는 턴).
 * 기절당하는 만큼 내 차례가 줄어든다. 클수록 위험하다.
 */
export function threatRatio(p: Player, foe: Foe, c: Content): number {
  const { mine, theirs } = expectedExchange(p, foe, c);
  if (!mine) return Infinity;
  const myDpr = Math.max(0.01, mine.dpr * (1 - theirs.stun));
  const theirDpr = Math.max(0.01, theirs.dpr * (1 - mine.stun));
  return foe.maxHp / myDpr / (Math.max(1, p.hp) / theirDpr);
}

/** 위협도: 공정한 죽음(RULES 5.3)을 위해 전투 시작 시 플레이어에게 알린다. */
export function assessThreat(p: Player, foe: Foe, c: Content): Threat {
  const ratio = threatRatio(p, foe, c);
  if (ratio < 0.5) return 'trivial';
  if (ratio < 1.2) return 'even';
  if (ratio < 2.5) return 'dangerous';
  return 'deadly';
}

const EFFECT_WORD = { bleed: '출혈', stun: '기절', injury: '내상' } as const;

/**
 * 전투 시작 시 위협도 아래에 붙는 귀띔: 상대 수법의 부가 효과와 상성.
 * 위협도 숫자만으로는 알 수 없는 "왜 위험한가"를 글자로 알린다.
 */
export function threatNotes(p: Player, foe: Foe, c: Content): string[] {
  const effects = [
    ...new Set(
      foe.arts.flatMap((id) => {
        const fx = getArt(c, id).onHit;
        return fx ? [EFFECT_WORD[fx.status]] : [];
      }),
    ),
  ];
  const notes: string[] = [];
  if (effects.length) notes.push(`상대의 수법에 ${effects.join('·')}이(가) 실려 있다.`);
  const { mine, theirs } = expectedExchange(p, foe, c);
  const myStyle = mine?.art.style;
  if (myStyle && matchup(c, theirs.art.style, myStyle) > 1)
    notes.push(`상대의 ${theirs.art.style}은(는) 나의 ${myStyle}을(를) 누르는 상극이다.`);
  if (effects.includes('내상')) notes.push('내상은 싸움이 끝나도 남는다.');
  return notes;
}

/** 서술 분기 기준 (수치 밸런스가 아니라 묘사용 문턱) */
const HEAVY_HIT = 0.25; // 최대 기혈의 25% 이상이면 강타
const LOW_HP = 0.3; // 최대 기혈의 30% 이하면 빈사

const THREAT_TEXT: Record<Threat, string> = {
  trivial: '상대의 기세가 약하다. 어렵지 않게 제압할 수 있겠다.',
  even: '팽팽한 기세가 맞부딪힌다. 해볼 만한 상대다.',
  dangerous: '상대의 기세가 심상치 않다. 방심하면 목숨이 위태롭다.',
  deadly: '숨이 막힐 듯한 살기! 지금의 나로서는 감당할 수 없는 상대다. 도주를 고려하라.',
};

/** 생애 수정자(천겁 등)에 따른 적 강화 배율 */
export function foeScale(ctx: Ctx): number {
  return ctx.s.run.modifiers.reduce(
    (m, id) => m * (ctx.c.legacy.modifiers.find((x) => x.id === id)?.foeScale ?? 1),
    1,
  );
}

function scaleFoe(foe: Foe, k: number): Foe {
  if (k === 1) return foe;
  return {
    ...foe,
    maxHp: Math.round(foe.maxHp * k),
    stats: { ...foe.stats, str: Math.round(foe.stats.str * k) },
  };
}

export function startCombat(ctx: Ctx, rawFoe: Foe): void {
  const foe = scaleFoe(rawFoe, foeScale(ctx));
  ctx.s.status = 'combat';
  ctx.s.combat = {
    foe,
    hp: foe.maxHp,
    internalEnergy: foe.internalEnergy,
    round: 1,
    playerStance: null,
    foeStance: null,
    playerStatus: noStatus(),
    foeStatus: noStatus(),
    bout: null,
    revenge: null,
  };
  ctx.say(
    `⚔ 【${foe.name}】 — ${foe.description}`,
    `  ${THREAT_TEXT[assessThreat(ctx.s.player, foe, ctx.c)]}`,
    ...threatNotes(ctx.s.player, foe, ctx.c).map((n) => `  · ${n}`),
    ...combatMenu(ctx.s.player, ctx.c, ctx.s.combat),
  );
}

const MARK = (m: number) => (m > 1 ? '▲' : m < 1 ? '▼' : '');

export function combatMenu(p: Player, c: Content, combat: CombatState | null = null): string[] {
  const stance = combat?.foeStance ?? null;
  const arts = attackArts(p, c)
    .map(
      ({ art, stage }, i) =>
        `${i + 1}.${art.name}${MARK(matchup(c, art.style, stance))}(${art.style} ${stage}성, 내력 ${art.internalCost})`,
    )
    .join('  ');
  const lines = [`초식: ${arts}`];
  if (stance) lines.push(`상대 자세: ${stance} (▲ 상극으로 깨뜨림 · ▼ 상대 자세에 막힘)`);
  lines.push('명령: 공격 [번호](a) · 방어(d) · 도주(f) · 사용 [번호](u) · 상태(st)');
  return lines;
}

/** 적의 초식 선택: 쓸 수 있는 것 중 (위력 × 상성)이 가장 큰 것. 동점이면 id 순. */
function foeChooseArt(
  foe: Foe,
  internal: number,
  playerStance: MartialStyle | null,
  c: Content,
): MartialArt {
  const scored = foe.arts
    .map((id) => getArt(c, id))
    .filter((a) => a.internalCost <= internal && a.power > 0)
    .map((a) => ({ a, score: a.power * matchup(c, a.style, playerStance) }))
    .sort((x, y) => y.score - x.score || x.a.id.localeCompare(y.a.id));
  return scored[0]?.a ?? getArt(c, 'bare_hand');
}

/** 상극/피상극 서술 */
function narrateMatchup(
  ctx: Ctx,
  m: number,
  vars: { art: string; target: string; stance: string | null },
): void {
  if (!vars.stance || m === 1) return;
  ctx.narrate(m > 1 ? 'counter' : 'countered', { ...vars, stance: vars.stance });
}

/** 적중 부가 효과를 상대 상태에 건다. 대상이 플레이어면 내상은 영구 피해로 남는다. */
function applyOnHit(
  ctx: Ctx,
  art: MartialArt,
  target: { name: string; status: CombatStatus; isPlayer: boolean },
): boolean {
  const fx = art.onHit;
  if (!fx || !ctx.rng('combat').chance(fx.chance)) return false;
  switch (fx.status) {
    case 'bleed':
      target.status.bleed = ctx.c.balance.bleedRounds;
      target.status.bleedDmg = Math.max(target.status.bleedDmg, fx.power);
      return false;
    case 'stun':
      target.status.stunned = true;
      ctx.narrate('stun', { target: target.name });
      return false;
    case 'injury': {
      if (!target.isPlayer) {
        const combat = ctx.s.combat;
        if (combat) combat.internalEnergy = Math.max(0, combat.internalEnergy - fx.power * 2);
        ctx.say(`${target.name}의 내력이 흐트러진다.`);
        return false;
      }
      ctx.narrate('injuryInflicted', { dmg: fx.power });
      return addInjury(ctx, fx.power, ctx.s.combat?.foe.name ?? '내상');
    }
  }
}

/** 기절한 쪽은 이번 행동을 잃는다. 잃었으면 true. */
function consumeStun(ctx: Ctx, status: CombatStatus, name: string): boolean {
  if (!status.stunned) return false;
  status.stunned = false;
  ctx.narrate('stunned', { target: name });
  return true;
}

/**
 * 플레이어가 기절해 있으면 행동을 잃고 상대 차례로 넘어간다.
 * 호출자(step)는 true 를 받으면 명령을 처리하지 않는다.
 */
export function playerStunned(ctx: Ctx): boolean {
  const combat = ctx.s.combat;
  if (!combat || !consumeStun(ctx, combat.playerStatus, ctx.s.player.name)) return false;
  foeTurn(ctx, false);
  return true;
}

/** 상대의 차례. 플레이어가 쓰러지면 true. */
export function foeTurn(ctx: Ctx, defending: boolean): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const foe = combat.foe;
  const p = ctx.s.player;
  if (!consumeStun(ctx, combat.foeStatus, foe.name)) {
    const art = foeChooseArt(foe, combat.internalEnergy, combat.playerStance, ctx.c);
    combat.internalEnergy -= art.internalCost;
    const m = matchup(ctx.c, art.style, combat.playerStance);
    combat.foeStance = art.style;
    const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
      attacker: foe.stats,
      defender: effectiveStats(p, ctx.c),
      defenderEvasion: evasion(p, ctx.c),
      art,
      stage: foe.artStage,
      defending,
      multiplier: m,
      armor: armorValue(p, ctx.c),
      bonus: foeWeaponBonus(foe.gear, ctx.c, art),
    });
    const max = maxHp(p, ctx.c);
    const after = p.hp - out.damage;
    const vars = {
      attacker: foe.name,
      art: art.name,
      dmg: out.damage,
      style: art.style,
      heavy: out.damage >= max * HEAVY_HIT,
      low: after > 0 && after <= max * LOW_HP,
      lethal: after <= 0,
      defending,
    };
    if (!out.hit) ctx.narrate('enemyMiss', vars);
    else {
      narrateMatchup(ctx, m, { art: art.name, target: p.name, stance: combat.playerStance });
      ctx.narrate(out.crit ? 'enemyCrit' : 'enemyHit', vars);
      p.hp = Math.max(0, p.hp - out.damage);
      if (
        p.hp > 0 &&
        applyOnHit(ctx, art, { name: p.name, status: combat.playerStatus, isPlayer: true })
      )
        return true; // 내상으로 절명
    }
  }
  combat.round += 1;
  if (p.hp <= 0) return playerDies(ctx, foe.name);
  return endOfRound(ctx);
}

function playerDies(ctx: Ctx, cause: string): true {
  const bout = ctx.s.combat?.bout;
  if (bout) {
    boutLost(ctx, bout, false);
    return true;
  }
  ctx.narrate('death');
  const combat = ctx.s.combat;
  ctx.s.status = 'dead';
  ctx.s.event = null;
  ctx.s.record.causeOfDeath = cause;
  const foe = combat?.foe;
  if (foe) ctx.s.record.killer = { ...foe, npcId: null, factionId: null };
  ctx.s.combat = null;
  return true;
}

/** 라운드 끝: 출혈 피해. 플레이어가 쓰러지면 true. */
function endOfRound(ctx: Ctx): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const p = ctx.s.player;
  const bleed = (status: CombatStatus): number => {
    if (status.bleed <= 0) return 0;
    status.bleed -= 1;
    const dmg = status.bleedDmg;
    if (status.bleed === 0) status.bleedDmg = 0;
    return dmg;
  };
  const foeBleed = bleed(combat.foeStatus);
  if (foeBleed > 0) {
    ctx.narrate('bleed', { target: combat.foe.name, dmg: foeBleed });
    combat.hp = Math.max(0, combat.hp - foeBleed);
    if (combat.hp <= 0) {
      victory(ctx, combat.foe);
      return false;
    }
  }
  const myBleed = bleed(combat.playerStatus);
  if (myBleed > 0) {
    ctx.narrate('bleed', { target: p.name, dmg: myBleed });
    p.hp = Math.max(0, p.hp - myBleed);
    if (p.hp <= 0) return playerDies(ctx, `${combat.foe.name}에게 입은 상처`);
  }
  const tags = [
    combat.foeStance ? `상대 자세 ${combat.foeStance}` : '',
    combat.foeStatus.bleed > 0 ? '상대 출혈' : '',
    combat.playerStatus.bleed > 0 ? '나 출혈' : '',
    combat.foeStatus.stunned ? '상대 기절' : '',
    combat.playerStatus.stunned ? '나 기절' : '',
  ].filter(Boolean);
  ctx.say(
    `  ─ 【${combat.foe.name}】 기혈 ${combat.hp}/${combat.foe.maxHp} · 나 ${p.hp}${tags.length ? ` · ${tags.join(' · ')}` : ''}`,
  );
  return false;
}

function placeName(ctx: Ctx): string {
  const { x, y } = ctx.s.player;
  const site = siteAt(ctx.s.world, x, y);
  const t = tileAt(ctx.s.world, x, y);
  return site?.name ?? (t ? getRegion(ctx.c, t.regionId).name : '어딘가');
}

function victory(ctx: Ctx, foe: Foe): void {
  const r = ctx.rng('combat');
  const silver = r.int(foe.silver[0], Math.max(foe.silver[0], foe.silver[1]));
  const p = ctx.s.player;
  ctx.narrate('victory', {
    target: foe.name,
    quick: (ctx.s.combat?.round ?? 0) <= 1,
    close: p.hp <= maxHp(p, ctx.c) * LOW_HP,
    named: !!foe.npcId,
  });
  const bout = ctx.s.combat?.bout;
  const revenge = ctx.s.combat?.revenge ?? null;
  ctx.s.status = 'exploring';
  ctx.s.combat = null;
  if (bout) {
    // 무림대회 비무: 상대는 죽지 않고, 전리품·평판 변화도 없다
    gainExp(ctx, foe.exp);
    return boutWon(ctx, bout, foe);
  }
  ctx.s.record.kills += 1;
  ctx.s.player.silver += silver;
  ctx.say(`무공 수위 +${foe.exp}${silver > 0 ? ` · 은자 ${silver}냥을 챙겼다.` : ''}`);
  if (foe.npcId) {
    const npc = ctx.s.npcs.find((n) => n.id === foe.npcId);
    if (npc) {
      npc.alive = false;
      npc.gear = []; // 장비는 이긴 사람 몫
    }
    onMasterKill(ctx, foe.npcId);
    addRumor(
      ctx,
      ctx.worldText('playerKill', {
        victim: foe.name,
        player: ctx.s.player.name,
        place: placeName(ctx),
      }),
      2,
    );
    checkBounty(ctx, foe.npcId);
    dropFragment(ctx, foe);
  }
  dropFoeGear(ctx, foe);
  onFoeDefeated(ctx, foe);
  onSectKill(ctx, foe);
  gainExp(ctx, foe.exp);
  if (revenge !== null) avengeGrave(ctx, revenge);
}

export function playerAttack(ctx: Ctx, index: number): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const p = ctx.s.player;
  const choice = attackArts(p, ctx.c)[index];
  if (!choice) {
    ctx.say('그런 초식은 없다.', ...combatMenu(p, ctx.c, combat));
    return;
  }
  const { art, stage } = choice;
  if (p.internalEnergy < art.internalCost) {
    ctx.say(
      `내력이 부족해 ${art.name}을(를) 펼칠 수 없다. (내력 ${p.internalEnergy}/${art.internalCost})`,
    );
    return; // 턴 소모 없음
  }
  p.internalEnergy -= art.internalCost;
  const foe = combat.foe;
  const m = matchup(ctx.c, art.style, combat.foeStance);
  combat.playerStance = art.style;
  const out = resolveAttack(ctx.c.balance, ctx.rng('combat'), {
    attacker: effectiveStats(p, ctx.c),
    defender: foe.stats,
    defenderEvasion: foeEvasion(foe.gear, ctx.c),
    art,
    stage,
    defending: false,
    multiplier: m * synergyMultiplier(p, ctx.c, art),
    bonus: weaponBonus(p, ctx.c, art),
    armor: foeArmor(foe.gear, ctx.c),
  });
  const after = combat.hp - out.damage;
  const vars = {
    art: art.name,
    target: foe.name,
    dmg: out.damage,
    style: art.style,
    heavy: out.damage >= foe.maxHp * HEAVY_HIT,
    low: after > 0 && after <= foe.maxHp * LOW_HP,
    lethal: after <= 0,
    first: combat.round <= 1,
  };
  if (!out.hit) ctx.narrate('playerMiss', vars);
  else {
    narrateMatchup(ctx, m, { art: art.name, target: foe.name, stance: combat.foeStance });
    ctx.narrate(out.crit ? 'playerCrit' : 'playerHit', vars);
    combat.hp = Math.max(0, combat.hp - out.damage);
    if (combat.hp > 0)
      applyOnHit(ctx, art, { name: foe.name, status: combat.foeStatus, isPlayer: false });
  }
  gainArtExp(ctx, art.id, ctx.c.balance.combatArtExp);
  if (combat.hp <= 0) return victory(ctx, foe);
  foeTurn(ctx, false);
}

export function playerDefend(ctx: Ctx): void {
  const p = ctx.s.player;
  ctx.narrate('defend', { low: p.hp <= maxHp(p, ctx.c) * LOW_HP });
  p.internalEnergy = Math.min(
    maxInternal(p, ctx.c),
    p.internalEnergy + ctx.c.balance.defendInternalRegen,
  );
  foeTurn(ctx, true);
}

export function playerFlee(ctx: Ctx): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  if (combat.bout) return boutLost(ctx, combat.bout, true);
  const b = ctx.c.balance;
  const agiDiff = effectiveStats(ctx.s.player, ctx.c).agi - combat.foe.stats.agi;
  const chance = Math.max(0.05, Math.min(0.95, b.fleeBaseChance + agiDiff * b.fleePerAgiDiff));
  if (ctx.rng('combat').chance(chance)) {
    const p = ctx.s.player;
    ctx.narrate('fleeSuccess', { low: p.hp <= maxHp(p, ctx.c) * LOW_HP });
    ctx.s.status = 'exploring';
    ctx.s.combat = null;
    ctx.s.event = null; // 기연에서 벌어진 싸움이었다면 인연도 거기까지
    return;
  }
  ctx.narrate('fleeFail', { attacker: combat.foe.name });
  foeTurn(ctx, false);
}
