# 콘텐츠 작성 안내서

무공·적·인카운터·기연·세력 같은 콘텐츠를 **코드를 고치지 않고** 더하는 방법이다. 3기 로드맵의 "볼륨" 단계(M14.7, M15.6 …)는 이 문서대로 `data/`만 고친다.
코드가 필요해 보이면 그 시스템의 골격이 부족한 것이다. 볼륨 단계에서 억지로 코드를 고치지 말고, 골격 단계의 할 일로 적는다.

## 0. 시작 전에

1. **세계관을 먼저 본다.** 이름·세력·지역·시대가 [`docs/lore/`](lore/README.md)와 맞아야 한다. 권역 소속은 `lore/geography.md`, 경지와 강함의 짝은 `lore/realms.md`.
2. **빈칸부터 채운다.** `npm run content:report`로 [`docs/content-report.md`](content-report.md)를 다시 만들고 "경고" 목록을 본다. 새 콘텐츠는 빈칸(예: "지형 설원에 경지 삼류 대역 지역이 없음")을 메우는 쪽으로 만든다.
3. **문체는 [`lore/style-guide.md`](lore/style-guide.md).** 현재형, 주어 생략 2인칭, 짧은 문장.

## 1. 공통 규칙

| 규칙      | 내용                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| id        | `snake_case` 영문(`^[a-z0-9_]+$`). **한 번 커밋되면 바꾸거나 지우지 않는다** (세이브가 참조). 표시 이름(`name`)은 바꿔도 된다  |
| 서술 배열 | 같은 상황에 **조건 없는 변주 3개 이상** (스키마가 강제). 감각 축(시각·청각·촉각·내면·결과)을 돌려 쓴다                         |
| 조사      | `을(를)`, `이(가)`, `은(는)`, `(으)로`로 적는다. `core/korean.ts`가 받침에 맞춘다                                              |
| 템플릿    | `{변수}` · `[가\|나\|다]`(무작위 하나) · `{?조건:참\|거짓}` · 조건부 변주 `{ "text": "…", "when": "style=검법", "weight": 1 }` |
| 숫자      | 밸런스 수치는 `data/balance.json`에. 서술 안에 숫자를 쓰지 않는다 (피해량은 엔진이 `({dmg})`로 붙인다)                         |
| 판정 표시 | 기연 선택지 `label`에 "(민첩 판정)" 같은 표시를 쓰지 않는다. 엔진이 붙인다                                                     |
| 고유명사  | 기존 무협 작품의 인물·문파·무공 이름 금지. 구파일방·녹림 같은 장르 공용 개념은 된다                                            |

## 2. 파일 위치 — 하나로, 또는 폴더로 나눠서

목록형 콘텐츠(`martial-arts`·`regions`·`zones`·`backgrounds`·`realms`·`enemies`·`encounters`·`factions`·`items`·`manuals`·`fortunes`·`delves`·`landmarks`·`tutorial`)는 둘 중 하나, 또는 둘 다로 둘 수 있다.

- `data/enemies.json` 한 파일
- `data/enemies/<아무 이름>.json` 여러 파일 (각 파일은 배열). 권역이나 세력별로 나누면 좋다. 예: `data/enemies/north-sea.json`

합치는 순서는 단일 파일 → 폴더 안 파일 이름순이다. **파일을 새로 만들거나 지웠으면 `npm run content:index`** 를 실행해 색인(`src/content/sources.gen.ts`)을 다시 만든다. 잊으면 `npm run validate:data`가 알려 준다.
객체형 콘텐츠(`balance`·`narration`·`names`·`world-text`·`style-matchups`·`legacy`)는 파일 하나만 쓴다.
M14부터 권역별 콘텐츠는 폴더로 나눈다: `data/enemies/<권역>.json`, `data/encounters/<권역>.json`, `data/delves/`, `data/landmarks/`.

## 3. 종류별 절차

