import { groupRoster, isGroupCombat } from './combat-participants.js';
/** 정보 화면: 상태·평판·무공·도움말, 생애 결산 요약. `step.ts`에서 분리. */
import type { Content } from '../content/schema.js';
import { contentFor } from './family.js';
import {
  artStageCap,
  getArt,
  getBackground,
  getFaction,
  getItem,
  realmFor,
  openWalls,
  realmWall,
} from '../content/lookup.js';
import {
  AFFINITY_MARK,
  AFFINITY_WORD,
  effectiveStats,
  heartAffinity,
  maxHp,
  maxInternal,
} from './character.js';
import type { Ctx } from './context.js';
import { endingHint, endingName, ownSectLine, resolveEnding } from './ending.js';
import { deviationChance, injuryLabel } from './injury.js';
import { repLabel, title } from './reputation.js';
import type { GameState } from './state.js';

/** 수위가 시련 경지의 문턱에 막혔으면 알린다 (M15) */
function wallNote(c: Content, exp: number, open: readonly string[]): string {
  const wall = realmWall(c, exp, open);
  return wall ? ` · 【${wall.name}】의 벽에 막힘 (돌파)` : '';
}

export function describeStatus(ctx: Ctx): void {
  const { s, c } = ctx;
  const p = s.player;
  const st = effectiveStats(p, c);
  const day = Math.floor(s.tick / c.balance.ticksPerDay) + 1;
  const lean = p.virtue >= 20 ? '정(正)' : p.virtue <= -20 ? '사(邪)' : '중립';
  ctx.say(
    `【${p.name}】 「${title(p)}」 ${getBackground(c, p.backgroundId).name} · 경지 ${realmFor(c, p.exp).name} (수위 ${p.exp})${wallNote(c, p.exp, openWalls(p.flags))}`,
    `기혈 ${p.hp}/${maxHp(p, c)} · 내력 ${p.internalEnergy}/${maxInternal(p, c)} · 은자 ${p.silver}냥 · 깨달음 ${p.insight}`,
    `근력 ${st.str} · 민첩 ${st.agi} · 체질 ${st.con} · 오성 ${st.wis}`,
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${lean}(${p.virtue}) · 내상 ${injuryLabel(p.injury, c)}(${p.injury})`,
    p.sect
      ? `사문: ${getFaction(c, p.sect.factionId).name} ${getFaction(c, p.sect.factionId).ranks[p.sect.rank] ?? ''} · 공적 ${p.sect.merit}`
      : '사문: 없음',
    `장비: ${(['weapon', 'armor', 'trinket'] as const).map((k) => (p.equipment[k] ? getItem(c, p.equipment[k]).name : '-')).join(' · ')}`,
    `영화 ${s.era.year}년${s.era.chronicle ? ' (이어 온 강호)' : ''} · 강호 출도 ${day}일째 · 처치 ${s.record.kills} · 완수한 의뢰 ${s.record.questsDone}`,
  );
  const extra = [
    s.ownSect ? ownSectLine(s) : '',
    s.run.lineage ? `가문: ${s.run.lineage.family}가(家) ${s.run.lineage.generation}대손` : '',
    s.run.modifiers.length
      ? `수정자: ${s.run.modifiers.map((id) => c.legacy.modifiers.find((m) => m.id === id)?.name ?? id).join(' · ')}`
      : '',
    endingHint(s, c),
  ].filter(Boolean);
  if (extra.length) ctx.say(...extra);
  const enemy = s.combat?.enemies[0];
  if (s.combat && isGroupCombat(s.combat)) ctx.say(...groupRoster(s.combat));
  else if (enemy)
    ctx.say(`상대: 【${enemy.snapshot.name}】 기혈 ${enemy.hp}/${enemy.snapshot.maxHp}`);
}

export function describeRep(ctx: Ctx): void {
  ctx.say(
    '강호 세력과의 관계',
    ...ctx.s.factions.map((f) => {
      const def = getFaction(ctx.c, f.id);
      return `  ${def.name} [${def.alignment}] 세력 ${Math.round(f.power)} · 평판 ${repLabel(f.playerRep)}(${f.playerRep})`;
    }),
  );
}

export function describeArts(ctx: Ctx, header = '익힌 무공'): void {
  const per = ctx.c.balance.artExpPerStage;
  ctx.say(
    header,
    ...ctx.s.player.arts.map((a, i) => {
      const art = getArt(ctx.c, a.id);
      const top = artStageCap(ctx.c, art, ctx.s.player.exp);
      const progress =
        a.stage >= top
          ? top > art.maxStage
            ? `극성 ${a.stage}성`
            : '대성'
          : `${a.stage}/${top}성 (${a.exp}/${a.stage * per})`;
      const risk = deviationChance(ctx.s.player, art, Math.min(ctx.s.player.insight, 3), ctx.c);
      const warn = risk >= 0.05 ? ` · ⚠주화입마 ${Math.round(risk * 100)}%` : '';
      const nature = art.nature ? `·${art.nature}` : '';
      const aff = heartAffinity(ctx.s.player, ctx.c, art);
      const heartTag =
        ctx.s.player.heart === art.id
          ? ' · 주 심법'
          : aff !== 'none'
            ? ` · ${AFFINITY_MARK[aff]}${AFFINITY_WORD[aff]}`
            : '';
      return `  ${i + 1}. ${art.name} [${art.style}${nature}] ${progress}${heartTag}${warn}`;
    }),
  );
}

/** 도움말 분류 (M20.4): 이름 · 목록에 보일 요약 · 명령 줄 */
const HELP_TOPICS: readonly { name: string; summary: string; lines: readonly string[] }[] = [
  {
    name: '탐험',
    summary: '이동·휴식·수련·지도·먼 길·비경',
    lines: [
      '탐험: 보기(l) · 북/남/동/서(n/s/e/w) · 휴식(r) · 수련 [번호](t) · 지도(map)',
      '지도: 지도(map) · 지도 목록(주변 지형·아는 장소를 글로) · 지도 권역(권역마다 방향·관문을 글로)',
      '먼 길: 역참·나루에서 여정 [번호](travel) — 말·배로 여러 칸을 한 번에 (삯·시간·길 위의 위험)',
      '비경: 입구에서 들어가기 [확정](enter) · 안에서 번호로 나아가기 · 탈출(escape)',
    ],
  },
  {
    name: '인물',
    summary: '대화·도전·사사·혼인·제자·동료',
    lines: [
      '인물: 대화 [번호](talk) · 도전 [번호](fight) · 사사 [번호](경지 높은 인물에게 사사) · 사부(사부의 거처·가르침) · 혼인 [번호] [확정](깊은 인연과 혼인) · 제자 [번호] [확정](제자 들이기) · 가르침 [번호](제자 가르치기)',
      '동료: 동행 [번호](조건 확인) · 동행 [번호] 확정(영입) · 동료(보수·충성도) · 작별 [번호]',
    ],
  },
  {
    name: '마을',
    summary: '객잔·상점·의뢰·장비·비급',
    lines: [
      '마을: 객잔(inn) · 소문(rumor) · 상점(shop) · 구매 [번호](buy) · 판매 [번호](sell) · 의뢰(board) · 수락 [번호](accept)',
      '교역: 교역(trade) · 교역 구매 [번호] [수량] · 교역 판매 [짐 번호] [수량] — 나는 권역에서 사서 다른 권역에 비싸게 판다. 짐이 무거우면 길 위의 습격이 잦고, 도망치면 짐 절반을 잃는다',
      '장비: 장비(eq) · 착용 [소지품 번호](wear) · 해제 [무기/호신구/장신구]',
      '비급: 비급(b) · 해독 [번호] · 서책(마을 노점) · 서책구매 [번호] · 감정 [번호](마을)',
    ],
  },
  {
    name: '전투',
    summary: '공격·방어·도주·무리 전투·협공',
    lines: [
      '전투: 공격 [초식 번호](a, 또는 숫자만) · 방어(d) · 도주(f) · 사용 [번호](u)',
      '무리 전투: 공격 [적 번호] [초식 번호 생략 가능]. 숫자만 입력하면 첫 적에게 그 초식을 쓴다.',
      '협공 [적 번호] [초식](co): 동료가 먼저 그 적을 치고, 맞히면 내 초식이 더 세진다. 내력을 더 쓴다. 진법의 진안을 노릴 때 쓴다.',
    ],
  },
  {
    name: '성장',
    summary: '심법·창안·돌파·문파·기연',
    lines: [
      '심법: 심법 [번호](heart) — 주 심법 운용. 초식과의 궁합(◎ 같은 성질 · ○ 무난 · ✕ 상극)이 위력·내상에 영향',
      '창안: 창안 [번호](create) — 대성한 초식 무공 둘을 합쳐 자기 무공을 세운다 (절정부터, 마을·본산)',
      '경지: 돌파 [확정](breakthrough) — 수위가 벽에 막혔을 때 마을·본산에서 폐관해 다음 경지로',
      '문파: 문파(sect) · 입문(본산) · 배움 [번호] · 과제 · 탈문',
      '기연: 숫자 또는 선택 [번호]',
    ],
  },
  {
    name: '생애',
    summary: '은거·창파·문파 경영·강호 정세·연대기',
    lines: [
      '생애: 은거 [확정] · 창파 [확정|이끌기](마을) · 전설 · 연대기',
      '경영(문파 경영): 경영 · 경영 모집 · 경영 수련 · 경영 파견 [임무 번호] [문도 번호…] · 경영 건설 [시설 번호] · 경영 헌납·인출 [냥] · 경영 수제자 [문도 번호] · 경영 선전포고 — 이끄는 문파의 문도·임무·시설·금고',
      '강호: 정세(news, 전쟁·대회·수장) · 대회(무림대회 안내·참가)',
    ],
  },
  {
    name: '정보',
    summary: '상태·무공·소지품·일지·평판',
    lines: ['정보: 상태(st) · 무공(m) · 소지품(i) · 장비(eq) · 일지(j) · 평판(rep) · 기연록'],
  },
  {
    name: '기타',
    summary: '저장·종료·안내·화면 모드·입력 요령',
    lines: [
      '기타: 저장(save) · 종료(q, 자동 저장) · 안내 [켜기/끄기] · 모드 [색/흑백/낭독] · .(직전 명령 반복)',
      '팁: Tab 자동완성 · ↑/↓ 이전 명령 · 한글 자판 상태의 단축키(ㅣ=l, ㅁ=a …)도 알아듣는다',
    ],
  },
];
const HELP_ALL = '전체';
const HELP_USAGE = "분류를 골라 '도움 [분류]'(이름이나 번호)로 본다. 모두 보려면 '도움 전체'.";

/** `도움 [분류]`의 인자 후보: 분류 이름 + 전체 (Tab 완성·이름→번호) */
export function helpTopicNames(): string[] {
  return [...HELP_TOPICS.map((t) => t.name), HELP_ALL];
}

const helpTopicLines = (t: (typeof HELP_TOPICS)[number]) => [`도움말 · ${t.name}`, ...t.lines];

export function describeHelp(ctx: Ctx, topic?: string): void {
  const names = helpTopicNames();
  const n = topic && /^\d+$/.test(topic) ? Number(topic) - 1 : topic ? names.indexOf(topic) : -1;
  if (names[n] === HELP_ALL) return ctx.say(...HELP_TOPICS.flatMap(helpTopicLines));
  const picked = HELP_TOPICS[n];
  if (picked) return ctx.say(...helpTopicLines(picked));
  // 전투 중에는 손에 바로 필요한 전투 분류부터
  const fighting = HELP_TOPICS.find((t) => t.name === '전투');
  if (!topic && ctx.s.status === 'combat' && fighting)
    return ctx.say(...helpTopicLines(fighting), `다른 분류: ${HELP_USAGE}`);
  ctx.say(
    topic ? `'${topic}' — 그런 분류는 없다.` : '도움말',
    ...HELP_TOPICS.map((t, i) => `  ${i + 1}. ${t.name} — ${t.summary}`),
    HELP_USAGE,
  );
}

/** 생애가 끝났을 때(사망·엔딩) 요약 */
export function runSummary(state: GameState, raw: Content): string[] {
  const content = contentFor(state, raw);
  const p = state.player;
  const day = Math.floor(state.tick / content.balance.ticksPerDay) + 1;
  const best = [...p.arts].sort((a, b) => b.stage - a.stage || a.id.localeCompare(b.id))[0];
  return [
    '══════════ 생애 기록 ══════════',
    `${getBackground(content, p.backgroundId).name} 출신 「${title(p)}」 ${p.name}`,
    `강호 출도 ${day}일 · 경지 ${realmFor(content, p.exp).name} · 처치 ${state.record.kills} · 의뢰 ${state.record.questsDone}`,
    `명성 ${p.fame} · 악명 ${p.infamy} · 성향 ${p.virtue}`,
    best ? `가장 깊이 익힌 무공: ${getArt(content, best.id).name} ${best.stage}성` : '',
    `익힌 무공 ${p.arts.length}종${p.sect ? ` · 사문 ${getFaction(content, p.sect.factionId).name}` : ''}${p.formerSects.length ? ` · 파문 ${p.formerSects.length}회` : ''}`,
    `엔딩: 「${endingName(content, resolveEnding(state, content))}」${state.status === 'dead' ? ` · 사인: ${state.record.causeOfDeath ?? '알 수 없음'}` : ''}`,
    state.run.lineage
      ? `가문: ${state.run.lineage.family}가(家) ${state.run.lineage.generation}대손`
      : '',
    `시드: ${state.seed}`,
    '══════════════════════════════',
  ].filter(Boolean);
}
