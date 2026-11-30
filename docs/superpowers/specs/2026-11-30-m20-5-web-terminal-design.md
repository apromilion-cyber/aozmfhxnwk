# M20.5 웹 터미널 — 설계

## 의도

설치 없이 브라우저에서 한다. 엔진은 그대로, `ui/`의 입출력·저장만 브라우저용으로.

완료 기준(로드맵): 브라우저에서 한 판을 끝까지 할 수 있음.

## 지금

- 엔진(`core|engine|world|content|sim`)은 node를 import하지 않는다. 콘텐츠는 `sources.gen.ts`가 JSON을 정적 import하므로 번들러가 그대로 묶는다.
- 흐름(칸 고르기 → 이어하기/환생 → 계승 메뉴 → 한 생애 → 결산 → 다시)은 `ui/terminal.ts` 한 파일에 node 입출력(`Prompter`, `console.log`)·파일 저장(`storage.ts`)·크래시 기록(`crash.ts`)과 엉켜 있다.
- `display.ts`가 색에 `node:util`의 `styleText`를 쓴다.

## 접근

| 안                        | 내용                                                                                                              | 판단                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| A. 흐름을 떼어 함께 쓰기  | `terminal.ts`의 흐름을 node 없는 `ui/flow.ts`로 옮기고 입출력·칸 저장·설정·크래시를 주입. 터미널과 웹이 같은 흐름 | **고름.** 환생·계승·연대기 흐름이 한 벌. 웹이 터미널과 어긋나지 않음 |
| B. 웹 전용 흐름 새로      | 웹에 단순한 흐름(계승 메뉴 없음 등)                                                                               | 흐름 두 벌, 계승 빠지면 로그라이트가 아님                            |
| C. 서버 + 브라우저 터미널 | node 서버가 터미널을 돌리고 웹소켓                                                                                | 서버가 필요, "브라우저용 저장"이 아님                                |

## 설계

- `ui/flow.ts`(node 없음): `runGame(content, host, opts)`. `Host` = `io`(`ask`·`print`) · `slot(n)`(칸 저장: `hasSave`·`readSave`·`writeSave`·`readLegacy`·`persistLifeChange`·`recover`·`summary`) · `readMode`/`writeMode` · `crash(정보) → 기록 위치 | null`. 메타 명령(저장·종료·모드·다시)·안전한 한 걸음·상태바도 여기. `currentState()`(Tab 완성용), `UI_WORDS`, `slotLine(legacy, save, content)`(칸 요약 한 줄, `storage.slotSummary`도 씀).
- `ui/terminal.ts`: `Prompter`·파일 저장·크래시 기록·입력 기록으로 `Host`를 만들어 `runGame`. 동작 그대로.
- `display.ts`: `styleText` 대신 ANSI 표를 직접(색 이름 → 여닫는 코드). 출력 바이트는 같게.
- `web/store.ts`: 칸 = localStorage 키 하나(`murim-rogue:slot{n}`, `{legacy, save}` JSON). 한 번의 `setItem`이라 생애 저장이 원자적 → `recover`는 늘 false. `Storage` 꼴(`getItem`·`setItem`·`removeItem`)을 받아 테스트는 Map으로.
- `web/ansi.ts`: 색 모드의 ANSI → `<span class>`(HTML 이스케이프 먼저).
- `web/main.ts` + `web/index.html`: 출력 영역 + 입력 줄. Enter로 답, ↑↓ 입력 기록, Tab 첫 단어·인자 완성(터미널과 같은 함수). 설정(모드)은 localStorage. 크래시는 `console.error` + 화면에 알림(기록 파일 없음).
- 빌드 `npm run build:web` → esbuild(이미 dev 의존성)로 `build/web/`(`index.html` + `app.js`). 정적 파일이라 어디든 올리면 된다.
- 엔진 무변경, 세이브·계승 기록 버전 그대로.

## 테스트

- 흐름: 메모리 칸 + 각본 입력으로 `runGame`이 저장된 빈사 생애를 이어 받아 죽을 때까지 싸우고 결산 → 계승 기록 1생, 세이브 없음.
- 웹 칸: 칸끼리 안 섞임, 생애 저장 왕복, 요약 줄, 깨진 값은 빈 기록 + 경고.
- ANSI 변환: 색 줄 → span, `<`·`&` 이스케이프.
- 기존 터미널 테스트(ux·storage·save-slots) 그대로 통과.
- 손으로: 빌드한 페이지를 Playwright로 열어 새 생애 시작과 빈사 생애 끝까지.

## 한계

- 브라우저 저장은 그 브라우저에만 있다(내보내기·가져오기 없음). 크래시 재현 기록·베타 묶음은 웹에 없다.
- 탭 두 개로 같은 칸을 열면 마지막에 쓴 쪽이 이긴다(잠금 없음).
