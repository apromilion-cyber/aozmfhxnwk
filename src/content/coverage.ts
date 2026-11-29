import type { Content, Terrain } from './schema.js';

/**
 * 콘텐츠 분포와 도달 가능성 (M13.3). 순수 함수만 둔다.
 * - `tests/volume.test.ts` 는 도달 가능성 검사(`orphan*`·`unreachable*`·`encounterGaps`)가 비어 있는지 본다.
 * - `scripts/content-report.ts` 는 분포 표와 경고를 `docs/content-report.md` 로 쓴다.
 */

export const FIELD_TERRAINS = [
  '평야',
  '산악',
  '강호',
  '사막',
  '밀림',
  '설원',
] as const satisfies readonly Terrain[];
/** 인카운터 위험도 구간 (지역 위험도 0~9 + 보정으로 1~10) */
export const ENCOUNTER_DANGERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** 3기 2.0 목표 규모 (docs/ROADMAP.md "출발점과 2.0 목표 규모") */
export const TARGETS_2_0 = {
  regions: 50,
  martialArts: 150,
  manuals: 90,
  enemies: 90,
  fortunes: 60,
  encounters: 300,
  factions: 13,
  backgrounds: 12,
  endings: 10,
} as const;

/** 기연의 모든 선택 결과 */
export function fortuneOutcomes(c: Content) {
  return c.fortunes.flatMap((f) =>
    Object.values(f.nodes).flatMap((n) =>
      n.choices.flatMap((ch) => [ch.success, ...(ch.failure ? [ch.failure] : [])]),
    ),
  );
}

/** 비경 보물 방의 보상 (M14.4) */
export function delveRewards(c: Content) {
  return c.delves.flatMap((d) =>
    Object.values(d.rooms).flatMap((r) => (r.treasure ? [r.treasure] : [])),
  );
}

/** 어느 인카운터도 펼치지 않는 진법 id (M16.4) */
export function orphanFormations(c: Content): string[] {
  return c.formations
    .filter((f) => !c.encounters.some((e) => e.kind === 'combat' && e.formation === f.id))
    .map((f) => f.id);
}

/** 어느 적도 쓰지 않는 고수 패턴 id (M16.5) */
export function orphanPatterns(c: Content): string[] {
  return c.patterns.filter((p) => !c.enemies.some((e) => e.pattern === p.id)).map((p) => p.id);
}

/** 이어진 기연도 인카운터도 없는 명승 id (M14.5) */
export function lonelyLandmarks(c: Content): string[] {
  return c.landmarks
    .filter(
      (l) =>
        !c.fortunes.some((f) => f.landmark === l.id) ||
        !c.encounters.some((e) => e.landmark === l.id),
    )
    .map((l) => l.id);
}

/** 얻을 길도 없고 적도 쓰지 않는 무공 id */
export function orphanArts(c: Content): string[] {
  const obtainable = new Set<string>([
    ...c.backgrounds.flatMap((b) => b.startingArts),
    ...c.factions.flatMap((f) => f.teachings.map((t) => t.artId)),
    ...c.manuals.map((m) => m.artId),
    ...fortuneOutcomes(c).flatMap((o) => (o.learnArt ? [o.learnArt] : [])),
    ...delveRewards(c).flatMap((o) => (o.learnArt ? [o.learnArt] : [])),
    ...c.enemies.flatMap((e) => e.arts),
    ...c.factions.flatMap((f) => f.arts),
  ]);
  // bare_hand 는 무공이 없을 때 쓰는 기본기 (로더가 존재를 강제)
  return c.martialArts
    .filter((a) => a.id !== 'bare_hand' && !obtainable.has(a.id))
    .map((a) => a.id);
}

/** 노점(가격 0이면 안 팖)·기연·적의 낙하 어디로도 단편을 얻을 수 없는 비급 id */
export function orphanManuals(c: Content): string[] {
  const fromFortune = new Set(
    [...fortuneOutcomes(c), ...delveRewards(c)].flatMap((o) => (o.manual ? [o.manual.id] : [])),
  );
  const foeArts = new Set([
    ...c.enemies.flatMap((e) => e.arts),
    ...c.factions.flatMap((f) => f.arts),
  ]);
  return c.manuals
    .filter((m) => m.price === 0 && !fromFortune.has(m.id) && !foeArts.has(m.artId))
    .map((m) => m.id);
}

