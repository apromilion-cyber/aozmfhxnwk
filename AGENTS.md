# AGENTS.md — 코딩 에이전트(Codex/GPT 등) 개발 가이드

이 저장소는 **무협 오픈월드 샌드박스 로그라이트 텍스트 RPG 「무림 로그」**(TypeScript · Node 22 · ESM)다.
여러 AI 에이전트(Claude Code, Codex 등)가 같은 브랜치에서 번갈아 작업한다. 이 문서는 에이전트가 반드시 지킬 규칙을 한곳에 모은 것이다.

> 우선순위: 사용자의 직접 지시 > `docs/RULES.md`(협상 불가 수칙) > 이 문서 > 기타 문서.
> 이 문서와 `CLAUDE.md`는 같은 내용을 다룬다. 한쪽에 새 규칙을 넣으면 **다른 쪽도 같이 고친다.**

---

## 0. 작업 시작 전 체크리스트

1. `git status`와 `git log --oneline -10`으로 다른 에이전트가 남긴 최근 작업을 확인한다. 남의 미커밋 변경을 지우거나 덮어쓰지 않는다.
2. 다음 문서를 읽는다.
   - `docs/HANDOFF.md` — **인수인계: 공용 브랜치·검증 기록·다음 할 일·사용자 판단 대기 항목.** 가장 먼저 읽는다
   - `docs/RULES.md` — 필수 수칙 (아키텍처·결정론·데이터·품질·디자인·문체)
   - `docs/ROADMAP.md` — 마일스톤과 현재 진척 (3기 2.0 확장 M13~M20. 1.0 출시는 보류. 마일스톤을 단계 M13.1 … 로 나눠 한 단계씩 진행하며, 공통 절차는 로드맵의 "단계 진행 절차". 1·2기 기록은 `docs/history/ROADMAP-M0-M7.md`·`ROADMAP-M8-M12.md`)
   - `CLAUDE.md` — 명령·아키텍처·시스템별 모듈 요약
   - 작업 영역에 따라: `docs/lore/style-guide.md`(문체), `docs/RELEASE.md`(배포), `docs/BETA.md`, `docs/ideas.md`
3. 의존성: `npm ci` (Node 22 이상).
4. 작업 순서: 설계 → 계획(`docs/superpowers/plans/`에 파일로) → 테스트 먼저(TDD) → 구현 → 완료 전 검증·리뷰. Claude Code는 superpowers 플러그인으로 같은 절차를 밟는다.
   구현은 ponytail 원칙을 따른다: 가장 작은 완전한 변경(이미 있는 함수·패턴 재사용, 요청 없는 옵션·추상화 금지), 알고 남긴 한계는 `shortcut: <한계>, <바꿀 때>` 주석, 보고 끝에 확인하지 않은 것과 위험을 한두 줄로 적는다.
5. 시작 전에 `npm run check`가 통과하는지 확인한다. 이미 깨져 있으면 먼저 사용자에게 알린다.

## 1. 명령어

| 명령                                  | 용도                                                     |
| ------------------------------------- | -------------------------------------------------------- |
| `npm run check`                       | 타입·린트·포맷·데이터 검증·테스트 전부. **커밋 전 필수** |
| `npm test` / `npx vitest run <파일>`  | 테스트 (전체 / 일부, `-t "이름"`으로 필터)               |
| `npm run validate:data`               | `data/*.json` 스키마·참조 검증 (+ 콘텐츠 색인 최신 여부) |
| `npm run content:index`               | 콘텐츠 색인 재생성 (data 파일을 추가·삭제했을 때)        |
| `npm run content:report`              | 콘텐츠 분포·빈칸 리포트 (`docs/content-report.md`)       |
| `npm run format`                      | Prettier 적용 (포맷 경고는 이걸로 고친다)                |
| `npm start`                           | 터미널에서 직접 플레이                                   |
| `npm run simulate -- 2000`            | 봇 시뮬레이션 통계                                       |
| `npm run simulate -- 2000 --report`   | `docs/balance-report.md` 재생성                          |
| `… --long N` / `… --compare 키=값`    | 오래 버티는 봇(후반 곡선) / balance 값 하나를 바꾼 비교  |
| `npm run bench`                       | 현재·확장 크기 합성 강호의 틱·`step()` 시간              |
| `npm run build` / `npm run build:sea` | 배포 빌드 / 단일 실행 파일                               |
| `npm run build:web`                   | 웹 터미널 정적 파일 (`build/web/`, M20.5)                |
| `npm run replay:crash`                | 크래시 기록 재현                                         |
| `npm run beta:stats -- <폴더>`        | 베타 제보 묶음 집계·봇 비교                              |

- M12 AI 베타의 관찰 기록은 `docs/BETA.md`에 남긴다. 별도로 수집한 참가자 설문은 `npm run beta:stats -- --review <파일>`로 집계한다.

## 2. 아키텍처 (절대 깨지 말 것)

- **레이어 방향:** `ui → engine(+sim) → world / content → core`. 엔진 레이어(`src/core|engine|world|content|sim`)는 UI·터미널·파일 IO를 import하지 않는다. ESLint가 강제한다.
- **진입점:** `src/engine/step.ts`의 `step(state, command, content) → { state, messages }`.
  - 입력 `state`를 변경하지 않는다. 하위 시스템은 `Ctx`를 받아 `ctx.s`(복사본)를 수정하고 `ctx.say()`/`ctx.narrate()`로 출력한다.
  - 엔진에서 `console.log` 금지. 색·상태바·낭독 변환은 `src/ui/display.ts`, `src/ui/statusbar.ts`가 맡는다. 엔진은 평문만 낸다.
  - 낭독 모드는 `display.ts`의 `READER_WORDS`가 기호를 말로 바꾼다. 엔진 출력에 새 기호를 넣으면 여기에 더한다(`tests/reader-screens.test.ts`가 잡는다). 도움말은 `views.ts`의 `HELP_TOPICS` 분류(`도움 [분류|번호|전체]`)이고, 명령을 더하면 그 분류에 한 줄 넣는다. 상태바는 동료 수·비경 꼬리표를 글자로 보인다(M20.4).