### 3.1 적 (`enemies`)

1. 강함을 정한다. `lore/realms.md`의 "경지와 콘텐츠의 짝"에서 대상 경지를 고르고, 비슷한 위험도에 나오는 기존 적의 `stats`·`hp`·`exp`를 기준으로 삼는다.
2. 적을 쓴다. `arts`는 이미 있는 무공 id여야 한다(짐승은 `beast_fang`). 차는 장비 `gear`를 주면 그만큼 능력치를 낮춘다(장비가 전투·위협도에 더해진다).
3. **등장 경로를 만든다.** 인카운터(`kind: "combat"`)나 기연 결과의 `combat`으로 나오지 않는 적은 테스트가 막는다.

```json
{
  "id": "frost_wolf_cub",
  "name": "눈늑대 새끼",
  "description": "어미를 잃고 떠도는 새끼 늑대. 이빨만은 제법 날카롭다.",
  "stats": { "str": 5, "agi": 7, "con": 4, "wis": 1 },
  "hp": 30,
  "internalEnergy": 0,
  "arts": ["beast_fang"],
  "artStage": 1,
  "exp": 8,
  "silver": [0, 0]
}
```

선택 필드: `factionId`(세력 소속, 세력 id), `gear`(장비 아이템 id 배열).

### 3.2 인카운터 (`encounters`)

길에서 마주치는 일. `minDanger`~`maxDanger`(1~10)와 `terrains`(없으면 어디서나)로 어디서 일어날지 정한다.

```json
{
  "id": "enc_frost_wolf_cub",
  "kind": "combat",
  "minDanger": 3,
  "maxDanger": 6,
  "weight": 1,
  "enemyId": "frost_wolf_cub",
  "terrains": ["설원"],
  "text": [
    "눈밭 위로 작은 발자국이 이어진다. 그 끝에서 낮은 으르렁 소리가 난다.",
    "바람 소리 사이로 늑대 울음이 끊겼다 이어진다.",
    "눈더미가 꿈틀하더니 잿빛 새끼 늑대가 이빨을 드러낸다."
  ]
}
```

- 이벤트는 `"kind": "event"`와 `effects`(`hp`·`internalEnergy`·`silver`·`insight`·`injury`·`exp`·`fame`·`virtue`·`stats`)를 쓴다.
- 세력 인카운터는 `faction`(세력 id)을 단다.
- `weight`는 같은 칸의 다른 인카운터에 견준 빈도다. 기존 값(0.5~3)에 맞춘다.
- 무리 전투는 `reinforcements`(추가 적 id, 최대 3)를 단다. 진법을 펼치게 하려면 `formation`(진법 id)도 단다.
- 무리 전투에는 반드시 `triggers`(장면: `revenge`·`war`·`raid`·`brawl`, 하나 이상)를 단다. 무리는 무작위로 나오지 않고 그 장면에서만 고른다. `revenge`·`war`에는 `faction`이 필요하다(그 세력의 복수·전쟁에 쓰인다). 패싸움 무리는 마을(`도시`)에서도 고를 수 있게 지형에 넣는다.

### 3.2.1 진법 (`formations`, M16.4)

무리가 펼치는 진. `data/formations.json`(또는 `data/formations/*.json`)에 두고, 인카운터의 `formation`으로 잇는다. 어느 인카운터도 쓰지 않는 진법은 `volume.test`가 잡는다.

- `kind`: `encircle`(포위: 진안이 아닌 자가 받는 피해 `guard`배) · `wheel`(차륜: 한 명씩 번갈아 나서고 쉬는 자가 라운드마다 최대 기혈의 `regen`만큼 회복).
- `eye`: 진안의 자리. 인카운터의 `[enemyId, ...reinforcements]` 안의 번호(0부터).
- `power`: 진이 서 있는 동안 적 타격 배율(1~2). 위협도가 반영한다.
- 깨는 법: 진안이 쓰러지면 늘 깨진다. `breakStyle`(이 계열로 진안을 맞히면)과 `breakCombo`(진안에 협공을 맞히면)를 더할 수 있다.
- `announce`·`broken`은 변주 3개 이상(`{name}` 진 이름, `{eye}` 진안). `clue`는 한 줄 안내(`{eye}`, `{style}` 깨는 계열)이며, 깨는 법을 빠짐없이 적는다.

