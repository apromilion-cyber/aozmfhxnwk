/**
 * 서술 템플릿 엔진 (순수 함수, IO·전역 난수 없음).
 *
 * 문법
 * - `{var}`                 변수 치환. 없는 변수는 그대로 남는다.
 * - `[가|나|다]`             인라인 변주: 하나를 고른다 (pick 콜백). `|` 가 없으면 글자 그대로.
 * - `{?cond:참}`             조건이 참일 때만 출력.
 * - `{?cond:참|거짓}`        조건 분기.
 *   cond: `var`(참 같은 값) · `!var` · `var op 값` (op: = != < > <= >=).
 *   양쪽이 모두 숫자면 수로, 아니면 문자열로 비교한다.
 * 분기·변주 안에 다른 템플릿 요소를 중첩할 수 있다.
 */

export type Vars = Readonly<Record<string, string | number | boolean | undefined>>;
/** n 개 중 하나의 인덱스를 고른다 */
export type Pick = (n: number) => number;

type Node =
  | { k: 'text'; v: string }
  | { k: 'var'; name: string }
  | { k: 'alt'; options: Node[][] }
  | { k: 'if'; cond: Cond; then: Node[]; else: Node[] };

type Op = '=' | '!=' | '<' | '>' | '<=' | '>=';
type Cond =
  | { k: 'truthy'; name: string; negate: boolean }
  | { k: 'cmp'; name: string; op: Op; value: string };

export class TemplateError extends Error {
  override name = 'TemplateError';
}

const COND_RE = /^(\w+)\s*(<=|>=|!=|=|<|>)\s*([^\s]+)$/;
const NAME_RE = /^!?\w+$/;

function parseCond(src: string, whole: string): Cond {
  const t = src.trim();
  const m = COND_RE.exec(t);
  if (m) return { k: 'cmp', name: m[1] ?? '', op: (m[2] ?? '=') as Op, value: m[3] ?? '' };
  if (NAME_RE.test(t)) {
    const negate = t.startsWith('!');
    return { k: 'truthy', name: negate ? t.slice(1) : t, negate };
  }
  throw new TemplateError(`조건식을 읽을 수 없습니다: "${src}" (템플릿: ${whole})`);
}

/** 재귀 하강 파서. stops 에 든 문자를 만나면 그 위치에서 멈춘다. */
class Parser {
  i = 0;
  constructor(readonly src: string) {}

  fail(msg: string): never {
    throw new TemplateError(`${msg} (위치 ${this.i}, 템플릿: ${this.src})`);
  }

  seq(stops: string): Node[] {
    const out: Node[] = [];
    let buf = '';
    const flush = () => {
      if (buf) out.push({ k: 'text', v: buf });
      buf = '';
    };
    while (this.i < this.src.length) {
      const ch = this.src[this.i] ?? '';
      if (stops.includes(ch)) break;
      if (ch === '[') {
        flush();
        out.push(...this.alt());
      } else if (ch === '{' && this.src[this.i + 1] === '?') {
        flush();
        out.push(this.cond());
      } else if (ch === '{') {
        const end = this.src.indexOf('}', this.i);
        const name = end < 0 ? '' : this.src.slice(this.i + 1, end);
        if (/^\w+$/.test(name)) {
          flush();
          out.push({ k: 'var', name });
          this.i = end + 1;
        } else {
          buf += ch;
          this.i += 1;
        }
      } else if (ch === ']' || ch === '}') {
        this.fail(`짝이 맞지 않는 '${ch}'`);
      } else {
        buf += ch;
        this.i += 1;
      }
    }
    flush();
    return out;
  }

  /** `[가|나]` → 변주. `|` 가 없는 `[번호]` 는 글자 그대로 둔다. */
  alt(): Node[] {
    this.i += 1; // [
    const options: Node[][] = [this.seq('|]')];
    while (this.src[this.i] === '|') {
      this.i += 1;
      options.push(this.seq('|]'));
    }
    if (this.src[this.i] !== ']') this.fail("'['가 닫히지 않았습니다");
    this.i += 1;
    if (options.length < 2)
      return [{ k: 'text', v: '[' }, ...(options[0] ?? []), { k: 'text', v: ']' }];
    return [{ k: 'alt', options }];
  }

  cond(): Node {
    this.i += 2; // {?
    const colon = this.src.indexOf(':', this.i);
    if (colon < 0) this.fail("조건 뒤에 ':'가 없습니다");
    const cond = parseCond(this.src.slice(this.i, colon), this.src);
    this.i = colon + 1;
    const then = this.seq('|}');
    let otherwise: Node[] = [];
    if (this.src[this.i] === '|') {
      this.i += 1;
      otherwise = this.seq('}');
    }
    if (this.src[this.i] !== '}') this.fail("'{?'가 닫히지 않았습니다");
    this.i += 1;
    return { k: 'if', cond, then, else: otherwise };
  }
}

