/** 계승 해금: 조건 판정·진척·설명 (M4, 장기 조건은 M11). `legacy.ts`에서 분리. */
import type { Legacy } from './legacy.js';
import type { Background, Content, Modifier, Perk, Start, Unlock } from '../content/schema.js';
import { getEnding, realmIndex } from '../content/lookup.js';

// ───────────────────────── 해금 ─────────────────────────

export interface Unlocked {
  backgrounds: Background[];
  perks: Perk[];
  modifiers: Modifier[];
  starts: Start[];
}

/** 같은 문파에 몸담은 생애 수가 가장 많은 문파의 생애 수 */
export function maxSectLives(legacy: Legacy): number {
  const n = new Map<string, number>();
  for (const l of legacy.lives) for (const f of l.sects) n.set(f, (n.get(f) ?? 0) + 1);
  return Math.max(0, ...n.values());
}

/** 여러 생애에 걸친 해금 조건의 진척 (M11) */
export function legacyProgress(legacy: Legacy) {
  return {
    lives: legacy.lives.length,
    totalDays: legacy.lives.reduce((sum, l) => sum + l.days, 0),
    endings: new Set(legacy.lives.map((l) => l.endingId)).size,
    generation: Math.max(1, ...legacy.lives.map((l) => l.lineage?.generation ?? 1)),
    sectLives: maxSectLives(legacy),
  };
}

export function isUnlocked(u: Unlock | undefined, legacy: Legacy, c: Content): boolean {
  if (!u) return true;
  if (u.lives !== undefined && legacy.lives.length < u.lives) return false;
  if (
    u.totalDays !== undefined ||
    u.endings !== undefined ||
    u.generation !== undefined ||
    u.sectLives !== undefined
  ) {
    const g = legacyProgress(legacy);
    if (u.totalDays !== undefined && g.totalDays < u.totalDays) return false;
    if (u.endings !== undefined && g.endings < u.endings) return false;
    if (u.generation !== undefined && g.generation < u.generation) return false;
    if (u.sectLives !== undefined && g.sectLives < u.sectLives) return false;
  }
  const perLife = u.realm !== undefined || u.ending !== undefined || u.days !== undefined || u.sect;
  if (!perLife) return true;
  return legacy.lives.some(
    (l) =>
      (u.realm === undefined || realmIndex(c, l.realmId) >= realmIndex(c, u.realm)) &&
      (u.ending === undefined || l.endingId === u.ending) &&
      (u.days === undefined || l.days >= u.days) &&
      (!u.sect || l.sects.length > 0),
  );
}

export function unlockText(u: Unlock | undefined, c: Content): string {
  if (!u) return '';
  const parts: string[] = [];
  if (u.realm) parts.push(`${c.realms.find((r) => r.id === u.realm)?.name ?? u.realm} 경지 도달`);
  if (u.ending) parts.push(`「${getEnding(c, u.ending).name}」 엔딩`);
  if (u.days !== undefined) parts.push(`${u.days}일 생존`);
  if (u.sect) parts.push('문파 입문');
  const one = parts.length ? `한 생애에서 ${parts.join(' · ')}` : '';
  const lives = u.lives !== undefined ? `생애 ${u.lives}회` : '';
  const across = [
    u.totalDays !== undefined ? `모든 생애를 합쳐 ${u.totalDays}일 생존` : '',
    u.endings !== undefined ? `서로 다른 엔딩 ${u.endings}가지` : '',
    u.generation !== undefined ? `가문이 ${u.generation}대까지 이어짐` : '',
    u.sectLives !== undefined ? `같은 문파에 ${u.sectLives}생애 몸담음` : '',
  ];
  return [one, lives, ...across].filter(Boolean).join(', ');
}

export function unlockedContent(legacy: Legacy, c: Content): Unlocked {
  const open = <T extends { unlock?: Unlock | undefined }>(xs: T[]) =>
    xs.filter((x) => isUnlocked(x.unlock, legacy, c));
  return {
    backgrounds: open(c.backgrounds),
    perks: open(c.legacy.perks),
    modifiers: open(c.legacy.modifiers),
    starts: open(c.legacy.starts),
  };
}