/** 인카운터나 기연 전투로 나오지 않는 적 id */
export function unseenEnemies(c: Content): string[] {
  const appears = new Set([
    ...c.encounters.flatMap((e) =>
      e.kind === 'combat' ? [e.enemyId, ...(e.reinforcements ?? [])] : [],
    ),
    ...fortuneOutcomes(c).flatMap((o) => (o.combat ? [o.combat] : [])),
    ...c.delves.flatMap((d) =>
      Object.values(d.rooms).flatMap((r) => (r.guardian ? [r.guardian] : [])),
    ),
  ]);
  return c.enemies.filter((e) => !appears.has(e.id)).map((e) => e.id);
}

/** 시작 노드에서 닿지 않는 기연 노드 ("기연id.노드id") */
export function unreachableNodes(c: Content): string[] {
  const out: string[] = [];
  for (const f of c.fortunes) {
    const seen = new Set([f.start]);
    const queue = [f.start];
    while (queue.length) {
      const node = f.nodes[queue.shift() ?? ''];
      for (const ch of node?.choices ?? [])
        for (const o of [ch.success, ch.failure])
          for (const next of [o?.goto, o?.winGoto])
            if (next && !seen.has(next)) {
              seen.add(next);
              queue.push(next);
            }
    }
    for (const k of Object.keys(f.nodes)) if (!seen.has(k)) out.push(`${f.id}.${k}`);
  }
  return out;
}

/** 위험도 d·지형 t 에서 일어날 수 있는 인카운터 수 */
export function encounterCount(
  c: Content,
  kind: 'combat' | 'event',
  d: number,
  t: Terrain,
): number {
  return c.encounters.filter(
    (e) =>
      !e.landmark &&
      e.kind === kind &&
      d >= e.minDanger &&
      d <= e.maxDanger &&
      (!e.terrains || e.terrains.includes(t)),
  ).length;
}

/** 인카운터가 하나도 없는 칸 ("위험도 d 지형 kind") */
export function encounterGaps(c: Content): string[] {
  const out: string[] = [];
  for (const d of ENCOUNTER_DANGERS)
    for (const t of FIELD_TERRAINS)
      for (const kind of ['combat', 'event'] as const)
        if (encounterCount(c, kind, d, t) === 0) out.push(`위험도 ${d} ${t} ${kind}`);
  return out;
}

/** 위험도를 감당할 만한 가장 낮은 경지의 순번 (`balance.realmSafeDanger`) */
/** 지역 위험도의 상한 (스키마 `RegionSchema.danger`) */
const MAX_DANGER = 10;

export function realmForDanger(c: Content, danger: number): number {
  const list = c.balance.realmSafeDanger;
  const i = list.findIndex((safe) => danger <= safe);
  return i < 0 ? list.length - 1 : i;
}

/** 적이 처음 나오는 위험도 (인카운터의 minDanger 최솟값, 기연 전용이면 null) */
export function enemyFirstDanger(c: Content, enemyId: string): number | null {
  const ds = c.encounters.flatMap((e) =>
    e.kind === 'combat' && (e.enemyId === enemyId || e.reinforcements?.includes(enemyId))
      ? [e.minDanger]
      : [],
  );
  return ds.length ? Math.min(...ds) : null;
}

export interface CoverageReport {
  totals: { key: keyof typeof TARGETS_2_0; label: string; now: number; target: number }[];
  /** [위험도][지형] = 전투/이벤트 수 */
  grid: { danger: number; cells: { terrain: Terrain; combat: number; event: number }[] }[];
  /** 경지별: 감당할 만한 지역 수, 그 대역에서 처음 나오는 적 수 */
  realms: {
    name: string;
    maxDanger: number;
    offMap: boolean;
    trial: boolean;
    regions: number;
    enemies: number;
  }[];
  /** 무공 계열 × 단계 */
  styleTiers: { style: string; byTier: number[]; total: number }[];
  maxTier: number;
  factions: {
    name: string;
    arts: number;
    teachings: number;
    enemies: number;
    encounters: number;
  }[];
  regionsByTerrain: { terrain: Terrain; count: number; dangers: number[] }[];
  orphans: {
    arts: string[];
    manuals: string[];
    enemies: string[];
    nodes: string[];
    gaps: string[];
  };
  /** M14: 권역별 지역·비경·명승 */
  zones: {
    name: string;
    size: string;
    towns: number;
    regions: number;
    dangers: number[];
    entry: boolean;
    delves: number;
    landmarks: number;
  }[];
  warnings: string[];
}

