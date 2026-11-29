# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

무협 오픈월드 샌드박스 로그라이트 텍스트 RPG 「무림 로그」 (TypeScript / Node 22 / ESM).

@docs/HANDOFF.md

- 작업 전 인수인계에 적힌 공용 브랜치와 최신 검증 기록을 확인한다. 필수 개발 규칙은 `docs/RULES.md`, 마일스톤은 `docs/ROADMAP.md`(3기 2.0 확장 M13~M20: 단계 단위로 진행, 1.0 출시는 보류. 1·2기 기록은 `docs/history/`)에 있다. 작업을 마치면 `docs/HANDOFF.md`를 갱신한다.
- 3기는 "골격 → 표본 → 볼륨" 원칙: 볼륨 단계는 `data/`만 고치고, 세이브 버전은 마일스톤의 첫 단계(상태 설계)에서 한 번만 올린다. 단계를 마치면 로드맵에 체크한다. 판단 지점(◆A·B·C)에서는 사용자 확정 전까지 다음 마일스톤을 시작하지 않는다.
- 다른 코딩 에이전트(Codex 등)용 가이드는 `AGENTS.md`. 규칙을 바꾸면 `CLAUDE.md`와 `AGENTS.md`를 함께 고친다.
- 사용자 보고는 한국어. 새 기능 아이디어는 바로 구현하지 말고 `docs/ideas.md`에 적는다.
- 개발은 superpowers 플러그인 절차를 따른다(설계 → `writing-plans` 계획(`docs/superpowers/plans/`) → TDD 구현 → 완료 전 검증·리뷰). 플러그인이 없는 에이전트도 같은 순서로 일한다.
- 구현은 ponytail 원칙을 따른다: 가장 작은 완전한 변경(이미 있는 함수·패턴 재사용, 요청 없는 옵션·추상화 금지), 알고 남긴 한계는 `shortcut: <한계>, <바꿀 때>` 주석, 보고 끝에 확인하지 않은 것과 위험을 한두 줄로 적는다.

## 명령

| 명령                                                | 용도                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------ |
| `npm run check`                                     | typecheck → lint → format:check → validate:data → test. **변경 후 필수** |
| `npx vitest run tests/combat.test.ts` / `-t "이름"` | 단일 테스트 파일 / 이름으로 필터                                         |
| `npm run format`                                    | 포맷 경고 수정 (Prettier)                                                |
| `npm run validate:data`                             | `data/*.json` 스키마·참조 검증 (+ 콘텐츠 색인이 최신인지)                |
| `npm run content:index` / `content:report`          | 콘텐츠 색인 재생성 (data 파일 추가·삭제 시) / 분포·빈칸 리포트           |
| `npm start` / `npm start -- <시드>`                 | 직접 플레이 (`--reader` 낭독 모드, `--plain` 무색)                       |
| `npm run simulate -- 2000` (`--report`)             | 봇 시뮬레이션 통계 (`docs/balance-report.md` 재생성)                     |
| `… --long N` / `… --compare 키=값`                  | 오래 버티는 봇(100일, 후반 곡선) / balance 값 하나를 바꾼 비교           |
| `npm run bench`                                     | 현재·확장 크기 합성 강호의 틱·`step()` 시간                              |
| `npm run build` / `npm run build:sea`               | 배포 빌드 / 단일 실행 파일 (`docs/RELEASE.md`)                           |
| `npm run replay:crash`                              | 크래시 기록(상태+명령) 재현                                              |
| `npm run beta:stats -- <폴더> [--bot N]`            | 베타 제보 묶음·계승 기록 집계, 봇과 비교 (`docs/BETA.md`)                |

## 아키텍처

레이어: `ui → engine(+sim) → world / content → core`. 엔진 레이어(`src/core|engine|world|content|sim`)는 순수·결정론이다. `Math.random`·`Date.now`·IO·`console.log` 금지이며 UI를 import하지 않는다 (ESLint 강제).

