/** 전투의 끝: 라운드 정리(출혈), 패배(사망·비무 탈락), 승리(전리품·평판·소문). `combat.ts`에서 분리. */
import { getRegion } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';
import { maxHp } from './character.js';
import { companionFalls } from './companions.js';
import type { Ctx } from './context.js';
import { gainExp, gainInsight } from './growth.js';
import { assessThreat, groupWarning } from './threat.js';
import { fighterLabel, groupRoster, isGroupCombat } from './combat-participants.js';
import { boutLost, boutWon } from './events.js';
import { duelWon } from './sect-war.js';
import { formationEndOfRound, formationLines, onEnemyDown } from './formation.js';
import { checkBounty, completeQuest } from './quests.js';
import { onFoeDefeated } from './reputation.js';
import { dropFoeGear } from './equipment.js';
import { avengeGrave } from './legends.js';
import { onMasterKill } from './master.js';
import { dropFragment } from './manuals.js';
import { spreadFromSlain } from './bonds.js';
import { addRumor } from './rumor.js';
import { onSectKill } from './sect.js';
import type { CombatStatus, FighterState, Foe } from './state.js';

/** 서술 분기 기준 (수치 밸런스가 아니라 묘사용 문턱) */
export const HEAVY_HIT = 0.25; // 최대 기혈의 25% 이상이면 강타
export const LOW_HP = 0.3; // 최대 기혈의 30% 이하면 빈사

export function playerDies(ctx: Ctx, cause: string, foe?: Foe): true {
  const bout = ctx.s.combat?.bout;
  if (bout) {
    boutLost(ctx, bout, false);
    return true;
  }
  ctx.narrate('death');
  ctx.s.status = 'dead';
  ctx.s.event = null;
  ctx.s.record.causeOfDeath = cause;
  if (foe) ctx.s.record.killer = { ...foe, npcId: null, factionId: null };
  ctx.s.combat = null;
  return true;
}

function bleedDamage(status: CombatStatus): number {
  if (status.bleed <= 0) return 0;
  status.bleed -= 1;
  const dmg = status.bleedDmg;
  if (status.bleed === 0) status.bleedDmg = 0;
  return dmg;
}

/** 라운드 끝: 출혈 피해. 플레이어가 쓰러지면 true. */
export function endOfRound(ctx: Ctx): boolean {
  const combat = ctx.s.combat;
  if (!combat) return false;
  const p = ctx.s.player;
  const player = combat.allies[0];
  const [enemy] = combat.enemies;
  const [, ...allies] = combat.allies;
  for (const foe of combat.enemies) {
    if (foe.hp <= 0) continue;
    const dmg = bleedDamage(foe.status);
    if (dmg <= 0) continue;
    ctx.narrate('bleed', { target: fighterLabel(combat, foe), dmg });
    foe.hp = Math.max(0, foe.hp - dmg);
    if (foe.hp <= 0) defeatEnemy(ctx, foe);
    if (!ctx.s.combat) return false;
  }
  for (const ally of allies) {
    if (ally.hp <= 0) continue;
    const dmg = bleedDamage(ally.status);
    if (dmg <= 0) continue;
    ctx.narrate('bleed', { target: fighterLabel(combat, ally), dmg });
    ally.hp = Math.max(0, ally.hp - dmg);
    if (ally.hp <= 0) companionFalls(ctx, ally);
  }
  const myBleed = bleedDamage(player.status);
  if (myBleed > 0) {
    ctx.narrate('bleed', { target: p.name, dmg: myBleed });
    p.hp = Math.max(0, p.hp - myBleed);
    if (p.hp <= 0) {
      const source = combat.enemies[combat.playerBleedFrom ?? 0]?.snapshot;
      const cause = source ? `${source.name}에게 입은 상처` : '출혈';
      return playerDies(ctx, cause, source);
    }
  }
  if (player.status.bleed === 0) delete combat.playerBleedFrom;
  formationEndOfRound(ctx, combat);
  if (isGroupCombat(combat)) {
    const myStatus = [
      `나 기혈 ${p.hp}/${maxHp(p, ctx.c)}`,
      player.status.bleed ? '출혈' : '',
      player.status.stunned ? '기절' : '',
    ].filter(Boolean);
    ctx.say(...groupRoster(combat), myStatus.join(' · '));
    if (combat.enemies.length > 1) ctx.say(groupWarning(p, combat, ctx.c));
    ctx.say(...formationLines(ctx.c, combat).slice(0, 1));
    return false;
  }
  const foe = enemy.snapshot;
  const tags = [
    enemy.stance ? `상대 자세 ${enemy.stance}` : '',
    enemy.status.bleed > 0 ? '상대 출혈' : '',
    player.status.bleed > 0 ? '나 출혈' : '',
    enemy.status.stunned ? '상대 기절' : '',
    player.status.stunned ? '나 기절' : '',
  ].filter(Boolean);
  ctx.say(
    `  ─ 【${foe.name}】 기혈 ${enemy.hp}/${foe.maxHp} · 나 ${p.hp}${tags.length ? ` · ${tags.join(' · ')}` : ''}`,
  );
  return false;
}

