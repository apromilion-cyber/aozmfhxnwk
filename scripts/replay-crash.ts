/**
 * 크래시 리포트 재현: 기록된 "명령 직전 상태"에 같은 명령을 다시 넣어 본다.
 * 사용법: npm run replay:crash -- <크래시 파일 경로>   (경로 생략 시 가장 최근 것)
 */
import { loadContent } from '../src/content/load.js';
import { deserialize } from '../src/engine/save.js';
import { step } from '../src/engine/step.js';
import { listCrashReports, readCrashReport } from '../src/ui/crash.js';

const path = process.argv[2] ?? listCrashReports().at(-1);
if (!path) {
  console.log('크래시 기록이 없습니다.');
  process.exit(0);
}
const report = readCrashReport(path);
console.log(
  `${path}\n  ${report.time} · v${report.gameVersion} · ${report.platform} · ${report.kind}`,
);
console.log(`  메시지: ${report.message}`);
if (!report.state || !report.command) {
  console.log('  상태·명령이 없는 치명적 오류 기록입니다. 스택:\n' + report.stack);
  process.exit(0);
}
const content = loadContent();
const state = deserialize(report.state, content);
console.log(`  명령: ${JSON.stringify(report.command)} · 상태: ${state.status}, ${state.tick}틱`);
try {
  const r = step(state, report.command, content);
  console.log('  재현되지 않았습니다 (이미 고쳐졌거나 콘텐츠가 달라졌습니다). 출력:');
  for (const m of r.messages) console.log('    ' + m);
} catch (err) {
  console.log('  재현됨:');
  console.log(err instanceof Error ? err.stack : String(err));
  process.exitCode = 1;
}
