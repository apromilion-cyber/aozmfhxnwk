# 서사 무리 전투 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 무리 전투를 무작위 인카운터에서 빼고 네 장면(복수·전쟁·산적 습격·패싸움)에서만 일으킨다.

**Architecture:** 전투 인카운터의 선택 필드 `triggers`로 장면용 무리를 표시하고, 새 모듈 `src/engine/story-group.ts`가 고르기(`storyGroup`)와 인물 싸움 시작(`startNpcFight`)을 맡는다. 기존 진입점(`rollEncounter`의 기습, `checkNpcAmbush`, `talk`, `challenge`, `checkArrival`)이 이 모듈을 부른다.

**Tech Stack:** TypeScript, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-story-group-fights-design.md`

## Global Constraints

- 엔진 순수·결정론, 세이브 v12 그대로(상태 추가 없음).
- 서술 변주 3개 이상, 조사 `을(를)` 식.
- 적은 최대 `balance.storyGroups.maxFoes`(4)명. `storyGroups.enabled=false`면 모든 장면이 지금처럼 1:1.
- 3일 내 사망 5% 이하, 30일째 일류 유지.

## Review Focus

1. 위험도 범위에 맞는 무리가 없을 때 1:1로 자연스럽게 떨어지는가 (초반 안전).
2. 동료는 가세자에서 빠지는가, 표적 자신이 가세자 목록에 중복되지 않는가.
3. 진법은 무리를 그대로 쓸 때만 펼친다(앞장 인물이 바뀌면 진안 번호가 어긋난다).
4. 정탐 완수 뒤 순찰대 전투가 도착 처리 흐름(여정·마을 도착)과 충돌하지 않는가.
5. 무작위 굴림에서 `triggers` 인카운터가 절대 나오지 않는가.

---

### Task 1: 데이터 태그와 고르기

**Files:** `src/content/schema.ts`, `src/content/load.ts`, `data/balance.json`, `data/encounters/jungwon.json`, `data/encounters/m16.json`, `src/engine/story-group.ts`(새), `src/engine/encounter.ts`, `tests/story-group.test.ts`(새), `tests/formation.test.ts`, `tests/combat-group.test.ts`, `tests/volume.test.ts`

**Interfaces — Produces:**

- `type StoryTrigger = 'revenge' | 'war' | 'raid' | 'brawl'`
- `storyGroup(ctx: Ctx, trigger: StoryTrigger, factionId?: string | null): CombatEncounter | null` — 태그·위험도·지형·세력이 맞는 것 중 가중치로(`encounter` 스트림).
- `groupMembers(ctx: Ctx, enc: CombatEncounter): Foe[]` — `[enemyId, ...reinforcements]`.
- `startGroup(ctx: Ctx, enc: CombatEncounter, announce: keyof WorldText, vars): void` — 알림 줄 + 인카운터 문장 + 무리 그대로(진법 포함) 전투 시작.

- [ ] 테스트: 무작위 굴림(`rollEncounter`, 시드 40)이 `triggers` 인카운터를 고르지 않는다. `storyGroup`이 태그·세력·위험도로 거른다(맞는 게 없으면 null). `revenge`/`war` 태그에 `faction`이 없으면 로더 오류. 태그마다 인카운터 1개 이상.
- [ ] 스키마 `triggers` · `balance.storyGroups {enabled, raidChance 0.5, maxFoes 4}` · 로더 검증 · 무작위 제외 · 데이터 태그 32개 · 모듈.
- [ ] 기존 무리 테스트(formation, combat-group)는 `startGroup`/`storyGroup` 경로로 옮긴다.

### Task 2: 산적의 습격

- [ ] 테스트: 산악(또는 산적 영역)에서 기습(`rollEncounter(…, true)`)이 `raidChance=1`이면 `raid` 무리로, `0`이면 지금처럼. 알림 줄 `groupRaid`.
- [ ] `rollEncounter`의 `combatOnly` 분기에서 처리. world-text `groupRaid` 3개.

### Task 3: 복수와 패싸움 (`startNpcFight(ctx, npc, scene: 'ambush' | 'brawl' | 'duel')`)

- [ ] 테스트: 적대 세력 인물의 습격 → 같은 칸 같은 세력 인물(동료 제외) + `revenge` 무리로 최대 4명, `groupRevenge` 줄. 개인 원한만 → 1:1. 시비 → 같은 세력 인물 가세(`groupBrawl`), 세력 없는 인물이면 마을에서 `brawl` 무리. `도전` → 1:1. `enabled=false` → 1:1.
- [ ] `checkNpcAmbush`·`talk`·`challenge`가 `startNpcFight`를 쓴다.

### Task 4: 세력 전쟁

- [ ] 테스트: 전쟁 암살 표적과 싸우면(습격·시비·도전) `war` 호위가 붙는다(`groupWarGuard`). 전쟁 정탐을 적 본거지에서 완수하면 `war` 순찰대(`groupWarPatrol`), 의뢰는 완수 상태.
- [ ] `startNpcFight`에 표적 판정, `checkArrival`에 순찰대.

### Task 5: 검증·문서

- [ ] `npm run check`, 봇 2000판 전후 비교 + `--compare` 로 `storyGroups` 끔 비교는 객체라 불가 → 전후 비교만.
- [ ] CLAUDE.md·AGENTS.md(서사 무리 전투 한 줄), CONTENT.md(`triggers`), ROADMAP(M16.8 행), HANDOFF.
