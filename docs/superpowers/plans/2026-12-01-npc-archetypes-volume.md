# 인물·동료 원형 볼륨 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 코드 변경 없이 원형을 3 → 25로 늘린다(M16.6 동료 원형 12 + M17.6 인물 원형 10).

**Architecture:** 새 파일 `data/archetypes/m17.json`에 22개(콘텐츠 색인 재생성). 엔진·스키마는 그대로.

**Spec:** `docs/superpowers/specs/2026-12-01-npc-archetypes-design.md` (볼륨은 그 설계의 비목표로 미뤄 둔 몫, 따로 설계 문서를 두지 않는다).

## Global Constraints

- `data/`와 테스트·문서만. 세이브 v15 그대로. id는 새로 더하기만.
- 동료 원형과 인물 원형은 데이터 칸이 같다(모든 인물이 동료 후보). 12 + 10은 이름 갈래일 뿐 따로 표시하지 않는다.
- 원형은 상태에 없으므로 원형이 늘면 강호 인물의 원형이 다시 고른다(설계의 shortcut 그대로) → 보수 배율 분포가 바뀌어 시뮬이 움직일 수 있다. 시뮬로 확인한다.
- 인사는 원형마다 호의·보통 각 3변주(서술 최소 3).
- 보수 배율은 스키마 범위 0.5~2. 협의가 높을수록 싸게 하지 않는다(값은 원형 성격대로).

## 범위 (내 판단)

| id             | 이름        | 협의         | 배율 |
| -------------- | ----------- | ------------ | ---- |
| sword_knight   | 정파 검객   | [0.4, 1]     | 1.1  |
| wandering_monk | 행각승      | [0.5, 1]     | 0.75 |
| taoist         | 도문 수행자 | [0.3, 1]     | 0.9  |
| escort         | 표국 표사   | [0, 0.7]     | 1    |
| physician      | 강호 의원   | [0.2, 1]     | 0.8  |
| young_master   | 명문 공자   | [0.1, 0.8]   | 1.5  |
| old_hero       | 은퇴한 대협 | [0.6, 1]     | 1.25 |
| swordswoman    | 여협        | [0.2, 1]     | 1.1  |
| mercenary      | 낭인 용병   | [-0.4, 0.4]  | 1.1  |
| peddler        | 보부상      | [-0.2, 0.5]  | 0.6  |
| scholar        | 서생 검객   | [0, 0.6]     | 0.9  |
| hunter         | 산사냥꾼    | [-0.3, 0.4]  | 0.7  |
| gambler        | 노름꾼      | [-0.6, 0.1]  | 0.8  |
| informant      | 정보상      | [-0.5, 0.3]  | 1    |
| veteran        | 퇴역 군관   | [-0.1, 0.6]  | 1.2  |
| assassin       | 살수        | [-1, -0.4]   | 1.75 |
| bandit         | 녹림 산적   | [-1, -0.2]   | 0.9  |
| poisoner       | 독술가      | [-1, -0.3]   | 1.4  |
| smuggler       | 밀수꾼      | [-0.7, 0]    | 1    |
| cultist        | 마교 잔당   | [-1, -0.5]   | 1.5  |
| fallen_blade   | 타락한 검객 | [-0.8, -0.1] | 1.2  |
| river_pirate   | 수적        | [-0.9, -0.2] | 1    |

## Tasks

1. `tests/npc-archetypes.test.ts`: 표본 원형 셋을 보는 테스트(꼬리표·인사·배율)는 표본만 고른 콘텐츠로 고정(M17.6 선례). 볼륨 테스트 추가: 원형 25 · 협의 0.05 간격마다 맞는 원형 3개 이상 · 인사 각 3변주 이상 · id 중복 없음. 실패 확인.
2. `data/archetypes/m17.json` 추가 → `npm run content:index` → 통과.
3. `npm run check`, `npm run simulate -- 2000 --long 1200`으로 2.0 기준선과 비교.
4. HANDOFF·ROADMAP·CHANGELOG·ideas 갱신, 커밋·push.
