/**
 * 단일 실행 파일 빌드 (Node SEA). Node 없이 실행되는 배포본을 만든다.
 * 실행 중인 OS·CPU 용 파일만 만든다 (OS 별 배포본은 각 OS 의 CI 에서 빌드).
 *
 *  1) esbuild 로 src/index.ts + data/*.json 을 CJS 파일 하나로 묶는다
 *  2) node --experimental-sea-config 로 실행 블롭을 만든다
 *  3) 현재 node 실행 파일을 복사해 postject 로 블롭을 주입한다
 *
 * 결과: build/sea/murim-rogue(.exe)
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const OUT = 'build/sea';
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const exe = join(OUT, win ? 'murim-rogue.exe' : 'murim-rogue');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: join(OUT, 'murim.cjs'),
  banner: { js: 'globalThis.__MURIM_SEA__ = true;' },
  define: { 'import.meta.url': '"file:///murim-rogue-sea"' },
  logLevel: 'warning',
});

writeFileSync(
  join(OUT, 'sea-config.json'),
  JSON.stringify({
    main: join(OUT, 'murim.cjs'),
    output: join(OUT, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
  }),
);
execFileSync(process.execPath, ['--experimental-sea-config', join(OUT, 'sea-config.json')], {
  stdio: 'inherit',
});

copyFileSync(process.execPath, exe);
if (mac) execFileSync('codesign', ['--remove-signature', exe], { stdio: 'inherit' });
const postject = join('node_modules', '.bin', win ? 'postject.cmd' : 'postject');
execFileSync(
  postject,
  [
    exe,
    'NODE_SEA_BLOB',
    join(OUT, 'sea-prep.blob'),
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    ...(mac ? ['--macho-segment-name', 'NODE_SEA'] : []),
  ],
  { stdio: 'inherit', shell: win },
);
if (mac) execFileSync('codesign', ['--sign', '-', exe], { stdio: 'inherit' });

const mb = (statSync(exe).size / 1024 / 1024).toFixed(0);
console.log(`단일 실행 파일: ${exe} (${mb}MB, ${process.platform}-${process.arch})`);
