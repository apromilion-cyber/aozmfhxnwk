# M17.7 인연 지표·밸런스 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 봇이 혼인·제자·비밀 화제를 쓰고, 리포트 "인연" 섹션이 M17 완료 기준을 잰다.

**Architecture:** `src/sim/bot.ts`(판정 함수 재사용) → `src/sim/report.ts`(`RunSummary.bonds`, `ChainSummary.childHeirLives`) → `src/sim/sections.ts`(`bondsSection`). 엔진·세이브 그대로.

**Tech Stack:** TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-m17-7-bonds-metrics-design.md`

## Global Constraints

- 엔진(`src/engine`) 규칙은 바꾸지 않는다. 세이브 v13 · 계승 기록 v4 그대로.
- 기준: 30일+ 생애 은원 사건 ≥50% · 자녀 후손 생애 ≥10% · 10생/1생 포인트 ≤2배 · 생존 중앙값 27일 안팎 · 3일 내 사망 ≤5% · 30일째 일류.

## Review Focus

- 봇이 예물을 내고 객잔비도 없는 상태로 빠지지 않는가(예물 + 객잔비 여유 확인).
- 같은 날 가르침을 반복해 명령을 낭비하지 않는가(`lesson:<id>:<day>` 확인).
- 구애 대화가 무한 반복으로 스텝 상한에 걸리지 않는가(관계 80이면 멈춤, 배우자가 있으면 멈춤).
- 사슬의 자녀 후손 판정이 `buildSetup` 전 직전 생애 기록을 본다.

---

### Task 1: 봇 행동

**Files:** Modify `src/sim/bot.ts`. Test `tests/bot.test.ts`(또는 기존 봇 테스트 파일).

- [ ] 실패 테스트: 관계 80·은자 충분한 인물이 같은 칸 → `heuristicCommand`가 `{type:'marry', confirm:true}`. 관계 70 동료가 곁에 있고 예물 가능 → `talk`. 일류 주인공 + 관계 70 약한 인물 → `disciple` 확정. 제자가 곁에 있고 오늘 안 가르침 → `teach`, 가르쳤으면 `teach` 아님.
- [ ] 구현 → 테스트 통과 → `npm run check`.

### Task 2: 지표와 섹션

**Files:** Modify `src/sim/report.ts`, `src/sim/sections.ts`, `tests/sim*.test.ts`.

- [ ] 실패 테스트: `bondsStats(runs, chains)`가 30일+ 은원 비율·혼인율·자녀 후손 비율을 계산. `SECTIONS`에 `bonds` id.
- [ ] 구현 → `npm run check`.

### Task 3: 밸런스와 문서

- [ ] `npm run simulate -- 2000 --report` → 기준 대조, 미달이면 `balance.json` 조정 후 다시.
- [ ] ROADMAP M17.7 체크·HANDOFF·CLAUDE.md/AGENTS.md(지표 문장) 갱신 → 커밋·push.
