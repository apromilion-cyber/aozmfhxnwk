/**
 * 적 진법 (M16.4). 진법 정의는 `data/formations.json`, 진행 상태는 `combat.formation`.
 * 진이 서 있는 동안: 적의 타격이 `power`배, 포위진은 진안이 아닌 자가 받는 피해가 `guard`배,
 * 차륜진은 `front` 한 명만 나서고 쉬는 자가 라운드마다 `regen`만큼 기혈을 되찾는다.
 * 진안이 쓰러지거나, 진안이 `breakStyle` 계열에 맞거나, `breakCombo`면 협공에 맞으면 진이 깨진다.
 */
import { applyJosa } from '../core/korean.js';
import { renderTemplate } from '../core/template.js';
import type { Content, Formation, MartialStyle } from '../content/schema.js';
import { fighterLabel } from './combat-participants.js';
import type { Ctx } from './context.js';
import type { CombatState, FighterState } from './state.js';

const KIND_NAME: Record<Formation['kind'], string> = { encircle: '포위진', wheel: '차륜진' };

/** 서 있는 진법의 정의. 진이 없거나 깨졌으면 null */
export function activeFormation(c: Content, combat: CombatState | null): Formation | null {
  const id = combat?.formation?.id;
  return id ? (c.formations.find((f) => f.id === id) ?? null) : null;
}

const isEye = (combat: CombatState, enemy: FighterState): boolean =>
  combat.formation !== undefined && combat.enemies.indexOf(enemy) === combat.formation.eye;

/** 진법을 펼친다: 시작을 알리고 깨는 단서를 준다. 진안이 무리 밖이면 펼치지 않는다. */
export function startFormation(ctx: Ctx, combat: CombatState, id: string): void {
  const def = ctx.c.formations.find((f) => f.id === id);
  if (!def || !combat.enemies[def.eye]) return;
  combat.formation = { id, eye: def.eye, front: firstAlive(combat, def.eye) };
  const eye = eyeLabel(combat);
  ctx.say(
    `⚑ 진법 【${def.name}】(${KIND_NAME[def.kind]})`,
    ctx.pickText(def.announce, { name: def.name, eye }, `f.${id}.announce`),
    `  · 깨는 법: ${clueText(def, combat)}`,
  );
}

function eyeLabel(combat: CombatState): string {
  const eye = combat.formation && combat.enemies[combat.formation.eye];
  return eye ? fighterLabel(combat, eye) : '진안';
}

/** 깨는 단서는 변주 없이 늘 같은 문장이다 (안내문) */
function clueText(def: Formation, combat: CombatState): string {
  return applyJosa(
    renderTemplate(def.clue, { eye: eyeLabel(combat), style: def.breakStyle ?? '' }),
  );
}

/** 전투 메뉴에 붙는 진법 안내 (진이 서 있을 때만) */
export function formationLines(c: Content, combat: CombatState): string[] {
  const def = activeFormation(c, combat);
  if (!def) return [];
  const front =
    def.kind === 'wheel' && combat.formation
      ? ` · 지금 나선 자: ${fighterLabel(combat, combat.enemies[combat.formation.front] ?? combat.enemies[0])}`
      : '';
  return [
    `진법: ${def.name}(${KIND_NAME[def.kind]}) · 진안 ${eyeLabel(combat)}${front}`,
    `  깨는 법: ${clueText(def, combat)}`,
  ];
}

/** 적이 치는 타격의 배율 */
export function formationPower(c: Content, combat: CombatState): number {
  return activeFormation(c, combat)?.power ?? 1;
}

/** 이 적이 받는 피해의 배율 (포위진: 진안이 아닌 자는 서로 감싼다) */
export function formationGuard(c: Content, combat: CombatState, enemy: FighterState): number {
  const def = activeFormation(c, combat);
  if (!def || def.kind !== 'encircle' || isEye(combat, enemy)) return 1;
  return def.guard;
}

/** 이번 라운드에 공격하는 적인가 (차륜진은 나선 한 명만) */
export function formationActs(c: Content, combat: CombatState, enemy: FighterState): boolean {
  const def = activeFormation(c, combat);
  if (def?.kind !== 'wheel' || !combat.formation) return true;
  return combat.enemies.indexOf(enemy) === combat.formation.front;
}

/** 진안을 맞힌 뒤: 깨는 계열이거나 협공이면 진이 무너진다 */
export function onEnemyStruck(
  ctx: Ctx,
  enemy: FighterState,
  hit: { style: MartialStyle; combo: boolean },
): void {
  const combat = ctx.s.combat;
  const def = activeFormation(ctx.c, combat);
  if (!combat || !def || !isEye(combat, enemy)) return;
  if (def.breakStyle === hit.style || (def.breakCombo && hit.combo)) breakFormation(ctx, combat);
}

/** 쓰러진 적이 진안이면 진이 무너진다. 차륜진에서 나선 자가 쓰러지면 다음 사람이 나선다. */
export function onEnemyDown(ctx: Ctx, enemy: FighterState): void {
  const combat = ctx.s.combat;
  if (!combat?.formation) return;
  if (isEye(combat, enemy)) return breakFormation(ctx, combat);
  const index = combat.enemies.indexOf(enemy);
  if (index === combat.formation.front)
    combat.formation.front = firstAlive(combat, (index + 1) % combat.enemies.length);
}

function breakFormation(ctx: Ctx, combat: CombatState): void {
  const def = activeFormation(ctx.c, combat);
  if (!def) return;
  ctx.say(
    `⚑ ${ctx.pickText(def.broken, { name: def.name, eye: eyeLabel(combat) }, `f.${def.id}.broken`)}`,
  );
  delete combat.formation;
}

/** start 자리부터 돌아가며 처음 살아 있는 적 번호 */
function firstAlive(combat: CombatState, start: number): number {
  const n = combat.enemies.length;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if ((combat.enemies[i]?.hp ?? 0) > 0) return i;
  }
  return start;
}

/** 라운드 끝 (차륜진): 쉬던 자가 기혈을 되찾고, 다음 사람이 나선다 */
export function formationEndOfRound(ctx: Ctx, combat: CombatState): void {
  const def = activeFormation(ctx.c, combat);
  const state = combat.formation;
  if (def?.kind !== 'wheel' || !state) return;
  for (const [i, enemy] of combat.enemies.entries()) {
    if (i === state.front || enemy.hp <= 0 || def.regen <= 0) continue;
    enemy.hp = Math.min(
      enemy.snapshot.maxHp,
      enemy.hp + Math.max(1, Math.round(enemy.snapshot.maxHp * def.regen)),
    );
  }
  // 큰 초식을 모으던 자는 물러나지 않는다 (예고 다음 차례에 펼친다)
  if (combat.enemies[state.front]?.pattern?.charging) return;
  state.front = firstAlive(combat, (state.front + 1) % combat.enemies.length);
}
