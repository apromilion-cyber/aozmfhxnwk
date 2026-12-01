/**
 * 콘텐츠 색인 생성 (M13.2): `data/` 의 JSON 파일들을 정적 import 하는 `src/content/sources.gen.ts` 를 만든다.
 *
 * 사용법: npm run content:index           색인을 다시 쓴다
 *         npm run content:index -- --check 색인이 data/ 와 맞는지만 검사한다 (validate:data 가 부른다)
 *
 * 목록형 콘텐츠(무공·적·기연 등)는 `data/<이름>.json` 하나, 또는 `data/<이름>/*.json` 여러 개,
 * 또는 둘 다로 둘 수 있다. 합치는 순서는 단일 파일 → 폴더 안 파일 이름순(결정론).
 * 정적 import 이므로 단일 실행 파일(esbuild)·npm 빌드에도 그대로 묶인다.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 콘텐츠 키 → data/ 안의 이름. list 는 여러 파일을 이어 붙일 수 있는 배열형 */
export const SOURCES = [
  { key: 'martialArts', name: 'martial-arts', list: true },
  { key: 'regions', name: 'regions', list: true },
  { key: 'zones', name: 'zones', list: true },
  { key: 'backgrounds', name: 'backgrounds', list: true },
  { key: 'realms', name: 'realms', list: true },
  { key: 'enemies', name: 'enemies', list: true },
  { key: 'encounters', name: 'encounters', list: true },
  { key: 'balance', name: 'balance', list: false },
  { key: 'narration', name: 'narration', list: false },
  { key: 'factions', name: 'factions', list: true },
  { key: 'names', name: 'names', list: false },
  { key: 'items', name: 'items', list: true },
  { key: 'worldText', name: 'world-text', list: false },
  { key: 'styleMatchups', name: 'style-matchups', list: false },
  { key: 'manuals', name: 'manuals', list: true },
  { key: 'fortunes', name: 'fortunes', list: true },
  { key: 'delves', name: 'delves', list: true },
  { key: 'landmarks', name: 'landmarks', list: true },
  { key: 'formations', name: 'formations', list: true },
  { key: 'patterns', name: 'patterns', list: true },
  { key: 'bondEvents', name: 'bonds', list: true },
  { key: 'topics', name: 'topics', list: true },
  { key: 'missions', name: 'missions', list: true },
  { key: 'facilities', name: 'facilities', list: true },
  { key: 'goods', name: 'goods', list: true },
  { key: 'archetypes', name: 'archetypes', list: true },
  { key: 'arcs', name: 'arcs', list: true },
  { key: 'legacy', name: 'legacy', list: false },
  { key: 'tutorial', name: 'tutorial', list: true },
] as const;

export const GEN_PATH = 'src/content/sources.gen.ts';

/** data/ 기준 상대 경로 목록 (예: 'enemies.json', 'enemies/north.json') */
export type DataFiles = readonly string[];

/** 콘텐츠 키마다 합칠 파일 목록 (단일 파일 먼저, 폴더 파일은 이름순) */
export function planSources(files: DataFiles): { key: string; files: string[] }[] {
  const set = new Set(files);
  return SOURCES.map((s) => {
    const single = set.has(`${s.name}.json`) ? [`${s.name}.json`] : [];
    const inDir = files
      .filter((f) => f.startsWith(`${s.name}/`) && f.endsWith('.json'))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (!s.list && inDir.length)
      throw new Error(
        `data/${s.name}/ : '${s.key}' 는 파일 하나(data/${s.name}.json)만 쓸 수 있습니다`,
      );
    const all = [...single, ...inDir];
    if (!all.length) throw new Error(`data/${s.name}.json 또는 data/${s.name}/*.json 이 없습니다`);
    return { key: s.key, files: all };
  });
}

/** 생성 파일의 내용 (같은 파일 목록 → 같은 문자열) */
export function renderIndex(files: DataFiles): string {
  const plan = planSources(files);
  const imports: string[] = [];
  const fields: string[] = [];
  for (const { key, files: parts } of plan) {
    const names = parts.map((f, i) => {
      const id = `${key}${i}`;
      imports.push(`import ${id} from '../../data/${f}' with { type: 'json' };`);
      return id;
    });
    fields.push(
      names.length === 1
        ? `  ${key}: ${names[0]},`
        : `  ${key}: [${names.map((n) => `...${n}`).join(', ')}],`,
    );
  }
  return [
    '// 자동 생성 파일 — `npm run content:index` 로 다시 만든다. 손으로 고치지 않는다.',
    '// 목록형 콘텐츠는 data/<이름>.json 다음에 data/<이름>/*.json 을 파일 이름순으로 이어 붙인다.',
    ...imports,
    '',
    'export const rawContent: Record<string, unknown> = {',
    ...fields,
    '};',
    '',
  ].join('\n');
}

/** data/ 아래 JSON 파일 목록 (한 단계 폴더까지) */
export function listDataFiles(dataDir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dataDir)) {
    const p = join(dataDir, entry);
    if (statSync(p).isDirectory()) {
      for (const sub of readdirSync(p)) if (sub.endsWith('.json')) out.push(`${entry}/${sub}`);
    } else if (entry.endsWith('.json')) out.push(entry);
  }
  return out.sort();
}

/** 색인이 data/ 와 맞으면 null, 아니면 이유 */
export function checkIndex(root = '.'): string | null {
  const want = renderIndex(listDataFiles(join(root, 'data')));
  const path = join(root, GEN_PATH);
  const have = existsSync(path) ? readFileSync(path, 'utf8') : '';
  return have === want
    ? null
    : `${GEN_PATH} 가 data/ 와 맞지 않습니다. npm run content:index 를 실행하세요.`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const problem = checkIndex();
    if (problem) {
      console.error(`✘ ${problem}`);
      process.exit(1);
    }
    console.log('✔ 콘텐츠 색인이 최신입니다');
  } else {
    writeFileSync(GEN_PATH, renderIndex(listDataFiles('data')), 'utf8');
    console.log(`콘텐츠 색인을 썼습니다: ${GEN_PATH}`);
  }
}
