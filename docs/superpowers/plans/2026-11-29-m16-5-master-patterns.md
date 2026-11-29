# M16.5 고수 패턴 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**목표:** 이름 있는 적이 기혈에 따라 다른 초식을 쓰고, 큰 초식은 반드시 한 턴 전에 예고한 뒤 펼친다.

**구조:** 패턴은 새 데이터 종류 `data/patterns.json`이다. 적 정의의 `pattern`(id)이 패턴을 가리키고, 그 값이 전투 스냅샷(`Foe.pattern`)으로 넘어간다. 진행 상태는 참가자별 선택 필드 `FighterState.pattern`에 두므로 세이브는 v12 그대로다. 로직은 새 모듈 `src/engine/pattern.ts` 하나에 모으고, `foeTurn`·`strikePlayer`·`npcStrike`·`assessCombatThreat`·봇이 그 모듈을 부른다. 큰 초식은 "모으기" 상태를 거쳐야만 나가도록 짜서, 예고 없이 큰 초식이 나가는 경로를 아예 없앤다.

**기술 스택:** TypeScript / Node 22 ESM, zod, vitest.

**명세:** `docs/ROADMAP.md`의 M16.5 행(범위: 이름 있는 적의 단계별 행동, 체력에 따라 바뀌는 초식, 큰 초식을 한 턴 전에 예고. 완료 기준: 큰 초식은 반드시 한 턴 전에 예고하며 테스트로 강제한다). 규칙은 `CLAUDE.md`·`docs/RULES.md`.

## 전역 제약

- 엔진은 순수·결정론이다. 난수는 `ctx.rng('combat')`(행동)과 `ctx.pickText`(서술)만 쓴다.
- 세이브 버전은 올리지 않는다(v12). M16.5는 마일스톤의 첫 단계가 아니다. 새 상태 칸은 모두 `optional()`이다.
- 서술 배열은 상황마다 변주 3개 이상을 둔다. 조사는 `을(를)` 꼴로 적는다.
- M16.6 볼륨(고수 패턴 10)은 `data/`만 고쳐서 넣을 수 있어야 한다. 표본에만 맞춘 코드 분기는 넣지 않는다.
- 변경 뒤에는 `npm run check`. 끝나면 `npm run simulate -- 2000`으로 전후를 비교한다(기준: 3일 내 사망 5% 이하, 30일째 일류).
- 커밋은 `ccr-3f780899-bpzxn5`에만 push하고, 코드·커밋에 모델 이름을 넣지 않는다.

## 데이터 형식 (Task 1에서 고정)

```jsonc
// data/patterns.json
[
  {
    "id": "nokrim_chief_rage",
    "phases": [
      // below가 엄격히 내림차순, 1~3개. 0단계는 기본(항목 없음)
      { "below": 0.5, "arts": ["ohodan_do"], "power": 1.15, "enter": ["…3개 이상…"] }, // 변수 {name}
    ],
    "big": {
      "art": "nokrim_do", // 적 arts 중 하나
      "power": 2.0, // 1~3
      "cooldown": 3, // 2~6, 펼친 뒤 다시 모으기까지 그 적의 차례 수
      "minPhase": 0,
      "telegraph": ["…3개 이상…"], // 변수 {name} {art}
      "release": ["…3개 이상…"], // 변수 {name} {art} {target}
    },
  },
]
```

표본은 `nokrim_chief`(녹림 산채 두목, 기혈 90, `nokrim_do`·`ohodan_do`, 인카운터 `enc_nokrim_chief`)에 `"pattern": "nokrim_chief_rage"`를 단다.

## 검토 초점

1. **모으던 적이 기절했다:** 기절로 차례를 잃으면 모으기가 풀리고 "기세가 흩어졌다"를 알린다. 다음 차례에 예고 없이 펼치면 안 된다. → Task 2 테스트 `stun cancels charge`.
2. **모으던 적이 쓰러지거나 싸움이 끝났다:** 이미 쓰러진 적은 펼치지 않는다. 다음 싸움에서 상태가 이어지면 안 된다(새 `newFighter`가 초기화). → Task 2 테스트 `dead charger never releases`.
3. **불러오기 직후 모으던 상태:** 저장·불러오기 뒤에도 다음 차례에 펼친다. 예고 없이 펼친 것으로 세면 안 된다. → Task 2 테스트 `charge survives save/load`.
4. **동료가 있는 무리 전투:** 큰 초식은 늘 주인공을 노린다(예고에 대상이 적혀 있으니). 단계별 초식 제한은 동료를 칠 때도 적용한다. → Task 2 테스트 `big targets player in group`.
5. **예고된 일격이 치명적이다:** 예고 줄에 "막지 않으면 목숨이 위태롭다"를 붙이고, 위협도는 `deadly`를 낸다. 봇은 방어한다. → Task 3 테스트.

