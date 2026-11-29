/**
 * 자창무공 (M15.5): 숙련을 다 채운(대성) 초식 무공 둘을 하나로 녹여 자기 무공을 만든다.
 * 규칙(표본 1개)은 `combineArts`: 같은 입력(시드·만든 이·두 무공) → 같은 무공. 이름은 시드로,
 * 계열·단계·위력·성질은 규칙으로 정한다. 만든 무공은 `player.createdArts`에 무공 정의 꼴로 남아
 * 콘텐츠에 덧붙고(`family.ts`의 `withCreatedArts`), 계승 기록(`Legacy.createdArts`)으로 다음 생애의
 * 전생 기억·가전무공·가문 문파의 전수로 이어진다.
 */
import { Rng } from '../core/rng.js';
import type { Content, MartialArt } from '../content/schema.js';
import { getArt, realmFor } from '../content/lookup.js';
import { PASSIVE_STYLES } from '../content/schema.js';
import { siteAt } from '../world/generate.js';
import type { Ctx } from './context.js';
import type { CreatedArt, Player } from './state.js';

const flag = (id: string) => `created:${id}`;

/** 이번 생애에 만든 자창무공 수 (물려받은 정의는 세지 않는다) */
export const createdThisLife = (p: Player): number =>
  p.flags.filter((f) => f.startsWith('created:')).length;

/** 합칠 수 있는 무공: 대성한 초식 무공 (맨손·짐승 수법·자창무공 제외) */
function mastered(p: Player, c: Content): MartialArt[] {
  return p.arts
    .map((a) => ({ a, art: getArt(c, a.id) }))
    .filter(
      ({ a, art }) =>
        art.maxStage > 1 &&
        a.stage >= art.maxStage &&
        art.power > 0 &&
        !PASSIVE_STYLES.includes(art.style) &&
        !art.id.startsWith('created_') &&
        art.style in c.names.artSuffix,
    )
    .map(({ art }) => art);
}

const pairKey = (seed: number, creator: string, a: MartialArt, b: MartialArt) =>
  `${seed}:create:${creator}:${[a.id, b.id].sort().join('+')}`;

/** 두 무공을 합친 자창무공 (순수 함수: 같은 입력 → 같은 결과, 두 무공의 순서와 무관) */
export function combineArts(
  seed: number,
  creator: string,
  x: MartialArt,
  y: MartialArt,
  c: Content,
  day: number,
): CreatedArt {
  const [a, b] = [x, y].sort(
    (p, q) => q.power - p.power || q.tier - p.tier || p.id.localeCompare(q.id),
  ) as [MartialArt, MartialArt];
  const key = pairKey(seed, creator, a, b);
  const rng = new Rng(Rng.hashSeed(key));
  const suffixes = c.names.artSuffix[a.style] ?? ['공'];
  const name = rng.pick(c.names.artPrefix) + rng.pick(c.names.artCore) + rng.pick(suffixes);
  const aligns = [a.alignment, b.alignment];
  const alignment =
    a.alignment === b.alignment
      ? a.alignment
      : aligns.includes('마교')
        ? '마교'
        : aligns.includes('사파')
          ? '사파'
          : '중립';
  const nature =
    a.nature && b.nature
      ? a.nature === b.nature
        ? a.nature
        : a.nature === '중정' || b.nature === '중정'
          ? a.nature === '중정'
            ? b.nature
            : a.nature
          : '중정' // 양강과 음유를 한 몸에 녹이면 중정이 된다
      : (a.nature ?? b.nature);
  const synergy =
    a.synergy ?? (b.style !== a.style ? { style: b.style, perStage: 0.01 } : undefined);
  const onHit = a.onHit ?? b.onHit;
  return {
    id: `created_${Rng.hashSeed(key).toString(36)}`,
    name,
    style: a.style,
    alignment,
    tier: Math.min(6, Math.max(a.tier, b.tier) + 1),
    maxStage: 10,
    internalCost: Math.round((a.internalCost + b.internalCost) / 2) + 1,
    power: Math.round(a.power * 1.1 + b.power * 0.35),
    description: `${creator}이(가) ${a.name}과(와) ${b.name}을(를) 하나로 녹여 만든 무공.`,
    ...(synergy ? { synergy } : {}),
    ...(onHit ? { onHit } : {}),
    ...(nature ? { nature } : {}),
    from: [a.id, b.id],
    creator,
    day,
  };
}

