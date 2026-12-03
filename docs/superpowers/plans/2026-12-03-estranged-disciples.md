# 원수가 된 제자 — 계획

설계: `docs/superpowers/specs/2026-12-03-estranged-disciples-design.md`

1. 테스트 먼저 (`tests/disciples.test.ts`): 관계 음수 제자 → 기록 `estranged`, 다음 생애 관계 −30·원한 기억·반대 협의·별도 소문; 정사 반대 판정 경계(0.3 미만은 아님); 갈라지지 않은 제자 기록에 `estranged` 칸 없음; 후손이어도 음수 관계; 갈라진 제자가 복수 방문 후보가 됨.
2. `balance.disciples`에 `estrangeHonor`·`estrangedRelation`·`estrangedGrudge` (스키마 + `data/balance.json`).
3. `legacy.ts` 제자 기록 스키마 `estranged` 선택 필드, `recordLife`에서 판정.
4. `legacy-setup.ts` `DiscipleSeed.estranged`, `discipleSeeds` 전달.
5. `disciples.ts` `estranged`, `discipleNpcs`·`spreadDisciples` 분기, `world-text.json` `discipleEstranged` + 스키마.
6. `npm run check`, 시뮬 `npm run simulate -- 2000 --long 1200`로 기준선 비교.
7. 문서: HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS.