- **`GameState`는 순수 데이터:** 클래스·함수·`Map`/`Set`·순환 참조 금지. `JSON.stringify` 왕복이 성립해야 한다.
- **새 게임:** `engine/newgame.ts`의 `newGame(seed, name, bg, content, setup?)`. 시간이 흐르면 `step()` 끝에서 `advanceWorld()`가 일일 틱을 돈다.
- **상태(`status`):** `exploring` · `combat` · `event`(기연 선택지) · `delve`(비경 안, M14) · `dead` · `ended`.
- **넓은 강호(M14):** 강호는 권역(`data/zones.json`) 직사각형을 이어 붙인 한 장의 지도다. 장소 종류 `gate`·`station`·`ferry`·`landmark`·`delve`, 먼 길 `engine/travel.ts`, 비경 `engine/delve.ts`, 명승 `engine/landmark.ts`. `step()`의 작업 복사본(`cloneState`)은 바뀌지 않는 `world.tiles`를 함께 쓰므로 플레이 중에 타일을 바꾸지 않는다(`tests/perf.test.ts`).
- **경지 8단계(M15):** `data/realms.json`의 `trial` 경지(초절정~생사경)는 경험치만으로 오르지 않는다. `gainExp`가 수위를 `expCap`(처음 만나는 시련 경지의 문턱 바로 아래)에서 멈추고, `realmWall`이 막은 경지를 알려 준다. 가문(칸의 계승 기록)의 어느 생애가 넘은 시련 경지는 `player.flags`의 `wall-open:<id>`로 열려 벽이 되지 않고(`openWalls`를 `expCap`·`realmWall`의 셋째 인자로, 사슬 길), 2생째부터 직전 생애 수위 × `balance.legacyExpRatio`를 물려받는다(`buildSetup`). 벽은 `breakthrough.ts`(`돌파 [확정]`, 시련 정의는 경지 데이터의 `breakthrough`, 성공률 `trialOdds`)로 넘는다. 기연도 벽을 넘긴다: 기연의 `wall`(그 벽에 막혔을 때만 일어남)·결과 `breakWall`(그 벽을 넘음, `passWall` 공유, `record.trials.tried`는 안 늘음) — 관문 기연(명승)·비무(기연 싸움 → `winGoto`). 심법은 `heart.ts`(`심법 [번호]`): 무공의 `nature`(양강·음유·중정)와 주 심법의 궁합이 `character.ts`의 `heartMultiplier`로 위력에 들어간다. 초식 위력 배율은 `artMultiplier`(연계 × 궁합)를 쓴다. 깨달음은 `gainInsight(ctx, 양, 출처)`로만 준다(`record.insightGained`, 리포트 "깨달음"). `applyEffects`는 출처를 받는다. 자창무공은 `create.ts`(`창안 [번호]`, 규칙 `combineArts`: 같은 입력 → 같은 무공, id `created_…`): 정의는 `player.createdArts`에 남고 **`Ctx`/`contentFor`가 `withStateContent`(자창무공 → 가문 문파 순)로 콘텐츠에 덧붙인다.** 만든 직후에는 `ctx.refreshContent()`. 이번 생애에 만든 수는 `player.flags`의 `created:<id>`(물려받은 정의는 세지 않는다). 계승 기록 v3의 `createdArts`가 다음 생애의 `setup.createdArts`로 넘어가 전생 기억·가전무공·가문 문파 전수가 가리킬 수 있다. 계승 기록에서 무공 이름을 찾을 때는 `withCreatedArts(c, legacy.createdArts)`. 시련 경지의 `stageBonus`만큼 무공을 원래 상한보다 더 익힌다(`artStageCap`, 무공 상한을 볼 때는 `art.maxStage` 대신 이것). 강호의 인물 경지는 `npcRealmIndex`/`npcRealmAt`로 보며 `balance.npcRealmCap`(절정) 위로 오르지 않는다(인물에 `realmFor`를 직접 쓰지 않는다). 상태 칸: `player.trial`(돌파 시련 진행) · `player.heart`(주 심법) · `player.createdArts`(자창무공, 무공 정의와 같은 꼴) · `record.insightGained`(깨달음 출처별) · `record.trials`.
- **명령 추가 절차:** `engine/commands.ts`(파서·별칭) → `engine/step.ts`(디스패치·도움말) → 번호 인자를 받으면 `engine/args.ts`의 `argOptions`에 이름 목록 추가 → `src/sim/bot.ts`의 퍼즈 목록에 추가 → 테스트.
- 파일이 300줄을 넘으면 분리를 검토한다. 함수는 한 가지 일만 한다.
- **모듈 분리(M13.4):** 큰 모듈은 하위 모듈로 나뉘었고 원래 경로가 재수출한다 — `combat`(→ `combat-math`·`threat`·`combat-end`), `legacy`(→ `legacy-unlock`·`legacy-setup`·`legacy-view`), `events`(→ `tournament`·`events-util`), `state`(→ `state-player`·`state-combat`·`state-world`), `step`(→ `views`), `sim/report`(→ `aggregate`·`report-format`). 바깥에서는 원래 경로로 import 한다. 스키마 모듈(`state-*`)은 로딩 시점에 서로를 쓰므로 `state.ts`를 거꾸로 import 하지 않는다(순환 금지).
- **동행·전투 상태(M16.1):** `player.companions`는 NPC id와 충성도를 담는다(최대 2명). 호감은 `npc.relation`을 쓴다. `combat.allies[0]`은 주인공이며 기혈·내력은 `player`에 둔다. 적은 쓰러진 뒤에도 `combat.enemies`에서 번호가 유지된다.
- **무리 전투(M16.2)** `combat-participants.ts`가 참가자를 만들고 표시 번호를 붙인다. `combat-strike.ts`가 NPC끼리의 공방과 적중 효과를 처리한다. `assessCombatThreat`는 플레이어와 기본 봇이 함께 쓴다.
- **동료 영입·이탈(M16.3)** `companions.ts`가 영입 판정, 자정의 보수와 충성도, 이탈·배신, 전사를 맡는다. `balance.companions`의 조건을 플레이어와 봇이 함께 쓴다.
- **협공·진법(M16.4)** `협공 [적 번호] [초식]`(`combo` 명령, `playerAttack`의 `combo`)은 살아 있는 동료가 먼저 같은 적을 치고, 한 명이라도 맞히면 주인공 초식 위력이 `balance.combo.bonus`배가 된다(내력 `combo.internalCost` 추가, 그 라운드 동료는 따로 치지 않는다). 적 진법은 `data/formations.json`(`kind` 포위 `encircle`·차륜 `wheel`, 진안 `eye`, `power`·`guard`·`regen`, 깨는 법 `breakStyle`·`breakCombo`)이고, 인카운터의 `formation`이 펼친다. 진행은 `combat.formation`(선택 필드, 세이브 버전 그대로)과 `formation.ts`. 진이 서면 시작을 알리고 깨는 단서를 주며, 위협도(`assessCombatThreat`)가 진법 배율을 반영한다.
- **고수 패턴(M16.5)** `data/patterns.json`(`phases`: 기혈 비율 `below` 이하에서 쓰는 초식 `arts`·위력 `power`, `big`: 큰 초식 `art`·`power`·`cooldown`·`minPhase`)을 적 정의의 `pattern`이 가리키고, 전투 스냅샷 `Foe.pattern`으로 넘어간다. 진행은 적 참가자의 `pattern`(단계·`charging`·`cooldown`, 선택 필드라 세이브 v12 그대로)과 `pattern.ts`. **큰 초식은 한 차례 기를 모아 예고(`‼`)한 뒤에만 펼친다(`⚡`)**: `takeBig`은 모으지 않은 적에게 부르면 예외이고, `tests/pattern.test.ts`가 시드 60개로 예고 없는 큰 초식이 없음을 강제한다. 모으던 적이 기절하면 기세가 흩어진다. 예고된 일격이 치명적이면 예고에 경고를 붙이고 `assessCombatThreat`가 `deadly`를 낸다(`bigStrikeDamage`). 적의 초식 선택은 `phaseFoe`, 배율은 `phasePower`를 거친다.
- **서사 무리 전투(◆B 결정)** 무리 전투는 무작위로 나오지 않고 네 장면에서만 일어난다. 전투 인카운터의 `triggers`(`revenge` 문파 원수의 복수 · `war` 세력 전쟁 · `raid` 산적의 습격 · `brawl` 패싸움)가 장면용 무리를 표시하며, `rollEncounter`의 무작위 후보에서 빠진다. `story-group.ts`의 `storyGroup`(태그·위험도·지형·세력으로 고르기)·`startGroup`(알림 줄 + 무리 그대로)·`startNpcFight`(인물 싸움: 적대 세력의 습격은 같은 칸 같은 세력 인물 + 복수 무리, 시비는 같은 세력 인물 가세, 전쟁 암살 표적은 호위, 개인 원한·`도전`은 1:1). 산악·산적 땅의 기습은 `balance.storyGroups.raidChance`로 산적 무리, 전쟁 정탐을 마치면 `checkArrival`이 순찰대를 부른다. `storyGroups.enabled=false`면 모두 1:1, 적은 최대 `maxFoes`명.
- **인연과 가문(M17)** 상태(M17.1, 세이브 v13·계승 기록 v4): 인물의 `npc.memory`(플레이어에게 받은 은혜·원한과 출처 문장, 최대 `NPC_MEMORY_MAX` 5개)·`npc.ties`(인물끼리 혈육·벗·원수), `player.spouse`·`children`·`disciples`, `record.bonds`(보은·복수·전파 횟수). 생애 결산은 배우자·자녀·제자를 계승 기록에 남긴다. 배우자·제자 인물은 죽어도 인물 정리에서 남는다. 은원 골격(M17.2): `ties.ts`의 `assignTies`(시드·id 해시, 같은 세력 벗 하나 + `kinChance` 혈육)가 새 강호·리스폰·v12 변환에서 관계를 채우고, 인물끼리 죽이면 `tieEnemies`가 원수를 단다. `bonds.ts`의 `remember`(기억, 관계 수치 이동)·`spreadFromSlain`(플레이어가 죽인 인물의 관계 한 다리: 혈육·벗 원한, 원수 은혜)·`checkBondVisit`(이동 때 `checkNpcAmbush` 앞, 보은·복수 방문, 원수는 플레이어보다 낮은 경지·기혈 70% 이상일 때만 1:1)·`bondJournalLines`(`일지`의 은원 출처). 사건은 `data/bonds.json`(`bondEvents`), 수치는 `balance.bonds`. 대화 확장(M17.3): `대화 [번호] [화제]`(`소문`·`부탁`·`비밀` 또는 1~3, 이름 Tab 완성). 화제는 `data/topics.json`(`topics`, 인물 협의 `honor`로 고름), 부탁은 `quests.ts`의 `postRequest`가 의뢰로 만들고(`Quest.fromNpcId` 선택 필드, 원수가 있으면 그를 현상수배) 완수하면 의뢰인이 은혜로 기억, 비밀은 인물마다 한 번(`player.flags`의 `secret:<id>`). 관계 문턱은 `balance.talk`. 혼인과 자녀(M17.4): `family-life.ts`의 `혼인 [번호] [확정]`(`marry`, 관계 `balance.family.marryRelation`·예물, 이름 Tab 완성)·`dailyFamily`(자정, 배우자가 살아 있으면 `childEvery`일마다 자녀, 난수 없음, 이름은 `worldText.childName`). 배우자 동행은 착수금·보수 없음. `heirOption`은 직전 생애가 살아서 끝났거나 자녀를 남겼으면 후손을 열고 `Heir.child`(맏이)를 이름 기본값으로 준다. 계보도에 배우자·자녀 수. 제자(M17.5): `disciples.ts`의 `제자 [번호] [확정]`(`takeDisciple`, 일류 이상·나보다 낮은 경지·관계 `balance.disciples.takeRelation`, 최대 3, 가장 깊이 익힌 공격 무공을 전함)·`가르침 [번호]`(`teach`, 하루 한 번 `lesson:<id>:<day>` 플래그, 수위·관계·깨달음 출처 `teach`). 제자는 사부처럼 `moveNpcs`에서 머문다. 생애 결산은 죽은 제자의 `realmId`를 null로, `discipleSeeds`(최근 `legendMax` 생애)→`LifeSetup.disciples`→`newGame`의 `discipleNpcs`(id `disciple_<씨앗 순번>`, 전설 난수, 제자가 없으면 난수 없음)·`spreadDisciples`(세력이 있으면 그 세력 수장, 소문). 후손이면 관계 `heirRelation`(사사 문턱). 원수가 된 제자(2026-12-03): 결산 때 살아 있는 제자가 관계 0 아래이거나 협의·정사가 둘 다 `estrangeHonor` 이상 반대면(`estranged`) 계승 기록 제자 줄에 선택 필드 `estranged: true`(계승 기록 v5 그대로) → 다음 생애에 관계 `estrangedRelation`(후손이어도)·스승 반대 협의·원한 기억 `estrangedGrudge`로 나와 `checkBondVisit` 복수 방문 후보가 되고, 소문은 `[악연]`(`worldText.discipleEstranged`).
- **문파 경영(M18)** 상태(M18.1, 세이브 v14): `s.ownSect`(이 생애에 이끄는 문파: 이름·본산 `siteId`·금고 `treasury`·문도 `members`(강호 인물이 아닌 기록: 수위·충성·임무)·시설·영향권 `influence`·임무 `missions`·`lastSettleDay`). `창파 이끌기`(별칭 `창파 계속`, `found`의 `lead`)는 엔딩 조건을 갖추면 은자 `minSilver`를 금고로 삼아 문파를 세우고 생애를 이어 간다(본산 영향력 `balance.sectLead.startInfluence`). 이끄는 중에는 어디서든 `창파 확정`으로 은자 없이 창파 엔딩을 맺는다. 계승 `founded`는 `record.sectName`이 있으면(문파를 이끌다 객사·은거해도) 남는다. 경영 골격(M18.2): `sect-manage.ts`의 `경영`(= `문파 경영`, `manage` 명령: 화면 · `모집`·`수련`(본산에서, 수련은 하루 한 번 `sect-train:<day>`) · `파견 N`(대기 문도를 수위 순으로 자동 선발)). 임무는 새 데이터 종류 `data/missions.json`(`missionOdds` = 기본 + 평균 수위 × `oddsPerExp`, 최대 0.95), 수치는 `balance.sectManage`. 자정 `dailyOwnSect`(`dailyTick` 끝)가 기한 된 임무를 world 난수로 판정하고(문파·임무가 없으면 난수 안 씀) `settleEvery`일마다 정산(영향력 수입 − 녹봉, 체불은 충성 하락, 충성 0 이탈). 봇은 시드 해시로 절반(`leadsSect`)이 `창파 이끌기`를 고르고 경영하다 20일 뒤 `창파 확정`. 영향권과 교역(M18.3): `trade.ts`. 상단 길은 지도에서 정해진다(`tradeRoutes`: 마을마다 같은 권역의 가장 가까운 마을, 상태 없음). 끊긴 길만 선택 필드 `s.tradeCuts`(세이브 v14 그대로). 자정에 `expireCuts` → `rollCut`(시드·날짜 해시, world 난수 안 씀, 산적 세력이 있을 때) → `postGuardQuests`. 마을 물가 `townPrice`(장의 출렁임 해시 · 끊긴 길 · 내 문파 영향력, 퍼센트 합)를 `itemPrice(ctx, base, town)`가 쓰고 상점 화면에 `priceLine`(이유 글자). 교역 의뢰는 `Quest.routeId`(선택 필드): 길 지키기(산적 현상수배, 완수하면 길이 열림)·상단 털기(`refreshBoards`의 배달 꼴 흑도 청부, 목적지에 닿으면 `checkArrival`이 사해표국 표사 `escort_guard`와 1:1 싸움을 열고(`combat.raidQuestId` 선택 필드) 이기면 `victory`가 완수, 완수하면 끊김). 이끄는 동안 의뢰를 마치면 그 마을 영향력(`questInfluence`, 지키기는 더). 수치 `balance.trade`. 장기 사건 아크(M18.4): `arcs.ts`, 새 데이터 종류 `data/arcs.json`(두 성향 진영 `sides`, 단계 `stages`: `days`·`text`·`relation`·`power`·`war`·`resolve`). 진행은 선택 필드 `s.arcs`(세이브 v14 그대로). 자정 `dailyArcs`(`dailyEvents` 뒤): 진행 중이면 기한 된 단계를 넘기고, 없으면 시드·날짜 해시로 시작(한 번에 하나, 한 생애에 아크마다 한 번, world 난수는 `war` 단계의 `startWar`만). 단계마다 `⚑ 강호 소식`(`【아크 · 단계】`), `정세`에 `arcNewsLines`. 아크가 세운 세력(2026-12-03): 세력 칸 `dormant`(강호 생성·`generateNpcs`·새 게임·`seatNewFactions`·v7 변환에서 건너뜀, 새 강호 난수 그대로)·단계 칸 `found`(잠든 세력만, 로더 검사) → `applyStage` 맨 앞 `seat.ts` `foundFaction`(주인 없는 마을(시작 마을 제외, 세력 권역 우선)을 시드·세력 id 해시로 골라 본거지, 문도 `members`명, world 난수 안 씀, 본산 장소 없음). 표본 「혈마교」(`hyeolmagyo`, 「혈마 부활」 의식 단계). 문파의 아크 진영(2026-12-03): 이끄는 문파의 성향은 `sectAlignment`(= `alignmentOf(협의)`, 상태 없음, `경영` 화면 꼬리표). `applyStage`의 전쟁 단계에서 `arcSectWar`가 반대 진영 성향 세력과 지휘 전쟁을 열고(`warEnemy`·`startSectWar`의 성향 인자, 시작 판정 건너뜀, 진행 중이면 안 엶), 결말에서 `arcSectResult`가 본산 영향력 ±`balance.sectWar.arcInfluence`. 중립 문파는 들지 않는다. 수제자(2026-12-03): `경영 수제자 N`(`chief`, 본산, 최대 `balance.sectManage.maxChiefs`)이 문도를 강호 인물로 만든다(시드·문파·문도 id 해시 `createNpc`, 이름·수위는 문도, 낭인, 관계 = 충성, 협의 = 주인공). 문도 선택 필드 `npcId`(세이브 v15 그대로). `moveNpcs`에서 머물고, `syncChiefs`(자정·수련 뒤)가 수위를 큰 쪽으로 맞추며 죽은 인물은 문도에서 뺀다. 임무·전쟁에서 죽으면 `fallChiefs`, 충성 0으로 떠나면 원한 `chiefGrudge`를 품은 낭인. 동행 중이면 `readyMembers`(셋째 인자 동료)에서 빠진다. 봇은 쓰지 않는다. 잠든 세력은 `content.factions`에 있지만 `s.factions`엔 없을 수 있다. 지휘 전쟁(M18.5): `sect-war.ts`. 선택 필드 `ownSect.war`(세력 `factionId`·다툼 마을 `siteId`·형세 `score`·`duel`, 끝난 전쟁은 쿨다운용으로 남음), 배치 문도는 `missionId = 'war'`. 자정 `dailyOwnSect` 앞머리 `dailySectWar`: 없으면 시드·날짜 해시로 시작(영향력 최대 마을을 본거지가 가장 가까운 비관부 세력이 넘봄), 있으면 world 난수로 형세(배치 문도 힘 대 세력값 × `enemyScale`)·전사, 기한에 승패로 영향력·적 세력값·문도 수위·충성. `경영 배치`(대기 문도 전부)·`경영 결전`(다툼 마을, 적 세력 인물 최대 `maxFoes`명에서 배치 문도 수만큼 빼고(최소 1명) 무리 전투, `combat.sectWar`, 이기면 `victory`가 `duelWon`). 수치 `balance.sectWar`. 봇은 배치·결전(`duelTarget`: 다툼 마을이 6칸 안이면 가서 기혈 90% 이상이면 결전, 리포트 `판당 결전`·`결전 승률`). 선전포고(2026-12-04): `경영 선전포고`(`declare`)가 서 있는 마을을 다스리는 세력(관부·사문·가문 문파 제외)에게 금고 `declareCost`로 전쟁을 연다(`openWar`, 진행 중·쿨다운이면 막음, 난수 없음), 봇은 퍼즈만. 볼륨(M18.6): 세력 13(`data/factions/m18.json`)·아크 3·임무 15. 교역품은 데이터 종류가 없어 `docs/ideas.md`. 시설(2026-12): 새 데이터 종류 `data/facilities.json`(`cost`·`effects`: `trainExp`·`missionOdds`·`income`·`wage`(녹봉 깎기)·`maxMembers`), `ownSect.facilities`에 지은 id(세이브 v15 그대로), `경영 건설 N`(본산·금고·시설마다 한 번, `buildBlock`), 효과는 `facilityBonus`로 수련·임무 성공률·주 수입·녹봉·정원에 더함. 봇은 모집 뒤 녹봉 두 주치를 남기고 가장 싼 시설을 짓는다. 시설 8(연무장·장서각·전장 + 볼륨 약방·숙사·전답·병기고·객잔, 새 시설은 파일 끝에). 인물 원형(2026-12): 새 데이터 종류 `data/archetypes.json`(`honor` 범위·`wage` 배율·`greetFriendly`·`greetNeutral`), `npc.ts`의 `npcArchetype(seed, npc, c)`가 협의에 맞는 원형을 시드·id 해시로 고름(상태에 저장 안 함, world 난수 안 씀). 대화 인사·인물 목록 꼬리표·동료 착수금·자정 보수(`archetypeWage`)에 쓴다. 원형 25(볼륨 `data/archetypes/m17.json`). 교역품(2026-12): 새 데이터 종류 `data/goods.json`(`origin` 권역·`price`), `goods.ts`의 `교역`(`trade` 명령, 마을에서만: 화면·`구매 N [수량]`·`판매 N [수량]`). 짐은 선택 필드 `player.cargo`(세이브 v15 그대로, 최대 `balance.goods.maxCargo`). 사는 값은 나는 권역에서만 `townPrice` 그대로, 파는 값은 같은·다른 권역 배율 × `townPrice(ctx, town, true)`(영향력 할인 뺌). `cargoRisk`(짐 값 비례, 짐 없으면 1)가 걷기 `moveEncounterChance`와 여정 `incident`에 곱해지고, 도망에 성공하면 `dropCargo`가 짐마다 절반(올림)을 잃게 한다(난수 없음). 판매가 하락(2026-12-02): 선택 필드 `s.goodsSold`(마을·교역품마다 판 양·그날)로 한 짐마다 `glutPerUnit`%(최대 `glutMax`) 내리고 하루 `glutRecover`짐씩 회복(`glutPct`, 판매는 한 짐씩 값을 매김). 봇은 교역하지 않는다. 지표(M18.7): 리포트 "문파와 세력"(`factionStats`, `RunSummary.factions`).
- **연대기(M19)** 상태(M19.1, 세이브 v15·계승 기록 v5): `s.era`(이 생애의 해 `year`(연호 영화, 새 강호는 `balance.chronicle.startYear` 37)·이어 온 강호인지 `chronicle`, 생애 안에서는 해가 흐르지 않음). 계승 기록 `chronicle`(마지막 생애가 끝난 해 `year`·강호 스냅샷 `snapshot`(지도·세력·살아 있는 인물)·연표 `timeline`)은 `recordLife`가 늘 덮어쓰고, 연표는 이어 온 강호면 이어 붙인다. `LifeChoices.chronicle`이면 `buildSetup`이 `setup.chronicle`(해 + `gapYears` 20)을 채우고 `newGame`이 생성 대신 스냅샷을 쓴다(인물 관계·기억·세력 평판은 비움, 새 인물·전생 제자 인물은 만들지 않음, 노마두는 id가 겹치면 새것, 스냅샷에 없는 세력은 `seat.ts`의 `seatNewFactions`). 새 강호 모드의 난수 순서는 그대로. 환생 화면이 묻고, `상태`에 `영화 N년`. 봇은 늘 새 강호. 세월 압축(M19.2): `chronicle.ts`의 `compressYears`(순수, 해 단위: 세력값 ±`powerSwing`·수장 교체 `leaderChance`·인물 사망 `deathChance`과 수련 `expPerYear`(인물 경지 상한까지)·빈자리 채움, 연표 줄은 쇠락 세력마다 한 번·판도 5년마다·절정 고수의 죽음·가문 문파 명맥)을 `newGame`이 `root.fork('chronicle')`로 부르고 줄은 선택 필드 `s.era.history`(세이브 v15 그대로) → `chronicleOf`가 연표에 잇는다. 일일 틱 사건은 재현하지 않는다. 강호 연표(M19.3): `s.era.history`는 이 생애 앞의 연표 전부(`setup.chronicle.timeline` + 세월 압축 줄, 없으면(구 v15) `chronicleOf`가 계승 기록 연표), `lifeHistory`(끝난 전쟁 승패·멸문·아크 결말·창파, 그 해)가 생애 줄 앞에 붙는다. `연대기`(별칭 `연표`, `chronicleScreen`)는 연표 화면(`전설`과 따로), 첫날 소문 `chronicleRumor`(지난해까지의 마지막 줄)·`대화 N 소문`의 옛일 `chronicleTalk`(연표가 있을 때만 narration 난수). 대사건 서사 아크(M19.4): 기연의 `saga`(`{arc, stage}`, 무작위 후보에서 빠지고 그 아크 단계 동안 이동하면 `sagaFortune`이 난수 없이 한 번 연다)·선택지 `hint`(` → 암시`, 사가 기연은 필수)·아크의 `endings`(결말 단계에서 플레이어 깃발로 목록 순서대로 고름: 진영 세력값 `power`·승자·알림·연표 줄 `chronicle`, 진행 `arc.ending` 선택 필드). 없으면 기본 `resolve`. 표본 「혈마 부활」(`data/arcs/m19.json`·`data/fortunes/saga.json`, 결말 봉인·부활·대비). 엔딩 확장(M19.5): 엔딩 10종(`data/legacy.json`), 조건 칸 `require.rep`(`{faction, min}` 세력 평판, 상태에 없는 세력은 0)·`require.maxFame`. 새 엔딩 무림맹주·교주·황실 무관·세외고인(은거)·순의(사망). 봇은 priority 30 이상만 바로 은거하므로 교주(28)·황실 무관(25)·세외고인(20)은 45일 뒤 1%로만. 조건이 더 어려운 기존 엔딩이 priority로 앞선다(천하제일인 40 > 무림맹주 38, 마두로 군림 30 > 교주). 볼륨(M19.6): 대사건 4(`data/arcs/m19.json`, 정파 없는 「흑도 혈맹」도 있어 진영 테스트는 아크를 좁혀 돈다)·출신 12(봇은 `i % 출신 수`로 고르므로 출신 수가 바뀌면 시드 배정이 흔들린다). 지표(M19.7): `summarizeChain(…, chronicle = true)`이면 2생째부터 이어 온 강호로 사는 연대기 사슬, simulate의 `chronicle` 작업이 같은 k의 새 강호 사슬과 짝지어 돌고 `SectionInput.chronicles` → 리포트 "연대기"(`chronicleStats`).

