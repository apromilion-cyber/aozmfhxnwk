/** 계승 기록을 글로: 연대기·가문 계보·남은 목표. `legacy.ts`에서 분리. */
import type { Legacy, LifeRecord } from './legacy.js';
import { isUnlocked, legacyProgress, unlockText } from './legacy-unlock.js';
import { familySectSeed } from './legacy-setup.js';
import { type Content, type Unlock } from '../content/schema.js';
import { getArt } from '../content/lookup.js';
import { withCreatedArts } from './family.js';

// ───────────────────────── 연대기 ─────────────────────────

export function chronicleLines(legacy: Legacy, raw: Content, limit = 10): string[] {
  const c = withCreatedArts(raw, legacy.createdArts); // 자창무공(M15.5)도 이름으로
  if (legacy.lives.length === 0) return ['아직 기록된 전생이 없다.'];
  const total = legacy.lives.length;
  return legacy.lives.slice(-limit).map((l, i) => {
    const n = total - Math.min(limit, total) + i + 1;
    const bg = c.backgrounds.find((b) => b.id === l.backgroundId)?.name ?? l.backgroundId;
    const realm = c.realms.find((r) => r.id === l.realmId)?.name ?? l.realmId;
    const ending = c.legacy.endings.find((e) => e.id === l.endingId)?.name ?? l.endingId;
    const art = l.bestArt ? ` · ${artName(c, l.bestArt.id)} ${l.bestArt.stage}성` : '';
    const family = l.lineage ? ` (${l.lineage.family}가 ${l.lineage.generation}대)` : '';
    return `  제${n}생 ${l.name}${family} — ${bg} · ${realm} · ${l.days}일 · 「${ending}」${art} · +${l.points}`;
  });
}

function artName(c: Content, id: string): string {
  try {
    return getArt(c, id).name;
  } catch {
    return id;
  }
}

// ───────────────────────── 가문 계보 (M11) ─────────────────────────

export interface FamilyLine {
  family: string;
  /** 대(代) 순서의 생애 번호(1부터)와 기록 */
  members: { life: number; record: LifeRecord; generation: number }[];
}

/**
 * 대를 이은 생애들을 가문별로 묶는다. 후손은 언제나 직전 생애의 가문을 잇으므로,
 * 후손 기록의 바로 앞 생애가 그 가문의 윗대다 (1대는 lineage 가 없는 개조).
 */
export function familyLines(legacy: Legacy): FamilyLine[] {
  const lines: FamilyLine[] = [];
  legacy.lives.forEach((l, i) => {
    if (!l.lineage) return;
    let line = lines.find((x) => x.family === l.lineage?.family && x.members.at(-1)?.life === i);
    if (!line) {
      const prev = legacy.lives[i - 1];
      line = { family: l.lineage.family, members: [] };
      if (prev)
        line.members.push({ life: i, record: prev, generation: prev.lineage?.generation ?? 1 });
      lines.push(line);
    }
    line.members.push({ life: i + 1, record: l, generation: l.lineage.generation });
  });
  return lines;
}

/**
 * 가문 계보도. 화면낭독기로도 읽히도록 들여쓰기와 "N대" 말머리만 쓰는 목록형이다.
 * 대를 잇지 않은 생애는 마지막에 세고, 남긴 가족이 있으면 그 이름도 보여 준다.
 */
export function familyTreeLines(legacy: Legacy, c: Content): string[] {
  if (legacy.lives.length === 0) return ['아직 기록된 전생이 없다.'];
  const lines = familyLines(legacy);
  const out: string[] = [];
  const ending = (id: string) => c.legacy.endings.find((e) => e.id === id)?.name ?? id;
  const realm = (id: string) => c.realms.find((r) => r.id === id)?.name ?? id;
  const household = ({ kinship: { spouse, children } }: LifeRecord) =>
    [
      spouse && `배우자 ${spouse.name}`,
      children.length && `자녀 ${children.map(({ name }) => name).join('·')}`,
    ]
      .filter(Boolean)
      .join(' · ');
  const inLine = new Set<number>();
  for (const line of lines) {
    const top = Math.max(...line.members.map((m) => m.generation));
    out.push(`【${line.family}가(家)】 ${top}대`);
    for (const m of line.members) {
      inLine.add(m.life);
      const r = m.record;
      const art = r.bestArt ? ` · 가전 ${artName(c, r.bestArt.id)}` : '';
      const founded = r.founded ? ` · 「${r.founded.name}」 개파` : '';
      out.push(
        `${'  '.repeat(m.generation)}${m.generation}대 ${r.name} (제${m.life}생) — ${realm(r.realmId)} · ${r.days}일 · 「${ending(r.endingId)}」${art}${founded}`,
      );
      const family = household(r);
      if (family) out.push(`${'  '.repeat(m.generation + 1)}${family}`);
    }
  }
  const alone = legacy.lives.length - inLine.size;
  if (lines.length === 0)
    out.push(
      '아직 대를 이은 가문이 없다. (자녀가 있거나 살아서 생애를 맺으면 후손으로 태어날 수 있다)',
    );
  if (alone > 0) out.push(`대를 잇지 않은 생애 ${alone}번`);
  legacy.lives.forEach((record, i) => {
    if (inLine.has(i + 1)) return;
    const family = household(record);
    if (family) out.push(`  제${i + 1}생 ${record.name} · ${family}`);
  });
  const sect = familySectSeed(legacy, c);
  if (sect)
    out.push(`가문의 문파: 「${sect.name}」 — 개파조사 ${sect.founder}, ${sect.livesAgo}생 전`);
  return out;
}

/** 아직 잠긴 해금과 여러 생애에 걸친 진척 (환생 화면의 장기 목표) */
export function legacyGoalLines(legacy: Legacy, c: Content): string[] {
  const g = legacyProgress(legacy);
  const progress = (u: Unlock): string => {
    const parts = [
      u.totalDays !== undefined ? `${g.totalDays}/${u.totalDays}일` : '',
      u.endings !== undefined ? `엔딩 ${g.endings}/${u.endings}가지` : '',
      u.generation !== undefined ? `${g.generation}/${u.generation}대` : '',
      u.sectLives !== undefined ? `${g.sectLives}/${u.sectLives}생애` : '',
      u.lives !== undefined ? `생애 ${g.lives}/${u.lives}` : '',
    ].filter(Boolean);
    return parts.length ? ` (${parts.join(' · ')})` : '';
  };
  const groups: [string, { name: string; unlock?: Unlock | undefined }[]][] = [
    ['출신', c.backgrounds],
    ['계승 특성', c.legacy.perks],
    ['수정자', c.legacy.modifiers],
    ['시작 지점', c.legacy.starts],
  ];
  const out: string[] = [];
  for (const [kind, xs] of groups)
    for (const x of xs)
      if (x.unlock && !isUnlocked(x.unlock, legacy, c))
        out.push(`  🔒 ${kind} 「${x.name}」 — ${unlockText(x.unlock, c)}${progress(x.unlock)}`);
  return out;
}
