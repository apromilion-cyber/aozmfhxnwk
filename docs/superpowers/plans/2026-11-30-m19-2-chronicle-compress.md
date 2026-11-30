# M19.2 세월 압축 시뮬 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 이어 가는 강호의 20년을 해 단위로 압축해 돌리고, 그 세월을 연표에 남긴다.

**Architecture:** 새 모듈 `chronicle.ts`의 순수 함수 `compressYears`가 스냅샷을 받아 새 스냅샷과 연표 줄을 돌려준다. `newGame`이 `root.fork('chronicle')`로 부르고 `s.era.history`에 줄을 둔다. `chronicleOf`가 그 줄을 다음 연표에 잇는다.

**Spec:** `docs/superpowers/specs/2026-11-30-m19-2-chronicle-compress-design.md`

## Global Constraints

- 엔진 순수·결정론. 세이브 v15 그대로(`era.history` 선택 필드). 기존 픽스처 수정 금지.
- `balance.chronicle` += `{ powerSwing: 15, leaderChance: 0.15, deathChance: 0.04, expPerYear: 25 }`.
- 새 강호 모드의 난수·결과 그대로(시뮬 2000판 전후 같음).

## Review Focus

- 압축이 입력 스냅샷(계승 기록 쪽)을 바꾸지 않는다.
- 새로 난 인물 id가 남은 인물·노마두 id와 겹치지 않는다.
- 본거지 없는 세력에는 문도를 채우지 않는다.
- 인물 수위가 인물 경지 상한을 넘지 않는다.
- 연표 줄 수가 20년에 수십 줄로 넘치지 않는다.

---

### Task 1: `compressYears`

**Files:** `src/engine/chronicle.ts`(새), `src/content/schema.ts`, `data/balance.json`, `tests/chronicle-compress.test.ts`(새)

**Interfaces:** `compressYears(snap: Snapshot, from: number, years: number, seed: number, rng: Rng, c: Content): { snapshot: Snapshot; history: { year: number; text: string }[] }`. `Snapshot`은 `legacy.ts`의 스냅샷 타입.

- [ ] 테스트: 결정론 · 입력 불변 · 세력값 범위 · 인물 수 채움(±세력 정원 반올림) · id 유일 · 수위 상한 · 절정 사망 줄 · 쇠락 줄 · 가문 문파 명맥 줄 · 20년 < 1초.
- [ ] 실패 확인 → 구현 → `npm run check` → 커밋.

### Task 2: `newGame`·`chronicleOf` 연결, 문서

**Files:** `src/engine/state.ts`, `src/engine/newgame.ts`, `src/engine/legacy.ts`, `tests/chronicle.test.ts`, 문서

- [ ] 테스트: 이어 가기 `newGame`이 압축된 인물(스냅샷과 다른 인물 집합)·`era.history` 배열, 결정론; `chronicleOf`가 `prev + history + 이번 줄`.
- [ ] 실패 확인 → 구현 → 시뮬 2000판 전후 같음 → 문서(CLAUDE·AGENTS·ROADMAP·HANDOFF) → `npm run check` → 커밋·push.
