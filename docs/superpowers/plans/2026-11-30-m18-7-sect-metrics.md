# M18.7 문파와 세력 지표 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 리포트 "문파와 세력" 섹션과 오래 버티는 봇의 문파 이끌기.

**Architecture:** `summarizeRun`의 관찰자가 `factions` 요약을 채우고, `sections.ts`의 `factionStats`가 기본 봇·오래 버티는 봇을 따로 집계한다. 봇은 엔딩 분기에서 `voluntaryEnds`가 거짓이어도 이끌기만 고른다.

**Tech Stack:** TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-m18-7-sect-metrics-design.md`

## Global Constraints

- 엔진(`src/engine`) 수정 없음. 세이브 v14 그대로.
- 기본 봇(`DEFAULT_BOT`) 행동 그대로: 기본 2,000판 수치가 전과 같아야 한다.
- 완료 기준 문구: "창파한 생애 중 30% 이상이 경영을 고름 · 100일 판에서 가장 강한 세력이 1회 이상 바뀌는 비율 30% 이상 · 확장 크기에서 틱 < 16ms".

## Review Focus

- 창파한 판이 0인 입력: 비율이 NaN이 아니라 0%.
- 오래 버티는 봇 판이 없음(`long` 빈 배열): 섹션은 기본 봇 줄만.
- 세력값이 같은 세력: 교체로 세지 않음(목록 앞을 유지).
- 이끄는 중 객사: `ledDays`가 죽은 날까지.

---

### Task 1: 한 판 요약 `factions`

**Files:** Modify `src/sim/report.ts`. Test `tests/sect-metrics.test.ts`.

**Interfaces:**

- Produces: `RunSummary.factions: FactionSummary` = `{ founded: boolean; led: boolean; ledDays: number; peakMembers: number; wars: number; warsWon: number; topChanges: number }`, `topFactionId(s: GameState): string | null`.

- [ ] 테스트: `topFactionId`가 세력값 최대(같으면 앞) · `summarizeRun(3, content, {maxSteps: 600}).factions` 결정론, `led`면 `founded`.
- [ ] 실패 확인 → 구현 → 통과.

### Task 2: 섹션 "문파와 세력"

**Files:** Modify `src/sim/sections.ts`. Test `tests/sect-metrics.test.ts`.

**Interfaces:**

- Produces: `factionStats(runs): FactionStats` = `{ runs; founded; ledShare; ledDays (중앙값); peakMembers (평균); warsPerLed; warWinRate; changedShare; changesPerRun }`, `factionsSection` (SECTIONS 끝).
- `changedShare`는 오래 버티는 봇에서는 100일까지 산 판(`days >= LONG_RUN_DAYS`)만.

- [ ] 테스트: 집계 수치, 빈 입력 0, 섹션 등록·완료 기준 문구(`30%`, `16ms`), `long` 없으면 기본 줄만.
- [ ] 실패 확인 → 구현 → 통과.

### Task 3: 오래 버티는 봇이 이끎

**Files:** Modify `src/sim/bot.ts`. Test `tests/sect-metrics.test.ts`.

- [ ] 테스트: 창파 조건(일류·명성 60·은자 260·마을)인 상태에서 `heuristicCommand(s, c, rng, LONG_BOT)`이 `{type:'found', lead:true}`, 이끄는 중엔 `found`를 내지 않음.
- [ ] 실패 확인 → 구현 → 통과.
- [ ] `npm run check`, `npm run simulate -- 2000 --long 1200` 전후 비교, 리포트 재생성, 벤치. 커밋.
