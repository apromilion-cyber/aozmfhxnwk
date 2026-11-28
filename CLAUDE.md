# CLAUDE.md

무협 오픈월드 샌드박스 로그라이트 텍스트 RPG (TypeScript / Node 22 / ESM).

- 다른 코딩 에이전트(Codex 등)용 가이드는 `AGENTS.md`. 규칙을 바꾸면 `CLAUDE.md`와 `AGENTS.md`를 함께 고친다.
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
- M5 서술: 데이터의 서술 배열은 `core/template.ts` 문법(`{var}` · `[가|나]` · `{?cond:참|거짓}`)과 조건부 변주 `{text, when, weight}`를 쓸 수 있다. 출력은 `ctx.narrate/worldText/pickText`(내부 `ctx.compose`)를 거치며, `s.textMemory`로 직전 변주를 피한다. 문체는 `docs/lore/style-guide.md`. 전투 서술 변수 목록은 `tests/template.test.ts`가 강제한다.
- M5 안내: `engine/tutorial.ts` + `data/tutorial.json`. `s.tutorial.on`(첫 생애에 UI 가 켬)일 때 `step()` 끝에서 조건이 맞는 안내 하나를 띄운다. 안내는 난수·시간을 쓰지 않는다.
- M5 UI: 엔진은 평문만 낸다. 색·낭독 변환은 `ui/display.ts`(`formatLine`), 상태바는 `ui/statusbar.ts`. 색에만 의미를 싣지 않는다 (같은 정보를 글자로도).
- M6 콘텐츠: 인카운터는 `terrains`(지형 한정)를 가질 수 있다. 무공·비급·적·기연을 추가하면 `tests/volume.test.ts`가 "얻을 길이 있는가·등장하는가·노드가 닿는가"를 검사한다. 기존 콘텐츠 id 는 지우지 않는다 (세이브 호환: `tests/compat.test.ts`가 v1~현재 픽스처를 불러와 이어 플레이).
- M6 밸런스: `npm run simulate -- 2000 --report`가 `docs/balance-report.md`를 다시 쓴다 (`src/sim/report.ts`, 워커 병렬, 시드 결정적). 기준선(M7 갱신): 생존 중앙값 20일 안팎 · 3일 내 사망 5% 이하 · 30일째 경지 중앙값 일류.
- M6 배포: 저장 폴더는 `ui/paths.ts`(`MURIM_HOME` > 설치본 `~/.murim-rogue` > 개발 `./saves`). 엔진 예외는 `ui/terminal.ts`가 잡아 직전 상태를 저장하고 `ui/crash.ts`로 재현용 기록(상태+명령)을 남긴다 → `npm run replay:crash`. 배포 형태와 빌드는 `docs/RELEASE.md`.
- M7 장비: 아이템 `kind`(consumable·weapon·armor·trinket)·`tier`(1~5)·`shop`·`gear`. 착용은 `player.equipment`(세이브 v6), 효과는 `character.ts`의 `effectiveStats`·`weaponBonus`·`armorValue`·`evasion`·`maxInternal`이 반영하고 `resolveAttack`의 `bonus`/`armor`로 들어간다. 진열·전리품·판매는 `engine/equipment.ts`(진열은 시드·마을·주 단위로 결정적).
- M7 세력: 장강수채·북해빙궁·만독곡. 구버전 세이브의 강호에는 이들의 본거지가 없으므로 `worldsim` 리스폰은 `s.factions`에 없는 세력을 건너뛴다. 세력을 추가할 때도 같은 원칙.
- M7 인자: `engine/args.ts`가 번호 인자 자리의 이름 목록(`argOptions`)·Tab 완성·"이름 → 번호" 변환을 제공한다 (UI 가 입력을 엔진에 넘기기 전에 변환).
- 콘텐츠(수치·텍스트)는 `data/*.json` + `src/content/schema.ts` 스키마로 추가한다.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext ESM).
