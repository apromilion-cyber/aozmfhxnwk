# M17.4 혼인과 자녀 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** `혼인 [번호] [확정]`으로 배우자를 맞고, 자정마다 자녀가 태어나 다음 생애의 후손 후보가 된다.

**Architecture:** 새 모듈 `src/engine/family-life.ts`(혼인·자녀) + `companions.ts`의 배우자 면제 + `legacy-setup.ts`의 `heirOption` 확장 + `legacy-view.ts` 계보도.

**Tech Stack:** TS, zod, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-m17-4-marriage-children-design.md`

## Global Constraints

- 엔진 순수·결정론, 세이브 v13·계승 기록 v4 그대로, 픽스처 수정 금지. 서술 변주 3개 이상. `npm run check` 통과.

## Review Focus

- 배우자가 죽은 뒤에도 `player.spouse`는 남고(계승 기록 이름), 자녀는 더 태어나지 않는다.
- 배우자 동행이 자정 보수 계산에서 빠지되 충성도 규칙은 그대로.
- 객사 + 자녀 생애의 후손: 은자·명성 비율 그대로, 가전무공 그대로.
- `혼인 이름 확정`의 이름 변환.
- 혼인하지 않은 판의 난수 사용이 바뀌지 않음(자녀 출생은 난수 없음).

---

### Task 1: 데이터·파서·혼인

**Files:** `src/content/schema.ts`(`Balance.family`, worldText `married`·`childBorn`·`childName`), `data/balance.json`, `data/world-text.json`, `src/engine/commands.ts`, `src/engine/step.ts`, `src/engine/family-life.ts`, `src/engine/args.ts`, `src/sim/bot.ts`(퍼즈)

**Produces:** `{ type: 'marry'; index: number | null; confirm: boolean }`, `marryBlock(ctx, npc)`, `marry(ctx, index, confirm)`

- [ ] 테스트(`tests/family-life.test.ts`): 파서, 거절(관계·은자·배우자·원한), 맺기, Tab·이름 변환.
- [ ] 구현 후 통과.

### Task 2: 자녀·배우자 동행

**Files:** `src/engine/family-life.ts`(`dailyFamily`), `src/engine/worldsim.ts`, `src/engine/companions.ts`

- [ ] 테스트: 20일째 출생·상한·배우자 사망·결정론, 배우자 동행 착수금·보수 0.
- [ ] 구현 후 통과.

### Task 3: 후손·계보도·환생 화면

**Files:** `src/engine/legacy-setup.ts`, `src/engine/legacy-view.ts`, `src/ui/terminal.ts`

- [ ] 테스트: 객사 + 자녀 후손, 자녀 없음 null, `child` 이름, 계보도 배우자·자녀.
- [ ] 구현 후 통과.

### Task 4: 검증·문서

- [ ] `npm run check`, 봇 2,000판 전후. ROADMAP·HANDOFF·CLAUDE.md·AGENTS.md·`docs/CONTENT.md`(밸런스·서술 키).