- **진입점:** `engine/step.ts`의 `step(state, command, content) → { state, messages }`. 입력 상태를 바꾸지 않는다. `engine/context.ts`의 `Ctx`가 상태의 깊은 복사본(`ctx.s`)과 지연 생성 RNG를 들고, 하위 시스템은 `Ctx`를 받아 `ctx.s`를 수정하고 `ctx.say()`/`ctx.narrate()`로 평문을 낸다. 시간이 흐르면 `step()` 끝에서 `advanceWorld()`(`worldsim.ts`)가 일일 틱을 돈다.
- **난수 스트림:** `ctx.rng('encounter'|'combat'|'growth'|'narration'|'world')`. 용도에 맞는 스트림을 써서 다른 시스템의 난수를 흔들지 않는다. 상태와 무관한 결정적 난수는 ``new Rng(Rng.hashSeed(`${seed}:...`))`` (예: 상점 진열은 시드·마을·주 단위).
- **상태(`status`):** `exploring` · `combat` · `event`(기연 선택지 대기) · `delve`(비경 안, M14) · `dead` · `ended`(은거·창파 엔딩). 기연 중 전투에 이기면 `step()`의 `resumeAfterCombat()`이 다음 노드로, 비경 안의 싸움이 끝나면 `resumeDelve()`가 비경으로 잇는다.
- **`GameState`**(`engine/state.ts`, 스키마는 `state-player`·`state-combat`·`state-world`로 나뉘고 `state.ts`가 재수출)는 JSON 왕복 가능한 순수 데이터. 구조를 바꾸면 `SAVE_VERSION`(현재 14)을 올리고 `engine/migrations.ts`에 `N→N+1` 변환 + `tests/fixtures/save-vN.json` 픽스처를 추가한다. `tests/compat.test.ts`가 v1~현재 픽스처를 모두 불러와 이어 플레이한다 (기존 픽스처는 고치지 않는다).
- **`Legacy`**(`engine/legacy.ts`)의 구조를 바꾸면 `LEGACY_VERSION`(현재 4)을 올리고 `LEGACY_MIGRATIONS`에 변환을 추가한다. `tests/fixtures/legacy-vN.json`도 추가해 `tests/compat.test.ts`가 각 버전에서 다음 생애를 이어서 결산하는지 확인한다.
- **생애 저장:** 터미널 게임은 저장 폴더 잠금을 잡고 실행한다. `ui/storage.ts`의 `persistLifeChange`가 환생·결산 때 두 저장 파일을 갱신하며, 중단되어 남은 `life-change.json`은 게임 시작 시 `recoverLifeChange`가 적용한다.
- **새 게임:** `engine/newgame.ts`의 `newGame(seed, name, bg, content, setup?)`. `setup`(LifeSetup)은 `buildSetup(legacy, choices)`의 결과이며, 생략하면 계승 없는 첫 생애.
- **명령 추가:** `engine/commands.ts`(파서·별칭) → `engine/step.ts`(디스패치·도움말) → 번호 인자를 받으면 `engine/args.ts`의 `argOptions` → `src/sim/bot.ts` 퍼즈 목록 → 테스트. `args.ts`는 이름 목록·Tab 완성·"이름 → 번호" 변환을 제공하고, UI가 입력을 엔진에 넘기기 전에 변환한다.
- **UI:** `ui/terminal.ts`가 루프를 돌며, 엔진 예외를 잡아 직전 상태를 저장하고 `ui/crash.ts`로 재현 기록을 남긴다. 색·낭독 변환은 `ui/display.ts`(`formatLine`), 상태바는 `ui/statusbar.ts`. 색에만 의미를 싣지 않는다 (같은 정보를 글자로도). 저장 폴더는 `ui/paths.ts`(`MURIM_HOME` > 설치본 `~/.murim-rogue` > 개발 `./saves`).

### 시스템별 모듈 (`src/engine/`)

