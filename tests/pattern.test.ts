import { describe, expect, it } from 'vitest';
import { checkTemplate } from '../src/core/template.js';
import { getArt, getEnemy } from '../src/content/lookup.js';
import { parseContent } from '../src/content/load.js';
import type { Content, Formation } from '../src/content/schema.js';
import {
  assessCombatThreat,
  combatMenu,
  enemyFoe,
  startCombat,
  threatNotes,
} from '../src/engine/combat.js';
import { parseCommand } from '../src/engine/commands.js';
import { Ctx } from '../src/engine/context.js';
import { bigStrikeDamage, takeBig } from '../src/engine/pattern.js';
import { deserialize, serialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import type { GameState } from '../src/engine/state.js';
import { heuristicCommand } from '../src/sim/bot.js';
import { Rng } from '../src/core/rng.js';
import { content, game } from './helpers/fixtures.js';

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

const certain: Content = {
  ...content,
  balance: {
    ...content.balance,
    minHitChance: 1,
    maxHitChance: 1,
    damageVariance: 0,
    critChance: 0,
  },
};
const noPattern: Content = {
  ...certain,
  enemies: certain.enemies.map((e) => (e.id === 'nokrim_chief' ? { ...e, pattern: undefined } : e)),
};
const chiefFoe = (c: Content = certain) => enemyFoe(getEnemy(c, 'nokrim_chief'));
const cmd = (text: string) => parseCommand(text)!;
const TELEGRAPH = '‼ ';
const RELEASE = '⚡ ';

/** 두목과 1:1 (주인공 기혈 넉넉히) */
function chiefFight(c: Content = certain, seed = 1, hp = 999): GameState {
  const ctx = new Ctx(game(seed), c);
  startCombat(ctx, chiefFoe(c));
  const s = ctx.commit();
  s.player.hp = hp;
  return s;
}
const chiefOf = (s: GameState) => s.combat!.enemies[0];
const run = (s: GameState, text: string, c: Content = certain) => step(s, cmd(text), c);

describe('M16.5 단계와 큰 초식', () => {
  it('큰 초식은 늘 한 턴 전에 예고한다 (완료 기준)', () => {
    let telegraphed = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rng = new Rng(seed);
      let s = chiefFight(content, seed, 200);
      let prev: string[] = [];
      let saw = false;
      for (let turn = 0; turn < 60 && s.status === 'combat'; turn++) {
        const command =
          seed % 2 ? heuristicCommand(s, content, rng) : cmd(rng.next() < 0.5 ? '공격' : '방어');
        const out = step(s, command, content);
        for (const line of out.messages.filter((m) => m.startsWith(RELEASE)))
          expect(
            prev.some((m) => m.startsWith(TELEGRAPH)),
            `seed ${seed}: ${line}`,
          ).toBe(true);
        saw ||= out.messages.some((m) => m.startsWith(TELEGRAPH));
        prev = out.messages;
        s = out.state;
      }
      if (saw) telegraphed++;
    }
    expect(telegraphed).toBeGreaterThanOrEqual(30);
  });

  it('첫 차례에는 기를 모으기만 하고, 다음 차례에 두 배 위력으로 펼친다', () => {
    const s0 = chiefFight();
    const a = run(s0, '방어');
    expect(a.messages.some((m) => m.startsWith(TELEGRAPH))).toBe(true);
    expect(a.state.player.hp).toBe(999);
    expect(chiefOf(a.state).pattern?.charging).toBe(true);
    const b = run(a.state, '방어');
    expect(b.messages.some((m) => m.startsWith(RELEASE))).toBe(true);
    const big = 999 - b.state.player.hp;

    const plain = run(chiefFight(noPattern), '방어', noPattern);
    const normal = 999 - plain.state.player.hp;
    expect(normal).toBeGreaterThan(0);
    expect(Math.abs(big - normal * 2)).toBeLessThanOrEqual(1);
    expect(chiefOf(b.state).pattern).toMatchObject({ charging: false, cooldown: 3 });
  });

  it('방어하면 큰 초식의 피해가 준다', () => {
    const noGuard: Content = {
      ...certain,
      balance: { ...certain.balance, defendDamageMultiplier: 1 },
    };
    const charged = run(chiefFight(), '방어').state;
    const guarded = 999 - run(charged, '방어').state.player.hp;
    const open = 999 - run(charged, '방어', noGuard).state.player.hp;
    expect(guarded).toBeLessThan(open);
  });

  it('모으던 적이 기절하면 기세가 흩어지고, 다음에는 다시 예고부터 한다', () => {
    const charged = run(chiefFight(), '방어').state;
    chiefOf(charged).status.stunned = true;
    const a = run(charged, '방어');
    expect(a.messages.some((m) => m.includes('기세가 흩어졌다'))).toBe(true);
    expect(a.messages.some((m) => m.startsWith(RELEASE))).toBe(false);
    expect(chiefOf(a.state).pattern?.charging).toBe(false);
    const b = run(a.state, '방어');
    expect(b.messages.some((m) => m.startsWith(RELEASE))).toBe(false);
  });

  it('기혈이 문턱 아래로 내려가면 단계가 바뀌고 그 단계의 초식만 쓴다', () => {
    const s = chiefFight();
    const chief = chiefOf(s);
    chief.hp = Math.floor(chief.snapshot.maxHp * 0.45);
    chief.pattern!.cooldown = 3;
    chief.internalEnergy = 2; // 오호단문도(3)는 못 쓰고 녹림도법(1)만 쓸 수 있는 내력
    const a = run(s, '방어');
    const enter = content.patterns[0]!.phases[0]!.enter.length;
    expect(enter).toBeGreaterThanOrEqual(3);
    expect(chiefOf(a.state).pattern?.phase).toBe(1);
    // 2단계는 오호단문도만 허락하므로 녹림도법 대신 맨손으로 친다
    expect(chiefOf(a.state).stance).toBe(getArt(content, 'bare_hand').style);
    expect(a.messages.filter((m) => m.startsWith('▶ ')).length).toBe(1);
    chiefOf(a.state).hp = chiefOf(a.state).snapshot.maxHp;
    const b = run(a.state, '방어');
    expect(chiefOf(b.state).pattern?.phase).toBe(1);
    expect(b.messages.some((m) => m.startsWith('▶ '))).toBe(false);
  });

  it('모으던 상태는 저장·불러오기 뒤에도 이어진다', () => {
    const charged = run(chiefFight(), '방어').state;
    const loaded = deserialize(serialize(charged), certain);
    expect(run(loaded, '방어').messages.some((m) => m.startsWith(RELEASE))).toBe(true);
  });

  it('무리 전투에서도 큰 초식은 주인공을 노리고, 쓰러진 자는 펼치지 않는다', () => {
    const ctx = new Ctx(game(), certain);
    const thug = enemyFoe(getEnemy(certain, 'nokrim_thug'));
    startCombat(ctx, { ...thug, maxHp: 500 }, { reinforcements: [chiefFoe()] });
    const s = ctx.commit();
    s.player.hp = 999;
    const a = run(s, '방어');
    expect(a.state.combat!.enemies[1]!.pattern?.charging).toBe(true);
    const b = run(a.state, '방어');
    const line = b.messages.find((m) => m.startsWith(RELEASE))!;
    expect(line).toContain(s.player.name);

    const dead = structuredClone(a.state);
    dead.combat!.enemies[1]!.hp = 0;
    expect(run(dead, '방어').messages.some((m) => m.startsWith(RELEASE))).toBe(false);
  });

  it('차륜진에서 모으던 적은 물러나지 않고 다음 라운드에 바로 펼친다', () => {
    const wheel: Formation = {
      id: 'test_wheel',
      name: '시험 차륜진',
      kind: 'wheel',
      eye: 0,
      power: 1,
      guard: 1,
      regen: 0,
      breakCombo: false,
      announce: ['a', 'b', 'c'],
      clue: '단서',
      broken: ['a', 'b', 'c'],
    };
    const c = { ...certain, formations: [...certain.formations, wheel] };
    const ctx = new Ctx(game(), c);
    const thug = enemyFoe(getEnemy(c, 'nokrim_thug'));
    startCombat(ctx, chiefFoe(c), { reinforcements: [thug], formation: 'test_wheel' });
    const s = ctx.commit();
    s.player.hp = 999;
    const a = run(s, '방어', c);
    expect(chiefOf(a.state).pattern?.charging).toBe(true);
    expect(a.state.combat!.formation?.front).toBe(0);
    const b = run(a.state, '방어', c);
    expect(b.messages.some((m) => m.startsWith(RELEASE))).toBe(true);
  });

  it('기세가 흩어지는 문장은 변주가 셋 이상', () => {
    expect(content.narration.chargeBroken.length).toBeGreaterThanOrEqual(3);
  });

  it('모으지 않은 적에게 큰 초식을 꺼내면 예외', () => {
    const s = chiefFight();
    const ctx = new Ctx(s, certain);
    expect(() => takeBig(ctx, ctx.s.combat!, ctx.s.combat!.enemies[0])).toThrow();
  });

  it('같은 시드·명령이면 같은 결과', () => {
    const go = () => {
      let s = chiefFight(content, 7, 200);
      const log: string[] = [];
      for (const t of ['공격', '방어', '공격', '공격', '방어', '공격']) {
        if (s.status !== 'combat') break;
        const out = run(s, t, content);
        log.push(...out.messages);
        s = out.state;
      }
      return log;
    };
    expect(go()).toEqual(go());
  });
});

