import { z } from 'zod';

const NpcId = z.string().min(1);
const Tick = z.number().int().nonnegative();
const PersonRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('player') }),
  z.object({ kind: z.literal('npc'), npcId: NpcId }),
]);

/** 은혜나 원한을 기억하는 쪽에서 그 대상에게 향하는 기록. */
export const RelationshipMemorySchema = z
  .object({
    from: PersonRefSchema,
    toward: PersonRefSchema,
    kind: z.enum(['favor', 'grudge']),
    strength: z.number().int().min(1).max(100),
    sourceId: z.string().min(1),
    tick: Tick,
    /** 직접 겪었으면 null, 전해 들었으면 그 말을 전한 인물의 id. */
    heardFromNpcId: NpcId.nullable(),
    /** 소문에 나온 당사자. 전한 인물과 다를 수 있다. */
    originNpcId: NpcId.optional(),
    /** 이 소문을 듣고 찾아오는 기연은 한 번만 시작한다. */
    visited: z.literal(true).optional(),
  })
  .refine(
    ({ from, toward }) =>
      from.kind !== toward.kind ||
      (from.kind === 'npc' && toward.kind === 'npc' && from.npcId !== toward.npcId),
    { path: ['toward'], message: '은원의 주체와 대상은 서로 달라야 합니다.' },
  );
export type RelationshipMemory = z.infer<typeof RelationshipMemorySchema>;

/** 이름은 생애가 끝나 현재 강호가 없어져도 계승 기록에 남는다. */
const NamedNpcSchema = z.object({ npcId: NpcId, name: z.string().min(1) });
const ChildSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  bornTick: Tick,
});

export const KinshipSchema = z.object({
  spouse: NamedNpcSchema.extend({ marriedTick: Tick }).nullable(),
  children: z
    .array(ChildSchema)
    .refine((children) => new Set(children.map(({ id }) => id)).size === children.length, {
      message: '자녀 id가 중복됩니다.',
    }),
});
export type Kinship = z.infer<typeof KinshipSchema>;

export const emptyKinship = (): Kinship => ({ spouse: null, children: [] });

const DiscipleSchema = NamedNpcSchema.extend({
  acceptedTick: Tick,
  /** 플레이어에게 전수받은 무공 id. 입문 직후에는 비어 있다. */
  artIds: z.array(z.string().min(1)),
});

export const DisciplesSchema = z
  .array(DiscipleSchema)
  .refine((disciples) => new Set(disciples.map(({ npcId }) => npcId)).size === disciples.length, {
    message: '제자에 같은 인물이 중복됩니다.',
  });

/** 지난 생애의 인물 id는 그 생애 안에서만 유효하다. */
export const LegacyDiscipleSchema = DiscipleSchema.extend({
  alive: z.boolean(),
  factionId: NpcId.nullable().optional(),
  relation: z.number().int().min(-100).max(100).optional(),
  artId: z.string().min(1).optional(),
});
export type LegacyDisciple = z.infer<typeof LegacyDiscipleSchema>;
