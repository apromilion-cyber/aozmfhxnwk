# M19.7 연대기 지표 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 연대기 모드로 잇는 계승 사슬을 돌려 리포트에 "연대기" 섹션을 더한다.

**Architecture:** `summarizeChain`에 `chronicle` 인자와 생애별 시작 상태 지표를 더하고, simulate가 같은 k로 연대기 사슬을 한 번 더 돌린다. 섹션은 `SectionInput.chronicles`(선택)를 새 강호 사슬과 짝지어 본다.

**Tech Stack:** TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-m19-7-chronicle-metrics-design.md`

## Global Constraints

- 엔진 레이어 순수·결정론. 기존 사슬 결과(`chronicle` 기본 false)는 그대로.
- 세이브·계승 기록 버전 그대로. 기존 픽스처 안 고침.

## Review Focus

- 이어 갈 강호가 없는 첫 생애에서 `chronicle: true`를 넘기면 `buildSetup`이 던짐 → `legacy.chronicle`이 있을 때만.
- `chronicles`가 없거나 빈 입력이면 섹션이 안 그려지고 0으로 나눔이 없음.
- 15생보다 짧은 사슬(테스트)에서 "15생째" 지표는 마지막 생애로.

---

### Task 1: 사슬 요약 확장

**Files:** Modify `src/sim/report.ts` · Test `tests/chronicle-metrics.test.ts`

**Interfaces:** Produces `summarizeChain(k, c, lives?, maxSteps?, chronicle?: boolean)`, `ChainSummary.endings: string[]`, `tops: (string|null)[]`, `factionCounts: number[]`, `npcCounts: number[]`, `timeline: number`, `chronicled: number`.

- [ ] 테스트: `summarizeChain(2, content, 3, 150, true)`의 `chronicled`는 2, 새 강호는 0. 두 모드의 `days[0]`·`endings[0]`·`tops[0]` 같음. 배열 길이 3. 연대기 `timeline` > 0.
- [ ] 실패 확인 → 구현 → 통과.

### Task 2: 집계와 섹션

**Files:** Modify `src/sim/sections.ts` · Test 같은 파일

**Interfaces:** Produces `chronicleStats(chains, chronicles): ChronicleStats`, `chronicleSection`(id `chronicle`, `SECTIONS` 끝), `SectionInput.chronicles?`.

- [ ] 테스트: 가짜 사슬로 생존 중앙값 비·판도 교체 비율·세력/인물 비·엔딩 종 수, 빈 입력 0, `chronicles` 없으면 `renderSections`에 없음.
- [ ] 실패 확인 → 구현 → 통과.

### Task 3: simulate 연결 · 시뮬 · 문서

**Files:** Modify `scripts/simulate.ts`, `docs/ROADMAP.md`, `docs/HANDOFF.md`, `CLAUDE.md`, `AGENTS.md`

- [ ] `chronicle` 작업 종류, `input.chronicles`.
- [ ] `npm run check` → `npm run simulate -- 2000 --report` → 기준 확인 → 문서 → 커밋·push.