### 3.2.2 고수 패턴 (`patterns`, M16.5)

이름 있는 적의 단계별 행동. `data/patterns.json`(또는 `data/patterns/*.json`)에 두고, 적 정의의 `pattern`으로 잇는다(적 하나에 패턴 하나). 어느 적도 쓰지 않는 패턴은 `volume.test`가 잡는다.

- `phases`(1~3개): 기혈이 최대의 `below` 비율 이하가 되면 그 단계로 넘어간다(되돌아가지 않는다). `below`는 엄격히 내림차순. `arts`(선택)는 그 단계에서 쓰는 초식으로, 적 `arts`의 부분집합이어야 한다. `power`는 타격 배율(1~3). `enter`는 변주 3개 이상(`{name}`).
- `big`: 큰 초식. `art`는 적 `arts` 중 하나, `power` 배율(1~3), `cooldown`(2~6)은 펼친 뒤 다시 모으기까지의 차례 수, `minPhase`는 모으기 시작하는 최소 단계(단계 수 이하). `telegraph`(`{name}` `{art}`)·`release`(`{name}` `{art}` `{target}`)는 변주 3개 이상.
- 엔진이 예고 줄 아래에 대비 안내와(치명적이면) 경고를 붙이므로 데이터에 쓰지 않는다. 큰 초식은 늘 주인공을 노린다.

### 3.2.3 은원 사건 (`bondEvents`, M17.2)

기억이 깊어진 인물이 찾아오는 사건. `data/bonds.json`(또는 `data/bonds/*.json`). 이동할 때 같은 권역에서 은혜 또는 원한 기억의 합이 가장 큰 인물이 `balance.bonds.visitChance` 확률로 온다.

- `kind`: `repay`(보은: `silver` 범위의 은자, `insight` 깨달음) 또는 `revenge`(복수: 그 인물과 1:1 싸움).
- `minAmount`(1~100): 그 종류 기억의 합이 이 값 이상일 때만 고른다. `honor`(선택): 인물 협의 범위 `[최소, 최대]`.
- `text`: 변주 3개 이상. 변수 `{name}`(찾아온 인물) `{player}` `{cause}`(가장 최근 기억의 출처 문장). 보상 줄은 엔진이 붙인다.
- 원수는 플레이어보다 경지가 낮고 플레이어 기혈이 70% 이상일 때만 와서 1:1로 싸운다(엔진). 맞는 사건이 여럿이면 고르게 하나.
- 협의 범위 없는 사건을 종류마다 하나 이상 남긴다(맞는 사건이 없으면 방문도 없다). M17.6 볼륨은 `data/bonds/m17.json`(기억이 깊을수록 `minAmount` 50·80 사건이 더해진다).

### 3.2.4 대화 화제 (`topics`, M17.3)

`대화 [번호] [화제]`의 응답. `data/topics.json`(또는 `data/topics/*.json`). 화제 종류마다 하나 이상 있어야 한다.

- `kind`: `rumor`(소문: 서술 뒤 엔진이 최근 소문 한 줄을 붙인다) · `request`(부탁: `request`에 `delivery` 배달 또는 `bounty` 현상수배, 엔진이 의뢰를 만든다) · `secret`(비밀: `silver` 범위 은자·`insight` 깨달음, 인물마다 한 번).
- `honor`(선택): 인물 협의 범위 `[최소, 최대]`. 맞는 화제가 없으면 그 종류 전체에서 고른다.
- `text`: 변주 3개 이상. 변수 `{name}`(인물) `{player}`. 의뢰·보상 줄은 엔진이 붙인다.
- M17.6 볼륨은 `data/topics/m17.json`(종류마다 10개).
- 부탁·비밀에 필요한 관계와 부탁 완수 은혜는 `balance.talk`. 로더가 `request`는 부탁에만, `silver`·`insight`는 비밀에만 있는지 검사한다.

