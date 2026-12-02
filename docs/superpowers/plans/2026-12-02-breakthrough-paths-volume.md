# 돌파 시련의 다른 길 볼륨 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 코드 변경 없이 벽 기연을 2 → 8로 늘려 시련 경지 넷(초절정·화경·현경·생사경)마다 길이 하나 이상 있게 한다.

**Architecture:** 새 볼륨 파일 `data/fortunes/walls.json`에 여섯을 더하고 `npm run content:index`. 엔진·스키마는 그대로. 테스트 하나(시련 경지마다 벽 기연, 각 기연은 자기 벽만 넘김)만 더한다.

**Spec:** `docs/superpowers/specs/2026-12-01-breakthrough-paths-design.md` (볼륨은 그 설계에서 미뤄 둔 몫).

## Global Constraints

- `data/`·색인·테스트·문서만. 세이브 v15 그대로. id는 더하기만.
- 새 적을 만들지 않으려고 모두 판정형 관문(표본 검총의 관문 꼴): 판정 성공 → `pass` 노드의 `breakWall`, 실패 → 내상 + 깨달음 1, 물러나기.
- 명승에 붙는 기연은 그 명승의 지형을 `terrains`로.

## 범위 (내 판단)

| id                   | 벽     | 자리           | 판정    |
| -------------------- | ------ | -------------- | ------- |
| falls_gate           | 초절정 | 명승 와룡폭    | 체질 13 |
| ice_palace_gate      | 화경   | 명승 옛 빙궁   | 오성 14 |
| cave_sutra_gate      | 현경   | 명승 천불동    | 오성 15 |
| peak_hermit_mystic   | 현경   | 산악 위험도 8+ | 체질 15 |
| mangyang_gate        | 생사경 | 명승 망향대    | 오성 16 |
| snowfield_life_death | 생사경 | 설원 위험도 8+ | 체질 16 |

## Tasks

1. `data/fortunes/walls.json` 작성 → `npm run content:index` → 테스트 추가 → `npm run check`.
2. 시뮬 `npm run simulate -- 2000 --long 1200`: 벽에 막힌 봇의 기연 후보가 늘어 난수열이 흔들릴 수 있다 → 기준선과 비교, 리포트 "후반 성장"의 기연 돌파 수를 본다.
3. HANDOFF·ROADMAP·CHANGELOG·ideas·CONTENT 갱신, 커밋·push.