---

### Task 1: 패턴 데이터 형식·로더·표본

**파일:**

- 수정: `src/content/schema.ts`(`PatternSchema`, `EnemySchema.pattern`, `ContentSchema.patterns`)
- 수정: `scripts/content-index.ts`(`{ key: 'patterns', name: 'patterns', list: true }`) → `npm run content:index`
- 생성: `data/patterns.json`(표본 하나)
- 수정: `data/enemies.json`(nokrim_chief에 `pattern`)
- 수정: `src/content/load.ts`(검증)
- 수정: `src/content/coverage.ts`(`orphanPatterns(c): string[]`)
- 테스트: `tests/pattern.test.ts`(새 파일), `tests/volume.test.ts`, `tests/template.test.ts`

**인터페이스:**

- 내놓음: `type Pattern`(위 형식), `Enemy.pattern?: string`, `Content.patterns: Pattern[]`, `orphanPatterns(c: Content): string[]`

- [ ] **1단계: 실패하는 테스트**
  - `loads sample pattern`: `content.patterns`에 `nokrim_chief_rage`가 있고, `getEnemy(content,'nokrim_chief').pattern === 'nokrim_chief_rage'`.
  - `loader rejects bad patterns`: `parseContent`에 고친 사본을 넣으면 각각 throw하고, 메시지에 `pattern`이 들어 있다. (a) 적이 없는 패턴 id를 가리킴 (b) `big.art`가 적의 arts에 없음 (c) 단계 `arts`가 적의 arts에 없음 (d) `below`가 내림차순이 아님 (e) `minPhase`가 단계 수보다 큼.
  - volume: `orphanPatterns(content)`가 `[]`(모든 패턴을 어떤 적이 쓴다).
  - template: `checkTemplate`로 `enter`는 `{name}`, `telegraph`는 `{name} {art}`, `release`는 `{name} {art} {target}` 밖의 변수를 쓰지 않는다.
- [ ] **2단계:** `npx vitest run tests/pattern.test.ts` 실패를 확인한다.
- [ ] **3단계: 구현.** 스키마 범위는 `below` 0<x<1, `power` 1~3, `cooldown` 2~6 정수, `minPhase` 0 이상 정수. 모든 Texts는 `.min(3)`. `assertUniqueIds('patterns')`. (e)의 "단계 수"는 `phases.length`(0단계 포함 시 최대 단계 번호).
- [ ] **4단계:** `npm run check` 통과.
- [ ] **5단계: 커밋** `feat(content): 고수 패턴 데이터 형식과 표본`

### Task 2: 단계·모으기·펼치기 진행

**파일:**

- 수정: `src/engine/state-combat.ts`(`FoeSchema.pattern: z.string().optional()`, `CombatantSchema.pattern: z.object({ phase: int≥0, charging: boolean, cooldown: int≥0 }).optional()`)
- 수정: `src/engine/combat-math.ts`(`enemyFoe`가 `pattern` 복사), `src/engine/combat-participants.ts`(`newFighter`가 `snapshot.pattern`이 있으면 `{phase:0, charging:false, cooldown:0}`)
- 생성: `src/engine/pattern.ts`
- 수정: `src/engine/combat.ts`(`foeTurn`, `strikePlayer`), `src/engine/combat-strike.ts`(`npcStrike`, `consumeStun`을 거치는 곳)
- 테스트: `tests/pattern.test.ts`

**인터페이스:**

