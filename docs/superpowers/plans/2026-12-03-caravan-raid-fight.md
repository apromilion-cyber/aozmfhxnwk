# 상단 습격 전투 계획

설계: `docs/superpowers/specs/2026-12-03-caravan-raid-fight-design.md`

1. 테스트(`tests/trade.test.ts`): 털기 청부를 지고 목적지에 닿으면 표사와 1:1 싸움(의뢰는 남음) · 이기면 완수하고 길이 끊김 · 도망치면 의뢰가 남음 · 보통 배달은 그대로 완수.
2. `state-combat.ts` `raidQuestId` 선택 필드.
3. `quests.ts` `checkArrival`에서 싸움 열기, `combat-end.ts` `victory`에서 완수.
4. `npm run check`, 시뮬 전후 비교, 문서(HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS) 갱신, 커밋·push.