## 3. 결정론

- 엔진 레이어에서 `Math.random()`, `Date.now()`, IO 금지.
- 플레이 중 난수는 `ctx.rng('combat' | 'encounter' | 'growth' | 'narration' | 'world')` 스트림을 쓴다. 한 시스템의 난수 소비가 다른 스트림을 흔들지 않게 용도에 맞는 스트림을 고른다. 새 스트림이 필요하면 사용자와 상의한다.
- 상태와 무관한 결정적 난수가 필요하면 ``new Rng(Rng.hashSeed(`${seed}:...`))`` 패턴을 쓴다 (예: 상점 진열).
- 객체 키 순서에 의존하지 않는다. 정렬 비교 함수에는 동점 규칙을 명시한다.
- **같은 시드 + 같은 명령 로그 = 같은 결과.** 이 성질을 깨는 변경은 버그다.

## 4. 콘텐츠와 데이터

- 수치·텍스트는 코드에 하드코딩하지 않는다. `data/*.json`(또는 `data/<종류>/*.json` 여러 파일, 파일을 추가·삭제하면 `npm run content:index`)에 넣고 `src/content/schema.ts`(zod 4) 스키마로 검증한다. 밸런스 수치는 `data/balance.json`에 둔다.
- `id`는 `snake_case` 영문이며 **한 번 커밋되면 바꾸거나 지우지 않는다** (세이브가 id로 참조). `name`은 바꿔도 되지만 로직이 `name`으로 분기하면 안 된다.
- 무공·비급·적·기연을 추가하면 `tests/volume.test.ts`가 "얻을 길이 있는가·등장하는가·노드가 닿는가"를 검사한다(판정은 `src/content/coverage.ts`). 고아 콘텐츠를 만들지 않는다. **콘텐츠 추가 절차와 예시는 `docs/CONTENT.md`**, 이름·세력·지역은 `docs/lore/`(권역·연표·경지·용어집)와 맞춘다.
- 아이템: `kind`(consumable·weapon·armor·trinket), `tier`(1~5), `shop`, `gear`. 상점에서 팔지 않는 소모품은 기연이나 전리품으로 얻을 길이 있어야 한다.
- 위험 판단에 쓰는 정보는 플레이어와 봇이 같은 것을 본다 (예: `explore.ts`의 `dangerLevel`). 봇만 아는 정보로 밸런스를 맞추지 않는다.
- 세력을 추가할 때: 구버전 세이브의 세계에는 새 세력의 본거지가 없다. 세이브를 불러올 때 `save.ts`의 `seatNewFactions`가 데이터에 있고 세이브에 없는 세력의 본거지를 그 권역에 세운다(시드·세력 id 해시, M18.6 세력 13). `worldsim` 리스폰은 `s.factions`에 없는 세력을 건너뛴다. 세력을 더하면 `npcCount`도 문도 수만큼 늘려 낭인 자리를 지킨다.
- 강호의 사건(`src/engine/events.ts`)은 `world` 스트림만 쓰고, 일어나면 `⚑ 강호 소식`으로 플레이어에게 알린다. 봇은 같은 소식·`정세`·`대회` 안내로 움직인다. 빈도·규모는 `data/balance.json`(`war*`·`tournament*`·`succession*`).
- 인연(M10): 인물의 장비(`npc.gear`)는 `rollNpcGear`가 시드·NPC id로 정한다 (월드 난수를 쓰지 않으므로 월드 생성이 흔들리지 않는다). 전투 상대 스냅샷 `Foe.gear`로 넘어가 전투·위협도에 반영되고, 쓰러뜨리면 그 장비가 남는다. 이름 있는 적은 `data/enemies.json`의 `gear` — 장비를 줄 때는 능력치에서 장비 몫을 빼서 강함을 유지한다. 사사는 `src/engine/master.ts`, 전생의 원수는 `legends.ts`(`record.killer` → 계승 기록 → `Legend.killer`). 수치는 `npcGear*`·`master*`·`revengeFame`.
- 가문(M11): 창파한 문파는 다음 생애의 강호에 세력 `family_sect`로 선다. 정의가 데이터가 아니라 상태(`s.familySect`)에서 만들어지므로 엔진은 `Ctx`의 `ctx.c`(가문 문파가 덧붙은 콘텐츠)를 써야 하고, 엔진 밖(봇·UI)에서 세력을 찾을 때는 `src/engine/family.ts`의 `contentFor(s, c)`를 쓴다. 원래 콘텐츠로 `getFaction`을 부르면 가문 문파에서 예외가 난다. 장기 해금 조건은 `UnlockSchema`의 `totalDays`·`endings`·`generation`·`sectLives`.
- 소문은 `addRumor(ctx, text, 중요도 1~3)`로 남긴다. 하루 상한(`rumorDailyCap`)을 넘으면 가벼운 것이 밀려난다.
- 기존 무협 작품의 고유명사(특정 소설의 인물·문파·무공 이름)는 쓰지 않는다. 구파일방 같은 장르 공용 개념은 괜찮다.

