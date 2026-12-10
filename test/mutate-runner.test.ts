// 돌연변이 실행기(scripts/mutate.ts) 자체의 시험 — 검증기도 돌았음을 증명해야 한다.
//   임시 폴더의 작은 저장소(src/calc.ts · test/calc.test.ts · test/mutations/*.ts)에 --root 로 돌린다:
//   ① 잡는 돌연변이 · 놓치는 돌연변이 · 시험을 멈추게 하는 돌연변이(시간 초과 → 나무째 죽임)를 세고 원본 바이트로 되돌린다 · 종료 1
//   ② 낡은 목록(바꿀 글 0번)은 돌리지 않고 2 ③ 앞 실행이 남긴 일지는 먼저 되돌리고 3
//   ④ Ctrl+C · TERM 이면 도는 시험 나무도 끈다(소스 대조는 모든 OS · 행동은 POSIX — 11-13 리포트 #2211 하 8.9)
//   ⑤ 기대한 시험만(--test-name-pattern) · --full 은 통째 · 기대한 시험이 원본에서 통과로 안 보이면 3
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = process.cwd();
const TSX = pathToFileURL(require.resolve('tsx')).href;
let root = '';
const CALC = "export const add = (a: number, b: number) => a + b;\nexport const label = 'calc';\n";

const runner = (...args: string[]) =>
  spawnSync(
    process.execPath,
    ['--import', TSX, join(REPO, 'scripts', 'mutate.ts'), '--root', root, ...args],
    {
      encoding: 'utf8',
      timeout: 180_000,
    },
  );

before(() => {
  root = mkdtempSync(join(tmpdir(), 'mutate-runner-'));
  mkdirSync(join(root, 'src'));
  mkdirSync(join(root, 'test', 'mutations'), { recursive: true });
  writeFileSync(join(root, 'src', 'calc.ts'), CALC);
  writeFileSync(
    join(root, 'test', 'calc.test.ts'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../src/calc';\n" +
      "test('① 더하기', () => { assert.equal(add(1, 2), 3); });\n",
  );
  writeFileSync(
    join(root, 'test', 'mutations', 'demo.ts'),
    'export default { about: "시험용", tests: ["test/calc.test.ts"], mutations: [\n' +
      '  { id: "K1", name: "빼기", edits: [{ file: "src/calc.ts", from: "a + b", to: "a - b" }], expect: [/^① 더하기/] },\n' +
      '  { id: "K2", name: "안 보는 글", edits: [{ file: "src/calc.ts", from: "\'calc\'", to: "\'calx\'" }] },\n' +
      '  { id: "K3", name: "멈춤", edits: [{ file: "src/calc.ts", from: "a + b", to: "(() => { while (true) {} })()" }] },\n' +
      '] };\n',
  );
  // ⑤ a second file: the expected test and another one that leaves a mark when it runs
  writeFileSync(
    join(root, 'test', 'two.test.ts'),
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { writeFileSync } from 'node:fs';\nimport { label } from '../src/calc';\n" +
      "test('② 라벨', () => { assert.equal(label, 'calc'); });\n" +
      "test('③ 다른 시험', () => { writeFileSync('ran-other.txt', 'x'); });\n",
  );
  writeFileSync(
    join(root, 'test', 'mutations', 'focus.ts'),
    'export default { about: "기대한 시험만", tests: ["test/two.test.ts"], mutations: [\n' +
      '  { id: "K4", name: "라벨", edits: [{ file: "src/calc.ts", from: "\'calc\'", to: "\'calx\'" }], expect: [/^② 라벨/] },\n' +
      '] };\n',
  );
  writeFileSync(
    join(root, 'test', 'mutations', 'renamed.ts'),
    'export default { about: "이름이 바뀐 시험", tests: ["test/two.test.ts"], mutations: [\n' +
      '  { id: "R1", name: "옛 이름", edits: [{ file: "src/calc.ts", from: "\'calc\'", to: "\'calx\'" }], expect: [/^② 옛 이름/] },\n' +
      '] };\n',
  );
  writeFileSync(
    join(root, 'test', 'mutations', 'stale.ts'),
    'export default { about: "낡음", tests: ["test/calc.test.ts"], mutations: [\n' +
      '  { id: "S1", name: "없는 글", edits: [{ file: "src/calc.ts", from: "a * b", to: "a / b" }] },\n' +
      '] };\n',
  );
});

after(() => rmSync(root, { recursive: true, force: true }));

test('① 잡음 · 놓침 · 시간 초과(나무째 죽임)를 세고, 원본 바이트로 되돌린다 — 놓친 것이 있으면 종료 1', () => {
  const r = runner('demo', '--timeout', '8');
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 1, out);
  assert.match(out, /잡음 K1 빼기/);
  assert.match(out, /놓침 K2 안 보는 글/);
  assert.match(out, /잡음 K3 멈춤 — 시간 초과/);
  assert.match(out, /demo 2\/3 · 놓침 K2/);
  assert.equal(readFileSync(join(root, 'src', 'calc.ts'), 'utf8'), CALC, '원본으로 안 돌아왔다');
  assert.equal(
    existsSync(join(root, 'test', 'mutations', '.journal.json')),
    false,
    '일지가 남았다',
  );
});

