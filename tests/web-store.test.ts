import { describe, expect, it } from 'vitest';
import { emptyLegacy, recordLife } from '../src/engine/legacy.js';
import { highlight } from '../src/ui/display.js';
import { ansiToHtml } from '../src/web/ansi.js';
import { readWebMode, webSlot, writeWebMode, type KeyValue } from '../src/web/store.js';
import { content, game } from './helpers/fixtures.js';

const memory = (): KeyValue & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
};

const ended = () => {
  const s = structuredClone(game(43));
  s.status = 'dead';
  s.record.causeOfDeath = '객사';
  return s;
};

describe('M20.5 브라우저 칸 저장', () => {
  it('빈 칸은 빈 기록, 세이브 없음, 복구할 것 없음', () => {
    const one = webSlot(memory(), 1);
    expect(one.hasSave()).toBe(false);
    expect(one.readLegacy()).toEqual({ legacy: emptyLegacy(), warning: null });
    expect(one.recover(content)).toBe(false);
    expect(one.summary(content)).toBe('비었음');
  });

  it('생애 저장은 키 하나에 함께, 칸끼리 섞이지 않는다', () => {
    const kv = memory();
    const one = webSlot(kv, 1);
    const two = webSlot(kv, 2);
    one.writeSave(game(41));
    two.persistLifeChange({ ...emptyLegacy(), points: 7 }, game(42));
    expect(two.readSave(content)).toEqual(game(42));
    expect(two.readLegacy().legacy.points).toBe(7);
    expect(one.readSave(content)).toEqual(game(41));
    expect(one.readLegacy().legacy).toEqual(emptyLegacy());

    const settled = recordLife(emptyLegacy(), ended(), content).legacy;
    two.persistLifeChange(settled, null);
    expect(two.hasSave()).toBe(false);
    expect(two.summary(content)).toBe('생애 1번');
    expect(one.hasSave()).toBe(true);
    expect([...kv.map.keys()].sort()).toEqual(['murim-rogue:slot1', 'murim-rogue:slot2']);
  });

  it('깨진 값은 따로 옮겨 두고 빈 기록으로 시작한다', () => {
    const kv = memory();
    kv.setItem('murim-rogue:slot1', '{깨짐');
    const one = webSlot(kv, 1);
    const { legacy, warning } = one.readLegacy();
    expect(legacy).toEqual(emptyLegacy());
    expect(warning).toMatch(/옮겼다/);
    expect(kv.map.get('murim-rogue:slot1.bak')).toBe('{깨짐');
    expect(one.summary(content)).toBe('비었음');
  });

  it('화면 모드 설정', () => {
    const kv = memory();
    expect(readWebMode(kv)).toBeNull();
    writeWebMode(kv, 'reader');
    expect(readWebMode(kv)).toBe('reader');
  });
});

describe('M20.5 색 → HTML', () => {
  it('ANSI 색은 span, 글자는 이스케이프', () => {
    expect(ansiToHtml(highlight('[안내] <a> & b'))).toBe(
      '<span class="a36">[안내] &lt;a&gt; &amp; b</span>',
    );
    expect(ansiToHtml(highlight('═══ 환생 ═══'))).toBe(
      '<span class="a1"><span class="a33">═══ 환생 ═══</span></span>',
    );
    expect(ansiToHtml('그냥 글')).toBe('그냥 글');
  });
});
