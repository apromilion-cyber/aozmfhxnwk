import { z } from 'zod';

const Id = z.string().regex(/^[a-z0-9_]+$/);
/**
 * 서술 한 줄: 템플릿 문자열(core/template.ts 문법) 또는 조건·가중치가 붙은 변주.
 * 조건(when)이 없는 변주가 최소 3개 있어야 한다 (RULES 6.3) — 어떤 상황에서도 고를 문장이 남는다.
 */
const VariantSchema = z.union([
  z.string().min(1),
  z.object({
    text: z.string().min(1),
    when: z.string().min(1).optional(),
    weight: z.number().positive().optional(),
  }),
]);
const Texts = z
  .array(VariantSchema)
  .refine((vs) => vs.filter((v) => typeof v === 'string' || !v.when).length >= 3, {
    message: '조건 없는 변주가 3개 이상 필요합니다 (RULES 6.3)',
  });
export type Texts = z.infer<typeof Texts>;

/** 무공 계열 */
export const MartialStyle = z.enum(['검법', '도법', '권장', '창법', '암기', '신법', '내공']);
export type MartialStyle = z.infer<typeof MartialStyle>;

/** 내공 성질 (M15.3): 심법과 초식의 궁합. 양강↔음유는 상극, 중정은 어디에나 조금씩 어울린다 */
export const Nature = z.enum(['양강', '음유', '중정']);
export type Nature = z.infer<typeof Nature>;

/** 공격에 쓰이지 않는 보조 계열 */
export const PASSIVE_STYLES: readonly MartialStyle[] = ['신법', '내공'];

/** 정/사/마 성향 */
export const Alignment = z.enum(['정파', '사파', '마교', '중립']);

export const StatsSchema = z.object({
  str: z.number().int(), // 근력
  agi: z.number().int(), // 민첩
  con: z.number().int(), // 체질
  wis: z.number().int(), // 오성
});
export type Stats = z.infer<typeof StatsSchema>;

export const MartialArtSchema = z.object({
  id: Id,
  name: z.string().min(1),
  style: MartialStyle,
  alignment: Alignment,
  tier: z.number().int().min(1).max(9), // 1(삼류) ~ 9(절세)
  maxStage: z.number().int().min(1).max(12), // 성(成) 단계
  internalCost: z.number().int().min(0),
  power: z.number().int().min(0),
  description: z.string(),
  /** 다른 계열의 성취가 이 무공의 위력을 높인다 (예: 검법 + 신법 연계) */
  synergy: z.object({ style: MartialStyle, perStage: z.number().min(0) }).optional(),
  /** 적중 시 부가 효과 */
  onHit: z
    .object({
      status: z.enum(['bleed', 'stun', 'injury']),
      chance: z.number().min(0).max(1),
      power: z.number().int().min(1),
    })
    .optional(),
  /** 내공 계열: 수련 시 주화입마 추가 위험 */
  deviationRisk: z.number().min(0).max(1).optional(),
  /** M15.3: 내공 성질. 내공 무공에 있으면 주 심법으로 운용할 수 있고, 초식에 있으면 심법과 궁합을 본다 */
  nature: Nature.optional(),
});
export type MartialArt = z.infer<typeof MartialArtSchema>;

export const Terrain = z.enum(['평야', '산악', '강호', '사막', '밀림', '설원', '도시']);
export type Terrain = z.infer<typeof Terrain>;

export const RegionSchema = z.object({
  id: Id,
  name: z.string().min(1),
  danger: z.number().int().min(0).max(10),
  terrain: Terrain,
  weight: z.number().positive(),
  description: z.string(),
  /** M14: 이 지역이 놓이는 권역 (없으면 어느 권역에나) */
  zone: Id.optional(),
});
export type Region = z.infer<typeof RegionSchema>;

/**
 * 권역 (M14). 강호는 권역 직사각형들을 이어 붙인 한 장의 지도다.
 * 시작 권역(start)은 시작 마을에서 멀수록, 다른 권역은 관문에서 멀수록 위험해진다.
 */
export const ZoneSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string().min(1),
  start: z.boolean().default(false),
  /** 강호 지도 위의 자리 (왼쪽 위 모서리, 칸) */
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(8),
  height: z.number().int().min(8),
  towns: z.number().int().min(1),
  /** 역참·나루 수 (M14.3 먼 길) */
  stations: z.number().int().min(0).default(0),
  ferries: z.number().int().min(0).default(0),
  /** 지형 성향: 고도·습도 노이즈에 더하는 값 */
  terrain: z
    .object({ elevation: z.number().default(0), moisture: z.number().default(0) })
    .default({ elevation: 0, moisture: 0 }),
  /** 시작 권역이 아니면: 관문 곁 위험도 → 가장 먼 곳 위험도 */
  danger: z.tuple([z.number().min(0).max(10), z.number().min(0).max(10)]).default([0, 9]),
  /** 이 권역으로 들어오는 관문의 이름 (시작 권역이 아니면 필요) */
  gate: z.string().min(1).optional(),
});
export type Zone = z.infer<typeof ZoneSchema>;

/** 계승 해금 조건: 지난 생애 중 하나가 모든 항목을 만족하면 열린다 (lives 는 총 생애 수) */
export const UnlockSchema = z.object({
  realm: Id.optional(), // 이 경지 이상에 도달한 생애
  ending: Id.optional(), // 이 엔딩을 맞은 생애
  days: z.number().int().min(0).optional(), // 이만큼 생존한 생애
  sect: z.boolean().optional(), // 문파에 입문했던 생애
  lives: z.number().int().min(1).optional(), // 지금까지의 생애 수
  // M11: 여러 생애에 걸친 조건
  totalDays: z.number().int().min(1).optional(), // 모든 생애의 생존일 합
  endings: z.number().int().min(1).optional(), // 맞아 본 엔딩의 가짓수
  generation: z.number().int().min(2).optional(), // 가문이 이 대(代)까지 이어짐
  sectLives: z.number().int().min(2).optional(), // 같은 문파에 몸담은 생애 수
});
export type Unlock = z.infer<typeof UnlockSchema>;

export const BackgroundSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  statBonus: StatsSchema,
  startingArts: z.array(Id).min(1),
  silver: z.number().int().min(0),
  unlock: UnlockSchema.optional(),
});
export type Background = z.infer<typeof BackgroundSchema>;

/**
 * 돌파 시련 (M15.2): 시련 경지의 문턱을 넘는 폐관수련. 성공률 = 기본 + 깨달음 + 오성(10 기준) +
 * 거듭한 실패 − 내상 (5%~95%). 실패하면 내상을 입고 며칠 동안 다시 시도할 수 없다.
 */
export const BreakthroughSchema = z.object({
  name: z.string().min(1), // 예: 초절정의 벽
  description: z.string().min(1),
  ticks: z.number().int().min(1), // 폐관하는 시간 (시진)
  baseChance: z.number().min(0).max(1),
  perInsight: z.number().min(0), // 깨달음 하나당 성공률
  maxInsight: z.number().int().min(0), // 한 번에 쓰는 깨달음의 상한
  perWis: z.number().min(0), // 오성이 10에서 1 높을 때마다
  retryBonus: z.number().min(0), // 실패를 거듭할 때마다 (벽을 아는 만큼)
  injuryPenalty: z.number().min(0), // 내상 1당 깎이는 성공률
  failInjury: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  cooldownDays: z.number().int().min(0),
  start: Texts,
  success: Texts,
  failure: Texts,
});

