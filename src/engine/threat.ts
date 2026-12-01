/** 위협도: 난수 없이 기대값으로 한 번의 공방을 견주어 전투 시작 전에 위험을 알린다 (M8 공정성). */
import {
  foeChooseArt,
  hitChance,
  matchup,
  maxAttackDamage,
  type AttackInput,
} from './combat-math.js';
import type { Balance, Content, MartialArt, MartialStyle } from '../content/schema.js';
import { getArt } from '../content/lookup.js';
import { fighterLabel } from './combat-participants.js';
import { preparedSpecial, regularFoeArts } from './enemy-pattern.js';
import { formationMultiplier, rotationAttacker } from './formation.js';
import {
  armorValue,
  foeArmor,
  foeEvasion,
  foeWeaponBonus,
  attackArts,
  effectiveStats,
  evasion,
  artMultiplier,
  heartAffinity,
  heartArt,
  weaponBonus,
} from './character.js';
import type { CombatState, FighterState, Foe, Player } from './state.js';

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
  power = 1,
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
          multiplier: matchup(c, art.style, foeStance) * artMultiplier(p, c, art) * power,
          bonus: weaponBonus(p, c, art),
          armor: foeArmor(foe.gear, c),
        }) + expectedBleed(b, art, hit),
    }))
    .sort((x, y) => y.dpr - x.dpr || x.art.id.localeCompare(y.art.id));
  return swings[0] ?? null;
}

function foeSwing(
  p: Player,
  c: Content,
  foe: Foe,
  playerStance: MartialStyle | null,
  power: number,
): Swing {
  const b = c.balance;
  const me = effectiveStats(p, c);
  const art = foeChooseArt(foe.arts, foe.internalEnergy, playerStance, c);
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
        multiplier: matchup(c, art.style, playerStance) * power,
        armor: armorValue(p, c),
        bonus: foeWeaponBonus(foe.gear, c, art),
      }) + expectedBleed(b, art, hit),
  };
}

/**
 * 첫 몇 합의 예상 흐름: 내가 가장 센 초식을 펼치고, 상대는 그 자세를 보고 초식을 고르고,
 * 나는 다시 상대 자세에 맞춰 고른다. 상성·출혈·기절을 모두 반영한다.
 */
function expectedExchange(
  p: Player,
  foe: Foe,
  c: Content,
  formation?: CombatState['formation'],
): { mine: Swing | null; theirs: Swing } {
  const playerPower = formationMultiplier(formation, 'ally');
  const opening = playerSwing(p, c, foe, null, playerPower);
  const theirs = foeSwing(
    p,
    c,
    foe,
    opening?.art.style ?? null,
    formationMultiplier(formation, 'enemy'),
  );
  return { mine: playerSwing(p, c, foe, theirs.art.style, playerPower) ?? opening, theirs };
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
  return threatLevel(threatRatio(p, foe, c));
}

function threatLevel(ratio: number): Threat {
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
  const specialArts = foe.phases?.flatMap(({ special }) => (special ? [special.artId] : [])) ?? [];
  const effects = [
    ...new Set(
      [...regularFoeArts(foe), ...specialArts].flatMap((id) => {
        const fx = getArt(c, id).onHit;
        return fx ? [EFFECT_WORD[fx.status]] : [];
      }),
    ),
  ];
  const notes: string[] = [];
  if (foe.phases) notes.push('상대는 기혈에 따라 초식을 바꾼다.');
  if (specialArts.length) notes.push('큰 초식은 한 라운드 전에 예고한다.');
  if (effects.length) notes.push(`상대의 수법에 ${effects.join('·')}이(가) 실려 있다.`);
  const { mine, theirs } = expectedExchange(p, foe, c);
  const myStyle = mine?.art.style;
  if (myStyle && matchup(c, theirs.art.style, myStyle) > 1)
    notes.push(`상대의 ${theirs.art.style}은(는) 나의 ${myStyle}을(를) 누르는 상극이다.`);
  if (mine) {
    const aff = heartAffinity(p, c, mine.art);
    const heart = heartArt(p, c);
    if (heart && aff === 'match')
      notes.push(`${mine.art.name}은(는) 운용하는 ${heart.name}과(와) 성질이 같아 힘이 더 실린다.`);
    if (heart && aff === 'clash')
      notes.push(
        `${mine.art.name}은(는) 운용하는 ${heart.name}과(와) 상극이라 힘이 덜 실리고 펼칠 때마다 내상 위험이 있다.`,
      );
  }
  if (effects.includes('내상')) notes.push('내상은 싸움이 끝나도 남는다.');
  return notes;
}