describe('M16.5 예고와 위협도', () => {
  const chargedAt = (hp: number) => {
    const s = run(chiefFight(), '방어').state;
    s.player.hp = hp;
    return s;
  };
  const big = (s: GameState, defending = false) =>
    bigStrikeDamage(s.player, certain, s.combat!, chiefOf(s), defending);

  it('예고된 일격이 치명적이면 예고에 경고를 붙이고 위협도는 감당할 수 없음', () => {
    const probe = chargedAt(999);
    const lethalHp = big(probe);
    expect(lethalHp).toBeGreaterThan(0);
    const s = chiefFight(certain, 1, lethalHp);
    const out = run(s, '방어');
    expect(out.messages.some((m) => m.includes('목숨이 위태롭다'))).toBe(true);
    expect(assessCombatThreat(out.state.player, out.state.combat!, certain)).toBe('deadly');
  });

  it('출혈이 예고 라운드와 펼침 라운드에 두 번 들면 그것까지 쳐서 경고한다', () => {
    const open = big(chargedAt(999));
    const s = chiefFight(certain, 1, open + 8);
    Object.assign(s.combat!.allies[0].status, { bleed: 3, bleedDmg: 5 });
    const out = run(s, '방어');
    expect(out.messages.some((m) => m.startsWith(TELEGRAPH))).toBe(true);
    expect(out.messages.some((m) => m.includes('목숨이 위태롭다'))).toBe(true);
  });

  it('치명적이지 않으면 경고하지 않는다', () => {
    const out = run(chiefFight(), '방어');
    expect(out.messages.some((m) => m.includes('목숨이 위태롭다'))).toBe(false);
  });

  it('위협 설명에 큰 초식을 알린다', () => {
    const p = game().player;
    expect(threatNotes(p, chiefFoe(), certain).some((n) => n.includes('큰 초식'))).toBe(true);
  });

  it('전투 메뉴가 기를 모으는 적을 보인다', () => {
    const s = chargedAt(999);
    const menu = combatMenu(s.player, certain, s.combat).join('\n');
    expect(menu).toContain('기를 모으는 중');
    expect(menu).toContain(chiefOf(s).snapshot.name);
  });

  it('봇은 막으면 사는 치명 일격 앞에서 방어한다', () => {
    const probe = chargedAt(999);
    const open = big(probe);
    const guarded = big(probe, true);
    expect(guarded).toBeLessThan(open);
    const s = chargedAt(guarded + 1);
    expect(heuristicCommand(s, certain, new Rng(1))).toEqual({ type: 'defend' });
    const safe = chargedAt(open + 50);
    expect(heuristicCommand(safe, certain, new Rng(1)).type).not.toBe('defend');
  });

  it('큰 초식에 쓰러지는 일은 늘 치명 경고 뒤에만 온다', () => {
    let bigDeaths = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(seed);
      let s = chiefFight(content, seed, 40 + (seed % 5) * 10);
      let prev: string[] = [];
      for (let turn = 0; turn < 40 && s.status === 'combat'; turn++) {
        const out = step(s, cmd(rng.next() < 0.7 ? '공격' : '방어'), content);
        if (out.state.status === 'dead' && out.messages.some((m) => m.startsWith('⚡ '))) {
          bigDeaths++;
          expect(
            prev.some((m) => m.includes('목숨이 위태롭다')),
            `seed ${seed}`,
          ).toBe(true);
        }
        prev = out.messages;
        s = out.state;
      }
    }
    expect(bigDeaths).toBeGreaterThan(0);
  });
});
