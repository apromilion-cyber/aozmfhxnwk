/**
 * 먼 길 (M14.3): 역참의 말·나루의 배로 여러 칸을 한 번에 간다.
 * 역참은 역참끼리, 나루는 나루끼리 이어진다. 삯을 내고 시간이 흐르며, 길 위에서 일이 생기면
 * 그 자리에서 내려 싸우게 된다 (남은 길은 걸어야 한다). 떠나기 전에 습격 위험을 알린다 (RULES 5.3).
 */
import type { Content } from '../content/schema.js';
import { getRegion } from '../content/lookup.js';
import { siteAt, steps, tileAt, zoneAt, type Site } from '../world/generate.js';
import type { Ctx } from './context.js';
import { rollEncounter } from './encounter.js';
import { cargoRisk } from './goods.js';
import { dangerLevel, directionWord, noteZone, revealAround } from './explore.js';
import type { GameState } from './state.js';

export type TravelMode = 'station' | 'ferry';

const MODE_WORD: Record<TravelMode, { ride: string; place: string }> = {
  station: { ride: '말', place: '역참' },
  ferry: { ride: '배', place: '나루' },
};

export interface Route {
  site: Site;
  mode: TravelMode;
  zoneId: string;
  dist: number;
  ticks: number;
  fare: number;
  /** 길 위 지역 위험도의 평균·최대 */
  avgDanger: number;
  maxDanger: number;
  /** 길 위에서 일이 생길 확률 */
  incident: number;
}

/** 두 곳 사이의 계단형 길 (끝점 포함) — 관도를 까는 방식과 같다 */
export function pathBetween(a: { x: number; y: number }, b: { x: number; y: number }) {
  const out = [{ x: a.x, y: a.y }];
  let { x, y } = a;
  while (x !== b.x || y !== b.y) {
    if (Math.abs(b.x - x) >= Math.abs(b.y - y)) x += Math.sign(b.x - x);
    else y += Math.sign(b.y - y);
    out.push({ x, y });
  }
  return out;
}

/** 지금 서 있는 곳이 역참·나루면 그 종류 */
export function travelModeHere(s: GameState): TravelMode | null {
  const site = siteAt(s.world, s.player.x, s.player.y);
  return site?.kind === 'station' || site?.kind === 'ferry' ? site.kind : null;
}

/** 여기서 갈 수 있는 곳 (권역 순, 가까운 순). 역참·나루가 아니면 빈 목록 */
export function routesFrom(s: GameState, c: Content): Route[] {
  const mode = travelModeHere(s);
  if (!mode) return [];
  const t = c.balance.travel;
  const speed = mode === 'station' ? t.horseSpeed : t.boatSpeed;
  const fareRate = mode === 'station' ? t.horseFare : t.boatFare;
  const zoneOrder = (id: string) => s.world.zones.findIndex((z) => z.id === id);
  return s.world.sites
    .filter((x) => x.kind === mode && (x.x !== s.player.x || x.y !== s.player.y))
    .map((site): Route => {
      const dist = steps(site, s.player);
      const path = pathBetween(s.player, site).slice(1, -1);
      const dangers = path.map((p) => {
        const tile = tileAt(s.world, p.x, p.y);
        return tile ? getRegion(c, tile.regionId).danger : 0;
      });
      const avgDanger = dangers.length ? dangers.reduce((a, b) => a + b, 0) / dangers.length : 0;
      const ticks = Math.max(1, Math.ceil(dist / speed));
      const days = Math.max(1, ticks / c.balance.ticksPerDay);
      return {
        site,
        mode,
        zoneId: zoneAt(s.world, site.x, site.y) ?? '',
        dist,
        ticks,
        fare: Math.max(1, Math.ceil(dist * fareRate)),
        avgDanger,
        maxDanger: dangers.length ? Math.max(...dangers) : 0,
        incident: Math.min(
          t.incidentMax,
          (t.incidentBase + t.incidentPerDanger * avgDanger) * days * cargoRisk(s, c),
        ),
      };
    })
    .sort(
      (a, b) =>
        zoneOrder(a.zoneId) - zoneOrder(b.zoneId) ||
        a.dist - b.dist ||
        a.site.id.localeCompare(b.site.id),
    );
}

const zoneName = (c: Content, id: string) => c.zones.find((z) => z.id === id)?.name ?? id;

/** 습격 위험을 글로: 확률 + 길 위 가장 험한 땅이 지금 경지에 버거운지 */
function riskWord(ctx: Ctx, r: Route): string {
  const p = r.incident;
  const odds = p < 0.15 ? '낮음' : p < 0.3 ? '보통' : '높음';
  const level = dangerLevel(ctx.s.player, ctx.c, r.maxDanger);
  const ground = level === 2 ? ' · 무모함' : level === 1 ? ' · 버거움' : '';
  return `길 위의 위험 ${odds}(${Math.round(p * 100)}%)${ground}`;
}

function durationWord(ctx: Ctx, ticks: number): string {
  const per = ctx.c.balance.ticksPerDay;
  if (ticks < per) return `${ticks}시진`;
  const days = Math.floor(ticks / per);
  const rest = ticks % per;
  return rest ? `${days}일 ${rest}시진` : `${days}일`;
}

