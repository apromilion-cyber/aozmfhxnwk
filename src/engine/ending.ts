import type { Content, Ending } from '../content/schema.js';
import { getEnding, getFaction, realmFor, realmIndex } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { sectNameFor } from './family.js';
import type { GameState } from './state.js';

/**
 * 엔딩: 생애를 맺는 방식. 사망(객사) 외에 은거(retire)·창파(found) 명령으로
 * 살아서 강호를 떠날 수 있다. 조건과 문장은 data/legacy.json 의 endings.
 */

type Trigger = Ending['trigger'];

export function meetsEnding(s: GameState, c: Content, e: Ending): boolean {
  const r = e.require;
  const p = s.player;
  const days = Math.floor(s.tick / c.balance.ticksPerDay);
  const realm = c.realms.indexOf(realmFor(c, p.exp));
  return (
    (r.minRealm === undefined || realm >= realmIndex(c, r.minRealm)) &&
    (r.minFame === undefined || p.fame >= r.minFame) &&
    (r.minInfamy === undefined || p.infamy >= r.minInfamy) &&
    (r.minVirtue === undefined || p.virtue >= r.minVirtue) &&
    (r.maxVirtue === undefined || p.virtue <= r.maxVirtue) &&
    (r.minSilver === undefined || p.silver >= r.minSilver) &&
    (r.minDays === undefined || days >= r.minDays)
  );
}

/** trigger 에 해당하는 엔딩 중 조건을 만족하는 가장 높은 것 (동점은 id 순) */
export function bestEnding(s: GameState, c: Content, trigger: Trigger): Ending | null {
  return (
    c.legacy.endings
      .filter((e) => e.trigger === trigger && meetsEnding(s, c, e))
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))[0] ?? null
  );
}

/** 끝난 생애의 엔딩 id */
export function resolveEnding(s: GameState, c: Content): string {
  if (s.record.endingId) return s.record.endingId;
  const death = bestEnding(s, c, 'death');
  if (!death) throw new Error('[content] death 엔딩이 없습니다');
  return death.id;
}

/** 조건을 말로 (아직 이르지 못한 엔딩 안내용) */
export function requirementText(e: Ending, c: Content): string {
  const r = e.require;
  const parts: string[] = [];
  if (r.minRealm) parts.push(`${c.realms.find((x) => x.id === r.minRealm)?.name} 이상`);
  if (r.minFame !== undefined) parts.push(`명성 ${r.minFame}`);
  if (r.minInfamy !== undefined) parts.push(`악명 ${r.minInfamy}`);
  if (r.minVirtue !== undefined) parts.push(`성향 ${r.minVirtue} 이상`);
  if (r.maxVirtue !== undefined) parts.push(`성향 ${r.maxVirtue} 이하`);
  if (r.minSilver !== undefined) parts.push(`은자 ${r.minSilver}냥`);
  if (r.minDays !== undefined) parts.push(`출도 ${r.minDays}일`);
  return parts.join(' · ') || '조건 없음';
}

function finish(ctx: Ctx, e: Ending): void {
  const s = ctx.s;
  s.status = 'ended';
  s.record.endingId = e.id;
  s.combat = null;
  s.event = null;
  ctx.say(
    '',
    `═══ 엔딩 「${e.name}」 ═══`,
    ctx.pickText(e.text, { name: s.player.name }, `end.${e.id}`),
  );
}

function endingGuide(ctx: Ctx, trigger: Trigger): void {
  const list = ctx.c.legacy.endings
    .filter((e) => e.trigger === trigger)
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  ctx.say(
    ...list.map(
      (e) =>
        `  ${meetsEnding(ctx.s, ctx.c, e) ? '◆' : '◇'} 「${e.name}」 — ${requirementText(e, ctx.c)}`,
    ),
  );
}

/** 은거: 가장 높은 retire 엔딩으로 생애를 맺는다. confirm 없이는 미리보기만. */
export function retire(ctx: Ctx, confirm: boolean): void {
  const e = bestEnding(ctx.s, ctx.c, 'retire');
  if (!e) {
    ctx.say('아직 강호를 떠날 때가 아니다. 이룬 것이 없다.');
    return endingGuide(ctx, 'retire');
  }
  if (!confirm) {
    ctx.say(`지금 은거하면 「${e.name}」(으)로 생애를 맺는다. 이 생애는 끝나고 계승으로 넘어간다.`);
    endingGuide(ctx, 'retire');
    return ctx.say("정말 떠나려면 '은거 확정'.");
  }
  finish(ctx, e);
}

/** 창파(創派): 마을에서 자신의 문파를 연다 */
export function foundSect(ctx: Ctx, confirm: boolean): void {
  const p = ctx.s.player;
  const site = siteAt(ctx.s.world, p.x, p.y);
  if (site?.kind !== 'town') return ctx.say('문파를 열 터는 마을에서 구해야 한다.');
  if (p.sect) {
    const f = getFaction(ctx.c, p.sect.factionId);
    if (p.sect.rank < f.ranks.length - 1) {
      return ctx.say(`${f.name}의 문도로서 사문을 두고 따로 문파를 열 수는 없다. (최고 직위 필요)`);
    }
  }
  const e = bestEnding(ctx.s, ctx.c, 'found');
  if (!e) {
    ctx.say('아직 문파를 열 만한 이름도, 재물도, 무공도 갖추지 못했다.');
    return endingGuide(ctx, 'found');
  }
  if (!confirm) {
    ctx.say(
      `${site.name}에 문파를 열면 「${e.name}」(으)로 생애를 맺는다. 이 생애는 끝나고 계승으로 넘어간다.`,
      "정말 열려면 '창파 확정'.",
    );
    return;
  }
  if (e.require.minSilver) p.silver -= e.require.minSilver;
  const name = sectNameFor(ctx.s.seed, p.name, ctx.c);
  ctx.s.record.sectName = name;
  finish(ctx, e);
  ctx.say(
    `문파의 이름은 「${name}」. 다음 생애의 강호에 ${name}이(가) 세력으로 서서, 그대의 무공을 전한다.`,
  );
}

/** 상태 화면용: 지금 맺을 수 있는 엔딩 */
export function endingHint(s: GameState, c: Content): string {
  const ready = (['retire', 'found'] as const)
    .map((t) => bestEnding(s, c, t))
    .filter((e): e is Ending => !!e)
    .map((e) => e.name);
  return ready.length ? `맺을 수 있는 엔딩: ${ready.join(' · ')} (은거 / 창파)` : '';
}

export const endingName = (c: Content, id: string) => getEnding(c, id).name;
