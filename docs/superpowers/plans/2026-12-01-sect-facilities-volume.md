# 문파 시설 볼륨 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 코드 변경 없이 시설을 3 → 8로 늘린다(M18.6 "시설 8").

**Architecture:** `data/facilities.json` 끝에 다섯을 더한다. 엔진·스키마는 그대로.

**Spec:** `docs/superpowers/specs/2026-12-01-sect-facilities-design.md` (볼륨은 그 설계의 비목표로 미뤄 둔 몫, 따로 설계 문서를 두지 않는다).

## Global Constraints

- `data/`와 테스트·문서만. 세이브 v15 그대로. id는 새로 더하기만, 화면 번호가 데이터 순서라 파일 끝에 더한다.
- 효과 칸은 다섯(`trainExp`·`missionOdds`·`income`·`wage`·`maxMembers`)뿐. 주인공 효과는 비목표.
- 새 시설 값은 모두 연무장(100냥)보다 비싸게: 봇의 첫 시설은 그대로 연무장. 다만 봇은 지을 수 있는 시설 중 가장 싼 것을 계속 지으므로 두 번째부터는 새 시설이 들어간다 → 시뮬로 확인한다.

## 범위 (내 판단)

| id         | 이름           | 값  | 효과                  |
| ---------- | -------------- | --- | --------------------- |
| apothecary | 약방(藥房)     | 110 | 임무 +3%p             |
| dormitory  | 숙사(宿舍)     | 130 | 정원 +2               |
| farmland   | 전답(田畓)     | 140 | 녹봉 −2               |
| armory     | 병기고(兵器庫) | 180 | 수련 +5 · 임무 +3%p   |
| inn        | 객잔(客棧)     | 200 | 주 수입 +10 · 정원 +1 |

- 다섯 효과 칸이 모두 한 번 이상 쓰인다(골격 표본은 `wage`·`maxMembers`를 쓰지 않았다).
- 다 지으면: 수련 +20 · 임무 +11%p · 주 수입 +25 · 녹봉 8 → 6 · 정원 6 → 9. 총 1130냥.

## Tasks

1. `tests/volume-facilities.test.ts`: 시설 8 · 효과 칸 다섯이 모두 쓰임 · 시설마다 효과 하나 이상 · 가장 싼 시설은 연무장. 실패 확인.
2. `data/facilities.json`에 다섯 추가 → 통과.
3. `npm run check`, `npm run simulate -- 2000 --long 1200`으로 2.0 기준선과 비교.
4. HANDOFF·ROADMAP·CHANGELOG·ideas 갱신, 커밋·push.
