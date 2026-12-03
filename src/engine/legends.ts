import type { Rng } from '../core/rng.js';
import type { Content } from '../content/schema.js';
import { getArt, getEnding, getRegion } from '../content/lookup.js';
import type { WorldMap } from '../world/generate.js';
import type { Ctx } from './context.js';
import type { LegendSeed } from './legacy.js';
import { startCombat } from './combat.js';
import { giveFragments } from './manuals.js';
import { addRumor } from './rumor.js';
import type { Legend, Npc } from './state.js';
import { formerDiscipleLines } from './former-disciples.js';

/**
 * 전설: 지난 생애가 이번 강호에 남긴 흔적.
 * - 모든 전생은 소문으로 전해진다.
 * - 객사한 전생은 무덤을 남긴다. 찾아가면 그 생애의 무공 단서를 얻는다.
 * - 마두로 군림한 전생은 살아서 강호를 떠도는 노마두가 된다.
 */

const GRAVE_DANGER: readonly [number, number] = [1, 6];

/** 무덤 자리를 고른다 (결정론: 후보는 타일 순서, 선택은 rng) */
export function placeLegends(rng: Rng, world: WorldMap, c: Content, seeds: LegendSeed[]): Legend[] {
  const candidates = world.tiles.filter((t) => {
    const d = getRegion(c, t.regionId).danger;
    return !t.siteId && d >= GRAVE_DANGER[0] && d <= GRAVE_DANGER[1];
  });
  const used = new Set<number>();
  return seeds.map((seed) => {
    const grave = getEnding(c, seed.endingId).trigger === 'death' && candidates.length > 0;
    let pos: { x: number; y: number } | null = null;
    if (grave) {
      for (let tries = 0; tries < 8 && !pos; tries++) {
        const t = rng.pick(candidates);
        const key = t.y * world.width + t.x;
        if (!used.has(key)) {
          used.add(key);
          pos = { x: t.x, y: t.y };
        }
      }
    }
    return {
      name: seed.name,
      endingId: seed.endingId,
      backgroundId: seed.backgroundId,
      realmId: seed.realmId,
      artId: seed.artId,
      x: pos?.x ?? null,
      y: pos?.y ?? null,
      found: false,
      killer: seed.killer,
      avenged: false,
      livesAgo: seed.livesAgo,
    };
  });
}

/** 마두로 군림한 전생은 노마두 NPC 로 되살아난다 */
export function legendNpcs(rng: Rng, world: WorldMap, c: Content, seeds: LegendSeed[]): Npc[] {
  const wild = world.tiles.filter((t) => !t.siteId && getRegion(c, t.regionId).danger >= 4);
  if (wild.length === 0) return [];
  return seeds
    .filter((s) => s.endingId === 'demon_lord')
    .map((s, i) => {
      const home = rng.pick(wild);
      const artId =
        s.artId && getArt(c, s.artId).power > 0
          ? s.artId
          : (c.martialArts.find((a) => a.id === 'heuksal_jang')?.id ?? 'bare_hand');
      return {
        id: `legend_${i}`,
        name: `노마두 ${s.name}`,
        factionId: null,
        x: home.x,
        y: home.y,
        exp: s.exp,
        artId,
        alive: true,
        honor: -1,
        temper: 1,
        goalKind: 'train' as const,
        goalSiteId: null,
        goalDays: 0,
        relation: -50,
        met: false,
        gear: [],
      };
    });
}

export function legendText(ctx: Ctx, l: Legend): string {
  return ctx.pickText(getEnding(ctx.c, l.endingId).legend, { name: l.name }, `leg.${l.endingId}`);
}

/** 새 생애가 시작될 때 전설을 소문으로 퍼뜨린다 */
export function spreadLegends(ctx: Ctx): void {
  for (const l of ctx.s.legends) addRumor(ctx, `[전설] ${legendText(ctx, l)}`, 2);
}

/**
 * 무덤 위에 서면: 처음이면 유품을 얻는다. 찾으면 true.
 * 전생을 쓰러뜨린 원수가 있으면 무덤에서 기다리다 맞선다 (M10). 원수를 갚아야 유품에 손이 닿는다.
 */
