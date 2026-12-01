# 문파 경영 손맛 계획 (2026-12-01)

설계: `docs/superpowers/specs/2026-12-01-sect-manage-feel-design.md`

1. **스키마·데이터:** `OwnSectSchema` 문도에 `injuredUntil: Int0.optional()`, `MissionSchema`에 `risk: 0..1 optional`, `balance.sectManage`에 `injuryChance`·`injuryDays`·`withdrawLoyalty`. 임무 6개에 risk.
2. **파싱(테스트 먼저):** `경영 파견 2 1 3` → `{action:'dispatch', index:1, members:[0,2]}`, `경영 헌납 50` → `{action:'donate', amount:50}`, `경영 인출 30` → `{action:'withdraw', amount:30}`. 잘못된 수는 null.
3. **`ready`(테스트 먼저):** 부상 문도는 파견·수련·배치·`dispatchable`에서 빠진다. `sect-war.ts` 배치·봇 배치 판단도.
4. **골라 파견(테스트 먼저):** 고른 문도가 나간다, 수·중복·바쁨·범위 오류 거절.
5. **헌납·인출(테스트 먼저):** 본산만, 양 검사, 인출 충성 −5.
6. **실패 결과(테스트 먼저):** risk 1 임무 실패 → 문도 사라짐, risk 0 + injuryChance 1 → 부상 3일, 부상 끝나면 다시 대기. 같은 시드 같은 결과.
7. **화면·도움말·퍼즈:** 부상 N일·실패 시 사망 N%, 명령 줄, `HELP_TOPICS`, bot 퍼즈 목록.
8. `npm run check` → 시뮬(`--long 1200`) → HANDOFF·ROADMAP·CHANGELOG·ideas → 커밋·push.
