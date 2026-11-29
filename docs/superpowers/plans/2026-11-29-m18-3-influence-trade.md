# M18.3 영향권과 교역 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 상단 길·끊김·물가 배율과 이유·교역 의뢰·문파 영향권 확장.

**Architecture:** 새 모듈 `src/engine/trade.ts`(길 목록, 끊김 자정, 물가, 교역 의뢰). 상태는 선택 필드 `s.tradeCuts`와 `Quest.routeId`만. 난수는 시드 해시라 world 스트림을 흔들지 않는다.

**Tech Stack:** TypeScript, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-m18-3-influence-trade-design.md`

## Global Constraints

- 세이브 v14 그대로. 새 칸은 선택 필드.
- 엔진 순수·결정론. world 난수 쓰지 않음.
- 기존 픽스처 수정 금지.
- 수치는 `balance.trade`.

## Review Focus

- 마을이 하나뿐인 권역: 길이 없어야 하고 예외가 없어야 한다.
- 산적 인물이 없을 때 끊김: 의뢰 없이 끊김만.
- 길 지키기 의뢰가 이미 있는데 또 끊김(만료 뒤 재발): 같은 길 의뢰 중복 금지.
- 끊긴 길이 다시 열린 뒤 남은 길 지키기 의뢰: 완수해도 오류 없이 영향력만.
- 문파 없는 생애의 의뢰 완수: 영향력 줄 없음.

---

### Task 1: 길과 물가

**Files:** Create `src/engine/trade.ts`, `tests/trade.test.ts`. Modify `src/engine/state.ts`(`tradeCuts` 선택 필드), `src/engine/state-player.ts`(`routeId`), `src/content/schema.ts`·`data/balance.json`(`trade`), `src/engine/town.ts`(`itemPrice(ctx, base, town?)`, 상점 물가 줄), `src/sim/bot.ts`.

**Interfaces:** Produces `tradeRoutes(world): Route[]` (`{ id, a, b }` 마을 id), `routeName(ctx, route)`, `isCut(s, routeId)`, `townPrice(ctx, town): { mult: number; reasons: string[] }`.

- [ ] 테스트: 길 결정론·중복 없음·같은 권역, 물가 이유 세 종류, 상점 화면 `물가` 줄 → FAIL 확인
- [ ] 구현 → PASS, `npm run check`, 커밋

### Task 2: 끊김 자정과 교역 의뢰

**Files:** Modify `trade.ts`(`dailyTrade`, `postGuardQuests`, `postRaidContract`), `worldsim.ts`, `quests.ts`(`refreshBoards` 끝, `completeQuest`의 `routeId`).

- [ ] 테스트: 끊김이 world 난수 상태를 바꾸지 않음, 만료, 끊기면 지키기 의뢰(중복 없음), 지키기 완수 → 열림, 털기 완수 → 끊김 → FAIL 확인
- [ ] 구현 → PASS, `npm run check`, 커밋

### Task 3: 영향력과 경영 화면

**Files:** Modify `trade.ts` 또는 `sect-manage.ts`(`gainInfluence`), `quests.ts`(`completeQuest`), `sect-manage.ts`(영향권 줄).

- [ ] 테스트: 문파 있을 때 의뢰 완수 → 그 마을 +3(지키기 +6, 최대 100), 없으면 변화·문구 없음, `경영` 영향권 줄 → FAIL 확인
- [ ] 구현 → PASS, `npm run check`, 시뮬 전후, 문서, 커밋·push