## 5. 세이브 호환

- `GameState` 구조를 바꾸면 반드시 세 가지를 함께 한다.
  1. `src/engine/state.ts`의 `SAVE_VERSION`을 올린다 (현재 **13**).
  2. `src/engine/migrations.ts`에 `N → N+1` 변환 함수를 추가한다.
  3. `tests/fixtures/save-vN.json` 픽스처를 추가한다 (살아 있는 캐릭터로 몇 턴 진행한 상태).
- `tests/compat.test.ts`가 v1부터 현재까지 모든 픽스처를 불러와 이어 플레이한다. 기존 픽스처는 고치지 않는다.
- 계승 기록(`Legacy`, `saves/legacy.json`)은 생애 사이에만 바뀐다. 구조를 바꾸면 `src/engine/legacy.ts`의 `LEGACY_VERSION`(현재 **4**)을 올리고 `LEGACY_MIGRATIONS`에 `N → N+1` 변환을 넣는다. `tests/fixtures/legacy-vN.json`도 추가해 `tests/compat.test.ts`가 각 버전에서 다음 생애를 이어서 결산하는지 확인한다.
- 터미널 게임은 저장 폴더 잠금을 잡고 실행한다. 환생·결산의 세이브와 계승 갱신은 `ui/storage.ts`의 `persistLifeChange`에 맡긴다. `life-change.json`에 남은 갱신은 게임 시작 시 `recoverLifeChange`가 완료한다. 세이브 칸은 3개(M20.3)이고 칸 = 폴더(`slotDir`: 1칸은 저장 폴더, 2칸부터 `slot{n}/`)다. 세이브·계승 기록·`life-change`는 칸마다 따로다.
- 웹 터미널(M20.5): 게임 흐름은 node 없는 `ui/flow.ts`의 `runGame(content, host, opts)`이고 입출력·칸 저장(`SlotStore`)·설정·크래시 기록을 `Host`로 받는다. 터미널(`ui/terminal.ts`)과 웹(`src/web/`: DOM `main.ts`, localStorage 칸 `store.ts`, ANSI → span `ansi.ts`)이 같은 흐름을 쓴다. `src/web/`·`ui/flow.ts`·`ui/display.ts`는 node를 import하지 않는다. 빌드는 `npm run build:web`.

