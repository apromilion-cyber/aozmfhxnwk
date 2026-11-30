# M19.1 연대기 모드 상태 설계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 세이브 v15 `s.era`, 계승 기록 v5 `chronicle`(스냅샷·연표), 다음 생애를 같은 강호의 20년 뒤로 시작하는 선택.

**Architecture:** `recordLife`가 끝난 생애의 지도·세력·살아 있는 인물을 `legacy.chronicle`에 덮어쓰고 연표에 한 줄. `buildSetup`이 `choices.chronicle`이면 `setup.chronicle`을 채우고, `newGame`은 그때 생성 대신 스냅샷을 쓴다. 새 강호 모드의 난수 순서는 그대로.

**Spec:** `docs/superpowers/specs/2026-11-30-m19-1-chronicle-state-design.md`

## Global Constraints

- 엔진 순수·결정론. 기존 픽스처 수정 금지. 봇은 늘 새 강호(시뮬 수치 그대로).
- `balance.chronicle` = `{ startYear: 37, gapYears: 20 }`.
- `SAVE_VERSION` 15, `LEGACY_VERSION` 5.

## Review Focus

- 이어 가기에서 전설 인물(노마두) id가 스냅샷 인물과 겹치지 않는다.
- 가문 문파가 처음 생긴 생애 뒤 이어 가면 그 본거지가 스냅샷 지도에 선다.
- 스냅샷을 고쳐도 계승 기록이 바뀌지 않는다(깊은 복사).
- 이어 간 강호의 인물이 전생 주인공에 대한 관계·기억을 들고 오지 않는다.
- 새 강호 `newGame` 결과가 바뀌지 않는다(같은 시드 → 전과 같은 상태, 기존 테스트·시뮬).

---

### Task 1: 세이브 v15 `era`

**Files:** `src/engine/state.ts`, `src/engine/newgame.ts`, `src/engine/migrations.ts`, `src/content/schema.ts`, `data/balance.json`, `tests/fixtures/save-v15.json`(Task 3에서), `tests/chronicle.test.ts`

- [ ] 테스트: `SAVE_VERSION === 15`; 새 게임 `era` = `{ year: 37, chronicle: false }`; v14 픽스처 변환 `era` 같음.
- [ ] 실패 확인 → `EraSchema`, 마이그레이션 `14`, `balance.chronicle` 스키마·데이터, `newGame`이 `era` 채움 → `npm run check` → 커밋.

### Task 2: 계승 기록 v5 `chronicle`

**Files:** `src/engine/legacy.ts`, `tests/chronicle.test.ts`, `tests/fixtures/legacy-v5.json`(Task 3에서)

**Interfaces:** `ChronicleSchema = { year, snapshot: { world, factions, npcs }, timeline: { year, text }[] }`, `Legacy.chronicle: Chronicle | null`.

- [ ] 테스트: v4 픽스처 → `chronicle: null`; `recordLife`가 스냅샷(살아 있는 인물만, 깊은 복사)·연표 한 줄(`이름 — 엔딩 이름`); `era.chronicle`이면 연표 이어 붙임, 아니면 새로.
- [ ] 실패 확인 → 구현 → `npm run check` → 커밋.

### Task 3: 이어 가기 `buildSetup`·`newGame`, 픽스처

**Files:** `src/engine/legacy-setup.ts`, `src/engine/newgame.ts`, `src/engine/seat.ts`(새, `save.ts`에서 `seatNewFactions` 옮김), `src/engine/save.ts`, `tests/chronicle.test.ts`, 픽스처 둘

**Interfaces:** `LifeChoices.chronicle: boolean`, `LifeSetup.chronicle: { year: number; snapshot: Snapshot } | null`, `seatNewFactions(s, content)`.

- [ ] 테스트: 이을 강호 없이 `chronicle: true` → `LegacyError`; 이어 가기 `newGame`: 지도 시작점·사이트 같음, 세력값 같음·평판 0, 인물 관계 0·기억 빔, `era` = `{ year: 끝난 해 + 20, chronicle: true }`, `setup.disciples` 빔, 결정론; 가문 문파 본거지가 없던 스냅샷 → 이어 가면 섬; 군림 전생의 노마두 id 중복 없음.
- [ ] 실패 확인 → 구현 → 픽스처 스크립트(`save-v15.json`: 이어 온 강호의 생애 / `legacy-v5.json`: 연표 둘) → `compat.test` 통과 → `npm run check` → 커밋.

### Task 4: 환생 화면·상태 줄·문서

**Files:** `src/ui/terminal.ts`, `src/engine/views.ts`(상태 줄), `CLAUDE.md`, `AGENTS.md`, `docs/ROADMAP.md`, `docs/HANDOFF.md`

- [ ] 상태 화면에 `영화 N년` 테스트 → 구현. 환생 화면 질문(UI, 수동 확인).
- [ ] 시뮬 `npm run simulate -- 2000` 전후 같음 확인. 문서 갱신 → `npm run check` → 커밋·push.