- 사용: Task 1의 `Pattern`, `Content.patterns`
- 내놓음 (`pattern.ts`):
  - `patternOf(c: Content, enemy: FighterState): Pattern | null`
  - `updatePhase(ctx: Ctx, combat: CombatState, enemy: FighterState): void` — 기혈 비율(`hp / snapshot.maxHp`)이 `phases[i].below` 이하인 가장 깊은 단계로 올린다(내려가지 않음). 오를 때 `enter` 한 줄.
  - `phaseFoe(c: Content, enemy: FighterState): Foe` — 단계에 `arts`가 있으면 그 arts만 남긴 스냅샷. `foeChooseArt`에 넘긴다.
  - `phasePower(c: Content, enemy: FighterState): number` — 단계 `power`(없으면 1).
  - `patternTurn(ctx: Ctx, combat: CombatState, enemy: FighterState): 'charge' | 'release' | 'normal'` — 모으고 있으면 `'release'`. 아니면 쿨다운이 0이고 `phase ≥ minPhase`이며 내력이 `big.art` 비용 이상일 때 `charging=true`로 두고 예고 줄을 낸 뒤 `'charge'`(이 차례는 공격하지 않는다). 나머지는 쿨다운을 1 줄이고 `'normal'`.
  - `releaseBig(ctx, combat, enemy, defending: boolean): boolean` — `charging`이 false면 throw(불변식). `release` 줄 → `resolveAttack(… art: big.art, multiplier: matchup × formationPower × phasePower × big.power, defending)`. `charging=false`, `cooldown=big.cooldown`. 반환값은 `strikePlayer`와 같다.
  - `breakCharge(ctx, enemy, name)` — 기절로 차례를 잃은 적이 모으던 중이면 풀고 "{name}의 기세가 흩어졌다." 한 줄.
  - 예고 줄 끝에 고정 안내 `  · 대비: 방어하면 피해가 줄고, 기절시키면 초식이 끊긴다.`를 붙인다.
- `foeTurn` 순서(패턴이 있는 적): `updatePhase` → 기절이면 `breakCharge` 후 넘어감 → `patternTurn`이 `charge`면 다음 적, `release`면 대상과 상관없이 주인공에게 `releaseBig`, `normal`이면 기존 흐름(초식 선택은 `phaseFoe`, 배율에 `phasePower`). `npcStrike`도 적이 칠 때 `phaseFoe`·`phasePower`를 쓴다.

- [ ] **1단계: 실패하는 테스트** (적중 확정 `certain` 콘텐츠, `startCombat(ctx, enemyFoe(nokrim_chief))`, `step`으로 `방어`/`공격` 진행)
  - `telegraph precedes every release`(**완료 기준**): 시드 1~60, 매 판 봇이나 `[공격, 방어]` 무작위 명령으로 끝날 때까지 돌린다. 각 `step`의 출력에서 `release` 문장(패턴의 release 변주 중 하나의 앞부분과 일치)이 나오면, 그 직전 `step` 출력에 같은 적의 `telegraph` 문장이 있어야 한다. 예고가 한 번 이상 나온 판이 30판 이상이어야 한다.
  - `phase change switches arts`: 두목 기혈을 45%로 두고 차례를 돌리면 `enter` 줄이 한 번 나오고, 이후 선택된 초식은 `ohodan_do`뿐이다. 기혈이 다시 올라도 단계는 그대로다.
  - `charge then release`: 첫 적 차례에 예고만 나오고 주인공 기혈은 그대로. 다음 차례에 `nokrim_do` 피해 = 같은 조건 일반 타격 × 2.0(분산 0이라 정확히 비교).
  - `defend reduces big strike`: 펼치는 차례에 `방어`면 피해가 `defendDamageMultiplier`배.
  - `stun cancels charge`: 모으던 적에게 `stunned=true`를 주고 차례를 돌리면 "기세가 흩어졌다"가 나오고 펼치지 않는다. 그다음 차례는 다시 예고부터 한다.
  - `dead charger never releases`: 모으던 적이 쓰러진 무리 전투에서 그 적의 release가 나오지 않는다.
  - `charge survives save/load`: 예고 직후 `serialize`/`deserialize`(콘텐츠 인자 포함) 뒤 다음 차례에 펼친다.
  - `big targets player in group`: 동료 하나가 있는 무리 전투에서 두목의 release 대상이 주인공이다.
  - `releaseBig throws without charge`.
  - `deterministic`: 같은 시드·명령 → 같은 메시지 배열.
  - `old saves still load`: `tests/compat.test.ts`가 그대로 통과(새 칸은 선택).
