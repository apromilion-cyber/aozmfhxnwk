// 자동 생성 파일 — `npm run content:index` 로 다시 만든다. 손으로 고치지 않는다.
// 목록형 콘텐츠는 data/<이름>.json 다음에 data/<이름>/*.json 을 파일 이름순으로 이어 붙인다.
import martialArts0 from '../../data/martial-arts.json' with { type: 'json' };
import martialArts1 from '../../data/martial-arts/m15.json' with { type: 'json' };
import regions0 from '../../data/regions.json' with { type: 'json' };
import regions1 from '../../data/regions/m14.json' with { type: 'json' };
import regions2 from '../../data/regions/m15.json' with { type: 'json' };
import zones0 from '../../data/zones.json' with { type: 'json' };
import backgrounds0 from '../../data/backgrounds.json' with { type: 'json' };
import realms0 from '../../data/realms.json' with { type: 'json' };
import enemies0 from '../../data/enemies.json' with { type: 'json' };
import enemies1 from '../../data/enemies/bukhae.json' with { type: 'json' };
import enemies2 from '../../data/enemies/jungwon.json' with { type: 'json' };
import enemies3 from '../../data/enemies/m15.json' with { type: 'json' };
import enemies4 from '../../data/enemies/m18.json' with { type: 'json' };
import enemies5 from '../../data/enemies/namgang.json' with { type: 'json' };
import enemies6 from '../../data/enemies/seoyeok.json' with { type: 'json' };
import encounters0 from '../../data/encounters/bukhae.json' with { type: 'json' };
import encounters1 from '../../data/encounters/core.json' with { type: 'json' };
import encounters2 from '../../data/encounters/jungwon.json' with { type: 'json' };
import encounters3 from '../../data/encounters/landmarks.json' with { type: 'json' };
import encounters4 from '../../data/encounters/m15.json' with { type: 'json' };
import encounters5 from '../../data/encounters/m16.json' with { type: 'json' };
import encounters6 from '../../data/encounters/m18.json' with { type: 'json' };
import encounters7 from '../../data/encounters/namgang.json' with { type: 'json' };
import encounters8 from '../../data/encounters/seoyeok.json' with { type: 'json' };
import balance0 from '../../data/balance.json' with { type: 'json' };
import narration0 from '../../data/narration.json' with { type: 'json' };
import factions0 from '../../data/factions.json' with { type: 'json' };
import factions1 from '../../data/factions/m18.json' with { type: 'json' };
import names0 from '../../data/names.json' with { type: 'json' };
import items0 from '../../data/items.json' with { type: 'json' };
import worldText0 from '../../data/world-text.json' with { type: 'json' };
import styleMatchups0 from '../../data/style-matchups.json' with { type: 'json' };
import manuals0 from '../../data/manuals.json' with { type: 'json' };
import manuals1 from '../../data/manuals/m15.json' with { type: 'json' };
import fortunes0 from '../../data/fortunes/core.json' with { type: 'json' };
import fortunes1 from '../../data/fortunes/landmarks.json' with { type: 'json' };
import fortunes2 from '../../data/fortunes/saga.json' with { type: 'json' };
import fortunes3 from '../../data/fortunes/walls.json' with { type: 'json' };
import delves0 from '../../data/delves.json' with { type: 'json' };
import delves1 from '../../data/delves/m14.json' with { type: 'json' };
import landmarks0 from '../../data/landmarks.json' with { type: 'json' };
import landmarks1 from '../../data/landmarks/m14.json' with { type: 'json' };
import formations0 from '../../data/formations.json' with { type: 'json' };
import patterns0 from '../../data/patterns.json' with { type: 'json' };
import bondEvents0 from '../../data/bonds.json' with { type: 'json' };
import bondEvents1 from '../../data/bonds/m17.json' with { type: 'json' };
import topics0 from '../../data/topics.json' with { type: 'json' };
import topics1 from '../../data/topics/m17.json' with { type: 'json' };
import missions0 from '../../data/missions.json' with { type: 'json' };
import missions1 from '../../data/missions/m18.json' with { type: 'json' };
import facilities0 from '../../data/facilities.json' with { type: 'json' };
import goods0 from '../../data/goods.json' with { type: 'json' };
import goods1 from '../../data/goods/m18.json' with { type: 'json' };
import archetypes0 from '../../data/archetypes.json' with { type: 'json' };
import archetypes1 from '../../data/archetypes/m17.json' with { type: 'json' };
import arcs0 from '../../data/arcs.json' with { type: 'json' };
import arcs1 from '../../data/arcs/m18.json' with { type: 'json' };
import arcs2 from '../../data/arcs/m19.json' with { type: 'json' };
import legacy0 from '../../data/legacy.json' with { type: 'json' };
import tutorial0 from '../../data/tutorial.json' with { type: 'json' };

export const rawContent: Record<string, unknown> = {
  martialArts: [...martialArts0, ...martialArts1],
  regions: [...regions0, ...regions1, ...regions2],
  zones: zones0,
  backgrounds: backgrounds0,
  realms: realms0,
  enemies: [...enemies0, ...enemies1, ...enemies2, ...enemies3, ...enemies4, ...enemies5, ...enemies6],
  encounters: [...encounters0, ...encounters1, ...encounters2, ...encounters3, ...encounters4, ...encounters5, ...encounters6, ...encounters7, ...encounters8],
  balance: balance0,
  narration: narration0,
  factions: [...factions0, ...factions1],
  names: names0,
  items: items0,
  worldText: worldText0,
  styleMatchups: styleMatchups0,
  manuals: [...manuals0, ...manuals1],
  fortunes: [...fortunes0, ...fortunes1, ...fortunes2, ...fortunes3],
  delves: [...delves0, ...delves1],
  landmarks: [...landmarks0, ...landmarks1],
  formations: formations0,
  patterns: patterns0,
  bondEvents: [...bondEvents0, ...bondEvents1],
  topics: [...topics0, ...topics1],
  missions: [...missions0, ...missions1],
  facilities: facilities0,
  goods: [...goods0, ...goods1],
  archetypes: [...archetypes0, ...archetypes1],
  arcs: [...arcs0, ...arcs1, ...arcs2],
  legacy: legacy0,
  tutorial: tutorial0,
};