export const RealmSchema = z.object({
  id: Id,
  name: z.string().min(1),
  expRequired: z.number().int().min(0),
  statBonus: z.number().int().min(0),
  /** M15: 경험치만으로는 오르지 않고 돌파 시련을 거쳐야 하는 경지 */
  trial: z.boolean().default(false),
  /** M15: 이 경지에서 무공을 원래 상한(maxStage)보다 몇 성 더 익힐 수 있는가 */
  stageBonus: z.number().int().min(0).default(0),
  /** M15.2: 시련 경지의 돌파 시련 (없으면 아직 넘을 길이 알려지지 않은 벽) */
  breakthrough: BreakthroughSchema.optional(),
});
export type Realm = z.infer<typeof RealmSchema>;

export const EnemySchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  stats: StatsSchema,
  hp: z.number().int().positive(),
  internalEnergy: z.number().int().min(0),
  arts: z.array(Id).min(1),
  artStage: z.number().int().min(1).max(12),
  exp: z.number().int().min(0),
  silver: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  factionId: Id.optional(),
  /** 차고 있는 장비 (M10): 실제로 그 장비를 들고 싸우고, 쓰러지면 남긴다 */
  gear: z.array(Id).default([]),
  /** 고수 패턴 (M16.5, `data/patterns.json`) */
  pattern: Id.optional(),
});
export type Enemy = z.infer<typeof EnemySchema>;

export const EffectsSchema = z.object({
  hp: z.number().int().optional(),
  internalEnergy: z.number().int().optional(),
  silver: z.number().int().optional(),
  insight: z.number().int().optional(),
  injury: z.number().int().optional(), // 내상 (+ 악화 / - 치유)
  exp: z.number().int().min(0).optional(), // 무공 수위
  fame: z.number().int().optional(),
  virtue: z.number().int().optional(),
  stats: StatsSchema.partial().optional(), // 영구 자질 변화 (영약 등)
});
export type Effects = z.infer<typeof EffectsSchema>;

/** 서사 무리 전투의 장면: 문파 원수의 복수 · 세력 전쟁 · 산적의 습격 · 패싸움 */
export const StoryTrigger = z.enum(['revenge', 'war', 'raid', 'brawl']);
export type StoryTrigger = z.infer<typeof StoryTrigger>;

const EncounterBase = {
  id: Id,
  minDanger: z.number().int().min(0).max(10),
  maxDanger: z.number().int().min(0).max(10),
  weight: z.number().positive(),
  text: Texts,
  faction: Id.optional(), // 이 세력의 영역에서 더 자주 발생
  terrains: z.array(Terrain).min(1).optional(), // 이 지형에서만 발생 (없으면 어디서나)
  landmark: Id.optional(), // M14.5: 이 명승에서만 발생
};

export const EncounterSchema = z.discriminatedUnion('kind', [
  z.object({
    ...EncounterBase,
    kind: z.literal('combat'),
    enemyId: Id,
    reinforcements: z.array(Id).min(1).max(3).optional(),
    /** M16.4: 무리가 펼치는 진법 (reinforcements 필요) */
    formation: Id.optional(),
    /** 서사 무리 전투: 이 장면에서만 고른다 (무작위 굴림에서 빠진다) */
    triggers: z.array(StoryTrigger).min(1).optional(),
  }),
  z.object({ ...EncounterBase, kind: z.literal('event'), effects: EffectsSchema }),
]);
export type Encounter = z.infer<typeof EncounterSchema>;
export type CombatEncounter = Extract<Encounter, { kind: 'combat' }>;

/**
 * M16.4 적 진법. 진이 살아 있는 동안 적의 타격이 세지고(power), 포위진은 진안이 아닌 자를 감싸고(guard),
 * 차륜진은 한 명씩 번갈아 나서며 쉬는 자가 기혈을 되찾는다(regen). 진안이 쓰러지거나, 진안이 breakStyle
 * 계열에 맞거나, (breakCombo 이면) 협공에 맞으면 진이 깨진다.
 */
export const FormationSchema = z.object({
  id: Id,
  name: z.string().min(1),
  kind: z.enum(['encircle', 'wheel']),
  /** 진안(陣眼)의 자리: 인카운터의 [enemyId, ...reinforcements] 안의 번호 (0부터) */
  eye: z.number().int().min(0).max(3),
  power: z.number().min(1).max(2),
  guard: z.number().min(0.1).max(1).default(1),
  regen: z.number().min(0).max(0.5).default(0),
  breakStyle: MartialStyle.optional(),
  breakCombo: z.boolean().default(false),
  /** 진이 펼쳐질 때: {name} 진 이름, {eye} 진안 */
  announce: Texts,
  /** 깨는 단서 (한 줄, 매번 같은 안내): {eye} 진안, {style} 깨는 계열 */
  clue: z.string().min(1),
  /** 진이 깨질 때: {name} {eye} */
  broken: Texts,
});
export type Formation = z.infer<typeof FormationSchema>;

/**
 * M16.5 고수 패턴. 기혈이 `below` 비율 이하로 떨어지면 다음 단계로 넘어가 쓰는 초식과 위력이 바뀐다.
 * 큰 초식(`big`)은 한 차례 기를 모으며 예고한 뒤에야 펼친다.
 */
export const PatternSchema = z.object({
  id: Id,
  phases: z
    .array(
      z.object({
        below: z.number().gt(0).lt(1),
        /** 이 단계에서 쓰는 초식 (적 arts의 부분집합, 없으면 전부) */
        arts: z.array(Id).min(1).optional(),
        power: z.number().min(1).max(3).default(1),
        /** 단계에 들어설 때: {name} */
        enter: Texts,
      }),
    )
    .min(1)
    .max(3),
  big: z.object({
    art: Id,
    power: z.number().min(1).max(3),
    /** 펼친 뒤 다시 모으기까지 그 적의 차례 수 */
    cooldown: z.number().int().min(2).max(6),
    minPhase: z.number().int().min(0).default(0),
    /** 기를 모을 때: {name} {art} */
    telegraph: Texts,
    /** 펼칠 때: {name} {art} {target} */
    release: Texts,
  }),
});
export type Pattern = z.infer<typeof PatternSchema>;

/**
 * M17.2 은원 사건. 기억이 깊어진 인물이 찾아온다. repay: 보은(은자·깨달음) · revenge: 복수(습격).
 * `minAmount` 같은 종류 기억의 합이 이만큼 이상일 때, `honor` 인물 협의 범위. 서술 변수: name·player·cause
 */
export const BondEventSchema = z.object({
  id: Id,
  kind: z.enum(['repay', 'revenge']),
  minAmount: z.number().int().min(1).max(100),
  honor: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]).optional(),
  text: Texts,
  silver: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
  insight: z.number().int().min(1).optional(),
});
export type BondEvent = z.infer<typeof BondEventSchema>;

/**
 * M17.3 대화 화제: 소문·부탁·비밀. `honor` 인물 협의 범위(맞는 화제가 없으면 그 종류 전체에서).
 * 부탁은 `request`(의뢰 종류), 비밀은 `silver`·`insight`. 서술 변수: name·player
 */
