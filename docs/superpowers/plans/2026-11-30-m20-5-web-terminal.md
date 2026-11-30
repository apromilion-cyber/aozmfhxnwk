# M20.5 웹 터미널 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 브라우저에서 한 판을 끝까지. 엔진 무변경.

**Architecture:** 터미널 흐름을 node 없는 `ui/flow.ts`로 떼고 입출력·저장을 주입. 터미널과 웹(`src/web/`)이 같은 흐름.

**Spec:** `docs/superpowers/specs/2026-11-30-m20-5-web-terminal-design.md`

## Global Constraints

- 엔진·세이브·계승 기록 버전 무변경. 터미널 동작 그대로. `npm run check` 통과.

### Task 1: 흐름 떼기

**Files:** `src/ui/flow.ts`(새), `src/ui/terminal.ts`, `src/ui/storage.ts`, `src/ui/display.ts`, Test `tests/web-flow.test.ts`

- [x] 실패 테스트: 메모리 `Host`로 `runGame` — 칸 1에 빈사(기혈 1, 강한 적과 전투) 세이브, 각본 `y` → `공격`… → `n`. 끝나면 계승 기록 1생·세이브 없음. 출력에 계승 포인트 줄.
- [x] 실패 테스트: `display` 색 출력이 node 없이도 같은 ANSI(`highlight('[안내] x')` === `'\x1b[36m[안내] x\x1b[39m'`).
- [x] 구현 `flow.ts`(`runGame`·`Host`·`SlotStore`·`currentState`·`UI_WORDS`·`slotLine`), `terminal.ts`는 node `Host`만, `slotSummary`는 `slotLine`, `display.ts` ANSI 표.

### Task 2: 브라우저 쪽

**Files:** `src/web/store.ts`·`ansi.ts`·`main.ts`, `web/index.html`, `scripts/build-web.mjs`, `package.json`, Test `tests/web-store.test.ts`

- [x] 실패 테스트: 칸 1·2 분리, `persistLifeChange` 왕복, `summary`, 깨진 값 → 빈 기록 + 경고, `recover` false.
- [x] 실패 테스트: `ansiToHtml` span·이스케이프.
- [x] 구현, `build:web`, Playwright로 손 확인.
- [x] 문서: PLAYING·README·HANDOFF·ROADMAP·CLAUDE.md/AGENTS.md.
