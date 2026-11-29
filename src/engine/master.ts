import { Rng } from '../core/rng.js';
import { getArt, getFaction, realmFor } from '../content/lookup.js';
import { siteAt } from '../world/generate.js';
import { isCompanion } from './companions.js';
import type { Ctx } from './context.js';
import { gainArtExp, gainInsight } from './growth.js';
import { learnArt } from './manuals.js';
import { npcLabel, npcRealmIndex, npcsHere } from './npc.js';
import { addRumor } from './rumor.js';
import type { Npc } from './state.js';

/**
 * 사사(師事, M10): 문파 밖의 사제 관계.
 * 경지가 높은 인물(낭인이든 문파 사람이든, ◆A 결정)과 친분을 쌓으면 제자로 받아 준다.
 * 문파 사람은 그 세력이 나를 꺼리거나(평판 음수) 내 사문이 그 세력과 원수지간이면 받지 않는다. 사부는 한곳에 머물며 수련하고,
 * 찾아가면 하루 한 번 가르침을 준다. 사부에게는 오랜 원수가 있어, 그 원수를 쓰러뜨리면 비전을 전한다.
 * 사부가 강호에서 누군가의 손에 쓰러지면, 그 손이 새 원수가 된다.
 */

/** 사부가 될 수 있는 최소 경지 (이류) */
const MIN_MASTER_REALM = 2;
/** 사문끼리 이만큼 사이가 나쁘면 상대 문파 사람은 사부가 되어 주지 않는다 */
const SECT_FEUD = -30;

const clampVirtue = (v: number) => Math.max(-100, Math.min(100, v));

export function masterNpc(ctx: Ctx): Npc | undefined {
  const m = ctx.s.player.master;
  return m ? ctx.s.npcs.find((n) => n.id === m.npcId) : undefined;
}

const playerRealmIndex = (ctx: Ctx) => ctx.c.realms.indexOf(realmFor(ctx.c, ctx.s.player.exp));

/** 사사를 청할 수 없는 이유 (없으면 null). 봇도 같은 판정을 쓴다. */
export function apprenticeRefusal(ctx: Ctx, npc: Npc): string | null {
  const p = ctx.s.player;
  const cur = masterNpc(ctx);
  if (p.master && cur?.alive) return `이미 ${p.master.name}을(를) 사부로 모시고 있다.`;
  if (npc.factionId) {
    const f = getFaction(ctx.c, npc.factionId);
    const rep = ctx.s.factions.find((x) => x.id === npc.factionId)?.playerRep ?? 0;
    if (rep < 0)
      return `${npc.name}이(가) 눈살을 찌푸린다. "${f.name}에 밉보인 자를 제자로 둘 수는 없네." (그 세력의 평판을 올려야 한다)`;
    const mine = p.sect?.factionId;
    const rel = mine
      ? (ctx.s.factions.find((x) => x.id === mine)?.relations[npc.factionId] ?? 0)
      : 0;
    if (mine && mine !== npc.factionId && rel <= SECT_FEUD)
      return `${npc.name}이(가) 고개를 돌린다. "원수 문파의 제자를 가르칠 수는 없지."`;
  }
  const realm = npcRealmIndex(npc, ctx.c);
  if (realm < MIN_MASTER_REALM)
    return `${npc.name}이(가) 손사래를 친다. "나도 아직 배우는 처지일세. 남을 가르칠 그릇이 못 되네."`;
  if (realm <= playerRealmIndex(ctx))
    return `${npc.name}의 경지는 나와 크게 다르지 않다. 사부로 모실 만큼의 격차가 없다.`;
  const need =
    ctx.c.balance.masterRelation + (npc.factionId ? ctx.c.balance.masterFactionRelation : 0);
  if (npc.relation < need)
    return `${npc.name}이(가) 고개를 젓는다. "자네를 아직 잘 모르네." (대화로 친분을 더 쌓아야 한다)`;
  if ((npc.honor > 0.2 && p.virtue <= -30) || (npc.honor < -0.2 && p.virtue >= 30))
    return `${npc.name}이(가) 차갑게 돌아선다. "걷는 길이 다른 이를 제자로 둘 수는 없지."`;
  return null;
}

/**
 * 사부의 원수: 성향이 반대인 인물 중, 사부보다 한 수 아래(사부 수위의 절반 언저리)인 이.
 * 제자가 언젠가는 넘어설 수 있는 상대여야 한다. 결정론 (난수 없음).
 */