export const TopicSchema = z
  .object({
    id: Id,
    kind: z.enum(['rumor', 'request', 'secret']),
    honor: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]).optional(),
    text: Texts,
    request: z.enum(['delivery', 'bounty']).optional(),
    silver: z.tuple([z.number().int().min(0), z.number().int().min(0)]).optional(),
    insight: z.number().int().min(1).optional(),
  })
  .refine((t) => (t.kind === 'request') === (t.request !== undefined), {
    message: '부탁 화제만 request를 가진다',
  })
  .refine((t) => t.kind === 'secret' || (t.silver === undefined && t.insight === undefined), {
    message: 'silver·insight는 비밀 화제에만',
  });
export type Topic = z.infer<typeof TopicSchema>;

/**
 * M18.2 문파 임무: 문도 `members`명을 `days`일 보낸다. 성공률 = `odds` + 평균 수위 × `balance.sectManage.oddsPerExp`.
 * 성공하면 금고 `silver`, 본산 영향력 `influence`, 문도 수위 `exp`.
 */
export const MissionSchema = z.object({
  id: Id,
  name: z.string().min(1),
  text: z.string().min(1),
  members: z.number().int().min(1),
  days: z.number().int().min(1),
  odds: z.number().min(0).max(1),
  silver: z.number().int().min(0),
  influence: z.number().int().min(0).max(100),
  exp: z.number().int().min(0),
  /** 실패하면 문도마다 이 확률로 죽는다 (없으면 0, 다치기만) */
  risk: z.number().min(0).max(1).optional(),
});
export type Mission = z.infer<typeof MissionSchema>;

/** 문파 시설(2026-12): 본산에 금고 `cost`냥으로 한 번 짓는다. 효과는 지은 시설마다 `balance.sectManage` 수치에 더한다 */
export const FacilitySchema = z.object({
  id: Id,
  name: z.string().min(1),
  text: z.string().min(1),
  cost: z.number().int().min(0),
  effects: z
    .object({
      /** `경영 수련` 수위 더하기 */
      trainExp: z.number().int().min(0).optional(),
      /** 임무 성공률 더하기 (최대 0.95는 그대로) */
      missionOdds: z.number().min(0).max(1).optional(),
      /** 주 정산 수입 더하기(냥) */
      income: z.number().int().min(0).optional(),
      /** 문도 한 명 녹봉 깎기(냥, 0 아래로 안 내려감) */
      wage: z.number().int().min(0).optional(),
      /** 문도 정원 더하기 */
      maxMembers: z.number().int().min(0).optional(),
    })
    .strict(),
});
export type Facility = z.infer<typeof FacilitySchema>;

/** 교역품(2026-12): 나는 권역 `origin`의 마을에서 사서 다른 권역에 비싸게 판다 */
export const GoodSchema = z.object({
  id: Id,
  name: z.string().min(1),
  origin: Id,
  price: z.number().int().positive(),
  description: z.string().min(1),
});
export type Good = z.infer<typeof GoodSchema>;
export type FacilityEffect = keyof Facility['effects'];

/** 인물 원형(2026-12): 인물의 협의가 범위에 들면 시드·id 해시로 하나를 붙인다. 말씨(인사)와 동료 착수금·보수 배율 */
export const ArchetypeSchema = z
  .object({
    id: Id,
    name: z.string().min(1),
    honor: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]),
    wage: z.number().min(0.5).max(2),
    greetFriendly: Texts,
    greetNeutral: Texts,
  })
  .refine((a) => a.honor[0] <= a.honor[1], { message: '협의 범위는 min ≤ max' });
export type Archetype = z.infer<typeof ArchetypeSchema>;

/** M18.4 장기 사건 아크: 두 성향 진영 사이에서 단계별로 진행되는 큰 사건 */
export const ArcStageSchema = z.object({
  name: z.string().min(1),
  days: z.number().int().min(0), // 다음 단계까지 (0 = 그날 끝)
  text: z.string().min(1), // 알림. {a} {b} 진영, resolve 단계는 {winner} {loser}
  relation: z.number().int().optional(), // 두 진영 세력끼리 관계 이동
  power: z.tuple([z.number().int(), z.number().int()]).optional(), // 진영마다 세력값 이동
  war: z.boolean().optional(), // 전쟁이 없으면 두 진영의 가장 강한 세력끼리 전쟁
  resolve: z.number().int().min(0).optional(), // 세력값 합이 큰 진영이 이김, 승 +N 패 −N (마지막 단계만)
  found: Id.optional(), // 이 단계에서 잠든 세력(dormant)을 강호에 세운다 (2026-12-03)
});
export const ArcSchema = z.object({
  id: Id,
  name: z.string().min(1),
  sides: z.tuple([Alignment, Alignment]),
  minDay: z.number().int().min(0),
  chance: z.number().min(0).max(1), // 하루 시작 확률 (시드·날짜 해시)
  stages: z.array(ArcStageSchema).min(1),
  /** M19.4: resolve 단계에서 플레이어 깃발로 고르는 결말 (목록 순서, 처음 맞는 것). 없으면 기본 resolve */
  endings: z
    .array(
      z.object({
        id: Id,
        name: z.string().min(1),
        flag: z.string().min(1),
        winner: z.union([z.literal(0), z.literal(1)]),
        power: z.tuple([z.number().int(), z.number().int()]),
        text: z.string().min(1), // 알림. {a} {b} {player}
        chronicle: z.string().min(1), // 연표 줄. {player}
      }),
    )
    .optional(),
});
export type Arc = z.infer<typeof ArcSchema>;
export type ArcStage = z.infer<typeof ArcStageSchema>;

export const FactionSchema = z.object({
  id: Id,
  name: z.string().min(1),
  alignment: Alignment,
  kind: z.enum(['sect', 'bandits', 'cult', 'government', 'merchant']),
  hqName: z.string().min(1),
  hqTerrain: z.array(Terrain).min(1), // '도시' 면 마을 하나를 본거지로 삼는다
  hqNear: z.number().positive().optional(), // 본산을 시작 마을에서 이 거리 안에 (M11 가문의 문파)
  dormant: z.boolean().optional(), // 처음엔 강호에 없고 아크 단계의 found 로만 일어선다 (2026-12-03)
  zone: Id.optional(), // M14: 본거지를 둘 권역 (그 권역이 없으면 시작 권역)
  power: z.number().positive(),
  aggression: z.number().min(0).max(1),
  memberTitle: z.string().min(1),
  arts: z.array(Id).min(1),
  members: z.number().int().min(0),
  relations: z.record(z.string(), z.number().min(-100).max(100)),
  /** 직위 이름 (낮은 순). 입문 가능한 문파만 */
  ranks: z.array(z.string().min(1)),
  /** 입문 조건. 없으면 입문할 수 없다 */
  join: z
    .object({
      minRep: z.number().int(),
      minVirtue: z.number().int().optional(),
      maxVirtue: z.number().int().optional(),
    })
    .optional(),
  /** 본산에서 공적을 바쳐 배울 수 있는 무공 */
  teachings: z.array(
    z.object({ artId: Id, rank: z.number().int().min(0), merit: z.number().int().min(0) }),
  ),
});
export type Faction = z.infer<typeof FactionSchema>;

export const NamesSchema = z.object({
  surnames: z.array(z.string().min(1)).min(5),
  given: z.array(z.string().min(1)).min(5),
  townPrefix: z.array(z.string().min(1)).min(5),
  townSuffix: z.array(z.string().min(1)).min(3),
  townKind: z.array(z.string().min(1)).min(1),
  sectPrefix: z.array(z.string().min(1)).min(5), // M11: 창파한 문파 이름
  sectSuffix: z.array(z.string().min(1)).min(3),
  /** M15.5 자창무공 이름: 머리 + 몸 + 계열별 꼬리 */
  artPrefix: z.array(z.string().min(1)).min(8),
  artCore: z.array(z.string().min(1)).min(8),
  artSuffix: z.record(z.string(), z.array(z.string().min(1)).min(2)), // 키: 무공 계열
});
export type Names = z.infer<typeof NamesSchema>;

