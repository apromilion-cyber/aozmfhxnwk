# CLAUDE.md

무협 오픈월드 샌드박스 로그라이트 텍스트 RPG (TypeScript / Node 22 / ESM).

- 작업 전 `docs/RULES.md`(필수 수칙)와 `docs/ROADMAP.md`를 확인한다.
- 변경 후 반드시 `npm run check` 통과.
- 엔진 레이어(`src/core|engine|world|content|sim`)는 순수/결정론: `Math.random`·`Date.now`·IO 금지. 플레이 중 난수는 `ctx.rng('combat'|'encounter'|'growth'|'narration')`.
- 게임 로직 진입점은 `engine/step.ts`의 `step()`. 하위 시스템은 `Ctx`를 받아 `ctx.s`(복사본)를 수정하고 `ctx.say()`로 출력한다.
- 플레이 중 난수 스트림: `encounter`·`combat`·`growth`·`narration`·`world`(월드 틱).
- 상태(`status`): `exploring` · `combat` · `event`(기연 선택지 대기) · `dead` · `ended`(은거·창파로 맺은 엔딩). 기연 중 전투에 이기면 `step()`의 `resumeAfterCombat()`이 다음 노드로 잇는다.
- M3 모듈: `injury.ts`(내상·주화입마) · `manuals.ts`(비급·노점·감정) · `fortune.ts`(기연) · `sect.ts`(입문·전수·과제·파문). 기연 노드·선택지는 `data/fortunes.json`, 참조는 로더가 검증한다.
- M4 모듈: `legacy.ts`(계승 기록·포인트·해금·전생 기억·후손·`buildSetup`) · `ending.ts`(은거·창파·엔딩 판정) · `legends.ts`(전생 전설·무덤·노마두). 계승 기록(`Legacy`)은 세이브와 별개 파일(`saves/legacy.json`, `ui/storage.ts`)이며 생애 사이에만 바뀐다. 엔딩·계승 특성·수정자·시작 지점은 `data/legacy.json`.
- 새 게임은 `engine/newgame.ts`의 `newGame(seed, name, bg, content, setup?)`. `setup`(LifeSetup)은 `buildSetup(legacy, choices)`의 결과이며, 생략하면 계승 없는 첫 생애. 시간이 흐르면 `step()` 끝에서 `advanceWorld()`가 일일 틱을 돈다.
- `GameState` 구조를 바꾸면 `SAVE_VERSION`을 올리고 `engine/migrations.ts`에 변환 함수 + `tests/fixtures/save-vN.json` 픽스처 추가.
- 밸런스 변경 시 `npm run simulate`로 전후 비교.
- 콘텐츠(수치·텍스트)는 `data/*.json` + `src/content/schema.ts` 스키마로 추가한다.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext ESM).