## 6. 밸런스

- 밸런스 수치(`data/balance.json`, 적·무공 수치, 출신 보너스 등)를 바꾸면 **변경 전후로** `npm run simulate -- 2000`을 돌려 비교하고, 결과를 커밋 메시지나 보고에 적는다.
- 현재 **2.0 기준선(M20.1, `npm run simulate -- 2000 --long 1200`): 생존 중앙값 25.6일(±10%) · 3일 내 사망 3%(5% 이하) · 30일째 경지 중앙값 일류** · 오래 버티는 봇 30일 44% · 60일 22% · 100일 17% 생존(각 ±5%p), 60일 생존자 절정+ 97% · 모든 해금 평균 8.9생(8생 이상) · 10생/1생 포인트 1.97배(2배 이하). (옛 기준선: M8 27일 안팎, 3기 후반 출발 48%·18%·7%) 기준선을 벗어나면 사용자에게 보고하고, 기준선 자체를 바꾸면 `CLAUDE.md`, 이 문서, `docs/ROADMAP.md`를 모두 갱신한다.
- 마일스톤 단위 변경 뒤에는 `--report`로 `docs/balance-report.md`를 다시 만든다. M14 지표는 리포트의 "넓은 강호", M15 지표는 "깨달음"·"후반 성장"(100일 생존자 경지·돌파 실패 사망·심법·자창무공·사슬 최고 경지), M16 지표는 "동료와 전투"(동료 동행·무리 전투 사망·전투당 명령 수 대 MVP 3.5, 동료 켬·끔은 `--compare companionsEnabled=false`). M17 지표는 "인연"(30일+ 생애 은원 사건 50% 이상·혼인·자녀·제자·비밀·사사·자녀 후손 생애 10% 이상·10생/1생 포인트, 봇은 혼인·제자·가르침·비밀 화제를 쓴다). M18 지표는 "문파와 세력"(창파한 생애 중 경영 30% 이상·100일 판 가장 강한 세력 교체 30% 이상·확장 틱 < 16ms는 `npm run bench`, 오래 버티는 봇은 창파 조건이 되면 문파를 이끌고 맺지 않는다). M19 지표는 "연대기"(연대기 사슬 2생+ 사망 비율과 사망한 생애의 생존 중앙값이 각각 새 강호 사슬의 ±20% 안(M20.1, 옛 전체 중앙값 비는 참고)·시작 판도 교체 30% 이상·마지막 생애 세력·인물 수가 2생째의 80% 이상·엔딩 7종 이상). 후반 곡선은 판수가 적으면 흔들리므로 비교할 때는 `--long 1200`.
- 새 시스템의 지표는 `src/sim/sections.ts`의 `SECTIONS`에 섹션으로 등록한다. 끌 수 있는 시스템은 balance 플래그로 만들고 `--compare 플래그=false`로 영향을 잰다.