export const ItemKind = z.enum(['consumable', 'weapon', 'armor', 'trinket']);
export type ItemKind = z.infer<typeof ItemKind>;
export const GEAR_SLOTS = ['weapon', 'armor', 'trinket'] as const;
export type GearSlot = (typeof GEAR_SLOTS)[number];

/** 장비의 착용 효과. 무기는 style 이 같은 초식에만 damage 가 붙는다 (style 이 없으면 모든 초식). */
export const GearSchema = z.object({
  style: MartialStyle.optional(),
  damage: z.number().int().min(0).optional(), // 초식 위력에 더하는 고정 피해
  armor: z.number().int().min(0).optional(), // 받는 피해에서 빼는 고정값
  evasion: z.number().min(0).max(0.2).optional(), // 회피 보정
  internal: z.number().int().min(0).optional(), // 내력 그릇
  stats: StatsSchema.partial().optional(), // 착용 중 자질 보정
});
export type Gear = z.infer<typeof GearSchema>;

export const ItemSchema = z
  .object({
    id: Id,
    name: z.string().min(1),
    kind: ItemKind.default('consumable'),
    tier: z.number().int().min(1).max(5).default(1), // 장비 등급 (전리품·진열 기준)
    price: z.number().int().positive(),
    shop: z.boolean().default(true), // false = 전리품·기연으로만 얻는다
    description: z.string(),
    effects: EffectsSchema.default({}),
    gear: GearSchema.optional(),
  })
  .refine((it) => (it.kind === 'consumable') === !it.gear, {
    message: '소모품은 gear 가 없고, 장비는 gear 가 있어야 한다',
  });
export type Item = z.infer<typeof ItemSchema>;

/** 비급: 단편을 모두 모아 해독하면 무공을 얻는다 */
export const ManualSchema = z.object({
  id: Id,
  name: z.string().min(1),
  artId: Id,
  fragments: z.number().int().min(1).max(6),
  difficulty: z.number().int().min(1), // 해독에 필요한 진척도
  price: z.number().int().min(0), // 서책 노점 단편 1장 가격 (0 = 팔지 않음)
  description: z.string(),
});
export type Manual = z.infer<typeof ManualSchema>;

/** 기연의 결과 */
export const OutcomeSchema = z.object({
  text: z.string().min(1),
  effects: EffectsSchema.optional(),
  learnArt: Id.optional(),
  manual: z.object({ id: Id, fragments: z.number().int().min(1) }).optional(),
  item: Id.optional(),
  flag: z.string().min(1).optional(),
  combat: Id.optional(), // 적 id. 이기면 winGoto 로 이어진다
  winGoto: z.string().optional(),
  goto: z.string().optional(),
  /** 지금 막힌 벽이 이 시련 경지면 넘는다 (아니면 아무 일 없음) */
  breakWall: Id.optional(),
});
export type Outcome = z.infer<typeof OutcomeSchema>;

const StatKey = z.enum(['str', 'agi', 'con', 'wis']);

export const ChoiceSchema = z.object({
  label: z.string().min(1),
  /** 선택지 노출 조건 */
  require: z
    .object({
      silver: z.number().int().min(0).optional(),
      style: MartialStyle.optional(), // 이 계열 무공을 익혔을 것
      minVirtue: z.number().int().optional(),
      maxVirtue: z.number().int().optional(),
    })
    .optional(),
  /** 자질 판정. 없으면 항상 success */
  check: z.object({ stat: StatKey, difficulty: z.number().int() }).optional(),
  success: OutcomeSchema,
  failure: OutcomeSchema.optional(),
  /** M19.4: 고르기 전에 보이는 결과 암시 (사가 기연은 필수) */
  hint: z.string().min(1).optional(),
});
export type Choice = z.infer<typeof ChoiceSchema>;

export const FortuneNodeSchema = z.object({
  text: z.string().min(1),
  choices: z.array(ChoiceSchema).min(1),
});

export const FortuneSchema = z.object({
  id: Id,
  name: z.string().min(1),
  terrains: z.array(Terrain).min(1),
  minDanger: z.number().int().min(0).max(10),
  weight: z.number().positive(),
  once: z.boolean(),
  requiresFlag: z.string().optional(),
  forbidsFlag: z.string().optional(),
  /** M14.5: 이 명승에 닿았을 때만 일어난다 (지형·위험도 조건은 보지 않는다) */
  landmark: Id.optional(),
  /** M19.4: 이 아크의 이 단계 동안 이동하면 한 번 일어난다 (무작위 후보에서 빠진다) */
  saga: z.object({ arc: Id, stage: z.number().int().min(0) }).optional(),
  /** 이 시련 경지의 벽에 막혀 있을 때만 일어난다 (관문 기연·비무) */
  wall: Id.optional(),
  intro: Texts,
  start: z.string(),
  nodes: z.record(z.string(), FortuneNodeSchema),
});
export type Fortune = z.infer<typeof FortuneSchema>;

// ── M14.5: 명승 (이름이 정해진 고정 장소) ──
export const LandmarkSchema = z.object({
  id: Id,
  name: z.string().min(1),
  zone: Id.optional(),
  terrains: z.array(Terrain).min(1),
  minDanger: z.number().int().min(0).max(10),
  /** 명승에 섰을 때의 서술 (고유 변주 3개 이상) */
  description: Texts,
  /** 강호에 도는 소문: {name} 명승 · {zone} 권역 · {where} 좌표 */
  rumors: Texts,
  /** 처음 닿았을 때 얻는 것 (깨달음 등) */
  visit: EffectsSchema.optional(),
});
export type Landmark = z.infer<typeof LandmarkSchema>;

// ── M14.4: 비경 (방 여러 개로 된 탐색 장소) ──
export const DELVE_ROOM_KINDS = [
  'entrance',
  'passage',
  'fork',
  'trap',
  'treasure',
  'guardian',
] as const;

/** 보물 방의 보상 (기연 결과에서 싸움·이동을 뺀 것) */
export const DelveRewardSchema = OutcomeSchema.pick({
  text: true,
  effects: true,
  learnArt: true,
  manual: true,
  item: true,
});

export const DelveRoomSchema = z.object({
  kind: z.enum(DELVE_ROOM_KINDS),
  name: z.string().min(1),
  /** 방에 들어설 때의 서술 (변주 3개 이상) */
  text: Texts,
  exits: z.array(z.object({ to: Id, label: z.string().min(1) })).default([]),
  /** trap: 자질 판정. 실패하면 effects (피해는 쓰러뜨릴 뿐 죽이지 않는다) */
  trap: z
    .object({
      stat: StatKey,
      difficulty: z.number().int(),
      success: z.string().min(1),
      failure: z.string().min(1),
      effects: EffectsSchema,
    })
    .optional(),
  treasure: DelveRewardSchema.optional(),
  guardian: Id.optional(), // 적 id
  /** 이 방의 보물을 거두면 비경을 정복한 것으로 친다 */
  final: z.boolean().default(false),
});
export type DelveRoom = z.infer<typeof DelveRoomSchema>;

