# M17.2 은원 골격 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 인물이 플레이어의 행동을 기억하고 관계를 따라 번지며, 찾아와 보은·복수한다.

**Architecture:** 순수 `ties.ts`(관계 배정) + `bonds.ts`(기억·전파·방문·일지 줄) + 새 데이터 종류 `bondEvents`. 방문은 이동 판정에서 `checkNpcAmbush` 앞.

**Tech Stack:** TS, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-m17-2-bonds-skeleton-design.md`

## Global Constraints

- 엔진 순수·결정론, 세이브 버전 그대로(v13), 기존 픽스처 수정 금지.
- 서술 변주 3개 이상. `npm run check` 통과.

## Review Focus

- 원수 인물은 플레이어보다 경지가 낮고 플레이어가 성할 때만 온다 (복수는 1:1).
- 관계 대상이 정리(prune)된 인물이면 건너뛴다.
- 동료·사부는 방문하지 않는다.
- 기억이 5개를 넘으면 가장 오래된 것을 버린다.
- 방문 후보가 없으면 `encounter` 난수를 쓰지 않는다.

---

### Task 1: 데이터 종류와 밸런스

**Files:** `src/content/schema.ts`, `data/bonds.json`, `data/balance.json`, `scripts/content-index.ts`, `src/content/load.ts`, `src/engine/growth.ts`(InsightSource `bond`)

- [x] `BondEventSchema`, `ContentSchema.bondEvents`, `BalanceSchema.bonds`. 표본 2종. `npm run content:index`.
- [x] 테스트: 콘텐츠 로드에 `bondEvents` 2개(repay·revenge).

### Task 2: 관계 배정 `ties.ts`

**Produces:** `assignTies(npcs: Npc[], seed: number, ids: ReadonlySet<string>, rule: {kinChance, maxTies}): void`, `addTie(a, b, bond, maxTies): boolean`

- [x] 테스트(`tests/enmity.test.ts`): 결정론, 대칭, 상한 3, 같은 세력 벗. `generateNpcs`·`respawn`·`MIGRATIONS[12]`에 연결, v12 픽스처 변환 뒤 일부 인물에 관계.

### Task 3: 기억·전파

**Produces:** `remember(ctx, npc, kind, amount, cause)`, `spreadFromSlain(ctx, victim, cause)`, 결투 원수 관계(`worldsim.resolveDuels`)

- [x] 테스트: 6번째 기억에 가장 오래된 것 버림, 관계 수치 변화, 혈육 원한·원수 은혜·죽은 인물 건너뜀, `record.bonds.spread`. `victory`·`talk`에 연결.

### Task 4: 방문과 일지

**Produces:** `checkBondVisit(ctx): boolean`, `bondJournalLines(ctx): string[]`

- [x] 테스트: 보은(은자·기억 삭제·repaid), 복수(전투 시작·avenged), 높은 경지 원수 안 옴, 동료 제외, 후보 없으면 난수 그대로, 결정론, 일지 출처 문장. `step.ts`·`town.journal`에 연결.

### Task 5: 검증·문서

- [x] `npm run check`, 봇 2,000판 전후, `npm run bench`. ROADMAP·HANDOFF·CLAUDE.md·AGENTS.md·`docs/CONTENT.md`.