const cache = new Map<string, Node[]>();

function parse(src: string): Node[] {
  let nodes = cache.get(src);
  if (!nodes) {
    const p = new Parser(src);
    nodes = p.seq('');
    if (p.i < src.length) p.fail('해석하지 못한 문자가 남았습니다');
    cache.set(src, nodes);
  }
  return nodes;
}

/** 문법 검사. 오류면 TemplateError. 사용하는 변수 이름 목록을 돌려준다. */
export function checkTemplate(src: string): string[] {
  const names = new Set<string>();
  const walk = (nodes: Node[]): void => {
    for (const n of nodes) {
      if (n.k === 'var') names.add(n.name);
      else if (n.k === 'alt') n.options.forEach(walk);
      else if (n.k === 'if') {
        names.add(n.cond.name);
        walk(n.then);
        walk(n.else);
      }
    }
  };
  walk(parse(src));
  return [...names].sort();
}

const isNum = (x: string) => x !== '' && Number.isFinite(Number(x));

export function evalCond(c: Cond, vars: Vars): boolean {
  const raw = vars[c.name];
  if (c.k === 'truthy') {
    const truthy = raw !== undefined && raw !== false && raw !== 0 && raw !== '';
    return c.negate ? !truthy : truthy;
  }
  if (raw === undefined) return false;
  const a = String(raw);
  const b = c.value;
  if (isNum(a) && isNum(b)) {
    const x = Number(a);
    const y = Number(b);
    switch (c.op) {
      case '=':
        return x === y;
      case '!=':
        return x !== y;
      case '<':
        return x < y;
      case '>':
        return x > y;
      case '<=':
        return x <= y;
      case '>=':
        return x >= y;
    }
  }
  switch (c.op) {
    case '=':
      return a === b;
    case '!=':
      return a !== b;
    default:
      return false; // 문자열 대소 비교는 지원하지 않는다
  }
}

/** 독립된 조건식 (데이터의 `when` 필드) */
export function checkCondition(src: string): string {
  return parseCond(src, src).name;
}

export function testCondition(src: string, vars: Vars): boolean {
  return evalCond(parseCond(src, src), vars);
}

function render(nodes: Node[], vars: Vars, pick: Pick): string {
  let out = '';
  for (const n of nodes) {
    switch (n.k) {
      case 'text':
        out += n.v;
        break;
      case 'var': {
        const v = vars[n.name];
        out += v === undefined ? `{${n.name}}` : String(v);
        break;
      }
      case 'alt': {
        const idx = Math.min(n.options.length - 1, Math.max(0, pick(n.options.length)));
        out += render(n.options[idx] ?? [], vars, pick);
        break;
      }
      case 'if':
        out += render(evalCond(n.cond, vars) ? n.then : n.else, vars, pick);
        break;
    }
  }
  return out;
}

/** 템플릿을 채운다. pick 이 없으면 인라인 변주는 첫 번째를 쓴다. */
export function renderTemplate(src: string, vars: Vars = {}, pick: Pick = () => 0): string {
  return render(parse(src), vars, pick);
}

// ── 변주 목록에서 고르기 ──

/** 데이터의 서술 한 줄: 문자열이거나 조건·가중치가 붙은 객체 */
export type Variant =
  string | { text: string; when?: string | undefined; weight?: number | undefined };

export const variantText = (v: Variant) => (typeof v === 'string' ? v : v.text);
const variantWhen = (v: Variant) => (typeof v === 'string' ? undefined : v.when);
const variantWeight = (v: Variant) => (typeof v === 'string' ? 1 : (v.weight ?? 1));

/**
 * 조건을 만족하는 변주 중 하나의 인덱스를 고른다.
 * - `avoid`(직전에 쓴 인덱스)는 다른 후보가 있으면 제외해 같은 문장 반복을 막는다.
 * - 가중치 합 위에서 균등 난수 하나(`roll` ∈ [0,1))로 고른다.
 */
export function chooseVariant(
  variants: readonly Variant[],
  vars: Vars,
  roll: number,
  avoid: number | undefined,
): number {
  let pool = variants
    .map((v, i) => ({ i, w: variantWeight(v), when: variantWhen(v) }))
    .filter((x) => x.w > 0 && (x.when === undefined || testCondition(x.when, vars)));
  if (pool.length > 1 && avoid !== undefined) pool = pool.filter((x) => x.i !== avoid);
  if (pool.length === 0) return 0;
  const total = pool.reduce((s, x) => s + x.w, 0);
  let r = roll * total;
  for (const x of pool) {
    r -= x.w;
    if (r < 0) return x.i;
  }
  return pool[pool.length - 1]?.i ?? 0;
}