export const DelveSchema = z.object({
  id: Id,
  name: z.string().min(1),
  /** 놓일 권역 (없거나 그 권역이 없으면 시작 권역) */
  zone: Id.optional(),
  terrains: z.array(Terrain).min(1),
  minDanger: z.number().int().min(0).max(10),
  /** 입구에서 보이는 모습 */
  description: z.string().min(1),
  start: Id,
  rooms: z.record(Id, DelveRoomSchema),
});
export type Delve = z.infer<typeof DelveSchema>;

export const WorldTextSchema = z.object({
  /** 하루의 시진 이름 (tick % ticksPerDay 번째) */
  hours: z.array(z.string().min(1)).min(1),
  clash: Texts,
  duel: Texts,
  npcDeath: Texts,
  playerKill: Texts,
  factionGrow: Texts,
  greetFriendly: Texts,
  greetNeutral: Texts,
  greetHostile: Texts,
  topicRefuse: Texts,
  // M17.4: 혼인과 자녀
  married: Texts,
  childBorn: Texts,
  childName: Texts,
  // M17.5: 제자
  discipleTaken: Texts,
  discipleLesson: Texts,
  discipleLegend: Texts,
  discipleEstranged: Texts,
  npcAmbush: Texts,
  companionJoined: Texts,
  companionLeft: Texts,
  companionBetrayed: Texts,
  companionFell: Texts,
  noRumor: Texts,
  // M9: 강호의 사건
  warStart: Texts,
  warEnd: Texts,
  alliance: Texts,
  fall: Texts,
  succession: Texts,
  tourneyNotice: Texts,
  tourneyOpen: Texts,
  tourneyWinner: Texts,
  tourneyPlayer: Texts,
  hearsay: Texts,
  // M10: 인연
  masterAccept: Texts,
  masterLesson: Texts,
  masterSecret: Texts,
  masterAvenged: Texts,
  masterDeath: Texts,
  graveFoe: Texts,
  familySect: Texts, // M11: 가문의 문파 소문 ({sect}·{founder}·{where})
  chronicleRumor: Texts, // M19.3: 이어 온 강호 첫날의 연표 소문 ({year}·{ago}·{text})
  chronicleTalk: Texts, // M19.3: 대화 소문의 옛일 ({name}·{year}·{ago}·{text})
  revengeDone: Texts,
  // 서사 무리 전투: 처음 몰려올 때의 이유 ({faction} 세력 이름, {name} 앞장선 인물)
  groupRevenge: Texts,
  groupWarGuard: Texts,
  groupWarPatrol: Texts,
  groupRaid: Texts,
  groupBrawl: Texts,
});
export type WorldText = z.infer<typeof WorldTextSchema>;

