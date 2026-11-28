# 무림 로그 (가제)

무협 세계관 기반 **오픈월드 샌드박스 로그라이트 텍스트 RPG**.

## 빠른 시작

```bash
nvm use          # Node 22
npm install
npm start        # 랜덤 시드로 시작
npm start -- 화산  # 고정 시드로 시작 (같은 시드 = 같은 강호)
```

## 스크립트

| 명령                              | 설명                            |
| --------------------------------- | ------------------------------- |
| `npm run dev`                     | 파일 변경 시 자동 재시작        |
| `npm test` / `npm run test:watch` | 테스트 (Vitest)                 |
| `npm run coverage`                | 커버리지 리포트                 |
| `npm run typecheck`               | 타입 검사                       |
| `npm run lint` / `npm run format` | 린트 / 포맷                     |
| `npm run validate:data`           | `data/*.json` 스키마 검증       |
| `npm run check`                   | **커밋 전 필수** — 위 전부 실행 |
| `npm run build`                   | `dist/`로 빌드                  |

## 구조

```
src/
  core/      결정론적 RNG 등 범용 유틸 (의존성 없음)
  content/   데이터 스키마(Zod)와 로더
  world/     절차적 월드 생성
  engine/    게임 상태 · 명령 파싱 · step(순수 함수)
  ui/        터미널 입출력 (게임 규칙 없음)
  index.ts   진입점
data/        게임 콘텐츠 (무공, 지역 …) — JSON
scripts/     개발 도구 (데이터 검증 등)
tests/       Vitest 테스트
docs/        로드맵, 필수 수칙, 세계관
```

## 문서

- [개발 로드맵](docs/ROADMAP.md)
- [필수 수칙](docs/RULES.md) — 기여 전 반드시 읽을 것
- [세계관](docs/lore/README.md)
