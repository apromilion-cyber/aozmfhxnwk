# 사슬 길 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 계승 사슬이 화경에 닿게 한다 — 가문이 넘은 시련 경지는 벽이 되지 않고, 2생째부터 직전 생애 수위의 일부로 시작한다.

**Architecture:** 벽 계산 두 함수(`expCap`·`realmWall`)에 "열린 경지 목록"을 받게 하고, 목록은 플레이어 깃발 `wall-open:<id>`에서 읽는다. `buildSetup`이 계승 기록에서 열린 경지·물려받는 수위를 계산하고 `newGame`이 깃발을 단다. 세이브·계승 기록 버전 그대로.

**Tech Stack:** TypeScript (NodeNext ESM, `.js` import), vitest, zod.

**Spec:** `docs/superpowers/specs/2026-12-01-chain-path-design.md`

## Global Constraints

- 세이브 `SAVE_VERSION` 15, 계승 기록 `LEGACY_VERSION` 5 그대로. 기존 픽스처는 고치지 않는다.
- 첫 생애(계승 기록 생애 0개)는 난수·결과가 지금과 같다(열린 벽 없음, 물려받는 수위 0).
- 깃발 형식: `wall-open:<realmId>` (예: `wall-open:super_peak`).
- 비율 키: `balance.legacyExpRatio` (시작값 0.3, Task 5에서 확정).
- 반목표(2.0 기준선): 생존 중앙값 25.6일 ±10% · 3일 내 사망 ≤5% · 30일째 일류 · 모든 해금 평균 ≥8생 · 10생/1생 포인트 ≤2배.
- 엔진은 순수·결정론. 출력 글자는 낭독 모드로 읽혀야 한다(새 기호 금지).
- `shortcut:` 열린 벽은 칸(계승 기록) 단위, 다른 혈통도 공유.

## Review Focus

1. 열린 경지 바로 위 경지가 또 시련일 때(초절정 열림 → 화경 벽): 수위가 1999에서 멈추고 `realmWall`이 화경을 낸다 — Task 1 테스트.
2. 계승 기록 생애의 `realmId`가 데이터에 없는 경지 id(옛 기록·지운 경지): 무시하고 열린 벽 없음 — Task 3 테스트.
3. 직전 생애 exp가 0·음수가 아닌 작은 값: 물려받는 수위 `floor`라 0 — Task 3 테스트.
4. 물려받는 수위가 열린 벽 위 다음 벽을 넘을 만큼 클 때: 상한은 열린 벽을 반영한 `expCap` — Task 3 테스트.
5. 열린 경지에 수위로 올랐을 때 `record.trials.passed`에 들어가지 않는다(돌파 지표 오염 방지) — Task 2 테스트.

---

### Task 1: 벽 계산이 열린 경지를 건너뛴다

**Files:**

- Modify: `src/content/lookup.ts:39-52`
- Test: `tests/realm.test.ts`

**Interfaces:**

- Produces: `expCap(c: Content, exp: number, open: readonly string[] = []): number`, `realmWall(c: Content, exp: number, open: readonly string[] = []): Realm | undefined`, `openWalls(flags: readonly string[]): string[]` (깃발 `wall-open:` 접두를 떼어 경지 id 목록), `WALL_OPEN = 'wall-open:'`.

- [ ] **Step 1: 실패하는 테스트** (`describe('사슬 길: 열린 벽')`)
  - `expCap(c, 1000, ['super_peak'])` → `1999`; `expCap(c, 1000)` → `1399`.
  - `realmWall(c, 1399, ['super_peak'])` → `undefined`; `realmWall(c, 1999, ['super_peak'])?.id` → `'harmony'`.
  - `openWalls(['secret:x', 'wall-open:super_peak'])` → `['super_peak']`.
