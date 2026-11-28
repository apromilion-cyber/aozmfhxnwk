import type { Content } from '../content/schema.js';
import { getFaction, getRegion, realmFor } from '../content/lookup.js';
import { siteAt, tileAt, zoneAt, type SiteKind } from '../world/generate.js';
import type { Ctx } from './context.js';
import type { GameState, Player } from './state.js';
import { territoryAt } from './territory.js';
import { landmarkLine } from './landmark.js';

/** 지금 선 권역을 처음 디뎠으면 기록한다 (M14). 처음이면 그 권역 id 를 돌려준다 */
export function noteZone(s: Pick<GameState, 'world' | 'player' | 'record'>): string | null {
  const id = zoneAt(s.world, s.player.x, s.player.y);
  if (!id || s.record.zones.includes(id)) return null;
  s.record.zones.push(id);
  return id;
}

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

/** 장소 종류의 이름 */
export const SITE_WORD: Record<SiteKind, string> = {
  town: '마을',
  hq: '본산',
  gate: '관문',
  station: '역참',
  ferry: '나루',
  landmark: '명승',
  delve: '비경',
};

/** 지도 기호 (마을·본산은 지형 기호 대신) */
const SITE_SYMBOL: Record<SiteKind, string> = {
  town: '#',
  hq: '&',
  gate: 'H',
  station: 'S',
  ferry: 'F',
  landmark: 'L',
  delve: 'D',
};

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
      else if (t.siteId) {
        const site = siteAt(world, x, y);
        line += site ? SITE_SYMBOL[site.kind] : '?';
      } else if (t.road) line += '=';
      else line += SYMBOL[t.terrain] ?? '?';
    }
    lines.push(`|${line}|`);
  }
  const border = '+' + '-'.repeat(world.width) + '+';
  return [
    border,
    ...lines,
    border,
    '@ 나  # 마을  & 문파 본산  H 관문  S 역참  F 나루  L 명승  D 비경  = 관도',
    '. 평야  ^ 산악  ~ 물가  : 사막  % 밀림  * 설원',
    '(지도 목록: 주변 지형과 아는 장소를 글로 본다)',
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
  const surroundings = surroundingLines(ctx);
  if (known.length === 0) return [...surroundings, '아는 장소가 없다.'];
  return [
    ...surroundings,
    '알고 있는 장소 (가까운 순)',
    ...known.map(({ site, dx, dy, dist }) => {
      const kind = SITE_WORD[site.kind];
      const where = dist === 0 ? '지금 있는 곳' : `${directionWord(dx, dy)} ${dist}걸음`;
      return `  ${site.name} (${kind}) — ${where} · (${site.x}, ${site.y})`;
    }),
  ];
}

const dangerMark = (danger: number) =>
  danger === 0 ? '평온' : '위험 ' + '!'.repeat(Math.max(1, Math.ceil(danger / 2)));

/** 지금 경지로 감당할 만한 지역 위험도 (`balance.realmSafeDanger`) */
export function safeDanger(p: Player, c: Content): number {
  const list = c.balance.realmSafeDanger;
  const i = Math.max(0, c.realms.indexOf(realmFor(c, p.exp)));
  return list[Math.min(i, list.length - 1)] ?? 0;
}

/** 경지에 견준 위험: 0 감당할 만함 · 1 버거움 · 2 무모함 */
export function dangerLevel(p: Player, c: Content, danger: number): 0 | 1 | 2 {
  const over = danger - safeDanger(p, c);
  if (over <= 0) return 0;
  return over > c.balance.dangerRecklessMargin ? 2 : 1;
}

const LEVEL_WORD = ['', '버거움', '무모함'] as const;

/** "위험 !!" 에 경지 기준 평가를 붙인다: "위험 !!! · 버거움" (색 없이도 글자로 전달) */
function dangerTag(ctx: Ctx, danger: number): string {
  const word = LEVEL_WORD[dangerLevel(ctx.s.player, ctx.c, danger)];
  return word ? `${dangerMark(danger)} · ${word}` : dangerMark(danger);
}

/**
 * 경지에 비해 더 험한 땅으로 넘어왔으면 경고한다 (공정한 죽음, RULES 5.3).
 * 같은 급의 땅을 계속 걸을 때는 반복하지 않는다.
 */
