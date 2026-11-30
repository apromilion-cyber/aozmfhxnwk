import type { Content } from '../content/schema.js';
import { emptyLegacy, LegacyError, LegacyVersionError, parseLegacy } from '../engine/legacy.js';
import { deserialize, serialize } from '../engine/save.js';
import { parseMode, type DisplayMode } from '../ui/display.js';
import { slotLine, type SlotStore } from '../ui/flow.js';

/** localStorage 꼴 (테스트는 Map으로) */
export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PREFIX = 'murim-rogue:';
const MODE_KEY = `${PREFIX}mode`;

/** 칸 하나 = 키 하나. 세이브와 계승 기록이 한 번의 setItem으로 함께 바뀐다(생애 저장이 원자적) */
interface Record {
  legacy: string | null;
  save: string | null;
}

class CorruptSlot extends Error {}

/**
 * 브라우저 칸 (M20.5). 세이브·계승 기록은 터미널 파일과 같은 글(serialize·JSON).
 * shortcut: 그 브라우저에만 남는다(내보내기·가져오기 없음), 탭 두 개면 나중 쓴 쪽이 이긴다 — 필요하면 파일 내보내기
 */
export function webSlot(kv: KeyValue, n: number): SlotStore {
  const key = `${PREFIX}slot${n}`;
  const read = (): Record => {
    const raw = kv.getItem(key);
    if (raw === null) return { legacy: null, save: null };
    try {
      const v: unknown = JSON.parse(raw);
      if (v && typeof v === 'object' && 'legacy' in v && 'save' in v) {
        const { legacy, save } = v;
        if (
          (legacy === null || typeof legacy === 'string') &&
          (save === null || typeof save === 'string')
        )
          return { legacy, save };
      }
    } catch {
      // 아래에서
    }
    throw new CorruptSlot('이 칸의 기록을 읽을 수 없다.');
  };
  const write = (r: Record) => kv.setItem(key, JSON.stringify(r));
  const legacyOf = (r: Record) => (r.legacy === null ? emptyLegacy() : parseLegacy(r.legacy));
  return {
    hasSave: () => read().save !== null,
    readSave: (content) => deserialize(read().save ?? '', content),
    writeSave: (state) => write({ ...read(), save: serialize(state) }),
    readLegacy: () => {
      try {
        return { legacy: legacyOf(read()), warning: null };
      } catch (err) {
        if (err instanceof LegacyVersionError) throw err;
        if (!(err instanceof CorruptSlot || err instanceof LegacyError)) throw err;
        const raw = kv.getItem(key);
        if (raw !== null) kv.setItem(`${key}.bak`, raw);
        kv.removeItem(key);
        return {
          legacy: emptyLegacy(),
          warning: `${err.message} 손상된 기록은 ${key}.bak 으로 옮겼다.`,
        };
      }
    },
    persistLifeChange: (legacy, save) =>
      write({ legacy: JSON.stringify(legacy), save: save ? serialize(save) : null }),
    recover: () => false,
    summary: (content: Content) => {
      try {
        const r = read();
        return slotLine(
          legacyOf(r),
          r.save === null ? null : deserialize(r.save, content),
          content,
        );
      } catch {
        return '읽을 수 없음';
      }
    },
  };
}

export function readWebMode(kv: KeyValue): DisplayMode | null {
  const v = kv.getItem(MODE_KEY);
  return v === null ? null : parseMode(v);
}

export function writeWebMode(kv: KeyValue, mode: DisplayMode): void {
  kv.setItem(MODE_KEY, mode);
}
