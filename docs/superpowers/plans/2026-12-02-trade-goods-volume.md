# 교역품 볼륨 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 코드 변경 없이 교역품을 4 → 12(권역마다 3)로 늘린다.

**Architecture:** 새 볼륨 파일 `data/goods/m18.json`에 여덟을 더하고 `npm run content:index`. 엔진·스키마는 그대로.

**Spec:** `docs/superpowers/specs/2026-12-01-trade-goods-design.md` (볼륨은 그 설계에서 미뤄 둔 몫, 따로 설계 문서를 두지 않는다).

## Global Constraints

- `data/`·색인·문서만. 세이브 v15 그대로. id는 더하기만.
- 화면 번호가 데이터 순서라 볼륨은 표본 뒤에 붙는다(표본 비단이 중원 1번 그대로, `tests/trade-goods.test.ts`가 기댄다).
- 값은 표본 범위(25~60) 근처 35~75. 짐 10짐 최대 값 750냥 → 습격 ×1.75(상한 ×2 아래).

## 범위 (내 판단)

| 권역 | 표본      | 볼륨              |
| ---- | --------- | ----------------- |
| 중원 | 비단 40   | 청자 55 · 벼루 35 |
| 서역 | 암염 25   | 옥석 70 · 홍화 45 |
| 북해 | 모피 60   | 설삼 75 · 호박 40 |
| 남강 | 운무차 30 | 육계 35 · 진주 65 |

## Tasks

1. `data/goods/m18.json` 작성 → `npm run content:index` → `npm run check`.
2. 시작 마을 `교역` 화면에 셋이 뜨는지 확인.
3. 시뮬: 봇은 교역하지 않고 짐이 없으면 위험 배율 1이라 교역품 데이터는 봇 판에 닿지 않는다 → 돌리지 않는다.
4. HANDOFF·ROADMAP·CHANGELOG·ideas 갱신, 커밋·push.
