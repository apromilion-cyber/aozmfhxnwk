import { getFaction, getRegion } from '../content/lookup.js';
import { siteAt, tileAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import { territoryAt } from './territory.js';

/** 플레이어 주변을 지도에 밝힌다 */
export function revealAround(ctx: Ctx, radius = ctx.c.balance.revealRadius): void {
  const { x, y } = ctx.s.player;
  const w = ctx.s.world.width;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (tileAt(ctx.s.world, x + dx, y + dy)) ctx.s.explored[(y + dy) * w + (x + dx)] = true;
    }
  }
}

const SYMBOL: Record<string, string> = {
  평야: '.',
  산악: '^',
  강호: '~',
  사막: ':',
  밀림: '%',
  설원: '*',
  도시: '#',
};

/** 탐색한 지역의 지도 (ASCII). 엔진은 문자열만 만들고 UI 가 출력한다. */
export function mapLines(ctx: Ctx): string[] {
  const { world, explored, player } = ctx.s;
  const lines: string[] = [];
  for (let y = 0; y < world.height; y++) {
    let line = '';
    for (let x = 0; x < world.width; x++) {
      const i = y * world.width + x;
      const t = world.tiles[i];
      if (!t) continue;
      if (x === player.x && y === player.y) line += '@';
      else if (!explored[i]) line += ' ';
      else if (t.siteId) line += t.siteId.startsWith('hq') ? '&' : '#';
      else if (t.road) line += '=';
      else line += SYMBOL[t.terrain] ?? '?';
    }
    lines.push(`|${line}|`);
  }
  const border = '+' + '-'.repeat(world.width) + '+';
  return [
    border,
    ...lines,
    border,
    '@ 나  # 마을  & 문파 본산  = 관도  . 평야  ^ 산악  ~ 물가  : 사막  % 밀림  * 설원',
    '(지도 목록: 아는 장소를 방향·거리로 본다)',
  ];
}

/** 방향 말: dx·dy → "북동쪽" (같은 자리면 "여기") */
export function directionWord(dx: number, dy: number): string {
  const ns = dy < 0 ? '북' : dy > 0 ? '남' : '';
  const ew = dx > 0 ? '동' : dx < 0 ? '서' : '';
  return ns || ew ? `${ns}${ew}쪽` : '여기';
}

/**
 * 지도 목록: 알고 있는 마을·본산을 가까운 순으로. 격자 지도를 읽기 어려운
 * 화면낭독기 사용자도 길을 찾을 수 있게 한다.
 */
export function siteListLines(ctx: Ctx): string[] {
  const { world, explored, player } = ctx.s;
  const known = world.sites
    .filter((site) => explored[site.y * world.width + site.x])
    .map((site) => {
      const dx = site.x - player.x;
      const dy = site.y - player.y;
      return { site, dx, dy, dist: Math.abs(dx) + Math.abs(dy) };
    })
    .sort((a, b) => a.dist - b.dist || a.site.id.localeCompare(b.site.id));
  if (known.length === 0) return ['아는 장소가 없다.'];
  return [
    '알고 있는 장소 (가까운 순)',
    ...known.map(({ site, dx, dy, dist }) => {
      const kind = site.kind === 'hq' ? '본산' : '마을';
      const where = dist === 0 ? '지금 있는 곳' : `${directionWord(dx, dy)} ${dist}걸음`;
      return `  ${site.name} (${kind}) — ${where} · (${site.x}, ${site.y})`;
    }),
  ];
}

const dangerMark = (danger: number) =>
  danger === 0 ? '평온' : '위험 ' + '!'.repeat(Math.max(1, Math.ceil(danger / 2)));

const DIRS = [
  ['북', 0, -1],
  ['남', 0, 1],
  ['동', 1, 0],
  ['서', -1, 0],
] as const;

/** 사방의 지역과 위험도 미리보기 (공정한 죽음, RULES 5.3) */
export function exitsLine(ctx: Ctx): string {
  const { x, y } = ctx.s.player;
  const parts = DIRS.flatMap(([label, dx, dy]) => {
    const t = tileAt(ctx.s.world, x + dx, y + dy);
    if (!t) return [];
    const site = siteAt(ctx.s.world, t.x, t.y);
    const region = getRegion(ctx.c, t.regionId);
    return [`${label}: ${site?.name ?? region.name}(${dangerMark(region.danger)})`];
  });
  return `  ${parts.join(' · ')}`;
}

/** 현재 위치 묘사 */
export function locationLines(ctx: Ctx): string[] {
  const { x, y } = ctx.s.player;
  const tile = tileAt(ctx.s.world, x, y);
  if (!tile) return ['알 수 없는 곳이다.'];
  const region = getRegion(ctx.c, tile.regionId);
  const site = siteAt(ctx.s.world, x, y);
  const owner = territoryAt(ctx.s, x, y);
  const tags = [dangerMark(region.danger)];
  if (tile.road) tags.push('관도');
  if (owner) tags.push(`${getFaction(ctx.c, owner).name}의 영역`);
  const title = site ? `${site.name}` : region.name;
  const lines = [`[${title}] (${x}, ${y}) · ${tags.join(' · ')}`];
  if (site?.kind === 'hq' && site.factionId) {
    lines.push(
      `${getFaction(ctx.c, site.factionId).name}의 본산이다. 문도들이 오가며 경계를 선다.`,
      '문파(sect) · 입문 · 배움 [번호] · 과제',
    );
  } else if (site?.kind === 'town') {
    const host = site.factionId
      ? ` ${getFaction(ctx.c, site.factionId).name}의 깃발이 걸려 있다.`
      : '';
    lines.push(
      `${region.description}${host}`,
      '객잔(inn) · 소문(rumor) · 상점(shop) · 의뢰(board) · 서책(노점) · 감정 [번호]',
    );
  } else {
    lines.push(region.description);
  }
  lines.push(exitsLine(ctx));
  return lines;
}
