import type { Faction } from '../content/schema.js';
import { getArt, getFaction } from '../content/lookup.js';
import { siteAt, steps } from '../world/generate.js';
import type { Ctx } from './context.js';
import { learnArt } from './manuals.js';
import { npcLabel } from './npc.js';
import { changeRep } from './reputation.js';
import { addRumor } from './rumor.js';
import type { Foe, SectTask } from './state.js';

const HOSTILE = -30;

/** 지금 서 있는 곳이 어느 세력의 본산인가 */
export function hqHere(ctx: Ctx): Faction | null {
  const site = siteAt(ctx.s.world, ctx.s.player.x, ctx.s.player.y);
  if (site?.kind !== 'hq' || !site.factionId) return null;
  return getFaction(ctx.c, site.factionId);
}

/** 자기 문파 본산에 있는가 */
export function atOwnHq(ctx: Ctx): boolean {
  const sect = ctx.s.player.sect;
  return !!sect && hqHere(ctx)?.id === sect.factionId;
}

function rankName(f: Faction, rank: number): string {
  return f.ranks[rank] ?? f.memberTitle;
}

/** 입문 조건을 만족하지 못하는 이유. 만족하면 null. */
export function joinBlocker(ctx: Ctx, f: Faction): string | null {
  const p = ctx.s.player;
  const j = f.join;
  if (!j) return `${f.name}은(는) 제자를 받지 않는다.`;
  if (p.formerSects.includes(f.id)) return `파문당한 자를 다시 받아 줄 리 없다.`;
  if (p.sect)
    return `이미 ${getFaction(ctx.c, p.sect.factionId).name}의 문하다. (탈문 후에야 가능)`;
  const rep = ctx.s.factions.find((x) => x.id === f.id)?.playerRep ?? 0;
  if (rep < j.minRep) return `${f.name}에서 아직 나를 알아주지 않는다. (평판 ${rep}/${j.minRep})`;
  if (j.minVirtue !== undefined && p.virtue < j.minVirtue)
    return `행실이 바르지 못하다며 문지기가 고개를 젓는다. (성향 ${p.virtue}, 필요 ${j.minVirtue} 이상)`;
  if (j.maxVirtue !== undefined && p.virtue > j.maxVirtue)
    return `"샌님 같은 놈은 필요 없다." (성향 ${p.virtue}, 필요 ${j.maxVirtue} 이하)`;
  return null;
}

/** 본산에서: 문파 정보·전수 무공·과제 / 그 밖에서: 내 사문 정보 */
export function sectInfo(ctx: Ctx): void {
  const p = ctx.s.player;
  const here = hqHere(ctx);
  if (here && (!p.sect || p.sect.factionId !== here.id)) {
    const why = joinBlocker(ctx, here);
    ctx.say(
      `【${here.hqName}】 ${here.name}의 본산이다. [${here.alignment}]`,
      why ? `  입문 불가: ${why}` : '  입문할 수 있다. (입문)',
    );
    return;
  }
  const sect = p.sect;
  if (!sect) return ctx.say('몸담은 사문이 없다. 문파의 본산을 찾아가 입문할 수 있다.');
  const f = getFaction(ctx.c, sect.factionId);
  const next = ctx.c.balance.sectRankMerit[sect.rank + 1];
  ctx.say(
    `사문: ${f.name} · 직위 ${rankName(f, sect.rank)} · 공적 ${sect.merit}${next !== undefined && sect.rank + 1 < f.ranks.length ? ` (다음 직위 ${next})` : ''}`,
    `  과제: ${sect.task ? taskLine(ctx, sect.task) : '없음 (본산에서 과제)'}`,
  );
  if (atOwnHq(ctx)) {
    ctx.say(
      '전수 무공 (배움 [번호] — 공적을 바친다)',
      ...f.teachings.map((t, i) => {
        const art = getArt(ctx.c, t.artId);
        const known = p.arts.some((a) => a.id === t.artId) ? ' · 익힘' : '';
        return `  ${i + 1}. ${art.name} [${art.style}] — ${rankName(f, t.rank)} 이상 · 공적 ${t.merit}${known}`;
      }),
    );
  }
}

