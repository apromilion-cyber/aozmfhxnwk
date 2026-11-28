import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const path = process.argv[2];
assert(path, '사용법: node scripts/smoke-release.mjs <실행 파일>');
const executable = resolve(path);
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const home = mkdtempSync(join(tmpdir(), 'murim-release-'));
const savePath = join(home, 'slot1.json');
const legacyPath = join(home, 'legacy.json');
const readSave = () => JSON.parse(readFileSync(savePath, 'utf8'));

function play(args, input = '', expectedStatus = 0) {
  const result = spawnSync(executable, args, {
    cwd: home,
    env: { ...process.env, MURIM_HOME: home },
    input,
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
  return result;
}

try {
  assert.equal(play(['--version']).stdout.trim(), `murim-rogue ${version}`);

  const started = play(['--reader', 'release-smoke'], '검증무인\n1\ny\n지도\n저장\n종료\n');
  assert.match(started.stdout, /화면낭독기 모드로 시작합니다/);
  assert.match(started.stdout, /주변 지형/);
  assert.match(started.stdout, /위험 \d+단계/);
  assert.doesNotMatch(started.stdout, /위험 !|@ 나/);
  assert.match(started.stdout, /생애를 기록했다/);
  const fresh = readSave();
  assert.equal(fresh.player.name, '검증무인');
  assert.match(play(['--reader'], 'y\n휴식\n종료\n').stdout, /이어서 하겠는가/);
  const continued = readSave();
  assert.equal(continued.player.name, fresh.player.name);
  assert(continued.tick > fresh.tick);

  copyFileSync(new URL('save-v1.json', fixtures), savePath);
  copyFileSync(new URL('legacy-v1.json', fixtures), legacyPath);
  const old = readSave();
  const oldLegacy = readFileSync(legacyPath, 'utf8');
  assert.match(play(['--family']).stdout, /생애 2번/);
  assert.match(play(['--plain'], 'y\n보기\n종료\n').stdout, /이어서 하겠는가/);
  const migrated = readSave();
  assert.equal(migrated.version, fresh.version);
  assert.equal(migrated.player.name, old.player.name);
  assert.equal(migrated.player.exp, old.player.exp);
  assert.equal(readFileSync(legacyPath, 'utf8'), oldLegacy);

  const ended = play(['--plain'], 'y\n객잔\n은거 확정\nn\n');
  assert.match(ended.stdout, /다시 환생하겠는가/);
  assert(!existsSync(savePath));
  const past = JSON.parse(oldLegacy);
  const settled = JSON.parse(readFileSync(legacyPath, 'utf8'));
  const last = settled.lives.at(-1);
  assert(settled.version > past.version);
  assert.equal(settled.lives.length, past.lives.length + 1);
  assert.equal(last.name, old.player.name);
  assert.equal(last.endingId, 'hermit');
  assert.equal(settled.points, past.points + last.points);

  const futureSave = JSON.stringify({ ...migrated, version: migrated.version + 1 });
  writeFileSync(savePath, futureSave);
  assert.match(play(['--plain'], 'n\n', 1).stderr, /더 최신 버전/);
  assert.equal(readFileSync(savePath, 'utf8'), futureSave);

  const futureLegacy = JSON.stringify({ ...settled, version: settled.version + 1 });
  writeFileSync(legacyPath, futureLegacy);
  assert.match(play(['--family'], '', 1).stderr, /더 새 버전/);
  assert.match(play(['--plain'], '', 1).stderr, /더 새 버전/);
  assert.equal(readFileSync(legacyPath, 'utf8'), futureLegacy);
  assert(!existsSync(`${legacyPath}.bak`));
  assert(!existsSync(join(home, 'crash')));

  const saveText = JSON.stringify(migrated);
  const settledText = JSON.stringify(settled);
  writeFileSync(savePath, saveText);
  writeFileSync(legacyPath, settledText);
  mkdirSync(`${legacyPath}.tmp`);
  play(['--plain'], 'y\n객잔\n은거 확정\n', 1);
  assert.equal(readFileSync(savePath, 'utf8'), saveText);
  assert.equal(readFileSync(legacyPath, 'utf8'), settledText);
  rmSync(`${legacyPath}.tmp`, { recursive: true });

  assert.match(play(['--reader']).stdout, /중단된 생애 기록을 복구했다/);
  assert(!existsSync(savePath));
  const recovered = JSON.parse(readFileSync(legacyPath, 'utf8'));
  assert.deepEqual(recovered.lives, [...settled.lives, last]);
  assert.equal(recovered.points, settled.points + last.points);
  assert.doesNotMatch(play(['--reader']).stdout, /중단된 생애 기록을 복구했다/);
  assert.deepEqual(JSON.parse(readFileSync(legacyPath, 'utf8')), recovered);

  const { perks } = JSON.parse(
    readFileSync(new URL('../data/legacy.json', import.meta.url), 'utf8'),
  );
  mkdirSync(`${savePath}.tmp`);
  play(['--plain', 'release-rebirth'], 'n\n후속무인\n1\ny\n1\n\n', 1);
  assert(!existsSync(savePath));
  const spent = JSON.parse(readFileSync(legacyPath, 'utf8'));
  assert.equal(spent.points, recovered.points - perks[0].cost);
  rmSync(`${savePath}.tmp`, { recursive: true });

  assert.match(play(['--reader'], 'y\n종료\n').stdout, /중단된 생애 기록을 복구했다/);
  assert.equal(readSave().player.name, '후속무인');
  assert.deepEqual(JSON.parse(readFileSync(legacyPath, 'utf8')), spent);
  console.log('배포본 확인 완료 — 실행, 저장, 이어하기, 구버전 호환, 생애 결산 및 복구');
} finally {
  rmSync(home, { recursive: true, force: true });
}
