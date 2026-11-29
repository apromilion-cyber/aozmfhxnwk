/**
 * 비경 (M14.4): 방 여러 개로 된 탐색 장소. 입구·갈림길·함정·보물·수호자 방을 잇는 작은 그래프다
 * (`data/delves.json`). 들어가기 전에 수호자의 위협과 함정을 알리고, 안에서는 언제든 탈출할 수 있다.
 * 비경 안의 상태(`s.delve`)는 세이브에 그대로 남으므로 저장·이어하기가 된다.
 * 끝낸 방(연 보물·쓰러뜨린 수호자·지난 함정)은 `record.delveRooms`에 남아 다시 들어가도 그대로다.
 */
import type { Delve, DelveRoom } from '../content/schema.js';
import { getEnemy, getItem } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import { assessThreat, enemyFoe, startCombat, type Threat } from './combat.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { noteGear } from './equipment.js';
import { checkChance, difficultyWord } from './fortune.js';
import { giveFragments, learnArt } from './manuals.js';
import type { GameState } from './state.js';

const STAT_NAME = { str: '근력', agi: '민첩', con: '체질', wis: '오성' } as const;
const THREAT_WORD: Record<Threat, string> = {
  trivial: '손쉬움',
  even: '해볼 만함',
  dangerous: '위태로움',
  deadly: '감당할 수 없음',
};

const roomKey = (d: Delve, room: string) => `${d.id}:${room}`;

export function getDelve(c: { delves: readonly Delve[] }, id: string): Delve {
  const d = c.delves.find((x) => x.id === id);
  if (!d) throw new Error(`[content] 존재하지 않는 비경 id: ${id}`);
  return d;
}

/** 지금 서 있는 비경 입구 (없으면 undefined) */
export function delveHere(ctx: Ctx): Delve | undefined {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (site?.kind !== 'delve' || !site.refId) return undefined;
  return ctx.c.delves.find((d) => d.id === site.refId);
}

const roomDone = (s: GameState, d: Delve, room: string) =>
  s.record.delveRooms.includes(roomKey(d, room));

/** 정복했는가: final 방의 보물을 모두 거두었다 */
export function delveCleared(s: GameState, d: Delve): boolean {
  return Object.entries(d.rooms).every(([id, r]) => !r.final || roomDone(s, d, id));
}

/** 들어가기 전 경고: 수호자의 위협도와 함정 (공정한 죽음, RULES 5.3) */
export function delveWarning(ctx: Ctx, d: Delve): string[] {
  const p = ctx.s.player;
  const rooms = Object.entries(d.rooms);
  const guards = rooms.filter(([id, r]) => r.guardian && !roomDone(ctx.s, d, id));
  const traps = rooms.filter(([id, r]) => r.trap && !roomDone(ctx.s, d, id));
  const lines = [`【${d.name}】 ${d.description}`];
  if (delveCleared(ctx.s, d)) lines.push('이미 가장 깊은 곳까지 밟은 비경이다.');
  lines.push(
    guards.length
      ? `수호자: ${guards
          .map(([, r]) => {
            const foe = enemyFoe(getEnemy(ctx.c, r.guardian ?? ''));
            return `${foe.name}(${THREAT_WORD[assessThreat(p, foe, ctx.c)]})`;
          })
          .join(' · ')}`
      : '수호자: 남아 있지 않다',
    traps.length
      ? `함정: ${traps
          .map(([, r]) => {
            const t = r.trap;
            if (!t) return '';
            return `${STAT_NAME[t.stat]} 판정 · ${difficultyWord(checkChance(ctx, t.stat, t.difficulty))}`;
          })
          .join(' · ')}`
      : '함정: 남아 있지 않다',
    `방 ${rooms.length}개 · 안에서는 운기조식을 할 수 없고, 언제든 탈출(escape)할 수 있다 (시간이 든다)`,
  );
  return lines;
}

/** 비경 입구에서 들어가기. 확정 없이 부르면 경고만 보인다. */
export function enterDelve(ctx: Ctx, confirm: boolean): void {
  const d = delveHere(ctx);
  if (!d) {
    ctx.say('여기에는 들어갈 비경이 없다.');
    return;
  }
  if (!confirm) {
    ctx.say(...delveWarning(ctx, d), '들어가려면: 들어가기 확정');
    return;
  }
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  ctx.s.status = 'delve';
  ctx.s.delve = { id: d.id, siteId: site?.id ?? '', room: d.start, from: null, visited: [d.start] };
  ctx.s.tick += 1;
  ctx.say('', ctx.pickText(ctx.c.narration.delveEnter, { name: d.name }, 'n.delveEnter'));
  showRoom(ctx);
}

function current(ctx: Ctx): { d: Delve; room: DelveRoom; id: string } | null {
  const dv = ctx.s.delve;
  if (!dv) return null;
  const d = getDelve(ctx.c, dv.id);
  const room = d.rooms[dv.room];
  return room ? { d, room, id: dv.room } : null;
}