## 7. 서술과 문체

- 무협체 3인칭/2인칭 **현재형** ("검기가 허공을 가른다."). 한자어 병기는 처음 한 번만, 남발하지 않는다.
- 같은 상황의 서술은 **최소 3개 변주**가 필요하다 (스키마가 강제한다).
- 조사는 `을(를)`, `이(가)`, `은(는)`, `(으)로`로 적는다. `core/korean.ts`가 받침에 맞게 바꾼다.
- 템플릿 문법(`core/template.ts`): `{var}` · `[가|나]` · `{?cond:참|거짓}`, 조건부 변주 `{text, when, weight}`. 출력은 `ctx.narrate` / `worldText` / `pickText`를 거친다.
- 새 전투 서술 키나 변수를 추가하면 `tests/template.test.ts`의 허용 변수 목록도 갱신한다.
- 색에만 의미를 싣지 않는다. 같은 정보를 글자로도 준다 (낭독 모드 지원).
- 기연 선택지의 판정 표시 `(민첩 판정 · 보통)`는 엔진이 붙인다. 데이터 `label`에 "(X 판정)"을 직접 쓰지 않는다 (테스트가 막는다).
- 자세한 문체 규칙은 `docs/lore/style-guide.md`, 세계관은 `docs/lore/`. 세계관과 모순되는 콘텐츠는 넣지 않는다.