function pickEnemy(ctx: Ctx, master: Npc): Npc | undefined {
  const target = master.exp / 2;
  return ctx.s.npcs
    .filter(
      (n) =>
        n.alive &&
        n.id !== master.id &&
        !isCompanion(ctx, n.id) &&
        n.honor * master.honor < 0 &&
        npcRealmIndex(n, ctx.c) >= 1 &&
        n.exp < master.exp,
    )
    .sort(
      (a, b) => Math.abs(a.exp - target) - Math.abs(b.exp - target) || a.id.localeCompare(b.id),
    )[0];
}

/** 사사 [번호]: 이곳의 인물에게 가르침을 청한다 */
export function apprentice(ctx: Ctx, index: number): void {
  const npc = npcsHere(ctx.s)[index];
  if (!npc) return ctx.say('그런 사람은 없다. (보기로 이곳의 인물을 확인한다)');
  npc.met = true;
  const refusal = apprenticeRefusal(ctx, npc);
  if (refusal) return ctx.say(refusal);
  const enemy = pickEnemy(ctx, npc);
  ctx.s.player.master = {
    npcId: npc.id,
    name: npc.name,
    sinceDay: ctx.s.day,
    lessonDay: ctx.s.day,
    lessons: 0,
    enemyNpcId: enemy?.id ?? null,
    avenged: false,
    secretTaught: false,
  };
  npc.relation = Math.min(100, npc.relation + 20);
  ctx.say(ctx.worldText('masterAccept', { name: npc.name }));
  learnArt(ctx, npc.artId, `사부 ${npc.name}에게서`);
  if (enemy) {
    ctx.say(
      `사부의 원수: ${npcLabel(enemy, ctx.c)}. "언젠가 그자를 꺾어 다오. 그날 내 마지막 비전을 전하마."`,
    );
  }
  ctx.say('(사부 — 사부의 거처와 원수의 행방, 사부 곁에서는 하루 한 번 가르침)');
  addRumor(
    ctx,
    `${npcLabel(npc, ctx.c)}이(가) ${ctx.s.player.name}을(를) 제자로 받아들였다고 한다.`,
    2,
  );
  ctx.s.tick += 2;
}

/** 원수를 갚은 뒤 사부가 전하는 비전: 사부의 경지 안에서, 아직 모르는 무공 (시드로 정한다) */
function secretArt(ctx: Ctx, master: Npc): string | null {
  const known = new Set(ctx.s.player.arts.map((a) => a.id));
  const style = getArt(ctx.c, master.artId).style;
  const tierCap = Math.max(2, npcRealmIndex(master, ctx.c));
  const pool = ctx.c.martialArts.filter(
    (a) => a.power > 0 && a.id !== 'bare_hand' && a.tier <= tierCap && !known.has(a.id),
  );
  const same = pool.filter((a) => a.style === style);
  const list = same.length ? same : pool;
  if (list.length === 0) return null;
  return new Rng(Rng.hashSeed(`${ctx.s.seed}:secret:${master.id}`)).pick(list).id;
}

function enemyLine(ctx: Ctx): string | null {
  const m = ctx.s.player.master;
  if (!m?.enemyNpcId) return null;
  const e = ctx.s.npcs.find((n) => n.id === m.enemyNpcId);
  if (m.avenged) return `사부의 원수 ${e?.name ?? ''}은(는) 내 손으로 갚았다.`;
  if (!e?.alive) return `사부의 원수 ${e?.name ?? ''}은(는) 이미 다른 이의 손에 쓰러졌다고 한다.`;
  return `사부의 원수 ${npcLabel(e, ctx.c)} — 소문으로는 (${e.x}, ${e.y}) 근처에 있다.`;
}

/** 사부가 다음 가르침을 줄 수 있는가 (가르침 사이에는 balance.masterLessonDays 일) */
export function lessonReady(ctx: Ctx): boolean {
  const m = ctx.s.player.master;
  if (!m) return false;
  return m.lessons === 0 || ctx.s.day >= m.lessonDay + ctx.c.balance.masterLessonDays;
}