### 3.2.5 혼인과 자녀 서술 (M17.4)

새 데이터 종류는 없다. `data/world-text.json`의 세 키와 `balance.family`(혼인 관계·예물, 자녀 간격·상한)를 쓴다.

- `married`: 혼례 서술. 변수 `{name}`(배우자).
- `childBorn`: 자정의 출생 알림. 변수 `{child}`(이름) `{spouse}`.
- `childName`: 자녀 이름 템플릿. 변수 `{family}`(가문 성 한 글자) 뒤에 `[운|현|…]`로 이름 글자를 고른다.

### 3.2.6 제자 서술 (M17.5)

새 데이터 종류는 없다. `data/world-text.json`의 세 키와 `balance.disciples`(들이는 경지·관계·수, 가르침 수치, 후손 관계)를 쓴다.

- `discipleTaken`: 제자를 들일 때. 변수 `{name}`(제자) `{art}`(전하는 무공).
- `discipleLesson`: 가르칠 때. 변수 `{name}` `{art}`.
- `discipleLegend`: 다음 생애 첫날의 소문. 변수 `{name}`(제자) `{master}`(전생의 이름).

### 3.2.7 문파 임무 (`missions`, M18.2)

`경영 파견 [임무 번호]`로 보내는 임무. `data/missions.json`(또는 `data/missions/*.json`). 하나 이상 있어야 한다.

- 칸: `id` · `name` · `text`(한 줄 설명) · `members`(보낼 문도 수) · `days`(걸리는 날) · `odds`(기본 성공률 0~1) · `silver`(성공 시 금고) · `influence`(성공 시 본산 영향력, 0~100) · `exp`(성공 시 문도 수위) · `risk`(선택, 실패하면 문도마다 죽을 확률 0~1, 없으면 0).
- 성공률은 `odds` + 보낸 문도 평균 수위 × `balance.sectManage.oddsPerExp`(최대 95%). 실패하면 문도 충성이 `failLoyalty`만큼 줄고, 문도마다 `risk`로 죽거나 살면 `balance.sectManage.injuryChance`로 `injuryDays`일 다친다(다친 문도는 파견·수련·배치에서 빠짐).
- 화면에 데이터 순서대로 번호가 붙으므로 새 임무는 파일 끝에 더한다. `escort_caravan`은 세이브 v14 픽스처가 가리킨다.

### 3.2.7.1 문파 시설 (`facilities`, 2026-12)

`경영 건설 [시설 번호]`로 본산에 짓는 시설. `data/facilities.json`(또는 `data/facilities/*.json`). 비어 있어도 된다.

- 칸: `id` · `name` · `text`(한 줄 설명) · `cost`(금고 은자) · `effects`(모두 선택, 지은 시설마다 더함): `trainExp`(`경영 수련` 수위 +) · `missionOdds`(임무 성공률 +, 0~1, 합쳐도 최대 95%) · `income`(주 정산 수입 +냥) · `wage`(문도 한 명 녹봉 −냥, 0 아래로 안 내려감) · `maxMembers`(정원 +). 다른 칸은 스키마가 거부한다.
- 지은 시설 id는 세이브의 `ownSect.facilities`에 남으므로 id를 바꾸지 않는다. 화면 번호는 데이터 순서라 새 시설은 파일 끝에 더한다.

### 3.2.7.1.1 교역품 (`goods`, 2026-12)

`교역`으로 사고파는 물건. `data/goods.json`(또는 `data/goods/*.json`). 비어 있어도 된다.

