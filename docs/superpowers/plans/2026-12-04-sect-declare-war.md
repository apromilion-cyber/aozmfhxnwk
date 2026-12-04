# 내가 거는 전쟁 계획

1. 테스트(`tests/sect-declare.test.ts`): 파싱 · 성공(전쟁·금고·다툼 마을=서 있는 마을·적=다스리는 세력·난수 안 씀) · 막힘(마을 아님/주인 없음·관부/전쟁 중/쿨다운/금고 부족) · 이기면 그 마을 영향력.
2. `balance.sectWar.declareCost` 60 + 스키마.
3. `commands.ts` `ManageAction` `'declare'`, MANAGE `선전포고`·`declare`.
4. `sect-war.ts` `openWar` 분리, `declare(ctx, o)`; `sect-manage.ts` 디스패치·명령 줄; `views.ts` 도움 줄; `bot.ts` 퍼즈 목록.
5. `npm run check`, 수동 확인, 짧은 시뮬 전후 비교, 문서(HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS).
