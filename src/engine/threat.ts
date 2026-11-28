/** 위협도: 난수 없이 기대값으로 한 번의 공방을 견주어 전투 시작 전에 위험을 알린다 (M8 공정성). */
import { foeChooseArt, hitChance, matchup, type AttackInput } from './combat-math.js';
import type { Balance, Content, MartialArt, MartialStyle } from '../content/schema.js';
import { getArt } from '../content/lookup.js';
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
import { type Foe, type Player } from './state.js';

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
          multiplier: matchup(c, art.style, foeStance) * artMultiplier(p, c, art),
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
