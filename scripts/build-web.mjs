// 웹 터미널 빌드 (M20.5): src/web/main.ts → build/web/app.js + index.html. 정적 파일이라 어디든 올리면 된다.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const out = new URL('../build/web/', import.meta.url);
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [new URL('../src/web/main.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  outfile: new URL('app.js', out).pathname,
  logLevel: 'info',
});
copyFileSync(new URL('../web/index.html', import.meta.url), new URL('index.html', out));
console.log(`웹 터미널: ${out.pathname}index.html`);