export function checkGrave(ctx: Ctx): boolean {
  const p = ctx.s.player;
  const index = ctx.s.legends.findIndex((g) => g.x === p.x && g.y === p.y && !g.found);
  const l = ctx.s.legends[index];
  if (!l) return false;
  if (l.killer && !l.avenged) {
    const foe = l.killer;
    ctx.say('', ctx.worldText('graveFoe', { name: l.name, foe: foe.name }));
    startCombat(ctx, {
      ...foe,
      description: `「${l.name}」의 목숨을 앗아 간 원수. ${foe.description}`,
    });
    if (ctx.s.combat) ctx.s.combat.revenge = index;
    return true;
  }
  l.found = true;
  ctx.say(
    '',
    `✧ 잡초에 덮인 낡은 무덤이 있다. 비석에 희미하게 새겨진 이름 — 「${l.name}」.`,
    '이상하게도 낯설지 않다. 마치 오래전의 나 자신을 마주한 듯 가슴 한구석이 저려 온다.',
  );
  const manual = l.artId ? ctx.c.manuals.find((m) => m.artId === l.artId) : undefined;
  const known = !!l.artId && p.arts.some((a) => a.id === l.artId);
  if (manual && !known) {
    ctx.say('무덤 곁 돌 틈에 기름 먹인 천으로 싼 책장이 끼워져 있다.');
    giveFragments(ctx, manual.id, ctx.c.balance.graveFragments, false);
  } else {
    p.silver += ctx.c.balance.graveSilver;
    ctx.say(`무덤 앞에 묻힌 작은 함에서 은자 ${ctx.c.balance.graveSilver}냥을 찾았다.`);
  }
  ctx.s.tick += 1;
  return true;
}

/** 무덤의 원수를 쓰러뜨렸다: 한을 풀고, 이어서 유품을 찾는다 */
export function avengeGrave(ctx: Ctx, index: number): void {
  const l = ctx.s.legends[index];
  if (!l || l.avenged) return;
  l.avenged = true;
  const foe = l.killer?.name ?? '원수';
  ctx.say(ctx.worldText('revengeDone', { name: l.name, foe }));
  ctx.s.player.fame += ctx.c.balance.revengeFame;
  ctx.say(`(명성 +${ctx.c.balance.revengeFame})`);
  addRumor(
    ctx,
    `${ctx.s.player.name}이(가) 「${l.name}」의 무덤 앞에서 ${foe}을(를) 쓰러뜨렸다고 한다.`,
    2,
  );
  checkGrave(ctx);
}

/** 보기: 이미 찾은 무덤이면 한 줄 */
export function graveLine(ctx: Ctx): string | null {
  const p = ctx.s.player;
  const l = ctx.s.legends.find((g) => g.x === p.x && g.y === p.y && g.found);
  return l ? `「${l.name}」의 무덤이 있다. 비석 앞에 누군가 들꽃을 두고 갔다.` : null;
}

/** 전설 명령: 이번 강호에 전해지는 전생들 */
export function legendLines(ctx: Ctx): string[] {
  const s = ctx.s;
  const disciples = formerDiscipleLines(ctx);
  if (s.legends.length === 0 && !disciples.length) return ['강호에 전해지는 전생의 전설이 없다.'];
  const lines = s.legends.map((l) => {
    const ending = getEnding(ctx.c, l.endingId).name;
    const grave =
      l.x === null
        ? ''
        : l.found
          ? ` · 무덤 (${l.x}, ${l.y}) 참배함`
          : ' · 어딘가에 무덤이 있다고 한다';
    return `  ${l.livesAgo}생 전 ${l.name} — 「${ending}」${grave}`;
  });
  const lineage = s.run.lineage
    ? [`가문: ${s.run.lineage.family}가(家) ${s.run.lineage.generation}대손`]
    : [];
  return [
    '강호에 전해지는 전생의 전설',
    ...lines,
    ...lineage,
    ...(disciples.length ? ['전생의 제자들', ...disciples] : []),
  ];
}