export const BalanceSchema = z.object({
  statRoll: z.object({ min: z.number().int(), max: z.number().int() }),
  baseHp: z.number(),
  hpPerCon: z.number(),
  baseInternal: z.number(),
  internalPerWis: z.number(),
  internalPerArtStage: z.number(),
  companionsEnabled: z.boolean(),
  /** M16.4 협공: 동료가 같은 적을 먼저 치고, 한 명이라도 맞히면 주인공의 초식 위력이 bonus 배 */
  combo: z.object({
    bonus: z.number().min(1).max(3),
    internalCost: z.number().int().min(0),
  }),
  /** 서사 무리 전투: 끄면 모든 장면이 1:1. raidChance 산적의 습격이 무리가 될 확률, maxFoes 적 최대 수 */
  storyGroups: z.object({
    enabled: z.boolean(),
    raidChance: z.number().min(0).max(1),
    maxFoes: z.number().int().min(1).max(4),
  }),
  /** M17.2 은원: 방문 확률, 처치 기준량과 관계별 전파 배율, 대화 은혜, 관계 상한·혈육 확률 */
  bonds: z.object({
    visitChance: z.number().min(0).max(1),
    killBase: z.number().int().min(1).max(100),
    kin: z.number().min(0).max(1),
    friend: z.number().min(0).max(1),
    enemy: z.number().min(0).max(1),
    talkFavor: z.number().int().min(1).max(100),
    maxTies: z.number().int().min(1).max(8),
    kinChance: z.number().min(0).max(1),
  }),
  /** M17.3 대화: 부탁·비밀에 필요한 관계, 부탁을 들어주면 남는 은혜 */
  talk: z.object({
    requestRelation: z.number().int().min(-100).max(100),
    secretRelation: z.number().int().min(-100).max(100),
    requestFavor: z.number().int().min(1).max(100),
  }),
  /** M17.4: 혼인(관계·예물)과 자녀(혼인 뒤 childEvery일마다, 최대 maxChildren) */
  family: z.object({
    marryRelation: z.number().int().min(-100).max(100),
    marrySilver: z.number().int().min(0),
    childEvery: z.number().int().min(1),
    maxChildren: z.number().int().min(0),
  }),
  /** M18.1: 창파 이끌기 — 본산 마을의 첫 영향력 */
  sectLead: z.object({ startInfluence: z.number().int().min(0).max(100) }),
  /** M19.1 연대기: 새 강호의 해, 이어 가는 강호가 건너뛰는 해 */
  chronicle: z.object({
    startYear: z.number().int(),
    gapYears: z.number().int().min(1),
    powerSwing: z.number().int().min(0),
    leaderChance: z.number().min(0).max(1),
    deathChance: z.number().min(0).max(1),
    expPerYear: z.number().int().min(0),
  }),
  /** M18.2: 문파 경영 — 모집·수련·임무·주 정산 */
  sectManage: z.object({
    recruitCost: z.number().int().min(0),
    maxMembers: z.number().int().min(1),
    startLoyalty: z.number().int().min(1).max(100),
    trainCost: z.number().int().min(0),
    trainExp: z.number().int().min(0),
    oddsPerExp: z.number().min(0),
    successLoyalty: z.number().int().min(0),
    failLoyalty: z.number().int().min(0),
    settleEvery: z.number().int().min(1),
    incomePerInfluence: z.number().min(0),
    wage: z.number().int().min(0),
    paidLoyalty: z.number().int().min(0),
    unpaidLoyalty: z.number().int().min(0),
    /** 임무 실패에서 살아남은 문도가 다칠 확률·쉬는 날 */
    injuryChance: z.number().min(0).max(1),
    injuryDays: z.number().int().min(0),
    /** `경영 인출` 한 번에 문도 모두 충성 −N */
    withdrawLoyalty: z.number().int().min(0),
    /** `경영 수제자`로 강호 인물이 될 수 있는 문도 수 */
    maxChiefs: z.number().int().min(0),
    /** 충성 0으로 떠난 수제자가 품는 원한 */
    chiefGrudge: z.number().int().min(1).max(100),
  }),
  /** M18.5 지휘 전쟁 (sect-war.ts) */
  sectWar: z.object({
    chance: z.number().min(0).max(1),
    minDays: z.number().int().min(0),
    cooldown: z.number().int().min(0),
    days: z.number().int().min(1),
    memberBase: z.number().min(0),
    strengthPerExp: z.number().min(0),
    enemyScale: z.number().min(0),
    casualty: z.number().min(0).max(1),
    winInfluence: z.number().int().min(0).max(100),
    loseInfluence: z.number().int().min(0).max(100),
    powerLoss: z.number().int().min(0),
    warExp: z.number().int().min(0),
    duelScore: z.number().min(0),
    /** 아크 결말: 내 문파 진영이 이기면 본산 영향력 +, 지면 − */
    arcInfluence: z.number().int().min(0).max(100),
    /** `경영 선전포고`: 내가 거는 전쟁의 금고 비용 */
    declareCost: z.number().int().min(0),
  }),
  /** M18.3: 상단 길 끊김·물가 배율(퍼센트)·문파 영향력 */
  trade: z.object({
    cutChance: z.number().min(0).max(1),
    cutDays: z.number().int().min(1),
    cutPrice: z.number().int().min(0),
    warPrice: z.number().int().min(0),
    marketSwing: z.number().int().min(0),
    influencePrice: z.number().min(0),
    influencePriceMax: z.number().int().min(0),
    questInfluence: z.number().int().min(0),
    guardInfluence: z.number().int().min(0),
    raidSilver: z.number().int().min(0),
  }),
  /** 교역품(2026-12): 짐 한도, 파는 값 배율(같은·다른 권역), 짐 값에 따른 습격 배율 */
  goods: z.object({
    maxCargo: z.number().int().min(1),
    sameZoneSell: z.number().min(0),
    farSell: z.number().min(0),
    riskPerSilver: z.number().min(0),
    riskMax: z.number().min(1),
    /** 판매가 하락(2026-12-02): 같은 마을에 판 한 짐마다 −%, 최대 −%, 하루 회복 짐 수 */
    glutPerUnit: z.number().min(0),
    glutMax: z.number().min(0).max(100),
    glutRecover: z.number().min(0),
  }),
  /** M17.5: 제자 들이기(경지·관계·수)와 가르침, 다음 생애의 제자 관계 */
  disciples: z.object({
    minRealm: z.number().int().min(0),
    takeRelation: z.number().int().min(-100).max(100),
    max: z.number().int().min(0),
    lessonExp: z.number().int().min(0),
    lessonRelation: z.number().int().min(0),
    lessonInsight: z.number().int().min(0),
    heirRelation: z.number().int().min(-100).max(100),
    /** 원수가 된 제자(2026-12-03): 협의·정사가 이만큼 뚜렷이 반대면 갈라짐, 다음 생애의 관계·원한 */
    estrangeHonor: z.number().min(0).max(1),
    estrangedRelation: z.number().int().min(-100).max(0),
    estrangedGrudge: z.number().int().min(1).max(100),
  }),
  companions: z.object({
    minRelation: z.number().int().min(0).max(100),
    minFactionRep: z.number().int().min(0).max(100),
    opposedVirtue: z.number().int().min(1).max(100),
    opposedHonor: z.number().positive().max(1),
    hireFee: z.number().int().min(0),
    dailyWage: z.number().int().min(0),
    startingLoyalty: z.number().int().min(1).max(100),
    dailyRecovery: z.number().int().min(0).max(100),
    unpaidLoss: z.number().int().min(1).max(100),
    conflictLoss: z.number().int().min(1).max(100),
  }),
  encounterBaseChance: z.number().min(0).max(1),
  encounterPerDanger: z.number().min(0).max(1),
  ambushPerDangerOnRest: z.number().min(0).max(1),
  restTicks: z.number().int().positive(),
  restHealRatio: z.number().min(0).max(1),
  restInternalRatio: z.number().min(0).max(1),
  trainTicks: z.number().int().positive(),
  trainBaseExp: z.number(),
  trainRealmExp: z.number().int().min(0), // 수련 한 번에 오르는 무공 수위 (경지)
  trainExpPerWis: z.number(),
  combatArtExp: z.number(),
  artExpPerStage: z.number().positive(),
  insightToArtExp: z.number(),
  baseHitChance: z.number(),
  hitPerAgiDiff: z.number(),
  evasionPerAgilityArtStage: z.number(),
  minHitChance: z.number().min(0).max(1),
  maxHitChance: z.number().min(0).max(1),
  artStageDamageBonus: z.number(),
  damageVariance: z.number().min(0).max(1),
  defenseReductionPerCon: z.number(),
  defendDamageMultiplier: z.number().min(0).max(1),
  defendInternalRegen: z.number().int(),
  fleeBaseChance: z.number(),
  fleePerAgiDiff: z.number(),
  critChance: z.number().min(0).max(1),
  critMultiplier: z.number().min(1),
  ticksPerDay: z.number().int().positive(),
  siteMinDistance: z.number().int().min(1),
  revealRadius: z.number().int().min(0),
  roadEncounterMultiplier: z.number().min(0),
  territoryEncounterBoost: z.number().min(1),
  innPrice: z.number().int().min(0),
  rumorPrice: z.number().int().min(0),
  npcCount: z.number().int().min(0),
  maxRumors: z.number().int().min(1),
  questBoardSize: z.number().int().min(0),
  maxActiveQuests: z.number().int().min(1),
  questRefreshDays: z.number().int().min(1),
  clashChance: z.number().min(0).max(1),
  duelChance: z.number().min(0).max(1),
  duelDeathChance: z.number().min(0).max(1),
  npcHostileRepThreshold: z.number(),
  npcAmbushChance: z.number().min(0).max(1),
  npcTrainExpPerDay: z.number().min(0),
  factionGrowthPerDay: z.number(),
  factionMaxPower: z.number().positive(),
  factionMinPower: z.number().positive(),
  territoryRadius: z.number().positive(),
  territoryMinInfluence: z.number().min(0),
  // M3: 상성·상태이상
  counterMultiplier: z.number().min(1),
  counteredMultiplier: z.number().min(0).max(1),
  bleedRounds: z.number().int().min(1),
  passiveTierWeight: z.number().min(0),
  // M3: 내상·주화입마
  injuryMax: z.number().int().positive(),
  injuryInternalPenalty: z.number().min(0).max(1), // 내상 1당 최대 내력 감소 비율 (injuryMax 기준)
  injuryWarn: z.number().int().min(0),
  restInjuryHeal: z.number().int().min(0),
  innInjuryHeal: z.number().int().min(0),
  deviationBaseChance: z.number().min(0).max(1),
  deviationPerInjury: z.number().min(0),
  deviationPerInsight: z.number().min(0),
  deviationInjury: z.tuple([z.number().int(), z.number().int()]),
  // M3: 비급
  decodeBaseProgress: z.number().min(0),
  decodeProgressPerWis: z.number().min(0),
  forgeryNoticePerWis: z.number().min(0).max(1),
  forgeryInjury: z.number().int().min(0),
  bookstallForgeryChance: z.number().min(0).max(1),
  bookstallSize: z.number().int().min(0),
  appraisePrice: z.number().int().min(0),
  npcFragmentDropChance: z.number().min(0).max(1),
  // M3: 기연
  fortuneChance: z.number().min(0).max(1),
  checkBase: z.number().min(0).max(1),
  checkPerPoint: z.number().min(0),
  // M3: 문파
  sectRankMerit: z.array(z.number().int().min(0)).min(1),
  sectTaskDays: z.number().int().min(1),
  sectTaskMerit: z.number().int().min(0),
  sectKillMerit: z.number().int().min(0),
  sectVirtueSlack: z.number().int().min(0),
  sectExpelRep: z.number().int(),
  // M4: 계승
  legacyPerDay: z.number().min(0),
  legacyPerRealm: z.number().min(0), // 경지 단계당
  legacyPerFame: z.number().min(0), // 명성·악명 1당
  legacyPerKill: z.number().min(0),
  rememberCostPerTier: z.number().int().min(0), // 전생 기억 무공 비용 (품계당)
  rememberMaxArts: z.number().int().min(0),
  heirSilverRatio: z.number().min(0).max(1),
  heirSilverCap: z.number().int().min(0),
  heirFameRatio: z.number().min(0).max(1),
  legacyExpRatio: z.number().min(0).max(1), // 사슬 길: 직전 생애 수위 중 물려받는 비율
  legendMax: z.number().int().min(0), // 다음 생에 전해지는 전설 수
  graveFragments: z.number().int().min(0),
  graveSilver: z.number().int().min(0),
  sectGateRep: z.number().int(),
  altStartMaxDanger: z.number().min(0), // 대안 시작 마을 주변 평균 위험도 상한
  tutorialDanger: z.number().min(0), // 이 위험도 이상인 곳에 서면 위험 안내
  tutorialLowHp: z.number().min(0).max(1), // 기혈이 최대치의 이 비율 이하면 회복 안내
  // M7: 장비
  shopGearCount: z.number().int().min(0), // 상점에 한 번에 진열되는 장비 수
  shopMaxTier: z.number().int().min(1).max(5), // 상점에서 파는 장비 등급 상한
  sellRatio: z.number().min(0).max(1), // 되팔 때 받는 값 (정가 대비)
  gearDropChance: z.number().min(0).max(1), // 적이 장비를 남길 확률
  gearDropChanceNpc: z.number().min(0).max(1), // 이름난 무인이 장비를 남길 확률
  // M8: 공정성
  realmSafeDanger: z.array(z.number().int().min(0).max(20)).min(1), // 경지별로 감당할 만한 지역 위험도 (경지 순, 10을 넘으면 어디든 감당한다)
  dangerRecklessMargin: z.number().int().min(1), // 감당할 만한 위험도를 이만큼 넘으면 "무모함"
  // M9: 강호의 사건
  eventKeep: z.number().int().min(1), // 상태에 남겨 두는 사건 기록 수
  warRelation: z.number().int(), // 관계가 이 이하인 두 세력은 전쟁을 벌일 수 있다
  warChance: z.number().min(0).max(1), // 적대 세력 쌍마다 하루에 전쟁이 터질 확률 (호전성 배율)
  warDays: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
  warAttrition: z.number().min(0), // 전쟁 중 양쪽 세력이 하루에 잃는 세력값
  warLoss: z.number().min(0), // 패전 세력이 잃는 세력값
  warWinGain: z.number().min(0),
  warQuestScore: z.number().min(0), // 전쟁 의뢰 하나가 전황에 보태는 값
  fallPower: z.number().min(0), // 패전 뒤 세력값이 이 이하면 멸문
  fallMemberLoss: z.number().min(0).max(1), // 멸문 때 죽는 문도 비율
  allyRelation: z.number().int(), // 전쟁 당사자와 관계가 이 이상이면 동맹으로 참전할 수 있다
  successionChance: z.number().min(0).max(1), // 세력마다 하루에 장문인이 바뀔 확률
  successionShift: z.number().int().min(0), // 새 장문인이 다른 세력과의 관계를 흔드는 폭
  tournamentFirstDay: z.number().int().min(1), // 첫 무림대회가 열리는 날 (0부터)
  tournamentInterval: z.number().int().min(1),
  tournamentNotice: z.number().int().min(0), // 며칠 전에 알리는지
  tournamentFame: z.array(z.number().int().min(0)).min(1), // 라운드별 승리 명성 (길이 = 라운드 수)
  tournamentSilver: z.array(z.number().int().min(0)).min(1),
  rumorDailyCap: z.number().int().min(1), // 하루에 남는 소문 수 (중요한 것부터)
  seasonDays: z.number().int().min(1), // 계절 하나의 길이
  contractInfamy: z.number().int().min(0), // 흑도 청부 완수 시 악명
  /** 경지별(인덱스) NPC 가 자리마다 장비를 찰 확률 */
  npcGearChance: z.object({
    weapon: z.array(z.number().min(0).max(1)),
    armor: z.array(z.number().min(0).max(1)),
    trinket: z.array(z.number().min(0).max(1)),
  }),
  /** M15.5 자창무공: 필요한 경지(인덱스) · 깨달음 · 시간(시진) · 한 생애에 만들 수 있는 수 · 계승 기록에 남기는 수 */
  create: z.object({
    minRealm: z.number().int().min(0),
    insight: z.number().int().min(0),
    ticks: z.number().int().min(1),
    perLife: z.number().int().min(1),
    keep: z.number().int().min(1),
  }),
  /** M15.4 깨달음 출처: 위태로운·감당할 수 없는 상대를 이김 · 비급 해독을 마침 */
  insightGain: z.object({
    combatDangerous: z.number().int().min(0),
    combatDeadly: z.number().int().min(0),
    manualDone: z.number().int().min(0),
  }),
  /** M15.3 심법 궁합: 같은 성질 · 중정이 낀 짝 · 상극(양강↔음유)의 위력 배율 증감, 상극 초식을 펼칠 때 내상 */
  heart: z.object({
    match: z.number().min(0),
    balanced: z.number().min(0),
    clash: z.number().min(0).max(1),
    clashInjuryChance: z.number().min(0).max(1),
    clashInjury: z.number().int().min(0),
  }),
  /** M15: 강호의 인물이 닿는 최고 경지 (인덱스). 돌파 시련을 겪지 않으므로 고수 원형(M15.6)으로만 넘어선다 */
  npcRealmCap: z.number().int().min(0),
  npcGearMaxTier: z.number().int().min(1).max(5), // NPC 가 차는 장비의 최고 등급 (명품은 기연 몫)
  npcGearDrop: z.number().min(0).max(1), // 쓰러뜨린 인물의 장비가 온전히 남을 확률 (자리마다)
  masterFactionRelation: z.number().int().min(0), // ◆A: 문파 사람이 스승이 되려면 더 쌓아야 할 친분
  masterRelation: z.number().int().min(-100).max(100), // 사사를 청할 수 있는 관계
  masterLessonTicks: z.number().int().min(1), // 사부의 가르침에 드는 시간
  masterLessonDays: z.number().int().min(1), // 가르침 사이의 날수
  masterLessonArtExp: z.number().int().min(0), // 가르침 한 번의 무공 숙련
  masterLessonInsight: z.number().int().min(0),
  masterAvengeFame: z.number().int().min(0), // 사부의 원수를 갚은 명성
  revengeFame: z.number().int().min(0), // 전생의 원수를 갚은 명성
  waypointTowns: z.number().int().min(0), // M11: 시작 마을 둘레에 서로 다른 방향으로 놓는 길목 마을 수
  waypointMin: z.number().min(1), // 시작 마을로부터의 거리 (유클리드)
  waypointMax: z.number().min(1),
  familySectPower: z.number().positive(), // M11: 가문 문파의 기본 세력
  familySectPowerPerRealm: z.number().min(0), // 개파조사의 경지 단계당
  familySectMembers: z.number().int().min(0),
  familySectHeirRep: z.number().int().min(0), // 가문을 이은 후손의 시작 평판
  familySectHqNear: z.number().positive(), // 가문 문파의 본산은 시작 마을에서 이 거리 안에
  delveEscapeTicks: z.number().int().min(0), // M14.4 비경 중간 탈출에 드는 시간
  landmarkFortuneChance: z.number().min(0).max(1), // M14.5 명승에 닿을 때 이어진 기연이 일어날 확률
  landmarkRumorDays: z.number().int().min(1), // M14.5 며칠마다 명승 소문이 도는가
  farNpcStride: z.number().int().min(1), // M14.6 다른 권역의 인물은 며칠에 한 번 몰아서 움직인다
  /** M14.3 먼 길: 말·배의 속도(시진당 칸), 칸당 삯, 길 위의 일 확률(하루치 기본 + 평균 위험도당, 상한) */
  travel: z.object({
    horseSpeed: z.number().positive(),
    boatSpeed: z.number().positive(),
    horseFare: z.number().min(0),
    boatFare: z.number().min(0),
    incidentBase: z.number().min(0).max(1),
    incidentPerDanger: z.number().min(0),
    incidentMax: z.number().min(0).max(1),
  }),
});
export type Balance = z.infer<typeof BalanceSchema>;

