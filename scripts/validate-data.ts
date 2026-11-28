import { loadContent } from '../src/content/load.js';
import { checkIndex } from './content-index.js';

const stale = checkIndex();
if (stale) {
  console.error(`✘ ${stale}`);
  process.exit(1);
}

try {
  const c = loadContent();
  console.log(
    `✔ 데이터 검증 통과 — 무공 ${c.martialArts.length}, 지역 ${c.regions.length}, ` +
      `출신 ${c.backgrounds.length}, 적 ${c.enemies.length}, 인카운터 ${c.encounters.length}, 비급 ${c.manuals.length}, 기연 ${c.fortunes.length}, ` +
      `엔딩 ${c.legacy.endings.length}, 계승 특성 ${c.legacy.perks.length}, 수정자 ${c.legacy.modifiers.length}`,
  );
} catch (err) {
  console.error('✘ 데이터 검증 실패\n', err);
  process.exit(1);
}
