// 결과물 위생 게이트(scripts/hygiene-scan.ts · ADR-005 #3170 ②) — git 밖 결과물(묶은 판 hub.cjs · 꾸러미 폴더)에 추적 파일 게이트와
// 같은 규칙(같은 함수)을 건다.
// 지키는 것: ① 임시 폴더에 심은 것(이 PC 개발 폴더 경로 · 실제 사설 대역 · 사용자 폴더 꼴 · 개인 키 머리 · 이 PC 대역 · 이름)이 규칙마다
//   걸린다 — 아래 폴더까지 · 파일 하나도 ② 깨끗한 폴더 · 예시 값은 통과 ③ 판별 견본 = 지금 실행 폴더의 묶은 판 꼴(개발 폴더 옆 실행 폴더의
//   절대 경로를 __dirname 자리에 박은 한 줄 JS)이 own-dir 로 걸린다 ④ 바이너리(NUL)에는 이 PC 규칙만 — latin1 · utf16le 짝 · 홀 자리로
//   박은 이 PC 경로 · 대역 · 이름은 걸리고 남의 꼴(사용자 폴더 · 192.168 · 키 머리)은 통과(11-25 소유자 "권고안으로")
//   ⑤ 훑는 자리 자신을 이 PC 값에 더한다(부모는 안) ⑥ CLI: 0 깨끗 · 1 걸림 · 2 사용법(인자 · 없는 자리 · 읽은 파일 0) · 출력에 값
//   (경로 · 이름 · 주소 · 키 머리)이 없다.
// ⚠️ 바이너리 견본은 실행 파일 머리(PE · ELF) 없이 — 'abc' + NUL 로 만든다.
// ⚠️ 이 파일도 공개 트리 안이다 — 견본은 그때 이어 붙여 만든다(이 파일이 제 규칙에 걸리지 않게).
// ⛔ 실제 실행 폴더는 읽지도 않는다(시험이 이 PC 배치에 기대지 않게) — 견본은 임시 폴더에 만든다.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { realCtx, scanTarget, targetCtx, type Ctx, type Rule } from '../scripts/hygiene-scan';

