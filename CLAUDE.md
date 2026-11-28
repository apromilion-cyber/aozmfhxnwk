# CLAUDE.md

무협 오픈월드 샌드박스 로그라이트 텍스트 RPG (TypeScript / Node 22 / ESM).

- 작업 전 `docs/RULES.md`(필수 수칙)와 `docs/ROADMAP.md`를 확인한다.
- 변경 후 반드시 `npm run check` 통과.
- 엔진 레이어(`src/core|engine|world|content`)는 순수/결정론: `Math.random`·`Date.now`·IO 금지, RNG는 `core/rng.ts`의 `fork(label)` 사용.
- 콘텐츠(수치·텍스트)는 `data/*.json` + `src/content/schema.ts` 스키마로 추가한다.
- import 경로는 `.js` 확장자를 붙인다 (NodeNext ESM).