/** 지금 방의 모습과 나갈 길 */
export function showRoom(ctx: Ctx): void {
  const cur = current(ctx);
  if (!cur) return;
  const { d, room, id } = cur;
  const done = roomDone(ctx.s, d, id);
  const note =
    room.kind === 'treasure' && done
      ? ' (이미 거둔 자리)'
      : room.kind === 'guardian' && done
        ? ' (지키던 자는 쓰러졌다)'
        : room.kind === 'trap' && done
          ? ' (이미 지나온 함정)'
          : '';
  ctx.say(
    `〔${d.name} — ${room.name}〕${note}`,
    ctx.pickText(room.text, { name: ctx.s.player.name }, `d.${d.id}.${id}`),
    ...room.exits.map((e, i) => `  ${i + 1}. ${e.label}`),
    '(번호로 나아간다 · 탈출(escape): 비경 밖으로)',
  );
}

/** 나갈 길 고르기 */
export function goExit(ctx: Ctx, index: number): void {
  const cur = current(ctx);
  const dv = ctx.s.delve;
  if (!cur || !dv) return;
  const exit = cur.room.exits[index];
  if (!exit) {
    ctx.say('그쪽으로 난 길은 없다.');
    return showRoom(ctx);
  }
  ctx.say(`▷ ${exit.label}`);
  dv.from = dv.room;
  dv.room = exit.to;
  if (!dv.visited.includes(exit.to)) dv.visited.push(exit.to);
  ctx.s.tick += 1;
  showRoom(ctx);
  resolveRoom(ctx);
}

/** 방에 들어선 순간의 일: 함정 판정·보물·수호자와의 싸움 */
function resolveRoom(ctx: Ctx): void {
  const cur = current(ctx);
  if (!cur) return;
  const { d, room, id } = cur;
  if (roomDone(ctx.s, d, id)) return;
  const done = () => ctx.s.record.delveRooms.push(roomKey(d, id));
  if (room.trap) {
    const t = room.trap;
    const ok = ctx.rng('encounter').chance(checkChance(ctx, t.stat, t.difficulty));
    ctx.say(`  (${STAT_NAME[t.stat]} 판정 ${ok ? '성공' : '실패'})`, ok ? t.success : t.failure);
    if (!ok) applyEffects(ctx, t.effects, 'delve');
    done();
    return;
  }
  if (room.treasure) {
    const r = room.treasure;
    const p = ctx.s.player;
    ctx.say(r.text);
    if (r.effects) applyEffects(ctx, r.effects, 'delve');
    if (r.learnArt) learnArt(ctx, r.learnArt, '비경에서 얻었다.');
    if (r.manual) giveFragments(ctx, r.manual.id, r.manual.fragments, false);
    if (r.item) {
      const slot = p.inventory.find((x) => x.id === r.item);
      if (slot) slot.qty += 1;
      else p.inventory.push({ id: r.item, qty: 1 });
      if (getItem(ctx.c, r.item).kind !== 'consumable') noteGear(ctx, 'fortune');
      ctx.say(`${getItem(ctx.c, r.item).name}을(를) 얻었다.`);
    }
    done();
    if (room.final && delveCleared(ctx.s, d))
      ctx.say('', ctx.pickText(ctx.c.narration.delveClear, { name: d.name }, 'n.delveClear'));
    return;
  }
  if (room.guardian) startCombat(ctx, enemyFoe(getEnemy(ctx.c, room.guardian)));
}

/** 비경 밖으로: 입구에 서 있으면 바로, 깊이 들어와 있으면 시간이 든다 */
export function escapeDelve(ctx: Ctx): void {
  const dv = ctx.s.delve;
  if (!dv) return;
  const d = getDelve(ctx.c, dv.id);
  if (dv.room !== d.start) ctx.s.tick += ctx.c.balance.delveEscapeTicks;
  ctx.s.delve = null;
  ctx.s.status = 'exploring';
  ctx.say(ctx.pickText(ctx.c.narration.delveEscape, { name: d.name }, 'n.delveEscape'));
}

/**
 * 비경 안의 싸움이 끝난 뒤 (step 이 부른다). 이기면 그 방을 끝낸 것으로 남기고,
 * 물러났으면(도주) 직전 방으로 돌아간다.
 */
export function resumeDelve(ctx: Ctx, killsBefore: number): void {
  const dv = ctx.s.delve;
  if (!dv || ctx.s.status !== 'exploring') return;
  const cur = current(ctx);
  if (!cur) return;
  ctx.s.status = 'delve';
  if (ctx.s.record.kills > killsBefore) {
    ctx.s.record.delveRooms.push(roomKey(cur.d, cur.id));
    ctx.say('');
    showRoom(ctx);
    return;
  }
  ctx.say(`${cur.room.name}에서 물러난다.`);
  dv.room = dv.from ?? cur.d.start;
  dv.from = null;
  showRoom(ctx);
}

/** 사망하면 비경 상태를 지운다 (결산·연대기에 남지 않는 임시 상태) */
export function clearDelveOnDeath(ctx: Ctx): void {
  if (ctx.s.status === 'dead') ctx.s.delve = null;
}