/** 사부: 사제 관계를 보고, 사부 곁이면 가르침을 받는다 */
export function masterCmd(ctx: Ctx): void {
  const m = ctx.s.player.master;
  if (!m) {
    return ctx.say(
      '모시는 사부가 없다. 경지 높은 인물과 친분을 쌓은 뒤 사사 [번호]로 가르침을 청할 수 있다.',
    );
  }
  const npc = masterNpc(ctx);
  const enemy = enemyLine(ctx);
  if (!npc?.alive) {
    return ctx.say(`사부 ${m.name}은(는) 이미 세상을 떠났다.`, ...(enemy ? [enemy] : []));
  }
  const p = ctx.s.player;
  if (npc.x !== p.x || npc.y !== p.y) {
    const site = siteAt(ctx.s.world, npc.x, npc.y);
    return ctx.say(
      `사부 ${m.name}은(는) (${npc.x}, ${npc.y})${site ? ` ${site.name}` : ''}에 머물며 수련하고 있다. (가르침 ${m.lessons}번)`,
      ...(enemy ? [enemy] : []),
    );
  }
  if (m.avenged && !m.secretTaught) {
    m.secretTaught = true;
    ctx.say(ctx.worldText('masterSecret', { name: m.name }));
    const id = secretArt(ctx, npc);
    if (id) learnArt(ctx, id, `사부 ${m.name}의 비전으로`);
    else {
      gainInsight(ctx, 10, 'master');
      ctx.say('사부가 평생의 깨달음을 들려준다. (깨달음 +10)');
    }
    ctx.s.tick += ctx.c.balance.masterLessonTicks;
    return;
  }
  if (!lessonReady(ctx)) {
    return ctx.say(
      `"배운 것을 먼저 몸에 새기거라." — 사부 ${m.name} (다음 가르침: ${m.lessonDay + ctx.c.balance.masterLessonDays}일째)`,
      ...(enemy ? [enemy] : []),
    );
  }
  const b = ctx.c.balance;
  m.lessonDay = ctx.s.day;
  m.lessons += 1;
  npc.relation = Math.min(100, npc.relation + 2);
  ctx.say(ctx.worldText('masterLesson', { name: m.name, art: getArt(ctx.c, npc.artId).name }));
  if (p.arts.some((a) => a.id === npc.artId)) gainArtExp(ctx, npc.artId, b.masterLessonArtExp);
  else learnArt(ctx, npc.artId, `사부 ${m.name}에게서`);
  gainInsight(ctx, b.masterLessonInsight, 'master');
  ctx.say(`(깨달음 +${b.masterLessonInsight})`);
  ctx.s.tick += b.masterLessonTicks;
}

/** 플레이어가 인물을 쓰러뜨렸을 때: 사부의 원수면 한을 풀고, 사부 자신이면 패륜 */
export function onMasterKill(ctx: Ctx, npcId: string): void {
  const p = ctx.s.player;
  const m = p.master;
  if (!m) return;
  if (npcId === m.npcId) {
    p.virtue = clampVirtue(p.virtue - 30);
    p.infamy += 10;
    p.master = null;
    ctx.say('✖ 사부를 제 손으로 베었다. 강호는 패륜을 잊지 않는다. (성향 -30 · 악명 +10)');
    addRumor(ctx, `${p.name}이(가) 사부 ${m.name}을(를) 베었다는 끔찍한 소문이 돈다.`, 3);
    return;
  }
  if (npcId !== m.enemyNpcId || m.avenged) return;
  m.avenged = true;
  p.fame += ctx.c.balance.masterAvengeFame;
  const alive = masterNpc(ctx)?.alive;
  ctx.say(ctx.worldText('masterAvenged', { name: m.name }));
  ctx.say(
    `(명성 +${ctx.c.balance.masterAvengeFame})${alive ? ' 사부께 이 소식을 전하자. (사부)' : ''}`,
  );
  addRumor(ctx, `${p.name}이(가) 사부 ${m.name}의 원수를 갚았다고 한다.`, 2);
}

/** 월드 틱의 결투에서 인물이 죽었을 때 (worldsim). 사부가 쓰러지면 그 손이 원수가 된다. */
export function onNpcSlain(ctx: Ctx, loser: Npc, winner: Npc): void {
  const m = ctx.s.player.master;
  if (!m || loser.id !== m.npcId) return;
  m.enemyNpcId = winner.id;
  m.avenged = false;
  ctx.say(
    '',
    ctx.worldText('masterDeath', { name: m.name, killer: npcLabel(winner, ctx.c) }),
    '(사부 — 원수의 행방)',
  );
}
