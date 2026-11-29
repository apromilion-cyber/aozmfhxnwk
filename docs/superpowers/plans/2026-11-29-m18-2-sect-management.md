# M18.2 문파 경영 골격 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 문파를 이끄는 생애에 `경영`(모집·수련·파견)과 자정 임무 결과·주 정산을 넣고, 봇이 경영한다.

**Architecture:** 새 모듈 `src/engine/sect-manage.ts`(명령·자정 처리), 새 데이터 종류 `data/missions.json`, `balance.sectManage`. `worldsim.dailyTick` 끝에서 `dailyOwnSect`. 봇은 `src/sim/bot.ts`.

**Tech Stack:** TypeScript, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-m18-2-sect-management-design.md`

## Global Constraints

- 세이브 v14 그대로. 기존 픽스처 수정 금지.
- 엔진 순수·결정론. 문파가 없는 생애는 난수를 더 쓰지 않는다.
- 수치는 스펙의 `balance.sectManage` 값 그대로.
- `npm run check` 통과.

## Review Focus

- 임무 중 문도가 떠날 때 임무 명단 정리 (빈 임무 삭제) — Task 3 테스트.
- 금고가 녹봉 일부만 낼 때 금고가 음수가 되지 않음 — Task 3 테스트.
- `문파`(사문 화면)가 인자 없이 여전히 사문 화면 — Task 1 테스트.
- 생애 끝(엔딩·사망) 뒤 틱이 돌지 않음은 기존 흐름에 맡김.
- 봇이 문파를 세운 뒤 명령 상한에 걸리지 않음 — Task 4 표본 시뮬.

---

### Task 1: 데이터·명령 파싱

**Files:** `src/content/schema.ts`, `src/content/load.ts`, `scripts/content-index.ts`(→ `npm run content:index`), `data/missions.json`, `data/balance.json`, `src/engine/commands.ts`, `tests/sect-manage.test.ts`

- [ ] 실패 테스트: 파서 `경영`→`{type:'manage',action:'view'}`, `문파 경영`→같음, `문파`→`{type:'sect'}`, `경영 모집`→recruit, `경영 수련`→train, `경영 파견 2`→`{action:'dispatch',index:1}`, `경영 춤`→null. 콘텐츠에 `missions` 3개, `escort_caravan` 포함.
- [ ] `MissionSchema {id,name,text,members int≥1,days int≥1,odds 0~1,silver int≥0,influence int 0~100,exp int≥0}`, `Content.missions`, 고유 id, 색인 등록, `balance.sectManage`.
- [ ] 통과 확인, 커밋.

### Task 2: 경영 화면·모집·수련·파견

**Files:** `src/engine/sect-manage.ts`(새), `src/engine/step.ts`(디스패치·도움말), `src/engine/views.ts`, 테스트

**Produces:** `manage(ctx, action, index?)`, `missionOdds(ctx, mission, members)`, `recruitBlock(ctx)`/`dispatchable(ctx)` (봇이 씀).

- [ ] 실패 테스트: 문파 없음 안내 · 화면에 "금고"·"문도"·"임무"·"성공" 글자 · 모집 금고 −30, 이름이 같은 시드에서 같음, 본산 밖 거절, 6명 상한 · 수련 하루 한 번(두 번째는 거절, 수위 +30 한 번) · 파견 인원 부족 거절, 수위 높은 순 선택, dueDay = day + days.
- [ ] 구현, 통과, 커밋.

### Task 3: 자정 임무 결과·주 정산

**Files:** `src/engine/sect-manage.ts`(`dailyOwnSect`), `src/engine/worldsim.ts`, 테스트

- [ ] 실패 테스트: 기한 된 임무 판정(성공 시 금고·영향력·수위, 실패 시 충성, 같은 시드 같은 결과, 성공·실패 모두 나오는 시드 검색) · 7일 정산 수입·녹봉 · 체불 시 금고 0·충성 −20 · 충성 0 문도 이탈과 임무 정리 · 문파 없는 상태의 `dailyTick` 결과가 `dailyOwnSect` 유무와 같음(world 난수 안 씀).
- [ ] 구현, 통과, 커밋.

### Task 4: 봇 경영

**Files:** `src/sim/bot.ts`, 테스트(`tests/bot.test.ts` 또는 sect-manage 테스트)

- [ ] 실패 테스트: 이끌기 해시 시드에서 창파 조건 상태 → `found lead`; 문파 있고 파견 가능 → `manage dispatch`; 본산·금고 충분 → recruit; 문파 20일 지남 → `found confirm`.
- [ ] 구현, 퍼즈 목록 추가, `npm run simulate -- 2000` 전후 비교.
- [ ] 문서(ROADMAP·HANDOFF·CLAUDE.md·AGENTS.md·CONTENT.md) 갱신, 커밋·push.