## 8. 코드 품질과 테스트

- TypeScript `strict` + `noUncheckedIndexedAccess`. `any`, `as` 남용, `@ts-ignore` 금지 (불가피하면 사유 주석).
- import 경로에는 `.js` 확장자를 붙인다 (NodeNext ESM).
- 새 규칙·시스템에는 테스트가 따라온다. 최소한 결정론 테스트(같은 시드 → 같은 결과)와 경계값 테스트(0, 최대치, 맵 끝)를 넣는다. 공통 헬퍼는 `tests/helpers/fixtures.ts`(`game`, `ctxOf`, `inCombat`, `content`).
- 성능 예산: 월드 일일 틱 < 16ms (NPC 100명 이상), `step()` 1회 < 5ms.
- 매직 넘버 금지. 수치는 `data/`나 이름 있는 상수로 둔다.
- 테스트를 끄거나 건너뛰거나 기대값을 대충 바꿔서 통과시키지 않는다. 기대값을 바꿔야 한다면 이유를 보고한다.

## 9. 범위 관리

- 사용자가 요청한 범위만 구현한다. 새 기능 아이디어는 바로 구현하지 말고 `docs/ideas.md`에 적는다.
- 단계(M13.1 등)나 마일스톤을 마치면 `docs/ROADMAP.md`의 해당 항목을 체크하고 결과(밸런스 표 등)를 적는다. 플레이어가 느낄 변경은 `CHANGELOG.md`에 한 줄 적는다. 3기는 "골격 → 표본 → 볼륨" 원칙을 따른다: 볼륨 단계는 `data/`만 고치고, 세이브 버전은 마일스톤의 첫 단계(상태 설계)에서 한 번만 올린다. 판단 지점(◆A·B·C)에서는 사용자 확정 전까지 다음 마일스톤을 시작하지 않는다.
- 작업을 마치면 `docs/HANDOFF.md`의 "현재 상태"·"다음 할 일"·"사용자 판단을 기다리는 것"을 갱신해 다음 에이전트가 이어받을 수 있게 한다.
- 새 모듈·시스템을 만들면 `CLAUDE.md`와 이 문서에 한두 줄 요약을 추가한다.
- 플레이어용 명령·규칙이 바뀌면 `docs/PLAYING.md`를 갱신한다.
- **"한 판" 게이트:** 어떤 변경 뒤에도 처음부터 사망·엔딩까지 플레이할 수 있어야 한다. UI를 건드렸다면 `npm start`로 직접 몇 턴 돌려 본다.