- [ ] **2단계:** 실패 확인.
- [ ] **3단계:** 위 인터페이스대로 구현.
- [ ] **4단계:** `npm run check` 통과.
- [ ] **5단계: 커밋** `feat(combat): 고수 패턴 단계와 큰 초식 예고`

### Task 3: 위협도·전투 정보·봇

**파일:**

- 수정: `src/engine/pattern.ts`(`bigStrikeDamage`), `src/engine/threat.ts`(`assessCombatThreat`, `threatNotes`)
- 수정: `src/engine/combat.ts`(`combatMenu`: 모으는 적이 있으면 한 줄)
- 수정: `src/sim/bot.ts`(방어 규칙)
- 테스트: `tests/pattern.test.ts`

**인터페이스:**

- 사용: Task 2의 `patternOf`, `phasePower`
- 내놓음: `bigStrikeDamage(p: Player, c: Content, combat: CombatState, enemy: FighterState): number` — `maxAttackDamage`로 잰 큰 초식의 최대 피해(방어하지 않을 때, 진법·단계 배율 포함).

- [ ] **1단계: 실패하는 테스트**
  - `lethal telegraph warns`: 주인공 기혈을 `bigStrikeDamage` 이하로 두고 예고시키면 예고 줄에 `목숨이 위태롭다`가 있고, `assessCombatThreat`가 `'deadly'`다. 1:1 전투에서도 같다(지금은 `enemies.length === 1`이면 `assessThreat`로 바로 돌아가므로, 그 앞에서 모으는 적을 먼저 본다).
  - `non-lethal telegraph quiet`: 기혈이 충분하면 그 문구가 없다.
  - `threat notes mention pattern`: `threatNotes(p, enemyFoe(nokrim_chief), c)`에 `큰 초식`을 담은 줄이 있다.
  - `menu shows charging`: 모으는 중 `combatMenu` 출력에 `기를 모으는 중`과 적 이름이 있다.
  - `bot defends lethal charge`: 모으는 적의 큰 초식이 치명적이면 `heuristicCommand`가 `{type:'defend'}`를 낸다. 치명적이지 않으면 평소처럼 공격한다.
  - `no unannounced death`: 시드 1~40으로 두목과 싸우는 동안, 주인공이 죽은 `step`의 직전 출력에 `deadly` 경고나 치명 예고가 있었다.
- [ ] **2단계:** 실패 확인.
- [ ] **3단계: 구현.** 방어는 `defendDamageMultiplier`로 줄 뿐이므로, 봇 규칙은 "방어해도 치명적이면 도주를 고려"를 기존 도주 판단에 맡기고, 여기서는 "방어하지 않으면 치명적·방어하면 산다"일 때만 방어한다.
- [ ] **4단계:** `npm run check` 통과.
- [ ] **5단계: 커밋** `feat(combat): 고수 패턴 위협도와 봇 대응`

### Task 4: 문서·밸런스·마무리

**파일:** `CLAUDE.md`·`AGENTS.md`(같은 bullet "고수 패턴(M16.5)"), `docs/CONTENT.md`(3.2.2 고수 패턴: 형식·검증 규칙·변수), `docs/PLAYING.md`(예고와 대비), `docs/ROADMAP.md`(M16.5 체크와 결과 문단), `docs/HANDOFF.md`(현재 상태·다음 할 일 M16.6·Codex 예시), `docs/INDEX.md`는 변경 없음.

- [ ] **1단계:** 변경 전 커밋에서 `npm run simulate -- 2000` 결과(생존 중앙값·3일 내 사망·30일 경지)를 기록하고, 변경 후 다시 돌려 비교한다. 3일 내 사망이 5%를 넘거나 30일째가 일류가 아니면 `big.power`/`cooldown`을 데이터에서만 조정한다.
- [ ] **2단계:** `npm start -- --reader`로 두목을 만나 예고 → 방어 → 펼침 → 단계 전환 줄을 눈으로 확인한다.
- [ ] **3단계:** 문서를 고친다.
- [ ] **4단계:** `npm run check` 통과(테스트 수 기록).
- [ ] **5단계: 커밋·push** `docs: M16.5 고수 패턴 기록` → `git push -u origin ccr-3f780899-bpzxn5`. 그 뒤 멈추고 한국어로 보고한다(M16.6은 지시를 받고 시작).