/** 무리가 한 라운드에 주인공에게 몰아칠 수 있는 최악의 피해와 내상. */
function worstStrike(
  p: Player,
  c: Content,
  enemy: FighterState,
  stances: (MartialStyle | null)[],
  power: number,
  round: number,
) {
  const foe = enemy.snapshot;
  const defender = effectiveStats(p, c);
  const defenderEvasion = evasion(p, c);
  const armor = armorValue(p, c);
  let damage = 0;
  let bleed = 0;
  let injury = 0;
  const arts = new Set([...regularFoeArts(foe), 'bare_hand']);
  const special = preparedSpecial(enemy, round);
  if (special) arts.add(special.artId);
  for (const id of arts) {
    const art = getArt(c, id);
    if (art.power <= 0 || art.internalCost > enemy.internalEnergy) continue;
    const specialPower = special?.artId === id ? special.powerMultiplier : 1;
    damage = Math.max(
      damage,
      maxAttackDamage(c.balance, {
        attacker: foe.stats,
        defender,
        defenderEvasion,
        art,
        stage: foe.artStage,
        defending: false,
        multiplier:
          Math.max(1, ...stances.map((stance) => matchup(c, art.style, stance))) *
          power *
          specialPower,
        armor,
        bonus: foeWeaponBonus(foe.gear, c, art),
      }),
    );
    if (art.onHit?.status === 'bleed') bleed = Math.max(bleed, art.onHit.power);
    if (art.onHit?.status === 'injury') injury = Math.max(injury, art.onHit.power);
  }
  return { damage, bleed, injury };
}

/** 동료가 공격을 막지 못하고 차륜진이 풀려 적이 몰아치는 경우까지 보수적으로 잰다. */
export function assessCombatThreat(p: Player, combat: CombatState, c: Content): Threat {
  if (combat.enemies.length === 1) return assessThreat(p, combat.enemies[0].snapshot, c);
  const stances = [combat.allies[0].stance, ...attackArts(p, c).map(({ art }) => art.style)];
  let damage = 0;
  let bleed = combat.allies[0].status.bleedDmg;
  let injury = 0;
  let incoming = 0;
  let turns = 0;
  let actionChance = 1;
  const enemyPower = formationMultiplier(combat.formation, 'enemy');
  for (const enemy of combat.enemies) {
    if (enemy.hp <= 0) continue;
    const peak = worstStrike(p, c, enemy, stances, enemyPower, combat.round);
    damage += peak.damage;
    bleed = Math.max(bleed, peak.bleed);
    injury += peak.injury;
    const { mine, theirs } = expectedExchange(
      p,
      { ...enemy.snapshot, internalEnergy: enemy.internalEnergy },
      c,
      combat.formation,
    );
    if (!mine) return 'deadly';
    incoming += theirs.dpr;
    actionChance *= 1 - theirs.stun;
    turns += enemy.hp / Math.max(0.01, mine.dpr);
  }
  if (damage + bleed >= p.hp || p.injury + injury >= c.balance.injuryMax) return 'deadly';
  return threatLevel((turns * incoming) / (Math.max(1, p.hp) * Math.max(0.01, actionChance)));
}

const GROUP_THREAT: Record<Threat, string> = {
  trivial: '낮음',
  even: '보통',
  dangerous: '위태로움. 방심하면 목숨이 위태롭다.',
  deadly: '감당할 수 없는 무리다. 목숨이 위태롭다. 도주를 고려하라.',
};

export function groupWarning(p: Player, combat: CombatState, c: Content): string {
  const alive = combat.enemies.filter((enemy) => enemy.hp > 0).length;
  const front = rotationAttacker(combat);
  const actions = front
    ? `지금은 ${fighterLabel(combat, front)}이(가) 나선다. 진이 깨지면 남은 적은 같은 라운드에 각각 공격할 수 있다.`
    : `적 ${alive}명은 같은 라운드에 각각 공격할 수 있다.`;
  return `⚠ 무리 위협도: ${GROUP_THREAT[assessCombatThreat(p, combat, c)]} ${actions}`;
}
