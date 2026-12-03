/** 제자 (M17.5): `제자 [번호] [확정]`, `가르침 [번호]`, 다음 생애에 강호에 남는 전생의 제자. */
import type { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { getArt, getRegion, realmFor } from '../content/lookup.js';
import type { WorldMap } from '../world/generate.js';
import type { Ctx } from './context.js';
import { gainInsight } from './growth.js';
import type { DiscipleSeed } from './legacy-setup.js';
import { NPC_GRUDGE_THRESHOLD, npcLabel, npcRealmIndex, npcsHere } from './npc.js';
import { addRumor } from './rumor.js';
import type { Npc } from './state.js';

type DiscipleBlock =
  'away' | 'grudge' | 'realm' | 'weaker' | 'affinity' | 'already' | 'master' | 'full';

const playerRealm = (ctx: Ctx) => ctx.c.realms.indexOf(realmFor(ctx.c, ctx.s.player.exp));
export const isDisciple = (ctx: Ctx, npcId: string) =>
  ctx.s.player.disciples.some((d) => d.npcId === npcId);

/** 제자를 들일 수 없는 이유 (없으면 null). 봇도 같은 판정을 쓴다. */
export function discipleBlock(ctx: Ctx, npc: Npc): DiscipleBlock | null {
  const d = ctx.c.balance.disciples;
  const p = ctx.s.player;
  if (!npc.alive || npc.x !== p.x || npc.y !== p.y) return 'away';
  if (npc.relation <= NPC_GRUDGE_THRESHOLD) return 'grudge';
  if (isDisciple(ctx, npc.id)) return 'already';
  if (p.master?.npcId === npc.id) return 'master';
  if (playerRealm(ctx) < d.minRealm) return 'realm';
  if (npcRealmIndex(npc, ctx.c) >= playerRealm(ctx)) return 'weaker';
  if (npc.relation < d.takeRelation) return 'affinity';
  const living = p.disciples.filter((x) => ctx.s.npcs.some((n) => n.id === x.npcId && n.alive));
  if (living.length >= d.max) return 'full';
  return null;
}

function blockText(ctx: Ctx, npc: Npc): string {
  const d = ctx.c.balance.disciples;
  switch (discipleBlock(ctx, npc)) {
    case 'away':
      return '지금 이곳에 없다.';
    case 'grudge':
      return '원한을 품은 인물이다.';
    case 'already':
      return '이미 내 제자다.';
    case 'master':
      return '내 사부다.';
    case 'realm':
      return `${ctx.c.realms[d.minRealm]!.name}에 오르기 전에는 남을 가르칠 그릇이 못 된다.`;
    case 'weaker':
      return '나와 경지가 다르지 않다. 가르칠 격차가 없다.';
    case 'affinity':
      return `관계 ${npc.relation}/${d.takeRelation}. 아직 그만큼 가깝지 않다.`;
    case 'full':
      return `제자는 ${d.max}명까지다.`;
    case null:
      return '제자로 들일 수 있다.';
  }
}

/** 제자에게 전할 무공: 가장 깊이 익힌 공격 무공 (맨손 제외, 없으면 첫 무공) */
function teachingArt(ctx: Ctx): string {
  const arts = ctx.s.player.arts;
  const fighting = arts.filter((a) => a.id !== 'bare_hand' && getArt(ctx.c, a.id).power > 0);
  const best = fighting.reduce<(typeof arts)[number] | undefined>(
    (b, a) => (!b || a.stage > b.stage ? a : b),
    undefined,
  );
  return (best ?? arts[0])?.id ?? 'bare_hand';
}

function terms(ctx: Ctx): string {
  const d = ctx.c.balance.disciples;
  return `${ctx.c.realms[d.minRealm]!.name} 이상 · 나보다 낮은 경지 · 관계 ${d.takeRelation} 이상 · 최대 ${d.max}명 · 제자는 거처에 머물며, 가르침 [번호]로 하루 한 번 가르친다.`;
}

export function takeDisciple(ctx: Ctx, index: number | null, confirm: boolean): void {
  const here = npcsHere(ctx.s);
  if (index === null) {
    const mine = ctx.s.player.disciples;
    if (mine.length)
      ctx.say(
        `제자: ${mine.map((d) => `${d.name}(${getArt(ctx.c, d.artId).name}, 가르침 ${d.lessons}번)`).join(' · ')}`,
      );
    ctx.say(terms(ctx), '제자 [번호]로 조건을 보고 제자 [번호] 확정으로 들인다.');
    if (!here.length) ctx.say('이곳에 제자로 삼을 인물이 없다.');
    here.forEach((npc, i) => ctx.say(`${i + 1}. ${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`));
    return;
  }
  const npc = here[index];
  if (!npc) return ctx.say('그런 인물 번호가 아니다. 제자로 이곳의 인물을 확인한다.');
  if (!confirm || discipleBlock(ctx, npc)) {
    ctx.say(`${npcLabel(npc, ctx.c)} · ${blockText(ctx, npc)}`, terms(ctx));
    if (!confirm && !discipleBlock(ctx, npc)) ctx.say('제자 [번호] 확정으로 들인다.');
    return;
  }
  const artId = teachingArt(ctx);
  ctx.s.player.disciples.push({
    npcId: npc.id,
    name: npc.name,
    sinceDay: ctx.s.day,
    artId,
    lessons: 0,
  });
  npc.artId = artId;
  npc.met = true;
  ctx.say(ctx.worldText('discipleTaken', { name: npc.name, art: getArt(ctx.c, artId).name }));
}

export function teach(ctx: Ctx, index: number): void {
  const npc = npcsHere(ctx.s)[index];
  const p = ctx.s.player;
  const d = npc && p.disciples.find((x) => x.npcId === npc.id);
  if (!npc || !d) return ctx.say('가르칠 제자가 이곳에 없다. 제자로 제자 목록을 본다.');
  const mark = `lesson:${npc.id}:`;
  if (p.flags.includes(`${mark}${ctx.s.day}`))
    return ctx.say(`${npc.name}은(는) 오늘 배운 것을 익히는 중이다. 내일 다시 가르친다.`);
  p.flags = [...p.flags.filter((f) => !f.startsWith(mark)), `${mark}${ctx.s.day}`];
  const b = ctx.c.balance.disciples;
  npc.exp = Math.max(npc.exp, Math.min(npc.exp + b.lessonExp, p.exp));
  npc.relation = Math.min(100, npc.relation + b.lessonRelation);
  d.lessons += 1;
  ctx.say(ctx.worldText('discipleLesson', { name: npc.name, art: getArt(ctx.c, d.artId).name }));
  gainInsight(ctx, b.lessonInsight, 'teach');
}

/** 스승과 길이 갈렸는가: 관계가 0 아래이거나, 협의와 정사가 둘 다 뚜렷이 반대 */
export function estranged(npc: Npc, virtue: number, c: Content): boolean {
  const h = c.balance.disciples.estrangeHonor;
  const v = virtue / 100;
  return npc.relation < 0 || (npc.honor * v < 0 && Math.abs(npc.honor) >= h && Math.abs(v) >= h);
}

/**
 * 전생의 제자를 이번 강호의 인물로 세운다. 제자가 없으면 난수를 뽑지 않는다(강호가 그대로).
 * 후손이면 옛 스승 집안의 아이를 반긴다(관계 heirRelation = 사사 문턱).
 * 길이 갈린 제자는 스승과 반대 길을 가며 원한을 품는다(후손이어도). 찾아오는 건 `checkBondVisit`.
 */
export function discipleNpcs(
  rng: Rng,
  world: WorldMap,
  c: Content,
  seeds: DiscipleSeed[],
  heir: boolean,
): Npc[] {
  const known = seeds
    .map((s, i) => ({ s, i }))
    .filter(
      ({ s }) =>
        c.realms.some((r) => r.id === s.realmId) && c.martialArts.some((a) => a.id === s.artId),
    );
  const open = world.tiles.filter((t) => {
    const danger = getRegion(c, t.regionId).danger;
    return !t.siteId && danger >= 1 && danger <= 4;
  });
  if (!known.length || !open.length) return [];
  const capExp = c.realms[c.balance.npcRealmCap]!.expRequired;
  const b = c.balance.disciples;
  const honorOf = (s: DiscipleSeed) =>
    Math.max(-1, Math.min(1, (s.estranged ? -s.virtue : s.virtue) / 100));
  return known.map(({ s, i }) => {
    const home = rng.pick(open);
    const exp = c.realms.find((r) => r.id === s.realmId)!.expRequired;
    return {
      id: `disciple_${i}`, // 씨앗 순번: 소문이 스승 이름을 찾는다
      name: s.name,
      factionId: s.factionId && c.factions.some((f) => f.id === s.factionId) ? s.factionId : null,
      x: home.x,
      y: home.y,
      exp: Math.min(exp, capExp),
      artId: s.artId,
      alive: true,
      honor: honorOf(s),
      temper: 0.5,
      goalKind: 'train' as const,
      goalSiteId: null,
      goalDays: 0,
      relation: s.estranged ? b.estrangedRelation : heir ? b.heirRelation : 0,
      met: false,
      gear: [],
      memory: s.estranged
        ? [
            {
              day: 0,
              kind: 'grudge' as const,
              amount: b.estrangedGrudge,
              cause: `스승 ${s.master}에게서 등을 돌렸다`,
            },
          ]
        : [],
      ties: [],
    };
  });
}

/** 새 생애가 시작될 때: 문파에 몸담은 제자는 그 문파의 수장이 되고, 이름이 소문으로 돈다 (갈라진 제자는 악연으로) */
export function spreadDisciples(ctx: Ctx, seeds: DiscipleSeed[]): void {
  const led = new Set<string>();
  for (const npc of ctx.s.npcs.filter((n) => n.id.startsWith('disciple_'))) {
    const f = npc.factionId && ctx.s.factions.find((x) => x.id === npc.factionId);
    if (f && !led.has(f.id)) {
      led.add(f.id);
      f.leader = npc.name;
    }
    const seed = seeds[Number(npc.id.slice('disciple_'.length))];
    const master = seed?.master ?? '';
    const [tag, key] = seed?.estranged
      ? (['[악연]', 'discipleEstranged'] as const)
      : (['[전설]', 'discipleLegend'] as const);
    addRumor(ctx, `${tag} ${ctx.worldText(key, { name: npc.name, master })}`, 2);
  }
}
