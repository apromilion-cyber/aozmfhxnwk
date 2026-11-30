# M19.3 강호 연표 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 연표를 `연대기` 화면으로 보이고, 이번 생애 큰일을 연표에 남기고, 소문·대사에 인용한다.

**Architecture:** `era.history`가 이 생애 앞의 연표 전부를 담는다. `chronicle.ts`의 순수 함수 `lifeHistory`가 이번 생애 줄을 만들고 `chronicleOf`와 화면이 같이 쓴다.

**Spec:** `docs/superpowers/specs/2026-11-30-m19-3-chronicle-timeline-design.md`

## Global Constraints

- 엔진 순수·결정론. 세이브 v15 · 계승 기록 v5 그대로. 기존 픽스처 수정 금지.
- 새 강호 모드의 난수·결과 그대로(시뮬 2000판 전후 같음).

## Review Focus

- `chronicleOf`가 이전 연표를 두 번 넣지 않는다(history와 legacy 연표).
- `era.history`가 없는 구 v15 세이브도 계승 기록 연표를 잇는다.
- 새 강호의 `대화 소문`이 narration 난수를 더 쓰지 않는다.
- 연표 화면 줄이 낭독 변환 뒤에도 뜻을 잃지 않는다.
- 가문 문파 이름(콘텐츠 밖 세력)도 줄에 이름으로 나온다(`contentFor`).

---

### Task 1: `lifeHistory`, `era.history` 뜻, `chronicleOf`

**Files:** `src/engine/chronicle.ts`, `src/engine/legacy.ts`, `src/engine/legacy-setup.ts`, `src/engine/newgame.ts`, `tests/chronicle-timeline.test.ts`(새), `tests/chronicle.test.ts`

**Interfaces:** `lifeHistory(s: GameState, c: Content): HistoryLine[]`(c는 `contentFor` 된 것). `LifeSetup.chronicle` += `timeline: HistoryLine[]`.

- [ ] 테스트 → 실패 확인 → 구현 → `npm run check` → 커밋.

### Task 2: `연대기` 화면, 소문, 대사, 문서

**Files:** `src/engine/commands.ts`, `src/engine/step.ts`, `src/engine/views.ts`, `src/engine/social.ts`, `src/engine/newgame.ts`, `src/sim/bot.ts`, `data/world-text.json`, 테스트, 문서

- [ ] 테스트 → 실패 확인 → 구현 → 시뮬 2000판 전후 → 문서 → `npm run check` → 커밋·push.
