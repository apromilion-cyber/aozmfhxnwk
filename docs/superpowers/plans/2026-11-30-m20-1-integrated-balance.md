# M20.1 통합 밸런스 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 연대기 기준 1을 사망 기반으로 바꾸고, 새 기준선을 문서에 적는다.

**Architecture:** `summarizeChain`이 생애별 사망 여부를 쌓고 `chronicleStats`가 2생+ 사망 비율·사망 중앙값을 짝 비교한다. 엔진 무변경.

**Tech Stack:** TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-m20-1-integrated-balance-design.md`

## Global Constraints

- 엔진·봇·데이터 무변경(시뮬 수치 그대로). 세이브 v15·계승 기록 v5 그대로.
- 기준: 사망 비율 비·사망 중앙값 비 모두 0.8~1.2.

## Review Focus

- 2생+ 사망 생애가 0개인 쪽: 비는 0 (나눗셈 0 금지).
- 스텝 상한 생애는 사망 아님.

---

### Task 1: 사망 기반 연대기 지표

**Files:** Modify `src/sim/report.ts`(ChainSummary·summarizeChain), `src/sim/sections.ts`(chronicleStats·문구). Test `tests/chronicle-metrics.test.ts`.

- [ ] 실패 테스트: `died` 길이 = 생애 수, `endings[i] === 'death'` → `died[i]`. 가짜 사슬 `days [5,10,20,30]`·`died [T,T,F,T]` 대 `days [5,12,24,36]`·`died [T,F,T,F]` → `plainDeathRate 2/3`, `chronicleDeathRate 1/3`, `deathRateRatio 0.5`, `plainDeathMedian 10`(10,30 중앙값은 `median` 규칙 따름), `chronicleDeathMedian 24`. 빈 입력 비 0.
- [ ] 실행 → FAIL.
- [ ] 구현: `died.push(state.status === 'dead')`, 통계 필드, 문구.
- [ ] 실행 → PASS, `npm run check`.
- [ ] 커밋.

### Task 2: 시뮬·기준선 문서

- [ ] `npm run simulate -- 2000 --long 1200 --report`.
- [ ] 리포트 값으로 `CLAUDE.md`·`AGENTS.md`(같게)·`ROADMAP.md`·`HANDOFF.md`·스펙 결과. 판단 대기 목록의 M19.7 기준 1·M15 후반 곡선·기준선 27일 항목 정리.
- [ ] `npm run check`, 커밋, push.
