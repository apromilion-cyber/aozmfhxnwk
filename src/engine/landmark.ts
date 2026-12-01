/**
 * 명승 (M14.5): 이름이 정해진 고정 장소 (`data/landmarks.json`). 명승에 닿으면 고유한 서술이 나오고,
 * 처음이면 기록(`record.landmarks`)과 함께 작은 깨달음을 얻는다. 명승에 매인 기연(`fortune.landmark`)·
 * 인카운터(`encounter.landmark`)는 그 명승에서만 일어나고, 강호에는 명승의 소문이 돈다.
 */
import type { Landmark } from '../content/schema.js';
import { siteAt, zoneAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { applyEffects } from './effects.js';
import { startFortune, wallReady } from './fortune.js';
import { addRumor } from './rumor.js';

/** 지금 서 있는 명승 */
export function landmarkHere(ctx: Ctx): Landmark | undefined {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (site?.kind !== 'landmark') return undefined;
  return ctx.c.landmarks.find((l) => l.id === site.refId);
}

/** 명승의 모습 (서술 변주) */
export function landmarkLine(ctx: Ctx, l: Landmark): string {
  return ctx.pickText(l.description, { name: ctx.s.player.name }, `l.${l.id}`);
}

const onceFlag = (id: string) => `fortune:${id}`;

/**
 * 명승에 닿았을 때 (이동 직후). 처음이면 기록하고 깨달음을 준다.
 * 이어진 기연이 남아 있으면 확률로 일어난다 — 일어나면 true (그 걸음의 다른 인카운터는 건너뛴다).
 */
export function visitLandmark(ctx: Ctx): boolean {
  const l = landmarkHere(ctx);
  if (!l) return false;
  const rec = ctx.s.record;
  if (!rec.landmarks.includes(l.id)) {
    rec.landmarks.push(l.id);
    ctx.say(`✦ 명승(名勝) — ${l.name}을(를) 처음 밟았다.`);
    if (l.visit) applyEffects(ctx, l.visit, 'landmark');
  }
  const p = ctx.s.player;
  const linked = ctx.c.fortunes.filter(
    (f) =>
      f.landmark === l.id &&
      !(f.once && p.flags.includes(onceFlag(f.id))) &&
      (!f.requiresFlag || p.flags.includes(f.requiresFlag)) &&
      !(f.forbidsFlag && p.flags.includes(f.forbidsFlag)) &&
      wallReady(ctx, f),
  );
  if (!linked.length) return false;
  const rng = ctx.rng('encounter');
  if (!rng.chance(ctx.c.balance.landmarkFortuneChance)) return false;
  startFortune(ctx, rng.weighted(linked.map((f) => ({ item: f, weight: f.weight }))));
  return true;
}

/** 며칠마다 아직 밟지 않은 명승 하나의 소문이 돈다 (월드 틱) */
export function landmarkRumor(ctx: Ctx): void {
  if (ctx.s.day % ctx.c.balance.landmarkRumorDays !== 0) return;
  const w = ctx.s.world;
  const sites = w.sites.filter(
    (x) => x.kind === 'landmark' && x.refId && !ctx.s.record.landmarks.includes(x.refId),
  );
  if (!sites.length) return;
  const site = ctx.rng('world').pick(sites);
  const l = ctx.c.landmarks.find((x) => x.id === site.refId);
  if (!l) return;
  const zone = ctx.c.zones.find((z) => z.id === zoneAt(w, site.x, site.y));
  addRumor(
    ctx,
    ctx.pickText(
      l.rumors,
      { name: l.name, zone: zone?.name ?? '강호', where: `(${site.x}, ${site.y})` },
      `lr.${l.id}`,
    ),
    1,
  );
}