function taskLine(ctx: Ctx, t: SectTask): string {
  const state = t.done ? '완수 — 본산에 보고하라' : `기한 ${t.deadlineDay + 1}일째`;
  if (t.kind === 'hunt') {
    const n = ctx.s.npcs.find((x) => x.id === t.targetNpcId);
    return `${t.title} (${state}${n?.alive && !t.done ? ` · 최근 목격 (${n.x}, ${n.y})` : ''})`;
  }
  return `${t.title} (${state})`;
}

export function join(ctx: Ctx): void {
  const f = hqHere(ctx);
  if (!f) return ctx.say('문파의 본산에서만 입문할 수 있다.');
  const why = joinBlocker(ctx, f);
  if (why) return ctx.say(why);
  ctx.s.player.sect = { factionId: f.id, rank: 0, merit: 0, task: null, joinedDay: ctx.s.day };
  ctx.say(
    `향을 사르고 절을 올린다. 오늘부터 ${f.name}의 ${rankName(f, 0)}다.`,
    '  (문파: 정보 · 배움 [번호]: 무공 전수 · 과제: 사문 과제 · 탈문: 사문을 떠남)',
  );
  changeRep(ctx, f.id, 10);
  addRumor(ctx, `${ctx.s.player.name}이(가) ${f.name}에 입문했다고 한다.`, 2);
}

function addMerit(ctx: Ctx, amount: number): void {
  const sect = ctx.s.player.sect;
  if (!sect || amount <= 0) return;
  const f = getFaction(ctx.c, sect.factionId);
  sect.merit += amount;
  ctx.say(`(사문 공적 +${amount})`);
  const ladder = ctx.c.balance.sectRankMerit;
  while (sect.rank + 1 < f.ranks.length && sect.merit >= (ladder[sect.rank + 1] ?? Infinity)) {
    sect.rank += 1;
    ctx.say(`☆ 사문에서 공을 인정받아 【${rankName(f, sect.rank)}】(으)로 올랐다!`);
  }
}

/** 배움: 본산에서 공적을 바치고 무공을 전수받는다 */
export function learnFromSect(ctx: Ctx, index: number): void {
  const sect = ctx.s.player.sect;
  if (!sect || !atOwnHq(ctx)) return ctx.say('사문의 본산에서만 무공을 전수받을 수 있다.');
  const f = getFaction(ctx.c, sect.factionId);
  const t = f.teachings[index];
  if (!t) return sectInfo(ctx);
  const art = getArt(ctx.c, t.artId);
  if (ctx.s.player.arts.some((a) => a.id === t.artId))
    return ctx.say(`${art.name}은(는) 이미 익혔다.`);
  if (sect.rank < t.rank) return ctx.say(`${rankName(f, t.rank)} 이상만 배울 수 있는 무공이다.`);
  if (sect.merit < t.merit) return ctx.say(`공적이 모자란다. (${sect.merit}/${t.merit})`);
  sect.merit -= t.merit;
  ctx.s.tick += ctx.c.balance.trainTicks;
  learnArt(ctx, t.artId, `사부에게서 구결을 전수받았다.`);
}

