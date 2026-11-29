import { describe, expect, it } from 'vitest';
import { checkTemplate } from '../src/core/template.js';
import { getEnemy } from '../src/content/lookup.js';
import { parseContent } from '../src/content/load.js';
import { content } from './helpers/fixtures.js';

type RawPattern = {
  id: string;
  phases: { below: number; arts?: string[]; enter?: unknown }[];
  big: { art: string; minPhase: number };
};
type Raw = { patterns: RawPattern[]; enemies: { id: string; pattern?: string }[] };

describe('M16.5 고수 패턴 데이터', () => {
  it('표본 패턴을 불러오고 녹림 산채 두목이 가리킨다', () => {
    expect(content.patterns.map((p) => p.id)).toContain('nokrim_chief_rage');
    expect(getEnemy(content, 'nokrim_chief').pattern).toBe('nokrim_chief_rage');
  });

  it('잘못된 패턴은 데이터 검증에서 걸린다', () => {
    const broken = (edit: (raw: Raw, p: RawPattern) => void) => {
      const raw = structuredClone(content) as unknown as Raw;
      edit(
        raw,
        raw.patterns.find((p) => p.id === 'nokrim_chief_rage')!,
      );
      return () => parseContent(raw);
    };
    const chief = (raw: Raw) => raw.enemies.find((e) => e.id === 'nokrim_chief')!;
    expect(broken((raw) => (chief(raw).pattern = 'no_such'))).toThrow(/pattern/);
    expect(broken((_, p) => (p.big.art = 'bare_hand'))).toThrow(/pattern/);
    expect(broken((_, p) => (p.phases[0]!.arts = ['bare_hand']))).toThrow(/pattern/);
    expect(broken((_, p) => p.phases.push({ ...p.phases[0]!, below: 0.9 }))).toThrow(/pattern/);
    expect(broken((_, p) => (p.big.minPhase = p.phases.length + 1))).toThrow(/pattern/);
  });

  it('패턴 문장은 엔진이 넘기는 변수만 쓴다', () => {
    const vars = {
      enter: ['name'],
      telegraph: ['name', 'art'],
      release: ['name', 'art', 'target'],
    };
    for (const p of content.patterns) {
      const groups = {
        enter: p.phases.flatMap((ph) => ph.enter),
        telegraph: p.big.telegraph,
        release: p.big.release,
      };
      for (const [key, texts] of Object.entries(groups))
        for (const t of texts)
          for (const v of checkTemplate(typeof t === 'string' ? t : t.text))
            expect(vars[key as keyof typeof vars], `${p.id}.${key}: ${v}`).toContain(v);
    }
  });
});