export const NarrationSchema = z.object({
  playerHit: Texts,
  playerCrit: Texts,
  playerMiss: Texts,
  enemyHit: Texts,
  enemyCrit: Texts,
  enemyMiss: Texts,
  groupHit: Texts,
  groupMiss: Texts,
  groupDefeat: Texts,
  comboStrike: Texts, // M16.4 협공: {allies} 함께 친 동료들, {target}, {art}
  chargeBroken: Texts, // M16.5 기를 모으던 {target}이 기절해 큰 초식이 끊길 때
  defend: Texts,
  fleeSuccess: Texts,
  fleeFail: Texts,
  victory: Texts,
  death: Texts,
  counter: Texts, // 상대 자세의 상극을 찔렀을 때
  countered: Texts, // 상대 자세에 막혔을 때
  bleed: Texts,
  stun: Texts,
  stunned: Texts,
  injuryInflicted: Texts,
  qiDeviation: Texts,
  gearDrop: Texts, // 전리품으로 장비를 얻었을 때
  gearTaken: Texts, // 쓰러뜨린 인물이 차고 있던 장비를 거둘 때
  // M14.3 먼 길: {dest} 행선지, {fare} 삯
  travelHorse: Texts,
  travelBoat: Texts,
  travelAmbushRoad: Texts, // 말길 위에서 일이 생겨 내릴 때
  travelAmbushRiver: Texts, // 뱃길 위에서 일이 생겨 내릴 때
  zoneBorder: Texts, // 걸어서 권역 경계를 넘을 때: {zone}
  // M14.4 비경: {name} 비경 이름
  delveEnter: Texts,
  delveEscape: Texts,
  delveClear: Texts,
});
export type Narration = z.infer<typeof NarrationSchema>;