- **전투·성장:** `combat.ts`(진행: 시작·차례, 바깥에서는 이 모듈로 import) · `combat-math.ts`(`resolveAttack`·`matchup`·`enemyFoe`) · `threat.ts`(위협도) · `combat-end.ts`(출혈·사망·승리) · `character.ts`(`effectiveStats`·`weaponBonus`·`armorValue`·`evasion`·`maxInternal`) · `growth.ts` · `injury.ts`(내상·주화입마).
- **동행·전투 상태(M16.1):** `player.companions`는 NPC id와 충성도를 담는다(최대 2명). 호감은 `npc.relation`을 쓴다. `combat.allies[0]`은 주인공이며 기혈·내력은 `player`에 둔다. 적은 쓰러진 뒤에도 `combat.enemies`에서 번호가 유지된다.
- **무리 전투(M16.2)** `combat-participants.ts`가 참가자를 만들고 표시 번호를 붙인다. `combat-strike.ts`가 NPC끼리의 공방과 적중 효과를 처리한다. `assessCombatThreat`는 플레이어와 기본 봇이 함께 쓴다.
- **동료 영입·이탈(M16.3)** `companions.ts`가 영입 판정, 자정의 보수와 충성도, 이탈·배신, 전사를 맡는다. `balance.companions`의 조건을 플레이어와 봇이 함께 쓴다.
- **협공·진법(M16.4)** `협공 [적 번호] [초식]`(`combo` 명령, `playerAttack`의 `combo`)은 살아 있는 동료가 먼저 같은 적을 치고, 한 명이라도 맞히면 주인공 초식 위력이 `balance.combo.bonus`배가 된다(내력 `combo.internalCost` 추가, 그 라운드 동료는 따로 치지 않는다). 적 진법은 `data/formations.json`(`kind` 포위 `encircle`·차륜 `wheel`, 진안 `eye`, `power`·`guard`·`regen`, 깨는 법 `breakStyle`·`breakCombo`)이고, 인카운터의 `formation`이 펼친다. 진행은 `combat.formation`(선택 필드, 세이브 버전 그대로)과 `formation.ts`. 진이 서면 시작을 알리고 깨는 단서를 주며, 위협도(`assessCombatThreat`)가 진법 배율을 반영한다.
- **고수 패턴(M16.5)** `data/patterns.json`(`phases`: 기혈 비율 `below` 이하에서 쓰는 초식 `arts`·위력 `power`, `big`: 큰 초식 `art`·`power`·`cooldown`·`minPhase`)을 적 정의의 `pattern`이 가리키고, 전투 스냅샷 `Foe.pattern`으로 넘어간다. 진행은 적 참가자의 `pattern`(단계·`charging`·`cooldown`, 선택 필드라 세이브 v12 그대로)과 `pattern.ts`. **큰 초식은 한 차례 기를 모아 예고(`‼`)한 뒤에만 펼친다(`⚡`)**: `takeBig`은 모으지 않은 적에게 부르면 예외이고, `tests/pattern.test.ts`가 시드 60개로 예고 없는 큰 초식이 없음을 강제한다. 모으던 적이 기절하면 기세가 흩어진다. 예고된 일격이 치명적이면 예고에 경고를 붙이고 `assessCombatThreat`가 `deadly`를 낸다(`bigStrikeDamage`). 적의 초식 선택은 `phaseFoe`, 배율은 `phasePower`를 거친다.
- **서사 무리 전투(◆B 결정)** 무리 전투는 무작위로 나오지 않고 네 장면에서만 일어난다. 전투 인카운터의 `triggers`(`revenge` 문파 원수의 복수 · `war` 세력 전쟁 · `raid` 산적의 습격 · `brawl` 패싸움)가 장면용 무리를 표시하며, `rollEncounter`의 무작위 후보에서 빠진다. `story-group.ts`의 `storyGroup`(태그·위험도·지형·세력으로 고르기)·`startGroup`(알림 줄 + 무리 그대로)·`startNpcFight`(인물 싸움: 적대 세력의 습격은 같은 칸 같은 세력 인물 + 복수 무리, 시비는 같은 세력 인물 가세, 전쟁 암살 표적은 호위, 개인 원한·`도전`은 1:1). 산악·산적 땅의 기습은 `balance.storyGroups.raidChance`로 산적 무리, 전쟁 정탐을 마치면 `checkArrival`이 순찰대를 부른다. `storyGroups.enabled=false`면 모두 1:1, 적은 최대 `maxFoes`명.
- **인연과 가문(M17)** 상태(M17.1, 세이브 v13·계승 기록 v4): 인물의 `npc.memory`(플레이어에게 받은 은혜·원한과 출처 문장, 최대 `NPC_MEMORY_MAX` 5개)·`npc.ties`(인물끼리 혈육·벗·원수), `player.spouse`·`children`·`disciples`, `record.bonds`(보은·복수·전파 횟수). 생애 결산은 배우자·자녀·제자를 계승 기록에 남긴다. 배우자·제자 인물은 죽어도 인물 정리에서 남는다. 은원 골격(M17.2): `ties.ts`의 `assignTies`(시드·id 해시, 같은 세력 벗 하나 + `kinChance` 혈육)가 새 강호·리스폰·v12 변환에서 관계를 채우고, 인물끼리 죽이면 `tieEnemies`가 원수를 단다. `bonds.ts`의 `remember`(기억, 관계 수치 이동)·`spreadFromSlain`(플레이어가 죽인 인물의 관계 한 다리: 혈육·벗 원한, 원수 은혜)·`checkBondVisit`(이동 때 `checkNpcAmbush` 앞, 보은·복수 방문, 원수는 플레이어보다 낮은 경지·기혈 70% 이상일 때만 1:1)·`bondJournalLines`(`일지`의 은원 출처). 사건은 `data/bonds.json`(`bondEvents`), 수치는 `balance.bonds`. 대화 확장(M17.3): `대화 [번호] [화제]`(`소문`·`부탁`·`비밀` 또는 1~3, 이름 Tab 완성). 화제는 `data/topics.json`(`topics`, 인물 협의 `honor`로 고름), 부탁은 `quests.ts`의 `postRequest`가 의뢰로 만들고(`Quest.fromNpcId` 선택 필드, 원수가 있으면 그를 현상수배) 완수하면 의뢰인이 은혜로 기억, 비밀은 인물마다 한 번(`player.flags`의 `secret:<id>`). 관계 문턱은 `balance.talk`. 혼인과 자녀(M17.4): `family-life.ts`의 `혼인 [번호] [확정]`(`marry`, 관계 `balance.family.marryRelation`·예물, 이름 Tab 완성)·`dailyFamily`(자정, 배우자가 살아 있으면 `childEvery`일마다 자녀, 난수 없음, 이름은 `worldText.childName`). 배우자 동행은 착수금·보수 없음. `heirOption`은 직전 생애가 살아서 끝났거나 자녀를 남겼으면 후손을 열고 `Heir.child`(맏이)를 이름 기본값으로 준다. 계보도에 배우자·자녀 수. 제자(M17.5): `disciples.ts`의 `제자 [번호] [확정]`(`takeDisciple`, 일류 이상·나보다 낮은 경지·관계 `balance.disciples.takeRelation`, 최대 3, 가장 깊이 익힌 공격 무공을 전함)·`가르침 [번호]`(`teach`, 하루 한 번 `lesson:<id>:<day>` 플래그, 수위·관계·깨달음 출처 `teach`). 제자는 사부처럼 `moveNpcs`에서 머문다. 생애 결산은 죽은 제자의 `realmId`를 null로, `discipleSeeds`(최근 `legendMax` 생애)→`LifeSetup.disciples`→`newGame`의 `discipleNpcs`(id `disciple_<씨앗 순번>`, 전설 난수, 제자가 없으면 난수 없음)·`spreadDisciples`(세력이 있으면 그 세력 수장, 소문). 후손이면 관계 `heirRelation`(사사 문턱).
- **문파 경영(M18)** 상태(M18.1, 세이브 v14): `s.ownSect`(이 생애에 이끄는 문파: 이름·본산 `siteId`·금고 `treasury`·문도 `members`(강호 인물이 아닌 기록: 수위·충성·임무)·시설·영향권 `influence`·임무 `missions`·`lastSettleDay`). `창파 이끌기`(별칭 `창파 계속`, `found`의 `lead`)는 엔딩 조건을 갖추면 은자 `minSilver`를 금고로 삼아 문파를 세우고 생애를 이어 간다(본산 영향력 `balance.sectLead.startInfluence`). 이끄는 중에는 어디서든 `창파 확정`으로 은자 없이 창파 엔딩을 맺는다. 계승 `founded`는 `record.sectName`이 있으면(문파를 이끌다 객사·은거해도) 남는다. 경영 골격(M18.2): `sect-manage.ts`의 `경영`(= `문파 경영`, `manage` 명령: 화면 · `모집`·`수련`(본산에서, 수련은 하루 한 번 `sect-train:<day>`) · `파견 N`(대기 문도를 수위 순으로 자동 선발)). 임무는 새 데이터 종류 `data/missions.json`(`missionOdds` = 기본 + 평균 수위 × `oddsPerExp`, 최대 0.95), 수치는 `balance.sectManage`. 자정 `dailyOwnSect`(`dailyTick` 끝)가 기한 된 임무를 world 난수로 판정하고(문파·임무가 없으면 난수 안 씀) `settleEvery`일마다 정산(영향력 수입 − 녹봉, 체불은 충성 하락, 충성 0 이탈). 봇은 시드 해시로 절반(`leadsSect`)이 `창파 이끌기`를 고르고 경영하다 20일 뒤 `창파 확정`.
- **장비:** 아이템 `kind`(consumable·weapon·armor·trinket)·`tier`(1~5)·`shop`·`gear`. 착용은 `player.equipment`, 효과는 `character.ts`가 반영해 `resolveAttack`의 `bonus`/`armor`로 들어간다. 진열·전리품·판매는 `equipment.ts`.
- **무공서·기연·문파:** `manuals.ts`(비급·노점·감정) · `fortune.ts`(기연, 노드·선택지는 `data/fortunes.json`, 참조는 로더가 검증) · `sect.ts`(입문·전수·과제·파문).
- **계승·엔딩:** `legacy.ts`(계승 기록 스키마·변환·생애 결산. `legacy-unlock.ts` 해금 · `legacy-setup.ts` 전생 기억·후손·`buildSetup` · `legacy-view.ts` 연대기·계보를 재수출) · `ending.ts`(은거·창파·엔딩 판정) · `legends.ts`(전생 전설·무덤·노마두). 계승 기록(`Legacy`)은 세이브와 별개 파일(`saves/legacy.json`, `ui/storage.ts`)이며 생애 사이에만 바뀐다. 데이터는 `data/legacy.json`.
- **세력·월드:** `worldsim.ts`(일일 틱·리스폰) · `territory.ts` · `world/generate.ts`. 구버전 세이브의 강호에는 M7 세력(장강수채·북해빙궁·만독곡)의 본거지가 없으므로 리스폰은 `s.factions`에 없는 세력을 건너뛴다. 세력을 추가할 때도 같은 원칙.
- **공정성(M8):** `explore.ts`의 `safeDanger`/`dangerLevel`이 경지별 감당할 만한 위험도(`balance.realmSafeDanger`)로 지역에 `버거움`·`무모함`을 붙이고, 더 험한 급으로 넘어갈 때 경고한다. 봇도 같은 평가로 길을 고른다. 위협도(`threat.ts`의 `threatRatio`/`assessThreat`, `combat.ts`가 재수출)는 출혈·기절·상성을 반영하고 `threatNotes`가 이유를 글로 붙인다. 기연 판정 난이도는 엔진이 선택지 옆에 붙이므로 데이터 `label`에 "(X 판정)"을 쓰지 않는다. 사문 성향 경고는 `player.flags`의 `sect-warned:<id>`로 한 번만.
- **강호의 사건(M9):** `events.ts`(전쟁·동맹·멸문·수장 교체·정세, 무림대회는 `tournament.ts`, 공용 도구는 `events-util.ts`)가 `worldsim`의 일일 틱에서 전쟁(한 번에 하나)·동맹(원군)·멸문·수장 교체·무림대회를 일으키고 `s.events`(최근 `eventKeep`개)에 남긴다. 큰일은 중요도 3 소문 + `⚑ 강호 소식`으로 플레이어에게 바로 알린다. 전쟁 의뢰(`quests.ts`의 `postWarQuests`, `eventId`·`enemyFactionId`)를 완수하면 `score`가 기운다. 무림대회 비무는 `combat.bout`이 있으면 지거나 도주해도 죽지 않고 탈락한다(`boutWon`/`boutLost`). 흑도 청부(`rewardInfamy`)는 악행 루트. 세력 수장은 `factionLeaderName`(시드로 결정). v6→v7 변환은 구 강호에 없던 세력의 본거지도 세운다(`placeFactionHq`).
- **인연(M10):** 인물은 `npc.gear`(아이템 id)를 차고 다닌다. `rollNpcGear`(시드·NPC id, 월드 난수 무관)로 정하고, `npcFoe`가 `Foe.gear`로 넘기면 `character.ts`의 `foeWeaponBonus`/`foeArmor`/`foeEvasion`이 전투·위협도에 반영된다. 이름 있는 적은 `enemies.json`의 `gear`(능력치는 장비 몫을 뺀 값). 쓰러뜨리면 `dropFoeGear`가 차던 장비를 남기고, 획득 경로는 `record.gearGained`(`noteGear`). 사사는 `master.ts`(`player.master`, 사부는 `moveNpcs`에서 움직이지 않는다, 사부 사망은 `onNpcSlain`, 원수 처치는 `onMasterKill`). 전생의 원수는 `record.killer` → 계승 기록 `killer`(옵션, 기본 null) → `Legend.killer`, 무덤에서 `combat.revenge`로 싸우고 `avengeGrave`.
- **가문(M11):** 창파하면 `record.sectName`(`family.ts`의 `sectNameFor`, 시드·이름으로 결정)이 계승 기록 `founded`로 남고, 다음 생애의 `buildSetup`이 가장 최근 문파를 `setup.familySect` → `s.familySect`로 넘긴다. 세력 정의는 데이터가 아니라 상태에서 만들어지므로(`familyFaction`, id `family_sect`) **`Ctx`가 `withFamilySect`로 덧붙인 콘텐츠를 `ctx.c`로 쓴다.** 엔진 밖(봇·UI·`args.ts`)에서 세력을 찾을 때는 `contentFor(s, c)`. 본산은 시작 마을에서 `familySectHqNear` 안(`Faction.hqNear`). 장기 해금 조건(`totalDays`·`endings`·`generation`·`sectLives`)은 `legacyProgress`, 계보는 `familyTreeLines`(환생 화면·`--family`). 계승 기록은 `LEGACY_VERSION`(현재 4)과 `LEGACY_MIGRATIONS`로 세이브처럼 변환한다. 월드 생성은 시작 마을 둘레에 서로 다른 방향의 길목 마을(`waypoint*`)을 먼저 놓는다.
- **소문:** `addRumor(ctx, text, weight)` — 하루 `rumorDailyCap`건까지 무거운 것부터 남는다. `ctx.worldText`는 `season`·`hour`·`top`(가장 강한 세력) 변수를 늘 채운다.
- **계승 사슬 시뮬:** `summarizeChain`은 기본 15생(`CHAIN_LIVES`). M11 완료 기준(모든 해금 평균 8생 이상 · 10생째 포인트 ≤ 첫 생애 2배)을 리포트의 "가문과 장기 목표"에서 본다.
- **시뮬 하네스(M13):** `sim/report.ts`(판·사슬 요약) → `aggregate.ts`(집계) → `report-format.ts`(출력). 새 시스템의 지표는 `sim/sections.ts`의 `SECTIONS`에 섹션을 등록한다(첫 섹션 "후반 곡선": `LONG_BOT`으로 100일까지). 비교는 `sim/compare.ts`, 벤치는 `sim/bench.ts`(시계는 바깥에서 주입).
- **넓은 강호(M14):** 강호는 권역(`data/zones.json`) 직사각형을 이어 붙인 한 장의 지도다(`world/generate.ts`: 시작 권역은 M13까지와 같은 난수열로, 다른 권역은 관문에서 멀수록 위험). `zoneAt`·`worldSize`, 지역·세력·비경·명승의 `zone`. 장소 종류는 `town`·`hq`·`gate`(관문)·`station`(역참)·`ferry`(나루)·`landmark`(명승)·`delve`(비경), 콘텐츠 id는 `site.refId`. 먼 길은 `travel.ts`(`여정`, 길 위의 습격, `지도 권역`), 비경은 `delve.ts`(`s.delve`, 끝낸 방은 `record.delveRooms`), 명승은 `landmark.ts`(`fortune.landmark`·`encounter.landmark`는 그 명승에서만). 권역을 처음 밟으면 `record.zones`(`noteZone`). `step()`의 작업 복사본(`cloneState`)은 바뀌지 않는 `world.tiles`를 함께 쓰므로 **플레이 중에 타일을 바꾸지 않는다**(`tests/perf.test.ts`). 다른 권역의 인물은 `farNpcStride`일에 한 번 몰아서 움직인다.
- **경지 8단계(M15):** `data/realms.json`의 `trial` 경지(초절정~생사경)는 경험치만으로 오르지 않는다. `gainExp`가 수위를 `expCap`(처음 만나는 시련 경지의 문턱 바로 아래)에서 멈추고, `realmWall`이 막은 경지를 알려 준다. 벽은 `breakthrough.ts`(`돌파 [확정]`, 시련 정의는 경지 데이터의 `breakthrough`, 성공률 `trialOdds`)로 넘는다. 심법은 `heart.ts`(`심법 [번호]`): 무공의 `nature`(양강·음유·중정)와 주 심법의 궁합이 `character.ts`의 `heartMultiplier`로 위력에 들어간다. 초식 위력 배율은 `artMultiplier`(연계 × 궁합)를 쓴다. 깨달음은 `gainInsight(ctx, 양, 출처)`로만 준다(`record.insightGained`, 리포트 "깨달음"). `applyEffects`는 출처를 받는다. 자창무공은 `create.ts`(`창안 [번호]`, 규칙 `combineArts`: 같은 입력 → 같은 무공, id `created_…`): 정의는 `player.createdArts`에 남고 **`Ctx`/`contentFor`가 `withStateContent`(자창무공 → 가문 문파 순)로 콘텐츠에 덧붙인다.** 만든 직후에는 `ctx.refreshContent()`. 이번 생애에 만든 수는 `player.flags`의 `created:<id>`(물려받은 정의는 세지 않는다). 계승 기록 v3의 `createdArts`가 다음 생애의 `setup.createdArts`로 넘어가 전생 기억·가전무공·가문 문파 전수가 가리킬 수 있다. 계승 기록에서 무공 이름을 찾을 때는 `withCreatedArts(c, legacy.createdArts)`. 시련 경지의 `stageBonus`만큼 무공을 원래 상한보다 더 익힌다(`artStageCap`, 무공 상한을 볼 때는 `art.maxStage` 대신 이것). 강호의 인물 경지는 `npcRealmIndex`/`npcRealmAt`로 보며 `balance.npcRealmCap`(절정) 위로 오르지 않는다(인물에 `realmFor`를 직접 쓰지 않는다). 상태 칸: `player.trial`(돌파 시련 진행) · `player.heart`(주 심법) · `player.createdArts`(자창무공, 무공 정의와 같은 꼴) · `record.insightGained`(깨달음 출처별) · `record.trials`.
- **콘텐츠 도구(M13):** `scripts/content-index.ts`가 `data/<종류>.json`과 `data/<종류>/*.json`을 정적 import 하는 `src/content/sources.gen.ts`를 만든다(손으로 고치지 않는다). 도달 가능성·분포 판정은 `content/coverage.ts`(`volume.test`와 `content:report`가 함께 쓴다). 추가 절차는 `docs/CONTENT.md`, 세계관은 `docs/lore/`.
- **베타 도구:** M12 AI 베타의 관찰 기록은 `docs/BETA.md`. `ui/bundle.ts`(`--bundle`: 계승·크래시 기록 묶음)와 `sim/beta-review.ts`(`beta:stats -- --review <파일>`의 참가자 설문 집계)를 지원한다.
- **안내:** `tutorial.ts` + `data/tutorial.json`. `s.tutorial.on`(첫 생애에 UI가 켬)일 때 `step()` 끝에서 조건이 맞는 안내 하나를 띄운다. 난수·시간을 쓰지 않는다.

