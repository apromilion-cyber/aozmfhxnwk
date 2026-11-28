# CLAUDE.md

무협 오픈월드 샌드박스 로그라이트 텍스트 RPG (TypeScript / Node 22 / ESM).

- 작업 전 `docs/RULES.md`(필수 수칙)와 `docs/ROADMAP.md`를 확인한다.
- 변경 후 반드시 `npm run check` 통과.
- 엔진 레이어(`src/core|engine|world|content|sim`)는 순수/결정론: `Math.random`·`Date.now`·IO 금지. 플레이 중 난수는 `ctx.rng('combat'|'encounter'|'growth'|'narration')`.
- 게임 로직 진입점은 `engine/step.ts`의 `step()`. 하위 시스템은 `Ctx`를 받아 `ctx.s`(복사본)를 수정하고 `ctx.say()`로 출력한다.
- 밸런스 변경 시 `npm run simulate`로 전후 비교.
- 콘텐츠(수치·텍스트)는 `data/*.json` + `src/content/schema.ts` 스키마로 추가한다.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext ESM).
