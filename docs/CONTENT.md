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

목록형 콘텐츠(`martial-arts`·`regions`·`zones`·`backgrounds`·`realms`·`enemies`·`encounters`·`factions`·`items`·`manuals`·`fortunes`·`dialogue`·`delves`·`landmarks`·`tutorial`)는 둘 중 하나, 또는 둘 다로 둘 수 있다.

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

고수는 `phases`에 기혈 단계별 초식을 적을 수 있다. 단계의 `hpAtMost`는 1~100 사이의 정수이며 큰 값부터 적는다. 적의 현재 기혈 비율이 여러 기준을 충족하면 가장 낮은 단계의 `arts`를 쓰고, 어느 기준에도 닿지 않았으면 기본 `arts`를 쓴다. 단계의 `special`에 `artId`와 1보다 크고 2 이하인 `powerMultiplier`를 지정하면 큰 초식을 한 번 예고한다. 큰 초식의 id는 기본 초식이나 어느 단계의 일반 초식과도 겹칠 수 없다. 표본은 `data/enemies/m15.json`의 `aurora_swordsman`이다.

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
- 무리 전투는 `reinforcements`에 추가 적 id를 1~3개 적는다. 적 번호는 `enemyId`부터 시작해 이 목록 순서로 붙는다.
- 진법은 여러 적이 나오는 전투에 `formation`으로 단다. `name`은 화면에 표시되고, `anchor`는 쓰러지거나 기절하면 진이 깨지는 적의 번호다. `kind`가 `encirclement`면 `powerMultiplier`에 1보다 크고 2 이하인 상대 공격 위력 배율을 적는다. `rotation`이면 적이 번호 순으로 한 명씩 공격하고 나머지는 엄호한다. 이때 `powerMultiplier`는 주인공과 동료의 공격 위력에 적용하는 0과 1 사이의 값이다.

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
- 결과에 쓸 수 있는 것: `effects`, `learnArt`(무공 id), `manual`(`{ "id": 비급 id, "fragments": 수 }`), `item`(아이템 id), `flag`, `combat`(적 id) + `winGoto`, `goto`.
- 선택지 노출 조건 `require`: `silver`·`style`(그 계열 무공을 익혔을 것)·`minVirtue`·`maxVirtue`.
- 연작 기연은 앞 기연의 결과 `flag`를 뒤 기연의 `requiresFlag`로 잇는다.
- 은원 방문 기연은 `relationship`에 `kind`(`favor` 또는 `grudge`)와 `minStrength`를 둔다. 인물이 전해 들은 은원이 강도·지형·위험도 조건을 충족할 때만 열린다. 돌려 쓸 기연은 `once: false`로 둔다. 같은 은원에서는 한 번만 열린다.
- `data/fortunes/relationships.json`의 `{visitor}`는 찾아온 사람, `{origin}`은 은원의 당사자다. 선택 결과에 `combatVisitor: true`를 쓰면 찾아온 인물과 싸우며 `winGoto`로 이야기를 이을 수 있다.

### 3.3.1 대화 화제 (`dialogue`)

`name`은 띄어쓰기 없는 고유한 이름이며 번호는 데이터 순서에서 그 인물에게 해당하는 화제만 세어 붙인다. `factions`를 넣으면 지정한 세력의 인물에게만 보인다. `minRelation`과 선택 필드 `minHonor`를 충족하면 `reply`, 그 밖에는 `guarded`의 변주를 쓴다.

- `rumor`는 최근 강호 소문을 인용한다. 대사에서 `hasRumor`로 소문 유무를 판별할 수 있다.
- `secret`의 `{art}`는 인물의 주무공이며 `{destination}`은 다음 거처 이름이다. 거처가 없으면 빈 문자열을 쓴다.
- `request`의 `request`에는 서신 제목 `title`, 목적지까지의 걸음 수 상한 `range`, 보수 `silver`·`fame`, 변주 `unavailable`·`repeated`를 넣는다. 수락 대사의 `{destination}`은 같은 권역에서 가장 가까운 배달 마을이다. 모든 종류에서 `{name}`과 `relation`·`honor`를 쓸 수 있다.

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

## 4. 끝내기 전 체크리스트

- [ ] `npm run content:index` (파일을 새로 만들거나 지웠을 때)
- [ ] `npm run validate:data` — 스키마·참조·템플릿 문법
- [ ] `npm run content:report` — 도달 불가 0건, 메우려던 경고가 줄었는지
- [ ] `npm run check` — 전체 (도달 가능성은 `tests/volume.test.ts`)
- [ ] 적·인카운터·무공처럼 밸런스에 닿으면 `npm run simulate -- 2000` 전후 비교 (초반 기준선: 생존 중앙값 27일 안팎 · 3일 내 사망 5% 이하 · 30일째 일류)
- [ ] 서술을 실제로 본다: `npm start -- <시드>`로 그 지형까지 가 보거나, 테스트에서 `ctx.narrate`를 불러 출력한다
