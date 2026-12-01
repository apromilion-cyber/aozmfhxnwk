# 교역의 손맛 계획

설계: `docs/superpowers/specs/2026-12-01-trade-goods-design.md`

1. 테스트 먼저 `tests/trade-goods.test.ts`: 파서(`교역`·`교역 구매 1 3`·`교역 판매 2`) · 나는 권역에서만 삼 · 다른 권역 ×1.6·같은 권역 ×0.8 · 짐 한도 · 은자 부족 · 마을 밖 거절 · 끊긴 길이 파는 값을 올림 · 영향력은 파는 값을 깎지 않음 · `cargoRisk` 짐 없으면 1·상한 · 도망 성공 시 절반 잃음 · 결정론.
2. 스키마 `GoodSchema`·`ContentSchema.goods`, 로더 참조 검증, `content-index` 소스, `data/goods.json` 표본 4, `balance.goods`.
3. 상태 `player.cargo` 선택 필드.
4. `src/engine/goods.ts`: `goodsHere`·`buyPrice`·`sellGoodPrice`·`tradeScreen`·`tradeGoods`·`cargoRisk`·`dropCargo`. `trade.ts` `townPrice`에 `sell` 인자.
5. 명령 `trade`(파서·별칭·step 디스패치·도움말 마을 분류), 걷기·여정 습격 배율, `playerFlee`의 `dropCargo`, 소지품 짐 줄. 봇 퍼즈 목록.
6. 문서: CONTENT·PLAYING·CHANGELOG·ideas·HANDOFF·ROADMAP. `npm run check`, 시뮬 비교.
