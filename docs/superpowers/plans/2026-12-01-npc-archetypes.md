# 인물·동료 원형 골격 계획

설계: `docs/superpowers/specs/2026-12-01-npc-archetypes-design.md`

1. **데이터 종류**: `ArchetypeSchema`(`id`·`name`·`honor` [min,max] (min ≤ max)·`wage` 0.5~2·`greetFriendly`·`greetNeutral` 각 3변주 이상), `Content.archetypes`, `content-index`·`load.ts` 중복 id, `data/archetypes.json` 표본 3, `npm run content:index`.
2. **테스트 먼저** `tests/npc-archetypes.test.ts`: 결정론(같은 시드·id → 같은 원형), 협의 범위, 표본이 −1~1을 덮음, 맞는 원형이 없으면 null, 대화 인사가 원형 문장, 인물 목록에 원형 이름, 착수금·자정 보수가 배율대로(배우자 0).
3. **구현**: `npc.ts` `npcArchetype`·`archetypeWage`, `social.ts` 인사·목록, `companions.ts` `hireFee`·`dailyWage`·`terms(npc?)`·`동료` 화면 합계.
4. **검증**: `npm run check`, `npm run simulate -- 2000 --long 1200` 기준선 비교.
5. **문서**: CLAUDE.md·AGENTS.md 아키텍처 한 줄, CONTENT.md 절, ROADMAP·CHANGELOG·ideas·HANDOFF.
