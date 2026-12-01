# 문파 시설 골격 계획

설계: `docs/superpowers/specs/2026-12-01-sect-facilities-design.md`

1. **스키마·데이터:** `FacilitySchema`(schema.ts), `ContentSchema.facilities`, `content-index.ts` SOURCES에 `facilities`, `load.ts` `assertUniqueIds`, `data/facilities.json` 표본 3, `npm run content:index`. 테스트: 표본 3이 있고 효과 칸 스키마가 음수 비용을 거부.
2. **효과 (TDD):** `sect-manage.ts`에 `facilityBonus(ctx, o, key)`. `missionOdds`·`weeklyIncome`·`weeklyWage`·`recruitBlock`(정원)·`train`(수련량)·`view`의 정원 표시에 반영. 테스트: 시설 id를 넣은 상태에서 각 수치가 바뀜, 없는 id는 무시.
3. **명령 (TDD):** `ManageAction`에 `build`, `MANAGE`에 `건설`/`build`, 파서는 `dispatch`처럼 번호. `buildBlock`·`build`. 화면에 시설 줄, 명령 힌트, 도움말 줄(`views.ts`). 테스트: 파싱, 본산 밖 거부, 금고 부족 거부, 두 번 거부, 성공 시 금고 차감·목록 추가.
4. **봇:** `sectCommand`에 건설, 퍼즈 목록에 `build`. 테스트: 금고가 넉넉하면 가장 싼 시설을 짓는다.
5. **문서·검증:** `docs/CONTENT.md` 3.2.x, CLAUDE.md/AGENTS.md 문파 경영 줄, HANDOFF·ROADMAP·CHANGELOG·ideas. `npm run check`, 기본 봇 2000판 + `--long 1200` 비교.