// ── M4: 계승 ──
const Variants = z.array(z.string().min(1)).min(3); // RULES 6.3: 변주 3개 이상

export const EndingSchema = z.object({
  id: Id,
  name: z.string().min(1),
  /** death: 사망 시 · retire: 은거 명령 · found: 창파 명령 */
  trigger: z.enum(['death', 'retire', 'found']),
  priority: z.number().int(), // 같은 trigger 중 조건을 만족하는 가장 높은 것
  require: z.object({
    minRealm: Id.optional(),
    minFame: z.number().int().optional(),
    minInfamy: z.number().int().optional(),
    minVirtue: z.number().int().optional(),
    maxVirtue: z.number().int().optional(),
    minSilver: z.number().int().optional(),
    minDays: z.number().int().optional(),
    maxFame: z.number().int().optional(), // M19.5: 이름 없이 (세외고인)
    rep: z.object({ faction: Id, min: z.number().int() }).optional(), // M19.5: 세력 평판
  }),
  bonus: z.number().int().min(0), // 계승 포인트 가산
  multiplier: z.number().positive(),
  text: Variants,
  legend: Variants, // 다음 생애의 강호에 전해지는 전설
});
export type Ending = z.infer<typeof EndingSchema>;

export const PerkSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  cost: z.number().int().min(0),
  unlock: UnlockSchema.optional(),
  effect: z.object({
    stats: StatsSchema.optional(),
    silver: z.number().int().min(0).optional(),
    insight: z.number().int().min(0).optional(),
    exp: z.number().int().min(0).optional(),
    items: z.array(Id).optional(),
  }),
});
export type Perk = z.infer<typeof PerkSchema>;

export const ModifierSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  unlock: UnlockSchema.optional(),
  pointMultiplier: z.number().min(1),
  foeScale: z.number().positive(),
  encounterMultiplier: z.number().positive(),
  startSilverMultiplier: z.number().min(0),
});
export type Modifier = z.infer<typeof ModifierSchema>;

export const StartSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string(),
  kind: z.enum(['default', 'far_town', 'hq']),
  pointMultiplier: z.number().min(1),
  unlock: UnlockSchema.optional(),
});
export type Start = z.infer<typeof StartSchema>;

export const LegacyContentSchema = z.object({
  endings: z.array(EndingSchema).min(1),
  perks: z.array(PerkSchema),
  modifiers: z.array(ModifierSchema),
  starts: z.array(StartSchema).min(1),
});
export type LegacyContent = z.infer<typeof LegacyContentSchema>;

// ── M5: 첫 생애 안내 ──
export const TutorialTrigger = z.enum([
  'start',
  'town',
  'hq',
  'combat',
  'danger',
  'lowHp',
  'victory',
  'event',
  'injury',
  'manual',
  'day5',
  // M20.2: 3기 시스템을 처음 마주칠 때
  'road',
  'group',
  'companion',
  'wall',
  'sect',
  'chronicle',
]);
export type TutorialTrigger = z.infer<typeof TutorialTrigger>;

/** 안내는 상황마다 한 번만 나오는 설명문이므로 변주 규칙(6.3) 대상이 아니다 */
export const TutorialTipSchema = z.object({
  id: Id,
  trigger: TutorialTrigger,
  lines: z.array(z.string().min(1)).min(1),
});
export type TutorialTip = z.infer<typeof TutorialTipSchema>;

export const ContentSchema = z.object({
  martialArts: z.array(MartialArtSchema),
  regions: z.array(RegionSchema),
  zones: z.array(ZoneSchema).min(1),
  backgrounds: z.array(BackgroundSchema).min(1),
  realms: z.array(RealmSchema).min(1),
  enemies: z.array(EnemySchema),
  encounters: z.array(EncounterSchema),
  balance: BalanceSchema,
  narration: NarrationSchema,
  factions: z.array(FactionSchema).min(1),
  names: NamesSchema,
  items: z.array(ItemSchema),
  worldText: WorldTextSchema,
  /** 계열 상성: key 계열이 value 계열의 자세를 깨뜨린다 */
  styleMatchups: z.record(MartialStyle, z.array(MartialStyle)),
  manuals: z.array(ManualSchema),
  fortunes: z.array(FortuneSchema),
  delves: z.array(DelveSchema),
  landmarks: z.array(LandmarkSchema),
  formations: z.array(FormationSchema),
  patterns: z.array(PatternSchema),
  bondEvents: z.array(BondEventSchema).min(1),
  topics: z
    .array(TopicSchema)
    .refine((ts) => ['rumor', 'request', 'secret'].every((k) => ts.some((t) => t.kind === k)), {
      message: '화제 종류마다 하나 이상',
    }),
  missions: z.array(MissionSchema).min(1),
  facilities: z.array(FacilitySchema),
  goods: z.array(GoodSchema),
  archetypes: z.array(ArchetypeSchema),
  arcs: z.array(ArcSchema),
  legacy: LegacyContentSchema,
  tutorial: z.array(TutorialTipSchema),
});
export type Content = z.infer<typeof ContentSchema>;
