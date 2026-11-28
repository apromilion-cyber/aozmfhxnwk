import { loadContent } from '../src/content/load.js';

try {
  const c = loadContent();
  console.log(`✔ 데이터 검증 통과 — 무공 ${c.martialArts.length}, 지역 ${c.regions.length}`);
} catch (err) {
  console.error('✘ 데이터 검증 실패\n', err);
  process.exit(1);
}
