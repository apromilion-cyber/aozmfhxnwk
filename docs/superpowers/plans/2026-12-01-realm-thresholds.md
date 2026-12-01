# 화경~생사경 문턱 낮추기 계획

**Spec:** `docs/superpowers/specs/2026-12-01-realm-thresholds-design.md`

### Task 1: 문턱 데이터와 검증

- [ ] `tests/realm.test.ts`에 문턱 테스트: 화경·현경·생사경 `expRequired`가 2000·4000·8000. 실패 확인.
- [ ] `data/realms.json` 세 값 변경. 테스트 통과, `npm run check` 통과.
- [ ] `npm run simulate -- 2000 --long 1200 --report`로 기준선·사슬 최고 경지 확인.
- [ ] 문서: HANDOFF(판단 대기 셋 정리)·ROADMAP 해당 없음·CHANGELOG 한 줄·`docs/ideas.md` 생사경 줄 상태. 커밋·push.
