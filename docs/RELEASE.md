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
출시 후보를 먼저 검증할 때는 `fix/release-validation-*` 브랜치에서 Release builds를 실행한다. 각 운영체제의 빌드와 스모크 테스트 결과가 따로 남는다.

## 릴리스 체크리스트

1. Node 22에서 `npm ci`와 `npm run check` 통과
2. `npm run simulate -- 2000 --report` → `docs/balance-report.md` 갱신, 기준선과 비교 (생존 중앙값·3일 내 사망)
3. 구조 변경 시 해당 버전 상수, 마이그레이션, `tests/fixtures/save-vN.json` 또는 `tests/fixtures/legacy-vN.json`을 함께 갱신하고 `tests/compat.test.ts`를 통과한다. 1.0 호환 검증의 기준 형식은 세이브 v9와 계승 v2다.
4. `package.json` 버전 올리기, `docs/ROADMAP.md` 갱신
5. `v<버전>` 태그 → release 워크플로가 npm 패키지와 단일 실행 파일 3종을 아티팩트로 만든다
6. 워크플로가 설치된 npm 패키지와 각 OS 실행 파일에서 시작·저장·이어하기, 낭독 지도, 구버전 저장 읽기, 환생·결산 중 저장 실패 뒤 복구를 확인한다. AI 베타의 직접 플레이와 OS별 확인 결과는 `docs/BETA.md`에 남긴다.
7. 게시는 사람이 한다: `package.json` 의 `"private": true` 를 풀고 `npm publish`, GitHub 릴리스에 실행 파일 첨부

> 베타 버전은 `0.3.0-beta.N` 처럼 프리릴리스 꼬리를 붙인다 (`v0.3.0-beta.0` 태그).
> 베타 동안은 `private: true` 로 둬서 실수로 npm 에 올라가지 않게 한다. 베타 배포는 tgz·실행 파일을 직접 건넨다.

## 베타 2차 변경 기록

- M9에서 세력 간 전쟁·동맹·멸문과 무림대회가 열린다. `정세`로 소식을 보고 전쟁 의뢰나 비무에 참여한다.
- M10에서 낭인에게 사사하고, 쓰러뜨린 인물의 장비를 거둔다. 전생의 무덤에서는 원수를 마주칠 수 있다.
- M11에서 창파한 문파가 다음 생애에 등장한다. `--family`로 가문 계보와 여러 생애에 걸친 해금 진척을 본다.
- M12 준비에서 계승 v1 제보를 다시 집계할 수 있게 하고, 이전 실행 파일에서 더 최신 세이브나 계승 기록을 열 때 원본을 보존한다.
- 환생이나 결산 중 저장이 끊기면 다음 게임 실행에서 세이브와 계승 기록을 함께 복구한다.
- 낭독 모드에서 `지도`를 목록으로 열고 위험 등급과 선택 상태를 글로 표시한다. 이동 직후 인물 목록은 자정의 월드 갱신을 반영하며, 맹수 전투 서술은 실제 공격 이름을 사용한다.
