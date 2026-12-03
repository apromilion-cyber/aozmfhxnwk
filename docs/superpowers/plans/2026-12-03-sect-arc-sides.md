# 지휘 전쟁과 아크 잇기 계획

설계: `docs/superpowers/specs/2026-12-03-sect-arc-sides-design.md`

1. 테스트 `tests/sect-arc.test.ts` (실패 확인)
   - 정파 문파 + 정사대전 격돌 단계 → 사파 세력과 지휘 전쟁이 열린다.
   - 중립 문파 → 열리지 않는다. 이미 전쟁 중 → 그대로.
   - 결말에서 우리 진영 승리 → 본산 영향력 +10, 패배 → −10.
   - `경영` 화면에 성향 꼬리표.
2. `balance.sectWar.arcInfluence` (스키마·data).
3. `sect-war.ts`: `warEnemy(ctx, siteId, alignment?)`, `startSectWar(ctx, opts?)`, `sectAlignment`, `arcSectWar`, `arcSectResult`.
4. `arcs.ts` `applyStage`: 전쟁 단계·결말에서 부름.
5. `sect-manage.ts` `view` 꼬리표.
6. `npm run check`, 시뮬 `npm run simulate -- 2000 --long 1200`, 문서(HANDOFF·ROADMAP·CHANGELOG·ideas·CLAUDE/AGENTS).