- 칸: `id` · `name` · `origin`(나는 권역 id, 로더가 `zones.json`에서 확인) · `price`(기본값) · `description`. 나는 권역의 마을에서만 사고, 같은 권역에 팔면 × `balance.goods.sameZoneSell`, 다른 권역에 팔면 × `farSell`.
- 짐 id는 세이브의 `player.cargo`에 남으므로 id를 바꾸지 않는다. 화면 번호는 그 마을에서 나는 것만 데이터 순서로 센다.

### 3.2.7.2 인물 원형 (`archetypes`, 2026-12)

강호 인물에게 붙는 원형. `data/archetypes.json`(또는 `data/archetypes/*.json`). 비어 있으면 모든 인물이 공용 인사·기본 보수.

- 칸: `id` · `name`(인물 목록 꼬리표) · `honor`(협의 범위 `[min, max]`, −1~1) · `wage`(동료 착수금·자정 보수 배율, 0.5~2) · `greetFriendly`·`greetNeutral`(호의·보통 인사, 각 3변주 이상, `{name}`). 적대 인사는 `world-text.json`의 공용 `greetHostile`.
- 인물의 협의가 범위에 드는 원형 중 시드·인물 id 해시로 하나를 고른다. 상태에 저장하지 않으므로 원형을 더하거나 범위를 고치면 진행 중인 생애의 인물 원형도 바뀐다. 원형들의 범위가 −1~1을 빈틈없이 덮게 한다(`tests/npc-archetypes.test.ts`).

### 3.2.8 장기 사건 아크 (`arcs`, M18.4)

두 성향 진영 사이에서 몇 주에 걸쳐 진행되는 큰 사건. `data/arcs.json`(또는 `data/arcs/*.json`).

- 칸: `id` · `name` · `sides`(두 성향, 예 `["정파", "사파"]`. 진영 = 강호에 있는 그 성향 세력들, 한쪽이 비면 시작 안 함) · `minDay`(이날부터) · `chance`(하루 시작 확률, 시드·날짜 해시) · `stages`.
- 단계: `name` · `days`(다음 단계까지 날, 0이면 그날 끝) · `text`(알림 한 줄, 변수 `{a}`·`{b}` 진영 이름, `resolve` 단계만 `{winner}`·`{loser}`) · `relation`(두 진영 세력끼리 관계 이동) · `power`(`[a 진영, b 진영]` 세력값 이동) · `war`(전쟁이 없으면 두 진영의 가장 강한 세력끼리 전쟁, 기존 전쟁 의뢰가 붙음) · `found`(잠든 세력 id: 이 단계에서 그 세력이 마을 하나를 차지하고 일어선다, 3.6) · `resolve`(마지막 단계만: 아크 동안 두 진영이 싸운 마지막 전쟁의 승자 진영, 없으면 세력값 합이 큰 진영이 이기고 ±N. 그 전쟁이 끝날 때까지 기다린다).
- 한 번에 하나만 진행하고, 한 생애에 아크마다 한 번. 로더가 변수와 `resolve` 위치를 검증한다.

### 3.3 기연 (`fortunes`)

선택지가 있는 사건. 노드(`nodes`)를 잇는 작은 그래프다.