- [ ] **Step 2:** `npx vitest run tests/realm.test.ts` → FAIL (`openWalls` 없음).
- [ ] **Step 3: 구현.** `expCap`은 `r.trial && !open.includes(r.id) && r.expRequired > exp`. `realmWall`은 `next`를 "exp보다 높은 첫 경지"로 두되, 그것이 열린 경지면 undefined(열린 경지는 벽이 아니다 — 수위가 문턱 바로 아래면 그대로 쌓여 넘어간다).
- [ ] **Step 4:** 같은 명령 → PASS.
- [ ] **Step 5:** `git commit -m "feat: 벽 계산이 가문이 연 경지를 건너뛴다"`

### Task 2: 엔진 호출처가 열린 목록을 넘긴다

**Files:**

- Modify: `src/engine/growth.ts:62` (`gainExp`), `src/engine/breakthrough.ts:29,67` (`currentWall`, 벽 없음 문장), `src/engine/views.ts:30` (`wallNote`), `src/engine/tutorial.ts:39`, `src/sim/bot.ts:326`
- Test: `tests/realm.test.ts`, `tests/breakthrough.test.ts`

**Interfaces:**

- Consumes: Task 1의 `expCap`·`realmWall`·`openWalls`.
- 호출처는 모두 `openWalls(p.flags)`를 세 번째 인자로 넘긴다. `wallNote(c, exp)`는 `wallNote(c, exp, open)`.

- [ ] **Step 1: 실패하는 테스트**
  - `realm.test`: 깃발 `wall-open:super_peak`, exp 1300인 생애에 `gainExp(ctx, 300)` → exp 1600, `realmFor(...).id === 'super_peak'`, `record.trials.passed` 빈 배열, 메시지에 `☆ 벽을 넘었다` 포함, `수위가 벽에 막혔다` 없음.
  - `breakthrough.test`: 깃발 `wall-open:super_peak`, exp 1999 → `currentWall(ctx)?.realm.id === 'harmony'`. 깃발만 있고 exp 1500 → `돌파` 출력이 `지금은 넘어야 할 벽이 없다`로 시작하고 `가문이 이미 넘은 벽: 초절정`을 담는다.
- [ ] **Step 2:** `npx vitest run tests/realm.test.ts tests/breakthrough.test.ts` → FAIL.
- [ ] **Step 3: 구현.** 각 호출처에 열린 목록 전달. 벽 없음 문장: 열린 경지가 있으면 ` (가문이 이미 넘은 벽: 이름·이름)`을 붙인다(경지 이름은 `c.realms`에서).
- [ ] **Step 4:** 같은 명령 → PASS, `npm run check` → 통과.
- [ ] **Step 5:** `git commit -m "feat: 수위·돌파·상태·안내·봇이 열린 벽을 본다"`

### Task 3: 계승 설정이 열린 벽과 물려받는 수위를 만든다

**Files:**

- Modify: `src/engine/legacy-setup.ts` (`LifeSetup.openWalls: string[]`, `emptySetup` → `[]`, `buildSetup`), `src/engine/newgame.ts:214-226` (`applySetup`), `data/balance.json` (`"legacyExpRatio": 0.3`), `src/content/schema.ts` (`legacyExpRatio: z.number().min(0).max(1)`)
- Test: `tests/legacy.test.ts`

**Interfaces:**

- Produces: `LifeSetup.openWalls: string[]`, `familyWalls(legacy: Legacy, c: Content): string[]` (계승 기록 `lives[].realmId` 가운데 데이터에 있는 가장 높은 경지까지의 `trial` 경지 id, 오름차순).
- `buildSetup`: `setup.openWalls = familyWalls(legacy, c)`; 마지막 생애가 있으면 `setup.exp += Math.floor(last.exp * c.balance.legacyExpRatio)`.
- `applySetup`: `p.flags.push(...setup.openWalls.map((id) => WALL_OPEN + id))`를 수위 상한보다 먼저, 상한은 `expCap(c, p.exp, setup.openWalls)`.