test('② 낡은 목록은 돌리지 않는다 — --check · 이름으로 돌려도 종료 2', () => {
  const c = runner('--check', 'stale');
  assert.equal(c.status, 2, c.stdout);
  assert.match(c.stdout, /S1: src\/calc\.ts: 바꿀 글이 0번/);
  const r = runner('stale');
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stdout, /낡은 목록\(돌리지 않음\)/);
  assert.equal(readFileSync(join(root, 'src', 'calc.ts'), 'utf8'), CALC);
});

test('③ 앞 실행이 남긴 일지 — 먼저 원본으로 되돌리고 종료 3(돌리지 않는다)', () => {
  writeFileSync(join(root, 'src', 'calc.ts'), CALC.replace('a + b', 'a - b'));
  writeFileSync(
    join(root, 'test', 'mutations', '.journal.json'),
    JSON.stringify({
      bundle: 'demo',
      id: 'K1',
      files: { 'src/calc.ts': Buffer.from(CALC).toString('base64') },
    }),
  );
  const r = runner('--list');
  assert.equal(r.status, 3, r.stdout);
  assert.match(r.stdout, /일지대로 원본을 되돌렸다: src\/calc\.ts/);
  assert.equal(readFileSync(join(root, 'src', 'calc.ts'), 'utf8'), CALC);
  assert.equal(existsSync(join(root, 'test', 'mutations', '.journal.json')), false);
});