/** 쏠림·빈칸 경고 기준: 칸마다 이보다 적으면 경고 */
const THIN = {
  combat: 5,
  event: 10,
  realmRegions: 4,
  realmEnemies: 4,
  terrainRegions: 3,
  zoneRegions: 4,
} as const;

export function coverage(c: Content): CoverageReport {
  const labels: Record<keyof typeof TARGETS_2_0, [string, number]> = {
    regions: ['지역', c.regions.length],
    martialArts: ['무공', c.martialArts.length],
    manuals: ['비급', c.manuals.length],
    enemies: ['적', c.enemies.length],
    fortunes: ['기연', c.fortunes.length],
    encounters: ['인카운터', c.encounters.length],
    factions: ['세력', c.factions.length],
    backgrounds: ['출신', c.backgrounds.length],
    endings: ['엔딩', c.legacy.endings.length],
  };
  const totals = (Object.keys(TARGETS_2_0) as (keyof typeof TARGETS_2_0)[]).map((key) => ({
    key,
    label: labels[key][0],
    now: labels[key][1],
    target: TARGETS_2_0[key],
  }));

  const grid = ENCOUNTER_DANGERS.map((danger) => ({
    danger,
    cells: FIELD_TERRAINS.map((terrain) => ({
      terrain,
      combat: encounterCount(c, 'combat', danger, terrain),
      event: encounterCount(c, 'event', danger, terrain),
    })),
  }));

  const safe = c.balance.realmSafeDanger;
  const realms = c.realms.map((r, i) => {
    const lo = i === 0 ? -1 : (safe[i - 1] ?? 0);
    const hi = safe[i] ?? 10;
    return {
      name: r.name,
      maxDanger: hi,
      /** 대역이 지역 위험도(0~10) 밖: 지도 위가 아니라 비경 심처·고수로 채운다 (M15) */
      offMap: lo >= MAX_DANGER,
      trial: r.trial,
      regions: c.regions.filter((g) => g.id !== 'town' && g.danger > lo && g.danger <= hi).length,
      enemies: c.enemies.filter((e) => {
        const d = enemyFirstDanger(c, e.id);
        return d !== null && d > lo && d <= hi;
      }).length,
    };
  });

  const maxTier = Math.max(...c.martialArts.map((a) => a.tier));
  const styles = [...new Set(c.martialArts.map((a) => a.style))];
  const styleTiers = styles.map((style) => {
    const arts = c.martialArts.filter((a) => a.style === style && a.id !== 'bare_hand');
    const byTier = Array.from(
      { length: maxTier },
      (_, i) => arts.filter((a) => a.tier === i + 1).length,
    );
    return { style, byTier, total: arts.length };
  });

  const factions = c.factions.map((f) => ({
    name: f.name,
    arts: f.arts.length,
    teachings: f.teachings.length,
    enemies: c.enemies.filter((e) => e.factionId === f.id).length,
    encounters: c.encounters.filter((e) => e.faction === f.id).length,
  }));

  const regionsByTerrain = FIELD_TERRAINS.map((terrain) => {
    const rs = c.regions.filter((r) => r.terrain === terrain);
    return { terrain, count: rs.length, dangers: rs.map((r) => r.danger).sort((a, b) => a - b) };
  });

  const orphans = {
    arts: orphanArts(c),
    manuals: orphanManuals(c),
    enemies: unseenEnemies(c),
    nodes: unreachableNodes(c),
    gaps: encounterGaps(c),
  };

  const startId = c.zones.find((z) => z.start)?.id;
  const inZone = (zone: string | undefined, id: string) =>
    zone === id ||
    (!zone && id === startId) ||
    (!!zone && !c.zones.some((z) => z.id === zone) && id === startId);
  const zones = c.zones.map((z) => {
    const own = c.regions.filter(
      (r) => r.id !== 'town' && (r.zone === z.id || (z.start && !r.zone)),
    );
    return {
      name: z.name,
      size: `${z.width}×${z.height}`,
      towns: z.towns,
      regions: own.length,
      dangers: own.map((r) => r.danger).sort((a, b) => a - b),
      entry: z.start || own.some((r) => r.danger <= z.danger[0] + 1),
      delves: c.delves.filter((d) => inZone(d.zone, z.id)).length,
      landmarks: c.landmarks.filter((l) => inZone(l.zone, z.id)).length,
    };
  });

  const warnings: string[] = [];
  for (const z of zones) {
    if (z.regions < THIN.zoneRegions) warnings.push(`권역 ${z.name}의 지역이 ${z.regions}개`);
    if (!z.entry) warnings.push(`권역 ${z.name}: 관문 곁에 놓일 낮은 위험도의 입구 지역이 없음`);
    if (!z.delves) warnings.push(`권역 ${z.name}에 비경이 없음`);
    if (!z.landmarks) warnings.push(`권역 ${z.name}에 명승이 없음`);
  }
  for (const row of grid)
    for (const cell of row.cells)
      for (const kind of ['combat', 'event'] as const)
        if (cell[kind] < THIN[kind])
          warnings.push(
            `인카운터 빈약: 위험도 ${row.danger} ${cell.terrain} ${kind === 'combat' ? '전투' : '이벤트'} ${cell[kind]}개`,
          );
  for (const r of realms) {
    if (r.offMap) continue;
    if (r.regions < THIN.realmRegions)
      warnings.push(`경지 ${r.name} 대역(위험도 ~${r.maxDanger})의 지역이 ${r.regions}개`);
    if (r.enemies < THIN.realmEnemies)
      warnings.push(`경지 ${r.name} 대역에서 처음 나오는 적이 ${r.enemies}종`);
  }
  for (const r of c.realms)
    if (r.trial && !r.breakthrough)
      warnings.push(`돌파 시련 경지 ${r.name}에 시련 정의(breakthrough)가 없음 — 넘을 길이 없다`);
  for (const s of styleTiers)
    s.byTier.forEach((n, i) => {
      if (n === 0) warnings.push(`무공 계열 ${s.style}에 ${i + 1}단계 무공이 없음`);
    });
  for (const f of factions)
    if (f.enemies === 0 && f.encounters === 0)
      warnings.push(`세력 ${f.name}: 소속 적·세력 인카운터가 없음 (강호에서 마주칠 일이 NPC뿐)`);
  for (const t of regionsByTerrain)
    if (t.count < THIN.terrainRegions) warnings.push(`지형 ${t.terrain}의 지역이 ${t.count}개`);
  // 지형마다 경지 대역별로 지역이 하나는 있어야 그 경지의 무인이 그 지형을 돌아다닐 수 있다
  // 돌파 시련 경지(M15, 초절정부터)는 몇 사람만 닿는 경지라 지형마다 대역을 요구하지 않는다
  for (const t of regionsByTerrain)
    realms.forEach((r, i) => {
      if (r.trial) return;
      const lo = i === 0 ? -1 : (safe[i - 1] ?? 0);
      if (!t.dangers.some((d) => d > lo && d <= r.maxDanger))
        warnings.push(
          `지형 ${t.terrain}에 경지 ${r.name} 대역(위험도 ${lo + 1 === r.maxDanger ? r.maxDanger : `${lo + 1}~${r.maxDanger}`}) 지역이 없음`,
        );
    });

  return {
    totals,
    grid,
    realms,
    styleTiers,
    maxTier,
    factions,
    regionsByTerrain,
    orphans,
    zones,
    warnings,
  };
}

