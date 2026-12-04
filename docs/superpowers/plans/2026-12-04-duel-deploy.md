# 배치가 결전 상대를 줄인다 — 계획

설계: `docs/superpowers/specs/2026-12-04-duel-deploy-design.md`

1. 실패하는 테스트 (`tests/sect-war.test.ts` "M18.5 결전"): 배치 문도 수 k(0·1·3)에 따라 결전 적 수 = min(적 세력 인물 수, max(1, maxFoes − k)), k > 0이고 줄었으면 "붙잡아" 문장.
2. `sect-war.ts` `duel`에서 slice 수를 바꾸고 문장을 넣는다.
3. `npm run check`.
4. 시뮬 `npm run simulate -- 2000 --long 1200 --report`로 결전 승률과 기준선 비교.
5. HANDOFF · ROADMAP · CHANGELOG · CLAUDE.md/AGENTS.md(지휘 전쟁 줄) 갱신, 커밋 · push.
