import type { GameState } from '../engine/state.js';
import type { RunSummary } from './report.js';

export interface CombatRunSummary {
  accompanied: boolean;
  fights: number;
  companionFights: number;
  groupFights: number;
  commands: number;
  groupCommands: number;
  groupDeath: boolean;
}

/** 교전을 일으킨 명령은 제외하고, 교전 중 입력한 명령을 종료까지 센다. */
export function trackCombatRun() {
  const summary: CombatRunSummary = {
    accompanied: false,
    fights: 0,
    companionFights: 0,
    groupFights: 0,
    commands: 0,
    groupCommands: 0,
    groupDeath: false,
  };
  let commands = 0;
  let withCompanion = false;

  function observe(before: GameState, after: GameState): void {
    summary.accompanied ||=
      before.player.companions.length > 0 || after.player.companions.length > 0;
    const combat = before.combat;
    if (!combat) return;
    if (commands === 0) {
      const [, ...allies] = combat.allies;
      withCompanion = allies.some((ally) => ally.hp > 0);
    }
    commands++;
    if (after.combat) return;
    summary.fights++;
    summary.commands += commands;
    if (withCompanion) summary.companionFights++;
    // 전투 중 쓰러진 적도 명단에 남으므로 마지막 적의 공격으로 죽어도 무리 전투다.
    if (combat.enemies.length > 1) {
      summary.groupFights++;
      summary.groupCommands += commands;
      summary.groupDeath ||= after.status === 'dead';
    }
    commands = 0;
  }

  return { summary, observe };
}

const rate = (n: number, d: number) => n / Math.max(1, d);

export function combatStats(runs: readonly RunSummary[]) {
  const totals = {
    runs: runs.length,
    accompanied: 0,
    fights: 0,
    companionFights: 0,
    groupFights: 0,
    deaths: 0,
    groupDeaths: 0,
    commands: 0,
    groupCommands: 0,
  };
  for (const { combat, cause } of runs) {
    totals.accompanied += Number(combat.accompanied);
    totals.deaths += Number(cause !== null);
    totals.groupDeaths += Number(combat.groupDeath);
    totals.fights += combat.fights;
    totals.companionFights += combat.companionFights;
    totals.groupFights += combat.groupFights;
    totals.commands += combat.commands;
    totals.groupCommands += combat.groupCommands;
  }
  return {
    ...totals,
    accompaniedRate: rate(totals.accompanied, totals.runs),
    companionFightRate: rate(totals.companionFights, totals.fights),
    groupDeathShare: rate(totals.groupDeaths, totals.deaths),
    groupFatalityRate: rate(totals.groupDeaths, totals.groupFights),
    commandsPerFight: rate(totals.commands, totals.fights),
    commandsPerGroupFight: rate(totals.groupCommands, totals.groupFights),
  };
}