/** 여정 목록 */
export function travelLines(ctx: Ctx): string[] {
  const mode = travelModeHere(ctx.s);
  if (!mode)
    return ['역참이나 나루에서만 먼 길을 떠날 수 있다. (지도 목록에서 가까운 역참·나루를 찾아라)'];
  const routes = routesFrom(ctx.s, ctx.c);
  const w = MODE_WORD[mode];
  if (!routes.length) return [`이 ${w.place}에서 ${w.ride}로 갈 수 있는 곳이 없다.`];
  const p = ctx.s.player;
  return [
    `${w.place}: ${w.ride}로 갈 수 있는 곳 (여정 [번호])`,
    ...routes.map((r, i) => {
      const where = `${directionWord(r.site.x - p.x, r.site.y - p.y)} ${r.dist}걸음`;
      return `  ${i + 1}. ${r.site.name} [${zoneName(ctx.c, r.zoneId)}] — ${where} · ${durationWord(ctx, r.ticks)} · 삯 ${r.fare}냥 · ${riskWord(ctx, r)}`;
    }),
  ];
}

/** 권역에 처음 들어섰을 때·권역을 넘을 때 알림 */
export function zoneEntryLines(ctx: Ctx, fromZone: string | undefined): string[] {
  const p = ctx.s.player;
  const now = zoneAt(ctx.s.world, p.x, p.y);
  if (!now || now === fromZone) return [];
  const zone = ctx.c.zones.find((z) => z.id === now);
  const first = noteZone(ctx.s) !== null;
  if (!zone) return [];
  return first
    ? ['', `— ${zone.name}: 처음 밟는 권역 —`, zone.description]
    : [ctx.pickText(ctx.c.narration.zoneBorder, { zone: zone.name }, 'n.zoneBorder')];
}

/** 여정을 떠난다 */
export function travel(ctx: Ctx, index: number): void {
  const routes = routesFrom(ctx.s, ctx.c);
  const mode = travelModeHere(ctx.s);
  if (!mode) {
    ctx.say(...travelLines(ctx));
    return;
  }
  const r = routes[index];
  if (!r) {
    ctx.say('그런 행선지는 없다.', ...travelLines(ctx));
    return;
  }
  const p = ctx.s.player;
  if (p.silver < r.fare) {
    ctx.say(`삯 ${r.fare}냥이 모자란다. (가진 은자 ${p.silver}냥)`);
    return;
  }
  const w = MODE_WORD[mode];
  const fromZone = zoneAt(ctx.s.world, p.x, p.y);
  p.silver -= r.fare;
  ctx.s.record.travels += 1;
  ctx.say(
    ctx.pickText(
      ctx.c.narration[mode === 'station' ? 'travelHorse' : 'travelBoat'],
      {
        dest: r.site.name,
        fare: r.fare,
      },
      `n.travel.${mode}`,
    ),
  );
  const path = pathBetween(p, r.site);
  const rng = ctx.rng('encounter');
  if (path.length > 2 && rng.chance(r.incident)) {
    // 길 위의 일: 가던 길의 어딘가에서 내려 맞선다
    const k = rng.int(1, path.length - 2);
    const at = path[k] ?? r.site;
    ctx.s.tick += Math.max(1, Math.round((r.ticks * k) / (path.length - 1)));
    p.x = at.x;
    p.y = at.y;
    revealAround(ctx);
    ctx.say(...zoneEntryLines(ctx, fromZone));
    ctx.narrate(mode === 'station' ? 'travelAmbushRoad' : 'travelAmbushRiver', {
      dest: r.site.name,
    });
    if (!rollEncounter(ctx, 1, true))
      ctx.say(`${w.ride}에서 내린 채 길 한가운데 남았다. 남은 길은 걸어야 한다.`);
    return;
  }
  ctx.s.tick += r.ticks;
  p.x = r.site.x;
  p.y = r.site.y;
  revealAround(ctx);
  ctx.say(...zoneEntryLines(ctx, fromZone));
  ctx.say(`${durationWord(ctx, r.ticks)} 만에 ${r.site.name}에 닿았다.`);
}

/**
 * 권역 지도 (낭독 모드용): 권역마다 방향·위험·아는 장소·관문을 글로.
 * 격자 지도를 읽지 못해도 권역을 건너는 길을 찾을 수 있게 한다.
 */
export function zoneMapLines(ctx: Ctx): string[] {
  const { world, explored, player } = ctx.s;
  const here = zoneAt(world, player.x, player.y);
  const known = (x: Site) => !!explored[x.y * world.width + x.x];
  const lines = ['강호의 권역'];
  for (const z of world.zones) {
    const def = ctx.c.zones.find((d) => d.id === z.id);
    const sites = world.sites.filter((x) => zoneAt(world, x.x, x.y) === z.id);
    const count = (kind: Site['kind']) => sites.filter((x) => x.kind === kind && known(x)).length;
    const total = (kind: Site['kind']) => sites.filter((x) => x.kind === kind).length;
    const cx = z.x + Math.floor(z.width / 2);
    const cy = z.y + Math.floor(z.height / 2);
    const where = z.id === here ? '지금 있는 곳' : `${directionWord(cx - player.x, cy - player.y)}`;
    const visited = ctx.s.record.zones.includes(z.id) ? '' : ' · 가 본 적 없음';
    const danger = def?.start
      ? '시작 마을에서 멀수록 험함'
      : `관문 곁 위험 ${def?.danger[0] ?? '?'} → 깊은 곳 ${def?.danger[1] ?? '?'}`;
    lines.push(
      `  ${z.id === here ? '▶' : '·'} ${def?.name ?? z.id} — ${where} · ${danger}${visited}`,
      `     아는 마을 ${count('town')}/${total('town')} · 역참 ${count('station')}/${total('station')} · 나루 ${count('ferry')}/${total('ferry')}`,
    );
    for (const g of world.sites.filter((x) => x.kind === 'gate' && x.refId === z.id)) {
      const d = steps(g, player);
      lines.push(
        `     관문 ${g.name}: ${d === 0 ? '여기' : `${directionWord(g.x - player.x, g.y - player.y)} ${d}걸음`} · (${g.x}, ${g.y})`,
      );
    }
  }
  return lines;
}