function assignTask(ctx: Ctx): SectTask {
  const sect = ctx.s.player.sect;
  if (!sect) throw new Error('사문 없음');
  const rng = ctx.rng('world');
  const fs = ctx.s.factions.find((x) => x.id === sect.factionId);
  const home = ctx.s.world.sites.find((x) => x.factionId === sect.factionId);
  const deadlineDay = ctx.s.day + ctx.c.balance.sectTaskDays;
  const enemies = ctx.s.npcs.filter(
    (n) =>
      n.alive &&
      n.factionId &&
      (fs?.relations[n.factionId] ?? 0) <= HOSTILE &&
      (!home || steps(n, home) <= 14),
  );
  if (enemies.length > 0 && rng.chance(0.6)) {
    const target = rng.pick(enemies);
    return {
      kind: 'hunt',
      title: `원수 처단: ${npcLabel(target, ctx.c)}`,
      targetNpcId: target.id,
      artId: null,
      stage: null,
      deadlineDay,
      done: false,
    };
  }
  const p = ctx.s.player;
  const growable = p.arts.filter((a) => a.stage + 2 <= getArt(ctx.c, a.id).maxStage);
  const pick = growable.length ? rng.pick(growable) : (p.arts[0] ?? { id: 'bare_hand', stage: 1 });
  const stage = Math.min(getArt(ctx.c, pick.id).maxStage, pick.stage + 2);
  return {
    kind: 'train',
    title: `정진: ${getArt(ctx.c, pick.id).name} ${stage}성 도달`,
    targetNpcId: null,
    artId: pick.id,
    stage,
    deadlineDay,
    done: false,
  };
}

/** 과제: 받기 / 진행 확인 / 보고 */
export function sectTask(ctx: Ctx): void {
  const sect = ctx.s.player.sect;
  if (!sect) return ctx.say('몸담은 사문이 없다.');
  if (!atOwnHq(ctx)) {
    return ctx.say(`과제: ${sect.task ? taskLine(ctx, sect.task) : '없음 (본산에서 받는다)'}`);
  }
  const t = sect.task;
  if (!t) {
    sect.task = assignTask(ctx);
    return ctx.say(
      `사부가 과제를 내린다: ${sect.task.title} (기한 ${sect.task.deadlineDay + 1}일째)`,
    );
  }
  if (t.kind === 'train' && t.artId) {
    const learned = ctx.s.player.arts.find((a) => a.id === t.artId);
    t.done ||= !!learned && learned.stage >= (t.stage ?? 0);
  }
  if (!t.done) return ctx.say(`아직 과제를 마치지 못했다: ${taskLine(ctx, t)}`);
  sect.task = null;
  ctx.say(`✔ 사문 과제 완수: ${t.title}. 사부가 흡족하게 고개를 끄덕인다.`);
  addMerit(ctx, ctx.c.balance.sectTaskMerit);
  changeRep(ctx, sect.factionId, 5);
}

/** 파문: 사문에서 내쳐진다. 그 문파는 원수가 된다. */
export function expel(ctx: Ctx, reason: string): void {
  const p = ctx.s.player;
  const sect = p.sect;
  if (!sect) return;
  const f = getFaction(ctx.c, sect.factionId);
  p.sect = null;
  p.formerSects.push(f.id);
  p.flags = p.flags.filter((x) => x !== sectWarnFlag(f.id));
  const fs = ctx.s.factions.find((x) => x.id === f.id);
  if (fs) fs.playerRep = Math.min(fs.playerRep, ctx.c.balance.sectExpelRep);
  ctx.say(
    `✘ 파문(破門)! ${reason} ${f.name}은(는) 더 이상 나를 문도로 여기지 않는다.`,
    `  익힌 무공까지 거둘 수는 없지만, 이제 ${f.name}의 문도들은 나를 배신자로 쫓을 것이다.`,
  );
  addRumor(ctx, `${f.name}이(가) 배신자 ${p.name}을(를) 파문했다고 한다.`, 2);
}

export function leaveSect(ctx: Ctx): void {
  if (!ctx.s.player.sect) return ctx.say('몸담은 사문이 없다.');
  expel(ctx, '스스로 사문을 등졌다.');
}