/** 마크다운 리포트 */
export function formatCoverage(r: CoverageReport): string {
  const L: string[] = [];
  const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  const sep = (n: number) => row(Array.from({ length: n }, () => '---'));
  L.push('# 콘텐츠 분포 리포트', '');
  L.push(
    '`npm run content:report` 로 생성한다. 손으로 고치지 않는다. 판정 기준은 `src/content/coverage.ts`.',
    '',
  );

  L.push('## 총량과 2.0 목표', '', row(['콘텐츠', '현재', '2.0 목표', '진척']), sep(4));
  for (const t of r.totals)
    L.push(
      row([t.label, t.now, t.target, `${Math.min(100, Math.round((t.now / t.target) * 100))}%`]),
    );

  L.push('', '## 도달 가능성', '');
  const o = r.orphans;
  const list = (name: string, xs: string[]) =>
    `- ${name}: ${xs.length ? xs.join(', ') : '없음 ✅'}`;
  L.push(
    list('얻을 길 없는 무공', o.arts),
    list('단편을 얻을 길 없는 비급', o.manuals),
    list('등장하지 않는 적', o.enemies),
    list('닿지 않는 기연 노드', o.nodes),
    list('인카운터가 없는 칸', o.gaps),
  );

  L.push('', '## 위험도 × 지형 인카운터 (전투/이벤트)', '');
  L.push(row(['위험도', ...FIELD_TERRAINS]), sep(FIELD_TERRAINS.length + 1));
  for (const g of r.grid)
    L.push(
      row([
        g.danger,
        ...g.cells.map(
          (x) =>
            `${x.combat}/${x.event}${x.combat < THIN.combat || x.event < THIN.event ? ' ⚠' : ''}`,
        ),
      ]),
    );

  L.push(
    '',
    '## 경지 대역',
    '',
    '대역은 `balance.realmSafeDanger`(경지별 감당할 만한 위험도)로 나눈다. 위험도 상한이 10을 넘는 대역은 지도 밖(비경 심처·고수)이라 지역·적 수를 따지지 않는다. ✦는 돌파 시련 경지.',
    '',
  );
  L.push(row(['경지', '위험도 상한', '지역', '이 대역에서 처음 나오는 적']), sep(4));
  for (const x of r.realms)
    L.push(
      row([
        `${x.name}${x.trial ? ' ✦' : ''}`,
        x.maxDanger,
        x.offMap ? '지도 밖' : x.regions,
        x.offMap ? '—' : x.enemies,
      ]),
    );

  L.push('', '## 지형별 지역', '', row(['지형', '지역 수', '위험도']), sep(3));
  for (const t of r.regionsByTerrain) L.push(row([t.terrain, t.count, t.dangers.join(' ')]));

  L.push('', '## 무공 계열 × 단계', '');
  const tiers = Array.from({ length: r.maxTier }, (_, i) => `${i + 1}단계`);
  L.push(row(['계열', ...tiers, '합계']), sep(r.maxTier + 2));
  for (const s of r.styleTiers) L.push(row([s.style, ...s.byTier, s.total]));

  L.push('', '## 세력', '', row(['세력', '무공', '전수', '소속 적', '세력 인카운터']), sep(5));
  for (const f of r.factions) L.push(row([f.name, f.arts, f.teachings, f.enemies, f.encounters]));

  L.push(
    '',
    '## 권역 (M14)',
    '',
    row(['권역', '크기', '마을', '지역', '지역 위험도', '입구 지역', '비경', '명승']),
    row(['---', '---', '--:', '--:', '---', '---', '--:', '--:']),
    ...r.zones.map((z) =>
      row([
        z.name,
        z.size,
        z.towns,
        z.regions,
        z.dangers.join(' '),
        z.entry ? '있음' : '없음 ⚠',
        z.delves,
        z.landmarks,
      ]),
    ),
  );
  L.push('', `## 경고 (${r.warnings.length}건)`, '');
  L.push(
    '볼륨 단계에서 채울 빈칸과 쏠림이다. 모두 없앨 필요는 없지만, 새 콘텐츠는 여기부터 채운다.',
    '',
  );
  L.push(...(r.warnings.length ? r.warnings.map((w) => `- ${w}`) : ['- 없음']));
  L.push('');
  return L.join('\n');
}
