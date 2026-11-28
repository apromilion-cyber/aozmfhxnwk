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

const path = process.argv[2] ?? 'docs/content-report.md';
const report = coverage(loadContent());
mkdirSync(dirname(path), { recursive: true });
// 저장소의 포맷 검사(format:check)를 통과하도록 Prettier 로 표를 정렬해 쓴다
writeFileSync(path, await format(formatCoverage(report), { parser: 'markdown' }), 'utf8');
const o = report.orphans;
const orphanCount =
  o.arts.length + o.manuals.length + o.enemies.length + o.nodes.length + o.gaps.length;
console.log(
  `콘텐츠 분포 리포트: ${path} (도달 불가 ${orphanCount}건 · 경고 ${report.warnings.length}건)`,
);
