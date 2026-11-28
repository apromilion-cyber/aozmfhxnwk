/**
 * 콘텐츠 분포 리포트 (M13.3): 경지·지형·세력별 콘텐츠 분포, 빈칸과 쏠림 경고.
 *
 * 사용법: npm run content:report [경로]   (기본 docs/content-report.md)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { format } from 'prettier';
import { coverage, formatCoverage } from '../src/content/coverage.js';
import { loadContent } from '../src/content/load.js';
import { Rng } from '../src/core/rng.js';
import { generateWorld, zoneAt } from '../src/world/generate.js';

const path = process.argv[2] ?? 'docs/content-report.md';
const content = loadContent();
const report = coverage(content);
// 권역에 그 지형의 지역이 없어 다른 권역의 지역을 빌려 쓴 칸 (시드 몇 개로 실제 생성해 본다)
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const borrowed = new Map<string, { n: number; total: number; terrains: Set<string> }>();
for (const seed of SEEDS) {
  const w = generateWorld(new Rng(seed).fork('world'), content);
  for (const t of w.tiles) {
    const zid = zoneAt(w, t.x, t.y) ?? '';
    const zone = content.zones.find((z) => z.id === zid);
    const r = content.regions.find((x) => x.id === t.regionId);
    if (!zone || !r || r.id === 'town') continue;
    const b = borrowed.get(zid) ?? { n: 0, total: 0, terrains: new Set<string>() };
    b.total++;
    const mine = r.zone === zid || (zone.start && !r.zone);
    if (!mine) {
      b.n++;
      b.terrains.add(t.terrain);
    }
    borrowed.set(zid, b);
  }
}
for (const [zid, b] of borrowed) {
  const ratio = b.n / Math.max(1, b.total);
  if (ratio > 0.05) {
    const name = content.zones.find((z) => z.id === zid)?.name ?? zid;
    report.warnings.push(
      `권역 ${name}: 칸의 ${Math.round(ratio * 100)}%가 다른 권역의 지역을 빌려 씀 (지형 ${[...b.terrains].join('·')})`,
    );
  }
}
mkdirSync(dirname(path), { recursive: true });
// 저장소의 포맷 검사(format:check)를 통과하도록 Prettier 로 표를 정렬해 쓴다
writeFileSync(path, await format(formatCoverage(report), { parser: 'markdown' }), 'utf8');
const o = report.orphans;
const orphanCount =
  o.arts.length + o.manuals.length + o.enemies.length + o.nodes.length + o.gaps.length;
console.log(
  `콘텐츠 분포 리포트: ${path} (도달 불가 ${orphanCount}건 · 경고 ${report.warnings.length}건)`,
);
