import type { Content } from '../content/schema.js';
import { getArt, getFaction } from '../content/lookup.js';
import { withStateContent } from '../engine/family.js';
import {
  choicesCost,
  familySectSeed,
  pastSects,
  rememberedArts,
  unlockedContent,
  type Legacy,
  type LifeChoices,
} from '../engine/legacy.js';

/**
 * 캐릭터 생성 시 계승 선택 메뉴. 순수 함수(IO 없음)라 테스트할 수 있다.
 * 각 항목은 선택 상태를 토글하는 함수를 갖는다.
 */
export interface MenuEntry {
  group: '계승 특성' | '전생 기억' | '수정자' | '시작 지점';
  label: string;
  selected: boolean;
  toggle: (ch: LifeChoices) => LifeChoices;
}

const flip = (xs: string[], id: string) =>
  xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id];

export function menuEntries(legacy: Legacy, raw: Content, ch: LifeChoices): MenuEntry[] {
  // 옛 사문 후보에 가문의 문파(M11)가 있을 수 있다
  const c = withStateContent(raw, familySectSeed(legacy, raw), legacy.createdArts);
  const open = unlockedContent(legacy, c);
  const out: MenuEntry[] = [];
  for (const p of open.perks) {
    out.push({
      group: '계승 특성',
      label: `${p.name} (${p.cost}) — ${p.description}`,
      selected: ch.perks.includes(p.id),
      toggle: (x) => ({ ...x, perks: flip(x.perks, p.id) }),
    });
  }
  for (const m of rememberedArts(legacy, c, ch.heir)) {
    const art = getArt(c, m.artId);
    out.push({
      group: '전생 기억',
      label: `${art.name} [${art.style}] (${m.cost}) — 전생 「${m.from}」이(가) 익혔던 무공을 1성으로 되살린다`,
      selected: ch.memories.includes(m.artId),
      toggle: (x) => ({ ...x, memories: flip(x.memories, m.artId) }),
    });
  }
  for (const m of open.modifiers) {
    out.push({
      group: '수정자',
      label: `${m.name} — ${m.description}`,
      selected: ch.modifiers.includes(m.id),
      toggle: (x) => ({ ...x, modifiers: flip(x.modifiers, m.id) }),
    });
  }
  const base = open.starts.find((st) => st.kind === 'default')?.id ?? ch.startId;
  for (const st of open.starts) {
    const factions = st.kind === 'hq' ? pastSects(legacy) : [null];
    for (const fid of factions) {
      const selected = ch.startId === st.id && (fid === null || ch.startFactionId === fid);
      out.push({
        group: '시작 지점',
        label: `${st.name}${fid ? ` — ${getFaction(c, fid).name}` : ''} · ${st.description}`,
        selected,
        toggle: (x) =>
          selected && st.id !== base
            ? { ...x, startId: base, startFactionId: null }
            : { ...x, startId: st.id, startFactionId: fid },
      });
    }
  }
  return out;
}

export function menuLines(legacy: Legacy, c: Content, ch: LifeChoices): string[] {
  const entries = menuEntries(legacy, c, ch);
  const lines = [`계승 포인트 ${legacy.points} · 사용 ${choicesCost(ch, legacy, c)}`];
  let group = '';
  entries.forEach((e, i) => {
    if (e.group !== group) {
      group = e.group;
      lines.push(`[${group}]`);
    }
    lines.push(`  ${e.selected ? '✔' : ' '} ${i + 1}. ${e.label}`);
  });
  return lines;
}
