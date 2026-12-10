// 내보낼 목록(scripts/export-manifest.ts · ADR-005 #3170 ①) — 한 정의에서 두 목록: (가) 공개 트리(D4) · (나) 꾸러미 입력(D9)
// 지키는 것: ① 공개 트리 = 범위 안 추적 파일만(위생 게이트가 보는 목록과 같은 함수) · every tracked file is inside the scope (no private
//   note committed by mistake) · README.md is in the scope ② 꾸러미 소스 입력 = 정의마다 하나 이상 ·
//   추적 입력은 공개 트리 안(밖이면 problems) · 빌드 결과는 폴더째 · 없으면 problems ③ 네이티브 닫힘(실제 lock) = D9 이름 그대로(OS 마다 —
//   바뀌면 D9 를 다시 본다) ④ 닫힘 규칙(가짜 lock): os · cpu · libc · `!` · 안쪽 node_modules 먼저 · 깔 때만 쓰는 것 빼기 · lock 에 없는
//   딸림 · dev ⑤ 이 PC 의 node_modules 에 이 PC OS 의 네이티브가 그 판으로 있다 ⑥ CLI: stdout 목록(가지치기 뒤) · --scan · 종료 0 · 1 · 2
//   (임시 저장소 --root) ⑦ 가지치기 규칙: 빌드 · 문서 · 시험 전용은 빼고 라이선스 · 고지 · package.json · 바이너리는 꼭 남긴다 · 안쪽
//   node_modules 는 뺀다 · 실행 파일 목록 · 입구 · 라이선스가 빠지면 problems ⑧ 이 PC node_modules(실제): 가지치기 뒤 실행 파일이 남고
//   결과물 위생 게이트의 걸림 0 · better-sqlite3 의 prebuild 는 이 OS 판 하나만(13.x 는 여덟 OS 판이 다 온다 · #3566 04 ③).
// ⑨ the shape of the public repository — the two READMEs link to each other · CLAUDE.md loads AGENTS.md · CLAUDE.local.md is not
//   tracked ⑩ relative .md links resolve to tracked files ⑪ 공개 트리가 스스로 닫혀 있다 — 공개 트리의
//   돌연변이 묶음이 고치는 파일 · 돌리는 시험이 모두 공개 트리 안(밖이면 공개 저장소의 npm test 가 빨갛다)
// ⑫ paths a reader is told to follow — public .md files (design notes and the docs index aside) and the messages .sh scripts
//   print — do not lead into the maintainer's private notes (a folder CLAUDE.md, docs/claude/, plugin/ …)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import {
  DOCS_PUBLIC,
  entryFiles,
  fits,
  inPublicScope,
  mdLinkProblems,
  nativeClosure,
  nativePacks,
  nativePresence,
  noteRefProblems,
  OS_TARGETS,
  packageSources,
  PACKAGE_SOURCES,
  packProblems,
  privateTracked,
  prunePack,
  publicList,
  readLock,
  resolveIn,
  trackedFiles,
  type Lock,
  type OsTarget,
  prebuildOf,
} from '../scripts/export-manifest';
import { prebuildName } from '../src/db/sqlite-open';
import { realCtx, scanFiles } from '../scripts/hygiene-scan';
import { loadBundles, testsOf } from './mutations/core';