## 콘텐츠와 서술

- 수치·텍스트는 `data/*.json`(또는 `data/<종류>/*.json`) + `src/content/schema.ts`(zod) 스키마로 추가한다. 절차와 예시는 `docs/CONTENT.md`. 밸런스 수치는 `data/balance.json`. id는 한 번 커밋되면 바꾸거나 지우지 않는다 (세이브가 참조).
- 인카운터는 `terrains`(지형 한정)를 가질 수 있다. 무공·비급·적·기연을 추가하면 `tests/volume.test.ts`가 "얻을 길이 있는가·등장하는가·노드가 닿는가"를 검사한다.
- 서술 배열은 `core/template.ts` 문법(`{var}` · `[가|나]` · `{?cond:참|거짓}`)과 조건부 변주 `{text, when, weight}`를 쓰고, 상황마다 최소 3개 변주를 둔다. 조사는 `을(를)` 식으로 적으면 `core/korean.ts`가 맞춘다. 출력은 `ctx.narrate/worldText/pickText`(내부 `ctx.compose`)를 거치며 `s.textMemory`로 직전 변주를 피한다. 전투 서술 변수 목록은 `tests/template.test.ts`가 강제한다. 문체는 `docs/lore/style-guide.md`.

## 밸런스와 테스트

- 밸런스를 바꾸면 `npm run simulate -- 2000`으로 전후 비교한다. 기준선(M8): 생존 중앙값 27일 안팎 · 3일 내 사망 5% 이하 · 30일째 경지 중앙값 일류. (M11 결과 28.7일, M14 결과 28.0일, M15 결과 28.5일) 3기 후반 곡선 출발 기준(오래 버티는 봇): 30일 48% · 60일 18% · 100일 7% 생존, 60일 생존자의 86%가 절정. M14 넓은 강호 지표는 리포트의 "넓은 강호"(권역 3곳+ 방문률·하루 사건 수 대 MVP 1.31건). M15 지표는 "깨달음"·"후반 성장"(100일 생존자 경지·돌파 실패 사망·심법·자창무공·사슬 최고 경지). M16 지표는 "동료와 전투"(동료 동행·무리 전투 사망·전투당 명령 수 대 MVP 3.5, 동료 켬·끔은 `--compare companionsEnabled=false`). M17 지표는 "인연"(30일+ 생애 은원 사건 50% 이상·혼인·자녀·제자·비밀·사사·자녀 후손 생애 10% 이상·10생/1생 포인트, 봇은 혼인·제자·가르침·비밀 화제를 쓴다). 후반 곡선은 판수가 적으면 흔들리므로 비교할 때는 `--long 1200`.
- 테스트 공통 헬퍼는 `tests/helpers/fixtures.ts`(`game`, `ctxOf`, `inCombat`, `content`). 새 시스템에는 결정론 테스트(같은 시드 → 같은 결과)와 경계값 테스트를 넣는다.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext ESM).
