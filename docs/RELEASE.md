# 배포

## 결정 (M6)

| 형태                          | 결정                     | 이유                                                                                                      |
| ----------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| **npm 패키지**                | 1순위 (기본 배포)        | 빌드 그대로(`dist/` + `data/`) 160KB 남짓. `npx murim-rogue` 한 줄로 실행. 업데이트가 쉽다.               |
| **단일 실행 파일 (Node SEA)** | 2순위 (Node 없는 사람용) | Node 22 내장 기능이라 추가 런타임이 없다. 단점은 파일 크기(약 120MB)와 OS별 빌드·서명.                    |
| 웹 터미널 (xterm.js)          | 보류 (출시 후)           | 엔진이 순수 함수라 가능은 하다. 다만 입출력·저장 계층(`ui/`)을 브라우저용으로 새로 써야 한다 → `ideas.md` |

엔진은 IO 가 없고 콘텐츠는 JSON 이라, 어느 형태든 `ui/` 계층만 다르다.

## 저장 위치

`src/ui/paths.ts` 가 정한다. `murim-rogue --where` 로 확인한다.

1. `MURIM_HOME` 환경 변수
2. 설치본(node_modules 안, 단일 실행 파일): `~/.murim-rogue`
3. 저장소에서 개발 중: `./saves/`

## 빌드

```bash
npm run build       # dist/ (tsc) — npm 패키지 내용
npm pack            # murim-rogue-<버전>.tgz (prepack 이 build 를 돌린다)
npm run build:sea   # build/sea/murim-rogue(.exe) — 지금 OS·CPU 용 단일 실행 파일
```

`build:sea` 는 esbuild 로 `src/index.ts` 와 `data/*.json` 을 CJS 파일 하나로 묶고,
`node --experimental-sea-config` 로 블롭을 만든 뒤 postject 로 node 실행 파일에 주입한다 (`scripts/build-sea.mjs`).
OS 별 파일은 `.github/workflows/release.yml` 이 Linux·macOS·Windows 에서 각각 만든다.

## 릴리스 체크리스트

1. `npm run check` 통과
2. `npm run simulate -- 2000 --report` → `docs/balance-report.md` 갱신, 기준선과 비교 (생존 중앙값·3일 내 사망)
3. 세이브 구조가 바뀌었으면 `SAVE_VERSION`·마이그레이션·`tests/fixtures/save-vN.json` (호환성 회귀 테스트가 확인)
4. `package.json` 버전 올리기, `docs/ROADMAP.md` 갱신
5. `v<버전>` 태그 → release 워크플로가 npm 패키지와 단일 실행 파일 3종을 아티팩트로 만든다
6. 아티팩트를 받아 각 OS 에서 한 판 시작·저장·이어하기 확인
7. 게시는 사람이 한다: `package.json` 의 `"private": true` 를 풀고 `npm publish`, GitHub 릴리스에 실행 파일 첨부

> 베타 버전은 `0.3.0-beta.N` 처럼 프리릴리스 꼬리를 붙인다 (`v0.3.0-beta.0` 태그).
> 베타 동안은 `private: true` 로 둬서 실수로 npm 에 올라가지 않게 한다. 베타 배포는 tgz·실행 파일을 직접 건넨다.
