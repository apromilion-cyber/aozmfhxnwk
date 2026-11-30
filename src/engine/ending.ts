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

/** ignoreSilver: 이미 세운 문파로 맺을 때는 은자를 다시 보지 않는다 */
export function meetsEnding(s: GameState, c: Content, e: Ending, ignoreSilver = false): boolean {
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
    (ignoreSilver || r.minSilver === undefined || p.silver >= r.minSilver) &&
    (r.minDays === undefined || days >= r.minDays) &&
    (r.maxFame === undefined || p.fame <= r.maxFame) &&
    (r.rep === undefined ||
      (s.factions.find((f) => f.id === r.rep!.faction)?.playerRep ?? 0) >= r.rep.min)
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
  if (r.maxFame !== undefined) parts.push(`명성 ${r.maxFame} 이하`);
  if (r.rep)
    parts.push(`${c.factions.find((f) => f.id === r.rep!.faction)?.name} 평판 ${r.rep.min}`);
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

/** 창파(創派): 마을에서 자신의 문파를 연다. 확정은 엔딩, 이끌기는 문파를 이끌며 계속 (M18.1) */
export function foundSect(ctx: Ctx, confirm: boolean, lead = false): void {
  const s = ctx.s;
  const p = s.player;
  if (s.ownSect) {
    if (lead) return ctx.say(`이미 「${s.ownSect.name}」을(를) 이끌고 있다.`);
    const e = ctx.c.legacy.endings.find(
      (x) => x.trigger === 'found' && meetsEnding(s, ctx.c, x, true),
    );
    if (!e) {
      ctx.say('문파를 맺기에는 아직 이름이 모자라다.');
      return endingGuide(ctx, 'found');
    }
    if (!confirm) {
      return ctx.say(
        `「${s.ownSect.name}」의 장문인으로 「${e.name}」(으)로 생애를 맺을 수 있다. 이 생애는 끝나고 계승으로 넘어간다.`,
        "정말 맺으려면 '창파 확정'.",
      );
    }
    return finish(ctx, e);
  }
  const site = siteAt(s.world, p.x, p.y);
  if (site?.kind !== 'town') return ctx.say('문파를 열 터는 마을에서 구해야 한다.');
  if (p.sect) {
    const f = getFaction(ctx.c, p.sect.factionId);
    if (p.sect.rank < f.ranks.length - 1) {
      return ctx.say(`${f.name}의 문도로서 사문을 두고 따로 문파를 열 수는 없다. (최고 직위 필요)`);
    }
  }
  const e = bestEnding(s, ctx.c, 'found');
  if (!e) {
    ctx.say('아직 문파를 열 만한 이름도, 재물도, 무공도 갖추지 못했다.');
    return endingGuide(ctx, 'found');
  }
  if (!confirm && !lead) {
    ctx.say(
      `${site.name}에 문파를 열 수 있다. 두 길이 있다.`,
      `  '창파 확정' — 「${e.name}」(으)로 생애를 맺는다. 이 생애는 끝나고 계승으로 넘어간다.`,
      `  '창파 이끌기' — 장문인이 되어 문파를 이끌며 강호를 계속 걷는다. (언제든 '창파 확정'으로 맺을 수 있다)`,
    );
    return;
  }
  const cost = e.require.minSilver ?? 0;
  p.silver -= cost;
  const name = sectNameFor(s.seed, p.name, ctx.c);
  s.record.sectName = name;
  if (lead) {
    const day = Math.floor(s.tick / ctx.c.balance.ticksPerDay);
    s.ownSect = {
      name,
      siteId: site.id,
      foundedDay: day,
      treasury: cost, // 창파에 낸 은자가 문파 금고가 된다
      members: [],
      facilities: [],
      influence: [{ siteId: site.id, amount: ctx.c.balance.sectLead.startInfluence }],
      missions: [],
      lastSettleDay: day,
    };
    return ctx.say(
      `${site.name}에 「${name}」의 현판이 걸렸다. 그대는 장문인이다. 금고 ${cost}냥으로 시작한다.`,
    );
  }
  finish(ctx, e);
  ctx.say(
    `문파의 이름은 「${name}」. 다음 생애의 강호에 ${name}이(가) 세력으로 서서, 그대의 무공을 전한다.`,
  );
}

/** 상태 화면: 이끄는 문파 한 줄 */
export function ownSectLine(s: GameState): string {
  const o = s.ownSect;
  if (!o) return '';
  const hq = s.world.sites.find((x) => x.id === o.siteId)?.name ?? '?';
  return `문파 「${o.name}」 — 본산 ${hq} · 금고 ${o.treasury}냥 · 문도 ${o.members.length}명`;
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
