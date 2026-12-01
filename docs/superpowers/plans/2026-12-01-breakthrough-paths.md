# 돌파 시련의 다른 길 골격 계획

설계: `docs/superpowers/specs/2026-12-01-breakthrough-paths-design.md`

1. 테스트 먼저 `tests/breakthrough-paths.test.ts`: (a) `wall` 기연은 그 벽에 막혔을 때만 `eligibleFortunes`·명승 후보에 든다 (b) `breakWall` 결과가 벽을 넘기고 `trials.passed`에 남기며 `tried`는 그대로 (c) 막힌 벽이 다르면 아무 일 없음 (d) 비무: 이기면 벽을 넘김 (e) 로더가 시련 경지 아닌 id를 거부.
2. 스키마 `wall`·`breakWall`, 로더 검사.
3. `breakthrough.ts` `passWall` 떼기, `fortune.ts` `wallReady`·`applyOutcome`, `landmark.ts` 후보 필터.
4. 데이터 표본 2 (`data/fortunes/landmarks.json`·`data/fortunes/core.json` 끝에).
5. 리포트 `기연 돌파`.
6. `npm run check`, `npm run simulate -- 2000 --long 1200`, 문서(HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS·CONTENT).
