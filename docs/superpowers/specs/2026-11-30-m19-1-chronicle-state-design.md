# M19.1 연대기 모드 상태 설계

## 의도

지금은 생애마다 새 강호가 열린다. M19는 같은 강호를 이어 가며 역사가 쌓이게 한다. M19.1은 그 상태만 놓는다. 다음 생애를 "새 강호"로 시작할지 "같은 강호의 N년 뒤"로 시작할지 고르고, 생애가 끝날 때 강호 스냅샷과 연표를 계승 기록에 남긴다. 로드맵 완료 확인은 "마이그레이션·픽스처. 새 강호 모드는 지금과 같게 동작". ◆C에서 사용자가 M19 범위를 맡겼으므로(선호 없음 → 로드맵 전체) 아래 판단은 에이전트 판단이다.

## 지금

- 계승 기록 v4: `points`·`lives`·`createdArts`. 생애 결산 `recordLife(legacy, s, c)`.
- `buildSetup(legacy, choices)` → `LifeSetup` → `newGame(seed, …, setup)`이 시드로 지도·세력·인물을 새로 만든다.
- 세이브 v14. `seatNewFactions`(`save.ts`)가 세이브에 없는 데이터 세력의 본거지를 세운다.
- 연호는 영화(永和), 게임은 영화 37년에 시작한다(`docs/lore/timeline.md`).

## 목표 · 비목표 · 반목표

- 목표: 계승 기록 v5 `chronicle`(스냅샷·연표), 세이브 v15 `s.era`(연도·이어 온 강호인지), `LifeChoices.chronicle`, 이어 가기 `newGame`, 환생 화면의 질문, 픽스처 둘.
- 비목표: 세월 압축 시뮬(M19.2, 이번에는 연도만 더함), 연표 화면·소문 인용(M19.3), 봇의 연대기 사슬(M19.7, 봇은 늘 새 강호).
- 반목표: 새 강호 모드의 난수·결과가 바뀌는 것(시뮬 수치가 그대로여야 함), 스냅샷에 생애 쪽 상태(퀘스트·소문·아크·끊긴 길)를 섞기.

## 접근

| 안                                      | 내용                                            | 득실                                                             |
| --------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| **A 계승 기록에 스냅샷 한 벌 (채택)**   | 마지막 생애의 지도·세력·살아 있는 인물을 통째로 | 단순. 계승 기록이 세이브만큼(약 200KB) 커짐                      |
| B 시드만 남기고 지도를 다시 생성 + 차분 | 지도는 시드로, 세력·인물만 저장                 | 작지만 가문 문파·`seatNewFactions`가 지도를 바꿔 재생성이 어긋남 |
| C 세이브 칸에 강호를 따로 두기          | 계승 기록과 별개 파일                           | M20.3 여러 세이브 칸과 겹침. 생애 저장 복구 경로가 늘어남        |

## 설계

### 계승 기록 v5

```
chronicle: {
  year: int,                 // 그 생애가 끝난 해
  snapshot: { world, factions, npcs },   // 살아 있는 인물만
  timeline: { year: int, text: string }[] // 오래된 것부터
} | null
```

- v4 → v5: `chronicle: null`(옛 기록에는 강호가 남아 있지 않다 → 다음 생애가 끝나야 이을 수 있음).
- `recordLife`가 늘 마지막 생애의 강호로 덮어쓴다. 연표는 그 생애가 이어 온 강호(`s.era.chronicle`)면 이전 연표 + 이번 줄, 아니면 이번 줄만.
- 연표 줄: `${이름} — ${엔딩 이름}` (M19.3에서 문장·사건을 늘린다).

### 세이브 v15 `s.era`

`{ year: int, chronicle: boolean }`. 새 강호는 `balance.chronicle.startYear`(37)·`false`. v14 → v15는 `{ year: 37, chronicle: false }`. 생애 안에서는 연도가 흐르지 않는다(shortcut).

### 고르기와 설정

- `LifeChoices.chronicle: boolean`(기본 false). `legacy.chronicle`이 없으면 `buildSetup`이 실패.
- `LifeSetup.chronicle: { year, snapshot } | null`. `year = legacy.chronicle.year + balance.chronicle.gapYears`(20).
- 이어 가면 `setup.disciples = []`: 살아남은 제자는 이미 스냅샷의 인물이다.

### `newGame` 이어 가기

- 지도 `structuredClone(snapshot.world)`, 세력은 스냅샷 그대로(평판 `playerRep` 0), 인물은 스냅샷(관계 0·기억 비움) + `legendNpcs`(id가 겹치면 새것). 새 인물 생성·`discipleNpcs`는 하지 않는다. 낭인 자리는 리스폰이 채운다.
- `assignTies`는 새로 들어온 전설 인물에만.
- 콘텐츠에 있고 스냅샷에 없는 세력(새 가문 문파 등)은 `seatNewFactions`로 세운다 — 순환 import를 피해 `save.ts`에서 새 모듈 `seat.ts`로 옮긴다.
- 난수 스트림·탐험·영역·퀘스트·소문은 지금처럼 새로. `s.era = { year, chronicle: true }`.
- 새 강호 모드는 `generateWorld` 등 지금 순서 그대로(난수 소비 같음).

### 환생 화면

`legacy.chronicle`이 있으면 가문 질문 앞에 `영화 ${year}년의 강호를 ${gap}년 뒤로 이어 가겠는가? (y/n)`. 상태 화면 첫 줄 또는 `상태`에 `영화 N년`.

### 수치 `balance.chronicle`

`startYear 37 · gapYears 20`.

### 테스트

계승 기록 v4 → v5 · 세이브 v14 → v15 · 픽스처 `legacy-v5.json`(스냅샷·연표 둘)·`save-v15.json`(이어 온 강호의 생애) · `recordLife` 스냅샷(살아 있는 인물만)·연표 이어 붙이기/새로 시작 · `buildSetup` 이을 강호 없음 실패 · 이어 가기 `newGame`(같은 지도·세력값, 관계 0, 연도, 가문 문파 본거지 세움, 전설 인물 id 안 겹침, 결정론) · 새 강호 `newGame`이 전과 같음(기존 테스트).

## 빌더에게 남긴 것

연표 문구, 환생 질문 문구.