- [ ] **Step 1: 실패하는 테스트**
  - 생애 기록 `realmId: 'super_peak', exp: 1600` 하나인 계승 기록 → `familyWalls` = `['super_peak']`; `buildSetup(...).setup.exp` = 특전 몫 + `480`.
  - 같은 설정으로 `newGame` → `flags`에 `wall-open:super_peak`, exp ≤ 1999.
  - 생애 기록 `realmId: 'peak'` → `familyWalls` = `[]`. `realmId: 'no_such'` → `[]`.
  - 마지막 생애 exp 3 → 물려받는 수위 0.
  - 물려받는 수위가 큰 경우(exp 9000·`super_peak`) → `newGame` exp = 1999.
  - 첫 생애: `emptyLegacy()`로 `buildSetup` 후 `newGame` 상태가 `newGame(seed, name, bg, c)`(설정 없음)과 `player`·`world` 같음.
- [ ] **Step 2:** `npx vitest run tests/legacy.test.ts` → FAIL.
- [ ] **Step 3: 구현** (위 Interfaces 그대로). `familyWalls`에 `shortcut: 칸 단위라 다른 혈통도 공유, 혈통별로 나눌 때 lineage로 거른다` 주석.
- [ ] **Step 4:** 같은 명령 → PASS, `npm run check` → 통과(호환 테스트 포함).
- [ ] **Step 5:** `git commit -m "feat: 가문이 넘은 벽을 열고 선대 수위를 물려받는다"`

### Task 4: 환생 화면 한 줄

**Files:**

- Modify: `src/engine/legacy-setup.ts` (`inheritLine`), `src/ui/flow.ts:306` 뒤
- Test: `tests/legacy.test.ts`

**Interfaces:**

- Produces: `inheritLine(setup: LifeSetup, c: Content): string | null` — 열린 벽도 물려받는 수위도 없으면 null. 있으면 `선대의 수위 N · 열린 벽: 초절정`(벽 없으면 `열린 벽: 없음`). N은 `setup.exp`.

- [ ] **Step 1:** 테스트: Task 3의 계승 기록 설정 → `'선대의 수위 480 · 열린 벽: 초절정'`(특전 없음), `emptySetup()` → `null`.
- [ ] **Step 2:** FAIL 확인.
- [ ] **Step 3:** 구현, `flow.ts`는 `buildSetup` 뒤에 줄이 있으면 `print`.
- [ ] **Step 4:** PASS, `npm run check` 통과(`reader-screens` 포함).
- [ ] **Step 5:** `git commit -m "feat: 환생 화면에 선대 수위와 열린 벽"`

### Task 5: 비율 조정과 문서

**Files:**

- Modify: `data/balance.json` (`legacyExpRatio` 확정), `docs/HANDOFF.md`, `docs/ROADMAP.md`(판단 대기 처리 줄), `CHANGELOG.md`, `CLAUDE.md`·`AGENTS.md`(경지 8단계 항목에 열린 벽 한 문장)

- [ ] **Step 1:** `npm run simulate -- 2000 --long 1200 --report` (0.3). 리포트 "후반 성장"의 사슬 최고 경지 화경 > 0%인지, 반목표 다섯 수치를 적는다.
- [ ] **Step 2:** 반목표가 지켜지면 0.5, 깨지면 0.15로 한 번 더 `--compare legacyExpRatio=<값>`. 화경 > 0%이면서 반목표를 지키는 가장 큰 값을 고른다. 0.15에서도 반목표가 깨지면 0으로 두고(열린 벽만) 사용자에게 보고.
- [ ] **Step 3:** 확정 값으로 리포트 재생성, 문서 갱신(수치·기준선 비교).
- [ ] **Step 4:** `npm run check` → 통과.
- [ ] **Step 5:** `git commit -m "balance: 선대 수위 비율 확정, 사슬 길 문서"` 후 push.
