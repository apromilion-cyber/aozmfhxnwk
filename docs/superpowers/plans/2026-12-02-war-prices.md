# 전쟁 물가 계획 (2026-12-02)

설계: `docs/superpowers/specs/2026-12-02-war-prices-design.md`

1. 테스트(`tests/trade.test.ts`): 전쟁 당사자 땅의 마을은 `warPrice`만큼 오르고 이유에 세력 이름, 전쟁이 끝나면(`done`) 없음. 먼저 실패 확인.
2. `data/balance.json` `trade.warPrice` 15, `schema.ts`에 칸.
3. `trade.ts` `townPrice`에 항 추가(`territoryAt` + `activeWars`).
4. `npm run check`.
5. `npm run simulate -- 2000 --long 1200 --report`로 2.0 기준선과 비교.
6. HANDOFF·ROADMAP·CHANGELOG·ideas 갱신, 커밋·push.
