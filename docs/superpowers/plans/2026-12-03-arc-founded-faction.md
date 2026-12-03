# 아크가 세력을 세우기 — 계획

설계: `docs/superpowers/specs/2026-12-03-arc-founded-faction-design.md`

1. 스키마: `FactionSchema.dormant`, `ArcStageSchema.found`, 로더 검사(잠든 세력만). 테스트: 잠들지 않은 세력을 가리키면 로드 실패.
2. 잠든 세력 건너뛰기: `generate.ts` 두 곳·`generateNpcs`·`newgame.ts`·`seat.ts`·`migrations.ts` v7. 테스트: 새 게임에 잠든 세력이 없고, 같은 시드의 지도·인물이 잠든 세력 없는 콘텐츠와 같음(난수 순서 그대로). 불러오기(`seatNewFactions`)도 세우지 않음.
3. `foundFaction(ctx, id)`: 테스트 — 주인 없는 마을을 차지, 세력 상태·문도 생김, 두 번 불러도 한 번, 결정론, 빈 마을 없으면 안 세움.
4. `applyStage`의 `found`: 테스트 — 「혈마 부활」 의식 단계에서 혈마교가 생기고 마교 진영에 듦.
5. 데이터: 혈마교(`data/factions/m18.json` 끝), `blood_revival` 의식 단계 `found`.
6. `npm run check`, 시뮬(`npm run simulate -- 2000 --long 1200 --report`), 문서(HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS 아키텍처 줄·CONTENT).