test('④ Ctrl+C · TERM — 도는 시험 나무도 끄고 원본으로 되돌린다(POSIX 는 자식이 detached 라 터미널 신호가 안 간다 · 리포트 #2211 하 8.9)', async (t) => {
  // 소스 대조(모든 OS) — 신호 처리기가 되돌리기 **전에** 도는 시험 나무를 끈다 · 띄운 자식을 적는다
  const src = readFileSync(join(REPO, 'scripts', 'mutate.ts'), 'utf8').replace(/\r\n/g, '\n');
  const h = /process\.on\(sig, \(\) => \{([\s\S]*?)process\.exit\(130\)/.exec(src);
  assert.ok(h, '신호 처리기를 못 찾았다 — 시험을 고칠 것');
  assert.match(
    h[1],
    /if \(RUNNING\) killTree\(RUNNING\);[\s\S]*restoreActive\(\)/,
    '처리기가 도는 시험 나무를 먼저 끄지 않는다',
  );
  assert.match(src, /RUNNING = child\.pid \?\? null;/, '띄운 시험 자식을 적지 않는다');
  if (process.platform === 'win32') {
    // Windows 는 다른 프로세스에 SIGINT 를 못 보낸다(process.kill = TerminateProcess · 처리기가 안 돈다) — 행동은 POSIX 에서
    t.diagnostic('행동은 POSIX 만 — Windows 는 콘솔 그룹이 같아 원래 해당 없음');
    return;
  }
  // 행동(POSIX): 돌연변이 상태에서만 제 pid 를 적고 오래 자는 시험 — 그때 실행기에 SIGINT
  const pidFile = join(root, 'slow.pid');
  writeFileSync(
    join(root, 'test', 'slow.test.ts'),
    "import { test } from 'node:test';\nimport { readFileSync, writeFileSync } from 'node:fs';\n" +
      `test('느림', async () => { if (readFileSync('src/calc.ts', 'utf8').includes('SLOW')) { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); await new Promise((r) => setTimeout(r, 60_000)); } });\n`,
  );
  writeFileSync(
    join(root, 'test', 'mutations', 'slow.ts'),
    'export default { about: "느림", tests: ["test/slow.test.ts"], mutations: [\n' +
      '  { id: "W1", name: "느림", edits: [{ file: "src/calc.ts", from: "\'calc\'", to: "\'SLOW\'" }] },\n' +
      '] };\n',
  );
  try {
    const p = spawn(
      process.execPath,
      ['--import', TSX, join(REPO, 'scripts', 'mutate.ts'), '--root', root, 'slow'],
      { stdio: 'ignore' },
    );
    const t0 = Date.now();
    while (!existsSync(pidFile)) {
      assert.ok(Date.now() - t0 < 60_000, '느린 시험이 안 떴다');
      await new Promise((r) => setTimeout(r, 100));
    }
    const pid = Number(readFileSync(pidFile, 'utf8'));
    p.kill('SIGINT');
    await new Promise((r) => p.on('close', r));
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const t1 = Date.now();
    while (alive() && Date.now() - t1 < 5_000) await new Promise((r) => setTimeout(r, 100));
    const left = alive();
    if (left) process.kill(pid, 'SIGKILL');
    assert.equal(left, false, '실행기만 끝나고 시험 나무가 고아로 남았다');
    assert.equal(readFileSync(join(root, 'src', 'calc.ts'), 'utf8'), CALC, '원본으로 안 돌아왔다');
  } finally {
    rmSync(join(root, 'test', 'slow.test.ts'), { force: true });
    rmSync(join(root, 'test', 'mutations', 'slow.ts'), { force: true });
    rmSync(pidFile, { force: true });
  }
});

test('⑤ 기대한 시험만 돌린다(--test-name-pattern) — 기대 밖 시험은 안 돈다 · --full 은 통째 · 기대한 시험이 원본에서 통과로 안 보이면 3', () => {
  const marker = join(root, 'ran-other.txt');
  rmSync(marker, { force: true });
  const r = runner('focus');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /원본 통과 · 기대한 시험만/);
  assert.match(r.stdout, /잡음 K4 라벨/);
  assert.equal(existsSync(marker), false, '기대 밖 시험(③)이 돌았다');
  const f = runner('focus', '--full');
  assert.equal(f.status, 0, f.stdout + f.stderr);
  assert.match(f.stdout, /원본 통과 · 시험 파일 통째\(--full\)/);
  assert.equal(existsSync(marker), true, '--full 은 파일을 통째로 돈다');
  // an expected name that no test has any more: stop (3) instead of a verdict on a run that never looked
  const n = runner('renamed');
  assert.equal(n.status, 3, n.stdout);
  assert.match(n.stdout, /기대한 시험이 원본 실행에서 통과로 안 보인다/);
  assert.match(n.stdout, /R1 \/\^② 옛 이름\//);
  assert.equal(readFileSync(join(root, 'src', 'calc.ts'), 'utf8'), CALC);
  rmSync(marker, { force: true });
});