const ROOT = join(__dirname, '..');
const tmp = mkdtempSync(join(os.tmpdir(), 'export-manifest-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const put = (dir: string, rel: string, text: string) => {
  const f = join(dir, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
};

test('① 공개 트리 — 추적 파일이 모두 범위 안(비공개 노트를 커밋하지 않았다) · README.md 포함 · 밖 = 폴더 CLAUDE.md · CLAUDE.local.md · 운영 노트 docs · 플러그인 · 재접속 기준표 · PDF · docs 는 허용 목록', () => {
  const tracked = trackedFiles(ROOT);
  const pub = publicList(ROOT, tracked);
  assert.ok(pub.length >= 400, `공개 트리 ${pub.length} — 탐색기 고장?`);
  assert.deepEqual(pub, tracked.filter(inPublicScope), '추적 파일 중 범위 안 것 그대로(순서까지)');
  assert.deepEqual(privateTracked(tracked), [], '공개 범위 밖 추적 파일 — 운영 노트는 git 밖(겹친 노트)에 둔다 · 빼려면 git rm --cached');
  for (const must of [
    'README.md',
    'src/index.ts',
    'package.json',
    'LICENSE',
    'src/agent-scripts/setup-hub-tls.ps1',
    'docs/README.md',
    'docs/REST.md',
    'docs/DESIGN-hub-auth.md',
    'docs/history/RUN_GUIDE.md',
    'SECURITY.md',
    'CODE_OF_CONDUCT.md',
    'CONTRIBUTING.md',
    'CHANGELOG.md',
    'AGENTS.md',
    'CLAUDE.md',
    'README.ko.md',
    '.github/workflows/ci.yml',
  ])
    assert.ok(pub.includes(must), must);
  assert.deepEqual(pub.filter((f) => f.startsWith('docs/') && !DOCS_PUBLIC.test(f)), [], 'docs 는 허용 목록(DOCS_PUBLIC)만');
  // The scope itself, on a made-up list: the repository tracks none of the private files, so the check above alone would
  // still pass if the scope let everything in. Test guides and the glossary are public; only the baselines are not (#3464 C2).
  const priv = [
    'src/x/CLAUDE.md',
    'CLAUDE.local.md',
    'docs/claude/deploy.md',
    'docs/a.md',
    'docs/sql-test-scenarios/x.md',
    'plugin/p/README.md',
    'bridge/hub-bridge.cjs',
    'test/reconnect/baselines/x.json',
    'ADR-002.docx.pdf',
    'nginx.conf.example',
    'test/plugin-c2.test.ts',
    'test/claude-md-budget.test.ts',
    'test/auth-client/e2e-plugin.ts',
    'test/hub-bridge.test.ts',
    'RestAPI/x.http',
  ];
  const pubs = [
    'README.md',
    'README.ko.md',
    'CLAUDE.md',
    'AGENTS.md',
    'src/x/a.ts',
    'docs/README.md',
    'docs/DESIGN-x.md',
    'docs/history/RUN_GUIDE.md',
    'test/reconnect/README.md',
    'test/i18n-exp/translate-guide.md',
    'test/auth-client/README.md',
    '.github/workflows/ci.yml',
  ];
  assert.deepEqual(privateTracked([...pubs, ...priv]), priv, '공개 범위 — 비공개 노트만 밖');
});

test('② 꾸러미 소스 입력 — 정의마다 하나 이상 · 추적 입력은 공개 트리 안 · 빌드 결과는 폴더째(없으면 problems)', () => {
  const real = packageSources(ROOT);
  assert.deepEqual(real.problems.filter((p) => !p.startsWith('hub-ui/dist/')), [], '빌드 결과 말고는 빠진 것 · 범위 밖이 없다');
  for (const re of [/^src\/agent-scripts\/[^/]+\.sh$/, /^src\/agent-scripts\/[^/]+\.ps1$/, /^drizzle\/0000_[^/]+\.sql$/, /^package\.json$/, /^LICENSE$/])
    assert.ok(real.files.some((f) => re.test(f)), String(re));
  assert.ok(!real.files.some((f) => f.startsWith('plugin/')), '설정 플러그인은 꾸러미에 안 싣는다(12-01 · 공개 P4)');
  assert.ok(!real.files.some((f) => /^src\/agent-scripts\/[^/]+\.ts$|^drizzle\/meta\/|^src\/index\.ts$/.test(f)), '복사 목록에 코드(묶을 것) · drizzle meta 가 끼었다');

  // 가짜 저장소: 빌드 결과가 있으면 폴더째 · 추적 입력이 공개 트리 밖이면 problems(입력 정의를 하나 더해 — 지금 정의엔 밖으로 갈 것이 없다:
  // 문서 폴더 안 CLAUDE.md) · 작업 폴더에 없으면 problems
  const r = join(tmp, 'src-fake');
  const tracked = ['src/agent-scripts/a.sh', 'drizzle/0000_x.sql', 'docs/DESIGN-x.md', 'docs/x/CLAUDE.md', 'package.json', 'LICENSE'];
  for (const f of tracked) put(r, f, 'x\n');
  put(r, 'hub-ui/dist/index.html', '<!doctype html>\n');
  put(r, 'hub-ui/dist/assets/app.js', 'x\n');
  const withDocs = [...PACKAGE_SOURCES, { kind: 'tracked' as const, pattern: /^docs\//, why: '시험' }];
  const a = packageSources(r, tracked, withDocs);
  assert.ok(a.files.includes('hub-ui/dist/assets/app.js') && a.files.includes('hub-ui/dist/index.html'), '빌드 결과는 아래 폴더까지');
  assert.deepEqual(a.problems.map((p) => p.split(' ')[0]), ['docs/x/CLAUDE.md'], '공개 트리 밖 추적 입력');
  assert.deepEqual(packageSources(r, tracked).problems, [], '지금 정의 = 문서를 안 싣는다');
  const b = packageSources(r, [...tracked.filter((f) => f !== 'docs/x/CLAUDE.md'), 'drizzle/0001_gone.sql']);
  assert.deepEqual(b.problems.map((p) => p.split(' ')[0]), ['drizzle/0001_gone.sql'], '작업 폴더에 없는 추적 입력');
  rmSync(join(r, 'hub-ui'), { recursive: true });
  const c = packageSources(r, tracked.filter((f) => !f.startsWith('src/') && f !== 'docs/x/CLAUDE.md'));
  assert.equal(c.problems.length, 2, c.problems.join('\n'));
  assert.ok(c.problems.some((p) => p.includes('agent-scripts')), '정의에 맞는 추적 파일 0');
  assert.ok(c.problems.some((p) => p.startsWith('hub-ui/dist/')), '빌드 결과 없음');
});

/** D9 — 네이티브 둘과 딸림(실제 lock · OS 마다) */
const D9_COMMON = ['@img/colour', 'better-sqlite3', 'detect-libc', 'semver', 'sharp']; // node-addon-api = 빌드 때만(INSTALL_ONLY)
const D9: Record<OsTarget, string[]> = {
  'win32-x64': [...D9_COMMON, '@img/sharp-win32-x64'],
  'linux-x64': [...D9_COMMON, '@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64'],
  'darwin-arm64': [...D9_COMMON, '@img/sharp-darwin-arm64', '@img/sharp-libvips-darwin-arm64'],
};

test('③ 네이티브 닫힘(실제 package-lock) = D9 이름 그대로 — OS 마다(바뀌면 D9 를 다시 본다)', () => {
  const lock = readLock(ROOT);
  assert.deepEqual(Object.keys(OS_TARGETS), ['win32-x64', 'linux-x64', 'darwin-arm64'], 'D13 차례');
  for (const t of Object.keys(OS_TARGETS) as OsTarget[]) {
    const { natives, problems } = nativeClosure(lock, OS_TARGETS[t]);
    assert.deepEqual(problems, [], t);
    assert.deepEqual(natives.map((n) => n.name).sort(), [...D9[t]].sort(), `${t} — 꾸러미에 실을 node_modules 가 D9 와 다르다(의존성이 바뀌었으면 D9 를 다시 정한다)`);
    for (const n of natives) assert.ok(n.path.startsWith('node_modules/') && n.version, `${n.name} 자리 · 판`);
  }
  // better-sqlite3 13.x 는 prebuilds 로 뜬다 — 설치 스크립트(node-gyp rebuild)를 막지 않으면 npm ci 가 이 PC 에서 빌드를 시도해
  // build/(vcxproj · config.gypi = 이 PC 경로)를 남긴다(12-03 8e70f72 배포의 옆 폴더 npm ci · 34초 → 막은 뒤 13초 · build/ 없음)
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { allowScripts?: Record<string, boolean> };
  assert.equal(pkg.allowScripts?.['better-sqlite3'], false, 'package.json allowScripts 가 better-sqlite3 의 설치 스크립트를 막지 않는다(npm install-scripts deny better-sqlite3)');
});

/** 가짜 lock — 닫힘 규칙만 본다 */
const fakeLock = (): Lock => ({
  packages: {
    '': {},
    'node_modules/better-sqlite3': { version: '1.0.0', dependencies: { 'node-addon-api': '^8' } },
    'node_modules/node-addon-api': { version: '8.0.0' },
    'node_modules/sharp': {
      version: '0.35.0',
      dependencies: { semver: '^6', 'detect-libc': '^2' },
      optionalDependencies: { '@img/sharp-win32-x64': '1', '@img/sharp-linux-x64': '1', '@img/sharp-linuxmusl-x64': '1', '@img/sharp-darwin-arm64': '1', '@img/colour': '1', '@img/sharp-gone': '1' },
    },
    'node_modules/sharp/node_modules/semver': { version: '6.0.0' },
    'node_modules/semver': { version: '7.0.0' },
    'node_modules/detect-libc': { version: '2.0.0' },
    'node_modules/@img/sharp-win32-x64': { version: '1.0.0', os: ['win32'], cpu: ['x64'] },
    'node_modules/@img/sharp-linux-x64': { version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['glibc'], optionalDependencies: { '@img/sharp-libvips-linux-x64': '1' } },
    'node_modules/@img/sharp-libvips-linux-x64': { version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['glibc'] },
    'node_modules/@img/sharp-linuxmusl-x64': { version: '1.0.0', os: ['linux'], cpu: ['x64'], libc: ['musl'] },
    'node_modules/@img/sharp-darwin-arm64': { version: '1.0.0', os: ['!win32'], cpu: ['arm64', 'x64'] },
    'node_modules/@img/colour': { version: '1.0.0' },
  },
});
const names = (lock: Lock, t: OsTarget) => nativeClosure(lock, OS_TARGETS[t]).natives.map((n) => n.path).sort();
/** 가짜 꾸러미의 실행 파일 — RUNTIME_FILES 에 맞게(이름 = lock 자리의 마지막 꾸러미) */
const FAKE_FILES: Record<string, string[]> = {
  'better-sqlite3': ['prebuilds/win32-x64.node', 'prebuilds/linux-x64.node', 'prebuilds/darwin-arm64.node', 'lib/index.js', 'lib/binding.js', 'lib/database.js'],
  sharp: ['dist/index.cjs', 'dist/index.mjs', 'dist/sharp.cjs', 'dist/libvips.cjs'],
  semver: ['index.js', 'classes/semver.js'],
  'detect-libc': ['lib/detect-libc.js'],
  '@img/colour': ['index.cjs', 'color.cjs'],
  '@img/sharp-win32-x64': ['lib/sharp-win32-x64.node', 'lib/libvips-42.dll'],
};

test('④ 닫힘 규칙 — os · cpu · libc · ! · 안쪽 node_modules 먼저 · 깔 때만 쓰는 것 빼기 · 빠진 딸림 · dev', () => {
  const base = ['better-sqlite3', 'sharp', 'sharp/node_modules/semver', 'detect-libc', '@img/colour'].map((n) => `node_modules/${n}`);
  assert.deepEqual(names(fakeLock(), 'win32-x64'), [...base, 'node_modules/@img/sharp-win32-x64'].sort());
  assert.deepEqual(
    names(fakeLock(), 'linux-x64'),
    [...base, 'node_modules/@img/sharp-linux-x64', 'node_modules/@img/sharp-libvips-linux-x64', 'node_modules/@img/sharp-darwin-arm64'].sort(),
    'glibc 만 · 딸림의 optional 도 · !win32',
  );
  assert.deepEqual(names(fakeLock(), 'darwin-arm64'), [...base, 'node_modules/@img/sharp-darwin-arm64'].sort(), '!win32 · cpu 여럿');
  assert.ok(!names(fakeLock(), 'linux-x64').includes('node_modules/semver'), '안쪽(sharp/node_modules/semver)을 먼저 — 끌어올린 다른 판이 아니라');
  for (const t of Object.keys(OS_TARGETS) as OsTarget[])
    assert.ok(!names(fakeLock(), t).includes('node_modules/node-addon-api'), `${t} — 빌드 때만 쓰는 것(node-addon-api = N-API 헤더)을 싣는다`);

  assert.equal(resolveIn(fakeLock(), 'node_modules/sharp', 'semver'), 'node_modules/sharp/node_modules/semver');
  assert.equal(resolveIn(fakeLock(), 'node_modules/sharp/node_modules/semver', 'detect-libc'), 'node_modules/detect-libc', '바깥으로 올라가며');
  assert.equal(resolveIn(fakeLock(), '', 'nope'), null);
  assert.equal(fits({ os: ['!win32'] }, OS_TARGETS['win32-x64']), false);
  assert.equal(fits({ libc: ['musl'] }, OS_TARGETS['darwin-arm64']), true, 'libc 는 linux 대상만 본다');

  const gone = fakeLock();
  delete gone.packages['node_modules/detect-libc'];
  gone.packages['node_modules/sharp/node_modules/semver'].dev = true;
  assert.deepEqual(nativeClosure(gone, OS_TARGETS['win32-x64']).problems.map((p) => p.split(' ')[0]).sort(), ['detect-libc', 'node_modules/sharp/node_modules/semver'].sort());
});

test('⑤ 이 PC 의 node_modules 에 이 PC OS 의 네이티브가 lock 의 판으로 있다 · 없는 것 · 다른 판은 빠짐', () => {
  const here = `${process.platform}-${process.arch}`;
  const r = join(tmp, 'presence');
  put(r, 'node_modules/a/package.json', '{"version":"1.0.0"}');
  put(r, 'node_modules/b/package.json', '{"version":"2.0.0"}');
  const got = nativePresence(r, [
    { name: 'a', path: 'node_modules/a', version: '1.0.0' },
    { name: 'b', path: 'node_modules/b', version: '1.0.0' },
    { name: 'c', path: 'node_modules/c', version: '1.0.0' },
  ]);
  assert.deepEqual(got.map((p) => p.split('/ ')[0]), ['node_modules/b', 'node_modules/c']);
  assert.match(got[0], /다른 판 2\.0\.0/);
  if (!(here in OS_TARGETS)) return; // 세 OS 밖 PC — 위 가짜만
  const { natives } = nativeClosure(readLock(ROOT), OS_TARGETS[here as OsTarget]);
  assert.deepEqual(nativePresence(ROOT, natives), [], `${here} 네이티브가 이 node_modules 에 없다(npm ci)`);
});

// ─── CLI ─────────────────────────────────────────────
const tsx = join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const script = join(ROOT, 'scripts', 'export-manifest.ts');
const cli = (...args: string[]) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [tsx, script, ...args], { cwd: ROOT, encoding: 'utf8', env });
  return { status: r.status, lines: r.stdout.split('\n').filter(Boolean), err: r.stderr, all: r.stdout + r.stderr };
};

test('⑥ CLI — public · package(--os · --root · --scan) · stdout = 실을 파일(가지치기 뒤) · 종료 0 다 있다 · 1 빠짐 · 걸림 · 2 사용법', () => {
  // 가짜 저장소(git 추적 = git add) — 꾸러미 입력이 다 있고 win32 네이티브만 깔렸다
  const r = join(tmp, 'cli-repo');
  const files = ['src/a.ts', 'src/x/CLAUDE.md', 'src/agent-scripts/a.sh', 'src/agent-scripts/b.ps1', 'drizzle/0000_x.sql', 'plugin/p/README.md', 'docs/a.md', 'docs/DESIGN-x.md', 'docs/claude/y.md', 'README.md', 'package.json', 'LICENSE'];
  for (const f of files) put(r, f, 'x\n');
  put(r, 'package-lock.json', JSON.stringify(fakeLock()));
  execFileSync('git', ['init', '-q', r], { stdio: 'ignore' });
  execFileSync('git', ['-C', r, '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', 'add', '-A'], { stdio: 'ignore' });
  put(r, 'hub-ui/dist/index.html', '<!doctype html>\n');
  for (const [k, v] of Object.entries(fakeLock().packages))
    if (k && !/sharp-(linux|libvips|darwin)/.test(k)) {
      put(r, `${k}/package.json`, JSON.stringify({ version: v.version }));
      for (const f of FAKE_FILES[k.replace(/^.*node_modules\//, '')] ?? []) put(r, `${k}/${f}`, 'x\n');
      put(r, `${k}/README.md`, 'doc\n'); // 뺄 것
      put(r, `${k}/LICENSE`, 'MIT\n'); // 남길 것
    }
  put(r, 'node_modules/better-sqlite3/deps/sqlite3/sqlite3.c', 'x\n');

  const pub = cli('public', '--root', r);
  assert.equal(pub.status, 0, pub.all);
  assert.deepEqual(pub.lines.sort(), ['LICENSE', 'README.md', 'docs/DESIGN-x.md', 'drizzle/0000_x.sql', 'package-lock.json', 'package.json', 'src/a.ts', 'src/agent-scripts/a.sh', 'src/agent-scripts/b.ps1']);
  // --check — private files are tracked in this made-up repository: exit 1, the list is printed all the same
  const chk = cli('public', '--check', '--root', r);
  assert.equal(chk.status, 1, chk.all);
  for (const f of ['src/x/CLAUDE.md', 'plugin/p/README.md', 'docs/a.md', 'docs/claude/y.md'])
    assert.match(chk.err, new RegExp(`${f.replace(/[./]/g, (c) => `\\${c}`)} — 추적 파일인데 공개 범위\\(PUBLIC_SCOPE\\) 밖이다`), f);
  assert.doesNotMatch(chk.err, /^🔴 README\.md — 추적 파일인데/m, 'README.md 는 공개 범위 안');
  assert.deepEqual([...chk.lines].sort(), pub.lines, '--check 도 목록은 그대로');
  execFileSync('git', ['-C', r, 'rm', '-q', '--cached', 'src/x/CLAUDE.md', 'plugin/p/README.md', 'docs/a.md', 'docs/claude/y.md'], { stdio: 'ignore' });
  const clean = cli('public', '--check', '--root', r);
  assert.equal(clean.status, 0, clean.all);
  put(r, 'README.md', '[guide](docs/DESIGN-x.md) [notes](docs/claude/y.md)\n');
  const link = cli('public', '--check', '--root', r);
  assert.equal(link.status, 1, link.all);
  assert.match(link.err, /README\.md — 링크 docs\/claude\/y\.md 가 공개 트리 밖을 가리킨다/);
  assert.ok(!link.err.includes('링크 docs/DESIGN-x.md'), link.all);
  put(r, 'README.md', 'x\n');

  const win = cli('package', '--os', 'win32-x64', '--root', r);
  assert.equal(win.status, 0, win.all);
  assert.deepEqual(
    win.lines.slice(0, 6),
    ['src/agent-scripts/a.sh', 'src/agent-scripts/b.ps1', 'drizzle/0000_x.sql', 'package.json', 'LICENSE', 'hub-ui/dist/index.html'],
    '소스(정의 차례) · 빌드',
  );
  const nat = win.lines.slice(6);
  for (const must of ['node_modules/better-sqlite3/prebuilds/win32-x64.node', 'node_modules/better-sqlite3/lib/binding.js', 'node_modules/better-sqlite3/LICENSE', 'node_modules/better-sqlite3/package.json', 'node_modules/sharp/dist/index.mjs', 'node_modules/@img/sharp-win32-x64/lib/libvips-42.dll', 'node_modules/sharp/node_modules/semver/index.js'])
    assert.ok(nat.includes(must), must);
  assert.deepEqual(nat.filter((l) => /README\.md$|\/deps\/|\/$/.test(l)), [], '가지치기한 것 · 폴더째 줄이 없다(다 깔렸다)');
  assert.deepEqual(nat.filter((l) => l.includes('/prebuilds/')), ['node_modules/better-sqlite3/prebuilds/win32-x64.node'], '다른 OS 의 prebuild 는 싣지 않는다');
  assert.match(win.err, /소스 5 · 빌드 1 · 네이티브 6 꾸러미/);
  assert.match(win.err, /better-sqlite3@1\.0\.0: 실음 6\(\d+KB\) · 뺌 4\(\d+KB\)/, '꾸러미마다 실음 · 뺌');
  assert.match(win.err, /가지치기한 꾸러미 6\/6/);

  // --scan — 실을 파일에 결과물 위생 게이트(값은 안 찍는다) · 뺀 파일은 안 본다
  put(r, 'node_modules/better-sqlite3/deps/sqlite3/sqlite3.h', `see ${['C:', 'Users', 'jdoe'].join('/')}\n`);
  assert.equal(cli('package', '--os', 'win32-x64', '--root', r, '--scan').status, 0, '뺀 파일의 걸림은 안 센다');
  put(r, 'node_modules/node-addon-api/napi.h', `// ${['C:', 'Users', 'jdoe'].join('/')}\n`);
  assert.equal(cli('package', '--os', 'win32-x64', '--root', r, '--scan').status, 0, 'node-addon-api 는 싣지 않는다(빌드 때만) — 그 안의 걸림은 안 센다');
  put(r, 'node_modules/detect-libc/lib/detect-libc.js', `// ${['C:', 'Users', 'jdoe'].join('/')}\n`);
  const sc = cli('package', '--os', 'win32-x64', '--scan', '--root', r);
  assert.equal(sc.status, 1, sc.all);
  assert.match(sc.err, /🔴 위생 node_modules\/detect-libc\/lib\/detect-libc\.js:1 home-dir /);
  assert.ok(!sc.all.includes('jdoe'), '값을 찍었다');
  put(r, 'node_modules/detect-libc/lib/detect-libc.js', 'x\n');

  const linux = cli('package', '--os', 'linux-x64', '--root', r);
  assert.equal(linux.status, 1, '다른 OS 네이티브가 이 node_modules 에 없다 = 빠짐');
  assert.ok(linux.lines.includes('node_modules/@img/sharp-linux-x64/'), '빠져도 목록은 다 찍는다(폴더째)');
  assert.match(linux.err, /node_modules\/@img\/sharp-linux-x64\/ \(1\.0\.0\) — 이 node_modules 에 없다/);

  rmSync(join(r, 'hub-ui'), { recursive: true });
  const noDist = cli('package', '--os', 'win32-x64', '--root', r);
  assert.equal(noDist.status, 1, noDist.all);
  assert.match(noDist.err, /hub-ui\/dist\/ 가 없다/);

  for (const bad of [[], ['nope'], ['package', '--os', 'win32-arm64', '--root', r], ['public', '--os', 'win32-x64'], ['public', '--scan'], ['package', '--check'], ['public', '--map'], ['package', '--root'], ['public', '-x', '1']])
    assert.equal(cli(...bad).status, 2, bad.join(' '));
  const notRepo = join(tmp, 'not-repo');
  mkdirSync(notRepo, { recursive: true });
  assert.equal(cli('public', '--root', notRepo).status, 2, '저장소가 아니면 사용법(2)');
});

test('⑦ 가지치기 규칙 — 빌드 · 문서 · 시험 전용은 뺀다 · 라이선스 · 고지 · package.json · 바이너리는 꼭 남긴다 · 빠지면 problems', () => {
  const pre = ['prebuilds/darwin-arm64.node', 'prebuilds/linux-x64.node', 'prebuilds/linuxmusl-x64.node', 'prebuilds/win32-x64.node'];
  const bs = ['LICENSE', 'README.md', 'binding.gyp', ...pre, 'build/config.gypi', 'build/Release/obj/x.obj', 'deps/copy.js', 'deps/sqlite3/sqlite3.c', 'lib/binding.js', 'lib/database.js', 'lib/index.js', 'lib/methods/table.js', 'package.json', 'src/addon.cpp'];
  assert.deepEqual(prunePack(bs).keep.sort(), ['LICENSE', 'lib/binding.js', 'lib/database.js', 'lib/index.js', 'lib/methods/table.js', 'package.json', ...pre], '대상을 안 주면 prebuild 는 다 남는다');
  // 대상을 주면 그 OS 판 하나만(13.x 는 여덟 OS 판이 다 온다) — 이름 꼴은 꾸러미가 싣는 자리(src/db/sqlite-open.ts)와 같아야
  for (const t of Object.keys(OS_TARGETS) as OsTarget[]) {
    assert.deepEqual(prunePack(bs, OS_TARGETS[t]).keep.filter((f) => f.startsWith('prebuilds/')), [`prebuilds/${t}.node`], t);
    assert.equal(prebuildOf(OS_TARGETS[t]), prebuildName(OS_TARGETS[t].os, OS_TARGETS[t].cpu), `${t} — 꾸러미가 싣는 자리와 가지치기가 남기는 이름이 갈라졌다`);
  }
  assert.equal(prebuildOf({ os: 'linux', cpu: 'x64', libc: 'musl' }), 'linuxmusl-x64');
  assert.deepEqual(prunePack(pre, { os: 'win32', cpu: 'arm64' }).keep, [], '대상 판이 없으면 하나도 안 남는다');
  const sh = ['LICENSE', 'README.md', 'dist/index.cjs', 'dist/index.d.cts', 'dist/index.d.mts', 'dist/index.mjs', 'install/build.js', 'lib/index.d.ts', 'package.json', 'src/binding.gyp', 'src/common.cc', 'src/common.h'];
  assert.deepEqual(prunePack(sh).keep.sort(), ['LICENSE', 'dist/index.cjs', 'dist/index.mjs', 'package.json'], 'import(sharp) 의 .mjs 는 남긴다');
  const misc = ['LICENSE.md', 'NOTICE', 'COPYING.LESSER', 'History.md', 'CHANGELOG', '.travis.yml', 'test/tests.json', 'docs/a.html', 'bin/semver.js', 'index.js', 'x.js.map', 'lib/libvips-cpp.so.8.18.7', 'lib/libvips-cpp.42.dylib', 'node_modules/inner/LICENSE', 'node_modules/inner/x.node', 'build/Release/addon.node', 'build/config.gypi'];
  assert.deepEqual(prunePack(misc).keep.sort(), ['COPYING.LESSER', 'LICENSE.md', 'NOTICE', 'build/Release/addon.node', 'index.js', 'lib/libvips-cpp.42.dylib', 'lib/libvips-cpp.so.8.18.7'], '라이선스 .md · 고지 · 공유 라이브러리 · build/ 아래 .node(소스에서 다시 빌드한 꼴 — build/ 는 빼도 바이너리는 남긴다)는 남기고 · 안쪽 node_modules 는 바이너리 · 라이선스째 뺀다');

  // 검사 — 실행 파일 목록 · 입구(types 는 안 본다) · 라이선스
  assert.deepEqual(packProblems('better-sqlite3', bs, prunePack(bs, OS_TARGETS['win32-x64']).keep, { main: 'lib/index.js' }), []);
  const lost = packProblems('better-sqlite3', bs, ['LICENSE', 'package.json', 'lib/index.js'], { main: 'lib/index.js' });
  assert.ok(lost.some((p) => p.includes('prebuilds') && p.includes('가지치기에 빠졌다')), lost.join('\n'));
  assert.ok(lost.some((p) => p.includes('binding') && p.includes('가지치기에 빠졌다')), 'lib/binding.js(13.x 의 .node 찾기)도 실행 파일');
  const noOwn = bs.filter((f) => f !== 'prebuilds/win32-x64.node');
  assert.ok(packProblems('better-sqlite3', noOwn, prunePack(noOwn, OS_TARGETS['win32-x64']).keep, { main: 'lib/index.js' }).some((p) => p.includes('prebuilds') && p.includes('가지치기에 빠졌다')), '이 OS 판이 없으면(다른 OS 판만) problems');
  const stale = packProblems('better-sqlite3', bs.filter((f) => f !== 'lib/database.js'), prunePack(bs).keep, { main: 'lib/index.js' });
  assert.ok(stale.some((p) => p.includes('database') && p.includes('꾸러미에 없다')), '목록의 파일이 꾸러미에 아예 없으면 — 목록이 낡았나');
  assert.ok(packProblems('left-pad', ['index.js'], ['index.js'], {}).some((p) => p.includes('RUNTIME_FILES')), '목록에 없는 꾸러미');
  assert.ok(packProblems('semver', ['index.js', 'classes/semver.js', 'LICENSE'], ['index.js', 'classes/semver.js'], {}).some((p) => p.startsWith('LICENSE')), '라이선스를 뺐다');
  assert.ok(packProblems('semver', ['index.js', 'classes/semver.js', 'docs/main.js'], ['index.js', 'classes/semver.js'], { main: 'docs/main' }).some((p) => p.startsWith('docs/main.js') && p.includes('입구')), '입구(확장자 없는 main)');
  assert.deepEqual(entryFiles({ exports: { '.': { import: { types: './dist/index.d.mts', default: './dist/index.mjs' }, require: './dist/index.cjs' }, './x/*': './x/*.js' }, main: './dist/index.cjs' }).sort(), ['dist/index.cjs', 'dist/index.mjs'], 'types 조건 · * 꼴은 뺀다');
  assert.deepEqual(entryFiles({}), ['index.js']);
});

test('⑧ 이 PC node_modules(실제) — 가지치기 뒤 실행 파일이 남고 · 결과물 위생 게이트의 걸림 0 · prebuild 는 이 OS 판 하나', () => {
  const here = `${process.platform}-${process.arch}`;
  if (!(here in OS_TARGETS)) return; // 세 OS 밖 PC
  const { natives } = nativeClosure(readLock(ROOT), OS_TARGETS[here as OsTarget]);
  const { packs, problems } = nativePacks(ROOT, natives, OS_TARGETS[here as OsTarget]);
  const bsPack = packs.find((p) => p.native.name === 'better-sqlite3');
  assert.deepEqual(bsPack?.keep.filter((f) => f.startsWith('prebuilds/')), [`prebuilds/${here}.node`], '이 OS 판 하나만 싣는다');
  assert.deepEqual(problems, [], '실행 파일 · 입구 · 라이선스가 가지치기에 빠졌다');
  assert.equal(packs.length, natives.length, '깔린 꾸러미를 모두 가지치기했다');
  // 라이선스 파일이 아예 없는 꾸러미(package.json 의 license 칸만) = 정한 목록만 — 고지 경고(scripts/package/notices.ts)가 맡는다.
  //   Linux 의 @img/sharp-libvips-linux-x64(LGPL-3.0-or-later · Windows 판은 sharp-win32-x64 안에 들어 있다 · CI ubuntu 12-07)
  const LIC = /(^|\/)(LICEN[CS]E|NOTICE|COPYING)/i;
  const NO_LICENSE_FILE = new Set(['@img/sharp-libvips-linux-x64']);
  for (const p of packs) {
    assert.ok(p.keep.includes('package.json'), `${p.native.name} package.json`);
    if (![...p.keep, ...p.drop].some((f) => LIC.test(f))) assert.ok(NO_LICENSE_FILE.has(p.native.name), `${p.native.name} — 라이선스 파일이 없다(정한 목록 밖)`);
    else assert.ok(p.keep.some((f) => LIC.test(f)), `${p.native.name} 라이선스`);
  }
  const shipped = packs.flatMap((p) => p.keep.map((f) => `${p.native.path}/${f}`));
  const s = scanFiles(ROOT, shipped, realCtx(ROOT));
  assert.ok(s.binary >= 2, `바이너리(.node · dll)를 이 PC 규칙으로 봤다 — ${s.binary}`);
  assert.deepEqual(
    [...new Set(s.hits.map((h) => `${h.file} ${h.rule}`))],
    [],
    '가지치기 뒤 걸림이 있다(값은 안 찍는다 · 이 PC 에서 네이티브를 다시 빌드했으면 .node 에 이 PC 경로)',
  );
});

test('⑨ 공개 저장소 모양 — 두 README 의 언어 고리 · 공개용 CLAUDE.md 는 AGENTS.md 를 부른다 · CLAUDE.local.md 는 추적 밖', () => {
  const tracked = trackedFiles(ROOT);
  for (const f of ['README.md', 'README.ko.md', 'CLAUDE.md', 'AGENTS.md', 'CONTRIBUTING.md']) assert.ok(tracked.includes(f), f);
  assert.ok(!tracked.includes('CLAUDE.local.md'), '루트 운영 규칙(CLAUDE.local.md)을 추적한다 — 이 PC 운영 노트는 공개 저장소에 넣지 않는다');
  const head = (f: string) => readFileSync(join(ROOT, f), 'utf8').split('\n').slice(0, 5).join('\n');
  assert.match(head('README.md'), /\*\*English\*\* · \[한국어\]\(README\.ko\.md\)/, '영어 README 머리의 언어 고리');
  assert.match(head('README.ko.md'), /\[English\]\(README\.md\) · \*\*한국어\*\*/, '한국어 README 머리의 언어 고리');
  assert.match(readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8'), /@AGENTS\.md/, '공개용 CLAUDE.md 는 AGENTS.md 를 부른다');
});

test('⑩ .md 상대 링크가 공개 트리 안을 가리킨다 · 코드 칸 · 주소 · 앵커는 안 본다', () => {
  const pub = publicList(ROOT);
  const real = mdLinkProblems(pub, (f) => readFileSync(join(ROOT, f), 'utf8'));
  assert.ok(real.checked >= 20, `본 링크 ${real.checked} — 탐색기 고장?`);
  assert.deepEqual(real.problems, [], '깨진 링크');
  const fake = new Map<string, string>([
    ['README.md', '[a](docs/README.md) [b](CLAUDE.md) [c](plugin/x/README.md) [d](https://e.example/x) [e](#top) `[f](nope.md)` [g](docs/) [h](docs/README.md#x)'],
    ['docs/README.md', '[up](../README.md) [s](DESIGN-x.md) [gone](claude/deploy.md)\n```\n[code](nope.md)\n```'],
    ['docs/DESIGN-x.md', ''],
    ['CLAUDE.md', ''],
  ]);
  const r = mdLinkProblems([...fake.keys()], (f) => fake.get(f) ?? '');
  assert.deepEqual(
    r.problems.map((p) => p.split(' — ')[1]),
    ['링크 plugin/x/README.md 가 공개 트리 밖을 가리킨다(plugin/x/README.md)', '링크 claude/deploy.md 가 공개 트리 밖을 가리킨다(docs/claude/deploy.md)'],
    'CLAUDE.md = 공개 트리에 있다 · 폴더 · 앵커 꼬리 · 위 폴더',
  );
  assert.equal(r.checked, 8, 'a b c g h · up s gone');
});

test('⑪ 공개 트리가 스스로 닫혀 있다 — 공개 트리의 돌연변이 묶음이 고치는 파일 · 돌리는 시험이 모두 공개 트리 안', async () => {
  const pub = new Set(publicList(ROOT));
  const bundles = await loadBundles(ROOT);
  assert.ok(bundles.size >= 10, `묶음 ${bundles.size}`);
  const out: string[] = [];
  let seen = 0;
  for (const [name, b] of bundles) {
    if (!pub.has(`test/mutations/${name}.ts`)) continue; // 공개 안 하는 묶음은 공개 저장소에 없다
    for (const m of b.mutations) {
      for (const e of m.edits) {
        seen++;
        if (!pub.has(e.file)) out.push(`${name} ${m.id} — 고치는 파일 ${e.file}`);
      }
      for (const t of testsOf(b, m)) if (!pub.has(t)) out.push(`${name} ${m.id} — 시험 ${t}`);
    }
  }
  assert.ok(seen >= 100, `본 고침 ${seen}`);
  assert.deepEqual([...new Set(out)], [], '공개 저장소에서 npm test(돌연변이 목록 시험)가 빨개진다 — 묶음도 비공개로 빼거나 파일을 공개로');
});

test('⑫ 독자가 따라가는 글 · 스크립트 메시지가 공개 트리 밖 노트를 가리키지 않는다 · 설계 노트 · 주석 · URL 경로는 안 본다', () => {
  const pub = publicList(ROOT);
  const real = noteRefProblems(pub, (f) => readFileSync(join(ROOT, f), 'utf8'));
  assert.ok(real.checked >= 100, `본 경로 ${real.checked} — 탐색기 고장?`);
  assert.deepEqual(real.problems, [], '공개 밖 노트를 가리키는 곳');
  const fake = new Map<string, string>([
    ['docs/REST.md', 'see `src/api/CLAUDE.md` · `src/api/change-token.ts` · `docs/claude/admin.md` · `src/flow/` · GET /workspaces/:ws/now · https://h.example/docs/claude/x · `CLAUDE.md`.'],
    ['docs/DESIGN-x.md', '`src/a/CLAUDE.md`'],
    ['docs/README.md', '`docs/claude/`'],
    ['scripts/x.sh', '# docs/claude/deploy.md\necho "see docs/claude/deploy.md and CLAUDE.local.md."\n[ -d x ] || { echo "plugin/ x"; exit 1; }\nnode scripts/y.ts docs/claude/z.md\n'],
    ['src/api/change-token.ts', 'const a = "docs/claude/q.md";'],
    ['src/flow/now.ts', ''],
  ]);
  const r = noteRefProblems([...fake.keys()], (f) => fake.get(f) ?? '');
  assert.deepEqual(
    r.problems.map((p) => p.replace(/ 는 공개 트리 밖.*$/, '')),
    [
      'docs/REST.md:1 — src/api/CLAUDE.md',
      'docs/REST.md:1 — docs/claude/admin.md',
      'scripts/x.sh:2 — docs/claude/deploy.md',
      'scripts/x.sh:2 — CLAUDE.local.md',
      'scripts/x.sh:3 — plugin/',
    ],
    '코드 칸 안도 본다 · 공개 파일 · 공개 폴더 · 루트 CLAUDE.md 는 안 · 설계 노트 · 색인 · 주석 · echo 밖 · .ts 는 안 본다',
  );
  assert.equal(r.checked, 8, 'REST 다섯 · echo 셋');
});