function placeName(ctx: Ctx): string {
  const { x, y } = ctx.s.player;
  const site = siteAt(ctx.s.world, x, y);
  const t = tileAt(ctx.s.world, x, y);
  return site?.name ?? (t ? getRegion(ctx.c, t.regionId).name : '어딘가');
}

/**
 * 버거운 상대를 이기면 깨달음을 얻는다 (M15.4). 위태로움·감당할 수 없음으로 보이던 상대만.
 * 위협도는 기혈이 온전하다고 보고 잰다 (싸움 끝의 상처가 판정을 흔들지 않게).
 */
function combatInsight(ctx: Ctx, foe: Foe): void {
  const p = ctx.s.player;
  const threat = assessThreat({ ...p, hp: maxHp(p, ctx.c) }, foe, ctx.c);
  const g = ctx.c.balance.insightGain;
  const amount =
    threat === 'deadly' ? g.combatDeadly : threat === 'dangerous' ? g.combatDangerous : 0;
  if (amount <= 0) return;
  gainInsight(ctx, amount, 'combat');
  ctx.say(`생사의 고비에서 무리(武理) 한 자락이 보였다. (깨달음 +${amount})`);
}

/** 쓰러진 적의 보상은 한 번만, 전투 종료는 마지막 적이 쓰러졌을 때 한다. */
export function defeatEnemy(ctx: Ctx, enemy: FighterState): void {
  const combat = ctx.s.combat;
  if (!combat) return;
  const remaining = combat.enemies.some((foe) => foe.hp > 0);
  if (remaining) onEnemyDown(ctx, enemy);
  victory(ctx, enemy.snapshot, remaining, fighterLabel(combat, enemy));
}

export function victory(ctx: Ctx, foe: Foe, remaining = false, label = foe.name): void {
  const r = ctx.rng('combat');
  const silver = r.int(foe.silver[0], Math.max(foe.silver[0], foe.silver[1]));
  const p = ctx.s.player;
  if (remaining) ctx.narrate('groupDefeat', { target: label });
  else
    ctx.narrate('victory', {
      target: label,
      quick: (ctx.s.combat?.round ?? 0) <= 1,
      close: p.hp <= maxHp(p, ctx.c) * LOW_HP,
      named: !!foe.npcId,
    });
  const bout = ctx.s.combat?.bout;
  const revenge = ctx.s.combat?.revenge ?? null;
  const sectWar = ctx.s.combat?.sectWar ?? false;
  const raidQuestId = ctx.s.combat?.raidQuestId;
  if (!remaining) {
    ctx.s.status = 'exploring';
    ctx.s.combat = null;
  }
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
    if (npc) spreadFromSlain(ctx, npc, `${ctx.s.player.name}이(가) ${foe.name}을(를) 죽였다`);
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
  combatInsight(ctx, foe);
  gainExp(ctx, foe.exp);
  if (!remaining && revenge !== null) avengeGrave(ctx, revenge);
  if (!remaining && sectWar) duelWon(ctx);
  const raid = !remaining && ctx.s.player.quests.find((q) => q.id === raidQuestId);
  if (raid) completeQuest(ctx, raid);
}
