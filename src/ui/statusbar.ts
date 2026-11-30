import type { Content } from '../content/schema.js';
import { maxHp, maxInternal } from '../engine/character.js';
import { clockText } from '../engine/clock.js';
import type { GameState } from '../engine/state.js';
import { siteAt } from '../world/generate.js';
import { paint, type DisplayMode } from './display.js';

const LOW = 0.3;

/**
 * 입력 프롬프트 앞의 상태바. 색이 없어도 같은 정보가 글자로 전달된다.
 * reader 모드에서는 기호 없이 쉼표로 이어 읽기 쉽게 한다.
 */
export function statusBar(s: GameState, c: Content, mode: DisplayMode): string {
  const p = s.player;
  const hpMax = maxHp(p, c);
  const low = p.hp <= hpMax * LOW;
  const site = siteAt(s.world, p.x, p.y);
  const parts = [
    clockText(s.tick, c),
    `기혈 ${p.hp}/${hpMax}${low ? ' 위급' : ''}`,
    `내력 ${p.internalEnergy}/${maxInternal(p, c)}`,
    `은자 ${p.silver}`,
    ...(p.injury > 0 ? [`내상 ${p.injury}`] : []),
    ...(p.companions.length > 0 ? [`동료 ${p.companions.length}`] : []),
    ...(site ? [site.name] : []),
  ];
  const combat = s.status === 'combat' ? s.combat : null;
  const enemy = combat?.enemies[0];
  const tag =
    combat && enemy
      ? combat.enemies.length > 1
        ? `교전: 남은 적 ${combat.enemies.filter((fighter) => fighter.hp > 0).length}명`
        : `교전: ${enemy.snapshot.name} ${enemy.hp}/${enemy.snapshot.maxHp}`
      : s.status === 'event'
        ? '기연: 선택 대기'
        : s.delve
          ? '비경 안'
          : '';
  if (mode === 'reader') return `${[...parts, tag].filter(Boolean).join(', ')}. 명령> `;
  const hp = paint(mode, low ? ['bold', 'red'] : 'green', parts[1] ?? '');
  const body = [parts[0], hp, ...parts.slice(2)].join(' · ');
  const combatTag = tag ? ' ' + paint(mode, ['bold', 'red'], `${combat ? '⚔ ' : ''}${tag}`) : '';
  return `${paint(mode, 'cyan', '[')}${body}${paint(mode, 'cyan', ']')}${combatTag}> `;
}
