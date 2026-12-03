# 수제자 지명 계획

설계: `docs/superpowers/specs/2026-12-03-sect-chief-npcs-design.md`

1. 테스트 먼저 (`tests/sect-chief.test.ts`): 지명(본산·최대 2·이미 인물·없는 번호), 인물 꼴(이름·수위·관계·자리·낭인·met), 결정론(같은 시드 같은 인물), 머묾(하루 지나도 자리 그대로), 수위 맞추기, 인물이 죽으면 문도에서 빠짐, 떠남(원한 기억·연결 끊김), 동행 중이면 쉬는 문도에서 빠짐, 파서(`경영 수제자 1`).
2. `state.ts` 문도 `npcId` 선택 필드, `balance.json`·`schema.ts`에 `maxChiefs`·`chiefGrudge`.
3. `commands.ts` `chief`, `sect-manage.ts` `appoint`·`syncChiefs`·떠남/죽음 처리·`readyMembers` 셋째 인자, `sect-war.ts` 전사 처리, `worldsim.ts` 머묾.
4. 화면·도움말·`bot.ts` 퍼즈, CHANGELOG·ideas·HANDOFF·ROADMAP·CLAUDE/AGENTS.
5. `npm run check`, 시뮬(봇이 쓰지 않으므로 기준선 그대로인지).