/** 상대를 쓰러뜨렸을 때: 동문이면 파문, 사문의 원수면 공적, 과제 대상이면 완수 */
export function onSectKill(ctx: Ctx, foe: Foe): void {
  const sect = ctx.s.player.sect;
  if (!sect || !foe.factionId) return;
  if (foe.factionId === sect.factionId) {
    if (foe.npcId) expel(ctx, '동문의 피를 손에 묻혔다.');
    return;
  }
  const rel = ctx.s.factions.find((x) => x.id === sect.factionId)?.relations[foe.factionId] ?? 0;
  if (rel > HOSTILE) return;
  addMerit(ctx, ctx.c.balance.sectKillMerit);
  const t = sect.task;
  if (t?.kind === 'hunt' && !t.done && t.targetNpcId === foe.npcId) {
    t.done = true;
    ctx.say('사문 과제의 대상을 처단했다. 본산에 보고하자.');
  }
}

/** 성향 경고를 받았다는 표시 (세이브 구조를 바꾸지 않고 player.flags 에 둔다) */
export const sectWarnFlag = (factionId: string) => `sect-warned:${factionId}`;

/**
 * 성향이 사문의 기준에서 벗어나면 먼저 한 번 경고하고, 경고 뒤에도 여유 폭(sectVirtueSlack)을
 * 넘어 있으면 파문한다. 기준 안으로 돌아오면 경고는 없던 일이 된다. 파문했으면 true.
 */
function checkSectVirtue(ctx: Ctx, f: Faction): boolean {
  const p = ctx.s.player;
  const j = f.join;
  const over = Math.max(
    j?.minVirtue !== undefined ? j.minVirtue - p.virtue : 0,
    j?.maxVirtue !== undefined ? p.virtue - j.maxVirtue : 0,
  );
  const flag = sectWarnFlag(f.id);
  const warned = p.flags.includes(flag);
  if (over <= 0) {
    if (warned) p.flags = p.flags.filter((x) => x !== flag);
    return false;
  }
  const tooFar = over > ctx.c.balance.sectVirtueSlack;
  if (tooFar && warned) {
    expel(
      ctx,
      j?.minVirtue !== undefined && p.virtue < j.minVirtue
        ? '정도를 저버린 행실이 사문의 이름을 더럽혔다.'
        : '"협객 놀음을 하려거든 나가라!"',
    );
    return true;
  }
  if (!warned) {
    p.flags.push(flag);
    const way = j?.minVirtue !== undefined && p.virtue < j.minVirtue ? '악행' : '협행';
    ctx.say(
      tooFar
        ? `⚠ 사문의 경고: 그간의 ${way}이(가) 도를 넘었다. 행실을 바로잡지 않으면 내일이라도 파문이다.`
        : `⚠ 사문의 경고: 그간의 ${way}을(를) 사문이 곱게 보지 않는다. 이대로 더 나가면 파문당할 수 있다.`,
    );
  }
  return false;
}

/** 하루가 지날 때: 과제 기한, 사문의 눈 밖에 났는지 확인 */
export function dailySectCheck(ctx: Ctx): void {
  const p = ctx.s.player;
  const sect = p.sect;
  if (!sect) return;
  const f = getFaction(ctx.c, sect.factionId);
  const t = sect.task;
  if (t && !t.done) {
    const target = t.kind === 'hunt' ? ctx.s.npcs.find((n) => n.id === t.targetNpcId) : null;
    if (t.kind === 'hunt' && !target?.alive) {
      sect.task = null;
      ctx.say(`사문 과제 소멸: ${t.title} — 대상이 다른 이의 손에 죽었다.`);
    } else if (ctx.s.day > t.deadlineDay) {
      sect.task = null;
      const lost = Math.min(sect.merit, ctx.c.balance.sectTaskMerit);
      sect.merit -= lost;
      ctx.say(`✘ 사문 과제 실패: ${t.title} — 기한이 지났다. (공적 -${lost})`);
      changeRep(ctx, f.id, -5);
    }
  }
  if (checkSectVirtue(ctx, f)) return;
  const rep = ctx.s.factions.find((x) => x.id === f.id)?.playerRep ?? 0;
  if (rep <= HOSTILE) expel(ctx, '사문의 신망을 잃었다.');
}