const ROOT = join(__dirname, '..');
const tmp = mkdtempSync(join(os.tmpdir(), 'hyg-scan-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const ip = (...o: (number | string)[]) => o.join('.');
/** 묶은 판처럼 — Windows 는 문자열 안 역슬래시 둘 · 그 밖은 / 그대로(esbuild 가 그 OS 의 자리 글을 박는다 · 옛 판은 Linux 의 맨 앞 / 까지 \\ 로 바꿔
 *  검사기가 못 알아봤다 — CI ubuntu 12-07) */
const asJsString = (p: string) =>
  process.platform === 'win32' ? p.replace(/\\/g, '/').split('/').join('\\\\') : p.replace(/\\/g, '/');
const keyHead = () => ['-----BEGIN', 'EC', 'PRIVATE', 'KEY-----'].join(' ');
const put = (dir: string, rel: string, text: string | Buffer) => {
  const f = join(dir, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
};
const fresh = (name: string) => {
  const d = join(tmp, name);
  mkdirSync(d, { recursive: true });
  return d;
};
const rulesOf = (r: { hits: { file: string; rule: Rule }[] }, file?: string) =>
  [...new Set(r.hits.filter((h) => !file || h.file === file).map((h) => h.rule))].sort();

/** 이 PC 개발 폴더의 옆(실행 폴더 자리) — 지금 실행 폴더처럼 개발 폴더의 부모 아래 */
const sibling = (...rest: string[]) => [dirname(ROOT), 'zz-live', ...rest].join('/');
/** 판별 견본 — 지금 실행 폴더 묶은 판의 꼴(minified 한 줄 · __dirname 을 그 파일의 원래 자리 글로 바꿔 박았다) */
const bundleLike = () =>
  [
    '"use strict";var a=require("node:path");',
    `var R=a.resolve("${asJsString(sibling('src', 'util'))}","..","..");`,
    `var S=a.join("${asJsString(sibling('src', 'agent-scripts'))}",s.file);`,
    `var W=b["pino-worker"]||a.join2("${asJsString(sibling('node_modules', 'pino', 'lib'))}","worker.js");`,
  ].join('');

test('① 심은 것이 규칙마다 걸린다 — 아래 폴더까지 · 파일 하나도(이 PC 값 = 기본 ctx)', () => {
  const d = fresh('planted');
  put(d, 'a.js', `const x = "${asJsString([ROOT, 'src', 'x.ts'].join('/'))}";\n`); // 이 PC 개발 폴더
  put(d, 'deep/er/b.txt', `ok\nhost ${ip(192, 168, 77, 5)}\n`); // 예시 밖 192.168
  put(d, 'deep/c.md', `see ${['C:', 'Users', 'jdoe', 'x'].join('\\')}\n`); // 사용자 폴더 꼴
  put(d, 'k/key.pem', `${keyHead()}\nMHcC\n`);
  const r = scanTarget(d);
  assert.ok(rulesOf(r, 'a.js').includes('own-dir'), '이 PC 개발 폴더'); // 개발 폴더가 집 아래인 PC 면 home-dir 도
  assert.deepEqual(r.hits.filter((h) => h.file === 'deep/er/b.txt').map((h) => [h.line, h.rule]), [[2, 'lan-band']], '줄 번호');
  assert.deepEqual(rulesOf(r, 'deep/c.md'), ['home-dir']);
  assert.deepEqual(rulesOf(r, 'k/key.pem'), ['private-key']);
  assert.equal(r.files, 4);
  assert.equal(r.read, 4);
  // 파일 하나를 짚어도
  assert.deepEqual(rulesOf(scanTarget(join(d, 'k', 'key.pem'))), ['private-key']);

  // 이 PC 대역 · 이름(이 PC 값이 없을 수 있어 ctx 를 준다 — 이 PC 값을 실제로 읽는지는 tree-hygiene ⑦)
  const name = ['my', 'box01'].join('_');
  const ctx: Ctx = { ...realCtx(ROOT), ownBands: [ip(10, 20, 30)], hostname: name };
  const e = fresh('planted-ctx');
  // 셋째 줄 = 대역과 같은 글자의 판(^10.20.30 · 10.20.30-beta) — 주소 꼴이 아니라 걸지 않는다(12-02 CI 러너의 대역 10.1.0 이 package-lock 의 "^10.1.0" 에 걸렸다)
  // 넷째 줄 = 주소 꼴 셋(.x · /24 · 따옴표 안 정규식 꼴의 \.) — 건다
  put(
    e,
    'n.json',
    `{"lan":"${ip(10, 20, 30, 4)}"}\n{"url":"http://${name.toUpperCase()}:4001"}\n{"dep":"^${ip(10, 20, 30)}","pre":"${ip(10, 20, 30)}-beta","tgz":"x-${ip(10, 20, 30)}.tgz"}\n` +
      `band ${ip(10, 20, 30)}.x\nnet ${ip(10, 20, 30)}/24\n`,
  );
  assert.deepEqual(scanTarget(e, ctx).hits.map((h) => [h.line, h.rule]), [
    [1, 'own-band'],
    [2, 'host-name'],
    [4, 'own-band'],
    [5, 'own-band'],
  ]);
  // 이 PC 이름이 규칙에 드는 이름이면 기본 ctx 로도
  const h = os.hostname().split('.')[0];
  if (h.length >= 5 && !/^(localhost|ubuntu|debian|fedora|raspberrypi|runner|docker|desktop|laptop|macbook|server)$/i.test(h)) {
    const f = fresh('planted-host');
    put(f, 'h.txt', `at ${h}\n`);
    assert.deepEqual(rulesOf(scanTarget(f)), ['host-name']);
  }
});

test('② 깨끗한 폴더 · 예시 값은 통과', () => {
  const d = fresh('clean');
  put(d, 'a.js', 'module.exports = require("node:path").join(__dirname, "x");\n');
  put(d, 'sub/b.md', `예시 ${ip(192, 168, 1, 10)} · ${ip(192, 0, 2, 7)} · ${['C:', 'Users', '<you>', 'x'].join('/')} · ${['', 'home', 'example'].join('/')}\n`);
  put(d, 'sub/c.pem', `-----BEGIN ${'CERTIFICATE'}-----\nMIIB\n`);
  const r = scanTarget(d);
  assert.deepEqual(r.hits, []);
  assert.equal(r.read, 3);
});

test('③ 판별 견본 — 지금 실행 폴더 묶은 판의 꼴(개발 폴더 옆 실행 폴더 절대 경로를 박은 한 줄 JS)이 걸린다', () => {
  const d = fresh('bundle');
  put(d, 'node_modules/.cache/hub-bundle/hub.cjs', bundleLike());
  put(d, 'node_modules/.cache/hub-bundle/stamp.json', '{"commit":"0123456"}\n');
  const r = scanTarget(d);
  assert.ok(rulesOf(r, 'node_modules/.cache/hub-bundle/hub.cjs').includes('own-dir'), '개발 폴더의 부모 아래 = 이 PC 개발 폴더 경로');
  assert.deepEqual([...new Set(r.hits.map((h) => `${h.file}:${h.line}`))], ['node_modules/.cache/hub-bundle/hub.cjs:1'], 'minified 한 줄 — 그 파일 줄 1 만(도장은 깨끗)');
  assert.ok(rulesOf(scanTarget(join(d, 'node_modules', '.cache', 'hub-bundle', 'hub.cjs'))).includes('own-dir'), '파일 하나를 짚어도');
  // 같은 판을 상대 경로로 만들면(③ 빌드가 할 일) 통과
  put(d, 'node_modules/.cache/hub-bundle/hub.cjs', bundleLike().split(asJsString(sibling())).join('.'));
  assert.deepEqual(scanTarget(d).hits, []);
});

/** 시험 바이너리 — 'abc' + NUL 셋(6 바이트 · 짝수 자리에서 이어진다) + 조각들 + NUL 둘 */
const bin = (...parts: Buffer[]) => Buffer.concat([Buffer.from('abc'), Buffer.alloc(3), ...parts, Buffer.alloc(2)]);

test('④ 바이너리(NUL)에는 이 PC 규칙만 — latin1 · utf16le 짝 · 홀 자리 · 남의 꼴(사용자 폴더 · 192.168 · 키 머리)은 통과', () => {
  const d = fresh('binary');
  const here = [ROOT, 'build', 'Release', 'obj'].join('\\'); // 이 PC 개발 폴더 — 이 PC 에서 다시 빌드한 .node 에 박히는 꼴
  put(d, 'a.node', bin(Buffer.from(here, 'latin1')));
  put(d, 'b.dll', bin(Buffer.from(here, 'utf16le'))); // 짝수 자리(6)
  put(d, 'c.dll', bin(Buffer.alloc(1), Buffer.from(here, 'utf16le'))); // 홀수 자리(7)
  put(d, 'd.node', bin(Buffer.from(`${['', 'home', 'jdoe', 'x'].join('/')} ${ip(192, 168, 77, 5)} ${keyHead()}`, 'latin1'), Buffer.from(['C:', 'Users', 'jdoe'].join('\\'), 'utf16le')));
  put(d, 'y.txt', 'ok\n');
  const r = scanTarget(d);
  assert.deepEqual(
    r.hits.map((h) => `${h.file}:${h.line} ${h.rule}`).sort(),
    ['a.node:0 own-dir', 'b.dll:0 own-dir', 'c.dll:0 own-dir'],
    '이 PC 경로는 풀이 셋 모두에서 · 남의 꼴(d.node)은 바이너리에선 안 본다 · 줄 0 = 바이너리 · 규칙마다 한 번',
  );
  assert.deepEqual([r.files, r.read, r.binary], [5, 1, 4]);

  // 이 PC 대역 · 이름(ctx 를 준다)
  const name = ['my', 'box01'].join('_');
  const ctx: Ctx = { ...realCtx(ROOT), ownBands: [ip(10, 20, 30)], hostname: name };
  const e = fresh('binary-ctx');
  put(e, 'n.bin', bin(Buffer.from(ip(10, 20, 30, 4), 'latin1'), Buffer.alloc(3), Buffer.from(name.toUpperCase(), 'utf16le'))); // 이름 = 홀수 자리(19) · 앞 글자가 NUL 이게
  assert.deepEqual(rulesOf(scanTarget(e, ctx)), ['host-name', 'own-band']);
});

test('⑤ 훑는 자리 자신을 이 PC 값에 더한다(부모는 안) — 옮겨 쓰는 결과물이 제 자리 절대 경로를 품으면 걸리게', () => {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const base = join(tmp, 'zz-target', 'pkg');
  const dirs = targetCtx(base).ownDirs.map(norm);
  assert.ok(dirs.includes(norm(base)), '훑는 자리');
  assert.ok(!dirs.includes(norm(dirname(base))), '부모는 안 더한다(/usr/lib 같은 흔한 자리가 걸리지 않게)');
  for (const d of realCtx(ROOT).ownDirs.map(norm)) assert.ok(dirs.includes(d), '이 PC 값은 그대로');
});

// ─── CLI ─────────────────────────────────────────────
const tsx = join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const script = join(ROOT, 'scripts', 'hygiene-scan.ts');
const cli = (...args: string[]) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [tsx, script, ...args], { cwd: ROOT, encoding: 'utf8', env });
  return { status: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
};

test('⑥ CLI — 0 깨끗 · 1 걸림 · 2 사용법(인자 · 없는 자리 · 읽은 파일 0) · 출력에 값이 없다', () => {
  const clean = fresh('cli-clean');
  put(clean, 'a.txt', 'ok\n');
  const c = cli(clean);
  assert.equal(c.status, 0, c.all);
  assert.match(c.out, /✅ 깨끗/);

  const bad = fresh('cli-bad');
  put(bad, 'node_modules/.cache/hub-bundle/hub.cjs', bundleLike());
  put(bad, 'lib/x.node', bin(Buffer.from([ROOT, 'build'].join('/'), 'utf16le')));
  put(bad, 'b.txt', `${ip(192, 168, 77, 5)}\n${keyHead()}\n${['C:', 'Users', 'jdoe'].join('/')}\n`);
  const b = cli(bad);
  assert.equal(b.status, 1, b.all);
  assert.match(b.out, /^node_modules\/\.cache\/hub-bundle\/hub\.cjs:1 own-dir /m, '파일(훑는 자리 기준 상대) · 줄 · 규칙');
  assert.match(b.out, /^b\.txt:1 lan-band /m);
  assert.match(b.out, /^b\.txt:2 private-key /m);
  assert.match(b.out, /^b\.txt:3 home-dir /m);
  assert.match(b.out, /^lib\/x\.node \[바이너리\] own-dir /m, '바이너리는 줄 대신 [바이너리]');
  assert.match(b.out, /바이너리 1\(이 PC 규칙만\)/, '요약 줄에 바이너리 수');
  assert.match(b.out, /🔴 걸림 \d+곳 · 파일 3 /);
  const low = b.all.toLowerCase().replace(/\\/g, '/');
  for (const v of [ROOT, dirname(ROOT), bad, os.homedir(), ip(192, 168, 77, 5), 'jdoe', 'BEGIN EC', os.hostname()])
    assert.ok(!low.includes(v.toLowerCase().replace(/\\/g, '/')), '출력에 값(경로 · 주소 · 이름 · 키 머리)이 실렸다');

  assert.equal(cli().status, 2, '인자 없음');
  assert.equal(cli(clean, bad).status, 2, '인자 둘');
  assert.equal(cli('--x').status, 2, '모르는 옵션');
  assert.equal(cli(join(tmp, 'zz-nope')).status, 2, '없는 자리');
  const empty = fresh('cli-empty');
  const e = cli(empty);
  assert.equal(e.status, 2, `빈 폴더를 깨끗으로 읽었다: ${e.all}`);
  assert.match(e.err, /읽은 파일이 0/);
  const onlyBin = fresh('cli-bin');
  put(onlyBin, 'x.bin', bin());
  const ob = cli(onlyBin);
  assert.equal(ob.status, 0, `바이너리만 있어도 이 PC 규칙으로 읽었다: ${ob.all}`);
  assert.match(ob.out, /글 0 · 바이너리 1\(이 PC 규칙만\)/);
});
