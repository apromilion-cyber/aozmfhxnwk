# 봇의 결전 계획

설계: `docs/superpowers/specs/2026-12-04-bot-sect-duel-design.md`

1. 실패하는 테스트 (`tests/bot-sect.test.ts`): 다툼 마을·기혈 가득·적 인물 있음 → `경영 결전` / 기혈 모자람 → 객잔 / 이미 치름·적 인물 없음 → 결전 안 함.
2. `src/sim/bot.ts` `sectCommand`·`travelGoal`에 결전 조건(공용 도우미 `duelReady`).
3. 실패하는 테스트 (`tests/sect-metrics.test.ts`): `factionStats`의 `duelsPerLed`·`duelWinRate`.
4. `src/sim/report.ts` 관찰(`duels`·`duelsWon`), `src/sim/sections.ts` 집계·줄.
5. `npm run check`, `npm run simulate -- 2000 --long 1200`으로 기준선 비교.
6. HANDOFF·ROADMAP·CHANGELOG·ideas.md·CLAUDE.md/AGENTS.md(M18 봇 문구).