## 10. Git

- 사용자가 지정한 작업 브랜치에서만 커밋한다. 지정이 없으면 현재 브랜치를 쓰고 `main`에 직접 push하지 않는다.
- 커밋 메시지는 Conventional Commits, 본문은 한국어로 쓴다. 예: `feat(combat): 회피 판정 추가`, `fix(save): v6 마이그레이션 누락 필드`.
- 하나의 커밋·PR에는 하나의 목적만 담는다. 리팩터링과 기능 추가를 섞지 않는다.
- force push, 히스토리 재작성, 남의 커밋 되돌리기 금지. push가 거절되면 `git fetch` 후 merge하고 사용자에게 알린다.
- PR은 사용자가 요청할 때만 만든다.
- 비밀값(토큰·`.env`·개인 이메일 등)을 커밋하거나 외부로 보내지 않는다.
- 코드·문서·커밋에 AI 모델 이름이나 식별자를 넣지 않는다.

## 11. 보고

- 사용자에게는 한국어로 보고한다.
- 보고에 넣을 것: 무엇을 바꿨는지, `npm run check` 결과(테스트 수), 밸런스를 건드렸다면 전후 수치, 사용자가 판단해야 할 트레이드오프, 남은 일.
- 실패나 생략은 숨기지 않는다. 테스트가 깨졌으면 출력과 함께 말한다.