/** 만들 수 있는 짝과 그 결과 (익힌 순서대로, 이미 만든 짝은 뺀다) */
export function creationOptions(ctx: Ctx): { pair: [MartialArt, MartialArt]; art: CreatedArt }[] {
  const p = ctx.s.player;
  const list = mastered(p, ctx.c);
  const out: { pair: [MartialArt, MartialArt]; art: CreatedArt }[] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (!a || !b) continue;
      const art = combineArts(ctx.s.seed, p.name, a, b, ctx.c, ctx.s.day);
      if (p.createdArts.some((x) => x.id === art.id)) continue;
      out.push({ pair: [a, b], art });
    }
  return out;
}

/** 지금 만들 수 없는 이유 (없으면 null) */
function blocker(ctx: Ctx): string | null {
  const p = ctx.s.player;
  const b = ctx.c.balance.create;
  const realm = ctx.c.realms.indexOf(realmFor(ctx.c, p.exp));
  if (realm < b.minRealm)
    return `자기 무공을 세우려면 적어도 【${ctx.c.realms[b.minRealm]?.name ?? ''}】의 경지는 되어야 한다.`;
  if (createdThisLife(p) >= b.perLife) return '한 생애에 세울 수 있는 무공은 여기까지다.';
  return null;
}

export function createLines(ctx: Ctx): string[] {
  const b = ctx.c.balance.create;
  const options = creationOptions(ctx);
  const why = blocker(ctx);
  const lines = [
    `자창무공: 대성한 초식 무공 둘을 하나로 녹인다. (깨달음 ${b.insight} · ${b.ticks}시진 폐관 · 마을이나 본산 · 한 생애에 ${b.perLife}개)`,
  ];
  if (why) lines.push(why);
  if (!options.length) {
    lines.push('합칠 만한 무공이 없다. 초식 무공 둘을 대성해야 한다.');
    return lines;
  }
  lines.push(
    ...options.map(
      ({ pair, art }, i) =>
        `  ${i + 1}. ${pair[0].name} + ${pair[1].name} → 「${art.name}」 [${art.style}${art.nature ? `·${art.nature}` : ''}] ${art.tier}단계 · 위력 ${art.power} · 내력 ${art.internalCost}`,
    ),
  );
  if (!why) lines.push('만들려면: 창안 [번호]');
  return lines;
}

/** 자창무공을 만든다 */
export function createArt(ctx: Ctx, index: number): void {
  const p = ctx.s.player;
  const b = ctx.c.balance.create;
  const choice = creationOptions(ctx)[index];
  const why = blocker(ctx);
  if (!choice || why) {
    ctx.say(...createLines(ctx));
    return;
  }
  if (p.insight < b.insight) {
    ctx.say(`깨달음이 모자란다. (${p.insight}/${b.insight})`);
    return;
  }
  const site = siteAt(ctx.s.world, p.x, p.y);
  if (site?.kind !== 'town' && site?.kind !== 'hq') {
    ctx.say('폐관할 곳이 없다. 마을 객잔이나 본산에서 문을 걸어 잠가야 한다.');
    return;
  }
  const { art, pair } = choice;
  p.insight -= b.insight;
  ctx.s.tick += b.ticks;
  p.createdArts.push(art);
  p.flags.push(flag(art.id));
  ctx.refreshContent();
  p.arts.push({ id: art.id, stage: 1, exp: 0 });
  ctx.say(
    `${pair[0].name}의 초식과 ${pair[1].name}의 초식이 머릿속에서 몇 번이고 부딪치고 흩어진다.`,
    `마침내 둘이 한 줄기로 이어진다. 스스로 세운 무공 「${art.name}」이다!`,
    `(${art.style} · ${art.tier}단계 · 위력 ${art.power} — 1성부터 익힌다)`,
  );
}