```json
{
  "id": "snow_shrine",
  "name": "눈 덮인 사당",
  "terrains": ["설원"],
  "minDanger": 3,
  "weight": 1,
  "once": true,
  "intro": [
    "눈보라 너머로 지붕만 남은 사당이 보인다.",
    "얼어붙은 길 끝에 낡은 사당 하나가 서 있다.",
    "바람을 피할 곳을 찾다 무너진 사당에 이른다."
  ],
  "start": "gate",
  "nodes": {
    "gate": {
      "text": "사당 안쪽에서 무언가 움직인다. 제단 위에는 얼어붙은 공양물이 놓여 있다.",
      "choices": [
        {
          "label": "안으로 들어선다",
          "success": {
            "text": "어둠 속에서 새끼 늑대가 뛰쳐나온다!",
            "combat": "frost_wolf_cub",
            "winGoto": "altar"
          }
        },
        {
          "label": "문밖에서 절만 올리고 떠난다",
          "success": { "text": "마음이 가라앉는다.", "effects": { "virtue": 1 } }
        }
      ]
    },
    "altar": {
      "text": "늑대가 지키던 제단 밑에 작은 보따리가 있다.",
      "choices": [
        {
          "label": "보따리를 풀어 본다",
          "check": { "stat": "wis", "difficulty": 5 },
          "success": {
            "text": "은자 몇 닢과 마른 약초가 나온다.",
            "effects": { "silver": 12, "hp": 10 }
          },
          "failure": {
            "text": "보따리 끈이 삭아 내용물이 눈 속에 흩어진다.",
            "effects": { "silver": 3 }
          }
        }
      ]
    }
  }
}
```

- 모든 노드는 `start`에서 `goto`·`winGoto`로 닿아야 한다. `check`가 있으면 `failure`가 필요하다.
- 결과에 쓸 수 있는 것: `effects`, `learnArt`(무공 id), `manual`(`{ "id": 비급 id, "fragments": 수 }`), `item`(아이템 id), `flag`, `combat`(적 id) + `winGoto`, `goto`, `breakWall`(시련 경지 id: 지금 그 벽에 막혀 있으면 넘는다, 아니면 아무 일 없음).
- 선택지 노출 조건 `require`: `silver`·`style`(그 계열 무공을 익혔을 것)·`minVirtue`·`maxVirtue`.
- 벽 기연: 기연의 `wall`(시련 경지 id)이 있으면 그 벽에 막혀 있을 때만 일어난다(가문이 연 벽은 막힌 벽이 아님). 관문 기연(명승)·비무(기연 싸움 → `winGoto` 노드의 `breakWall`)로 쓰고, 벽을 넘는 선택지에는 `hint`로 결과를 암시한다. 표본 `sword_tomb_gate`·`sword_saint_bout`, 볼륨 `data/fortunes/walls.json`(판정형 관문 여섯).
- 연작 기연은 앞 기연의 결과 `flag`를 뒤 기연의 `requiresFlag`로 잇는다.

### 3.4 무공·비급 (`martial-arts`, `manuals`)

- 무공은 `style`(검법·도법·권장·창법·암기·신법·내공), `tier`(단계), `power`, `internalCost`, `maxStage`를 정한다. 같은 계열·단계의 기존 무공과 위력을 맞춘다.
- **얻을 길을 만든다:** 출신의 `startingArts`, 세력의 `teachings`, 비급(`manuals`의 `artId`), 기연의 `learnArt`, 또는 적이 쓰기(`arts`) 중 하나. 없으면 테스트가 막는다.
- 비급은 노점 가격(`price`, 0이면 팔지 않음)이 0이면 기연이나 적의 낙하로 단편을 얻을 길이 있어야 한다.
- `content:report`의 "무공 계열 × 단계" 표에서 빈 칸(예: "권장 5단계 없음")을 먼저 채운다.

### 3.5 지역 (`regions`)

- `terrain`, `danger`(0~9), `weight`, `description`, `zone`(권역 id). 시작 권역에서는 시작 마을에서 멀수록, 다른 권역에서는 관문에서 멀수록 위험한 지역이 놓인다.
- `zone`이 없는 지역은 "기본 지역"이다: 시작 권역의 것이면서, 그 지형의 지역이 없는 다른 권역도 빌려 쓴다. 빌려 쓰는 칸이 5%를 넘으면 `content:report`가 경고하므로, 그 권역에 맞는 지형의 지역을 더한다.
- 다른 권역에는 관문 곁에 놓일 입구 지역(위험도 ≤ 그 권역 `danger[0]`+1)이 있어야 한다.
- 권역 소속을 `lore/geography.md`의 표에 한 줄 더한다.