export function dangerShiftWarning(ctx: Ctx, beforeDanger: number): string | null {
  const p = ctx.s.player;
  const tile = tileAt(ctx.s.world, p.x, p.y);
  if (!tile) return null;
  const now = dangerLevel(p, ctx.c, getRegion(ctx.c, tile.regionId).danger);
  if (now === 0 || now <= dangerLevel(p, ctx.c, beforeDanger)) return null;
  const realm = realmFor(ctx.c, p.exp).name;
  return now === 2
    ? `⚠ 무모한 걸음이다. 지금 경지(${realm})로는 이 땅의 적을 당해 내기 어렵다. 물러서기를 권한다.`
    : `⚠ 지금 경지(${realm})에는 버거운 땅이다. 기혈을 넉넉히 두고 움직여라.`;
}

/** 지형 요약이 내다보는 걸음 수 */
const SURVEY_RANGE = 3;

/**
 * 사방으로 몇 걸음 안의 지형을 문장으로: "북쪽 — 1걸음 대평원(평온), 2~3걸음 흑풍령(위험 !! · 버거움)".
 * 격자 지도를 읽을 수 없는 화면낭독기 사용자를 위한 것이다. 가 보지 않은 칸은 "알 수 없음".
 */
export function surroundingLines(ctx: Ctx): string[] {
  const { world, explored, player } = ctx.s;
  const lines = DIRS.map(([label, dx, dy]) => {
    const runs: { from: number; to: number; text: string }[] = [];
    for (let k = 1; k <= SURVEY_RANGE; k++) {
      const t = tileAt(world, player.x + dx * k, player.y + dy * k);
      if (!t) {
        runs.push({ from: k, to: k, text: '강호의 끝' });
        break;
      }
      let text = '알 수 없음';
      if (explored[t.y * world.width + t.x]) {
        const site = siteAt(world, t.x, t.y);
        const region = getRegion(ctx.c, t.regionId);
        text = `${site?.name ?? region.name}(${dangerTag(ctx, region.danger)})${t.road && !site ? ' 관도' : ''}`;
      }
      const last = runs[runs.length - 1];
      if (last && last.text === text) last.to = k;
      else runs.push({ from: k, to: k, text });
    }
    const parts = runs.map((r) =>
      r.text === '강호의 끝'
        ? '그 너머는 강호의 끝'
        : `${r.from === r.to ? r.from : `${r.from}~${r.to}`}걸음 ${r.text}`,
    );
    return `  ${label}쪽 — ${parts.join(', ')}`;
  });
  return [`주변 지형 (${SURVEY_RANGE}걸음 안)`, ...lines];
}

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
    return [`${label}: ${site?.name ?? region.name}(${dangerTag(ctx, region.danger)})`];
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
  const tags = [dangerTag(ctx, region.danger)];
  if (ctx.s.world.zones.length > 1) {
    const zone = ctx.c.zones.find((z) => z.id === zoneAt(ctx.s.world, x, y));
    if (zone) tags.unshift(zone.name);
  }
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
  } else if (site?.kind === 'station' || site?.kind === 'ferry') {
    lines.push(
      site.kind === 'station'
        ? '역참이다. 마구간에서 말 울음이 들리고, 역참지기가 장부를 넘긴다.'
        : '나루다. 사공들이 배를 묶어 두고 손님을 기다린다.',
      `여정(travel): ${site.kind === 'station' ? '말을 빌려 다른 역참으로' : '배를 타고 다른 나루로'} 먼 길을 간다`,
    );
  } else if (site?.kind === 'landmark') {
    const l = ctx.c.landmarks.find((x) => x.id === site.refId);
    lines.push(l ? landmarkLine(ctx, l) : region.description);
  } else if (site?.kind === 'delve') {
    const d = ctx.c.delves.find((x) => x.id === site.refId);
    lines.push(
      d?.description ?? region.description,
      '비경의 입구다. 들어가기(enter): 안의 위험을 먼저 살핀다 · 들어가기 확정: 들어간다',
    );
  } else if (site?.kind === 'gate') {
    const zone = ctx.c.zones.find((z) => z.id === site.refId);
    lines.push(
      `${zone?.name ?? '다른 권역'}과(와) 그 바깥을 가르는 관문이다. 관문지기가 오가는 이의 행색을 살핀다.`,
      '(지도 권역: 권역마다 방향과 관문을 글로 본다)',
    );
  } else {
    lines.push(region.description);
  }
  lines.push(exitsLine(ctx));
  return lines;
}