### 3.5.1 권역 (`zones`)

- 강호는 권역 직사각형(`x`·`y`·`width`·`height`)을 이어 붙인 한 장의 지도다. 겹치지 않고 빈틈없이, 모두 맞닿아야 한다(로더가 검사). 시작 권역(`start: true`)은 하나.
- `towns`·`stations`(역참)·`ferries`(나루) 수, `terrain`(고도·습도 성향), `danger`([관문 곁, 가장 먼 곳]), `gate`(관문 이름).
- 권역의 배치나 크기를 바꾸면 그 뒤로 시작하는 강호가 바뀐다. 구버전 세이브의 강호는 그대로다.

### 3.5.2 비경 (`delves`)

- 방 그래프: `start`(입구 방, `kind: "entrance"`)에서 `exits`로 잇는다. 모든 방은 입구에서 닿고, 입구로 돌아올 길이 있어야 한다.
- 방 종류: `passage`·`fork`(이동만) · `trap`(`trap`: 판정·성공/실패 문장·실패 효과. 피해는 쓰러뜨릴 뿐 죽이지 않는다) · `treasure`(`treasure`: 효과·아이템·비급·무공) · `guardian`(`guardian`: 적 id).
- 정복 표시 `final: true`는 보물 방에. 입구에서 수호자의 위협도와 함정 난이도가 보이므로, 수호자는 권역·위험도에 맞게 고른다.

### 3.5.3 명승 (`landmarks`)

- `zone`·`terrains`·`minDanger`로 자리를 잡는다. `description`(그곳에 섰을 때, 변주 3개 이상), `rumors`(`{name}`·`{zone}`·`{where}`), `visit`(처음 밟을 때의 효과).
- **명승마다 그곳에서만 일어나는 기연(`fortune.landmark`)과 인카운터(`encounter.landmark`)를 하나 이상** 잇는다(`volume.test`). 명승 기연의 `terrains`·`minDanger`는 쓰이지 않지만 스키마상 적는다.

### 3.6 세력 (`factions`)

세력 추가는 볼륨 작업 중 가장 무겁다. **구버전 세이브의 강호에는 새 세력의 본거지가 없다.** 세이브 변환에서 본거지를 세우는 일(`placeFactionHq`, v6→v7 참고)이 필요하므로, 새 세력은 세이브 버전을 올리는 마일스톤의 상태 설계 단계(예: M18.1)와 함께 넣는다.

**잠든 세력(`dormant: true`, 2026-12-03)은 예외다.** 처음엔 강호에 없고 아크 단계의 `found`로만 일어서므로 세이브 버전과 무관하다. `hqTerrain`은 `["도시"]`(주인 없는 마을을 분타로, 플레이 중에는 본산 장소를 세울 수 없다), `zone`은 선호 권역, `members`는 결성 때 한꺼번에 나오는 문도 수. 파일 끝에 붙이고 아크 단계에 `"found": "<세력 id>"`를 단다(로더가 잠든 세력인지 검사). 표본 「혈마교」.

## 4. 끝내기 전 체크리스트

- [ ] `npm run content:index` (파일을 새로 만들거나 지웠을 때)
- [ ] `npm run validate:data` — 스키마·참조·템플릿 문법
- [ ] `npm run content:report` — 도달 불가 0건, 메우려던 경고가 줄었는지
- [ ] `npm run check` — 전체 (도달 가능성은 `tests/volume.test.ts`)
- [ ] 적·인카운터·무공처럼 밸런스에 닿으면 `npm run simulate -- 2000` 전후 비교 (초반 기준선: 생존 중앙값 27일 안팎 · 3일 내 사망 5% 이하 · 30일째 일류)
- [ ] 서술을 실제로 본다: `npm start -- <시드>`로 그 지형까지 가 보거나, 테스트에서 `ctx.narrate`를 불러 출력한다
