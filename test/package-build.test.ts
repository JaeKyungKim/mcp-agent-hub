// 설치 꾸러미 만들기 · 띄우기(ADR-005 #3171 ③ · scripts/build-package.ts · scripts/package/start.cjs · src/util/package-mode.ts)
//   ① 상대 경로 판 — 묶은 판의 __dirname · __filename 이 "꾸러미 자리 + 상대 경로"(두 자리에 옮겨 놓고 각각 제 자리를 본다) · 뿌리 밖 입력은 던진다
//   ② 이 저장소의 꾸러미 판 — 저장소 · 임시 자리의 절대 경로 0(결과물 위생 게이트) · 0xFF 넘는 글자 0 · __HUB_PACKAGE__ 가 들어갔다 ·
//      네이티브는 밖 · ui-server.cjs 는 node_modules 0(D8) · 도구 머리에 guard · 소스맵 sources = 꾸러미 뿌리 기준 상대 경로
//   ③ 작은 꾸러미를 진짜로 띄운다 — 이 OS prebuild 하나뿐인 node_modules · build/ 미끼(nativeBinding = 도장이 잰 prebuild) · tools/apply-sql.cjs 로 표 · start.cjs →
//      /health(boot package · 도장의 커밋 · 판 · dirty) · 옆 파일(/scripts) · DB 길 · 기동 기록 boot_kind · git · tsx 없이
//   ④ start.cjs 가 멈추는 것 — 도장 없음 2 · Node ABI 3 · OS 3 · 자리 없음 · 키가 자료 안 · 꾸러미 안 4 · hub.cjs 없음 2(tsx 로 안 넘어간다) ·
//      손으로 돌린 도구가 Node ABI 로 멈추면 그 큰 판으로 같은 명령(fnm · nvm · 12-03 · pm2 입구엔 없다) ·
//      지원 목록(12-05 · #3566 ②) — 목록 안 + N-API ≥ 하한이면 ABI 가 달라도 싣는다 · 목록 밖 · N-API 낮음 3 · 꼴이 틀린 목록 = 옛 규칙 · 다시 돌릴 줄 = 새 판 + 나머지 판 ·
//      글 언어(12-05 · 1c) — HUB_SCRIPT_LANG › HUB_LANG(pm2 가 넘긴다) · 손으로 돌린 도구 = 꾸러미 .env 의 HUB_LANG · en 이면 한글 0
//   ⑤ 꾸러미 판의 기본 저장소(freshness) · 도장 읽기(build-info stampInfo) · 꾸러미에 묶이는 코드의 `new Database` 는 sqlite-open 하나
//   ⑥ 압축 — 쓰고 다시 읽기 · 같은 입력 = 같은 바이트 · 이름 차례 · 이상한 이름 거절 · Windows 기본 tar 가 연다 ·
//      tar.gz(Linux · macOS · #3452 2단계) — 폴더 항목 · 모드 · 긴 이름(앞자리 · pax) · 깨짐 · 이 OS 의 기본 tar 가 연다 · 압축 꼴 · 모드 규칙
//   ⑦ 도장 · 이름 · CLI 사용법 · 실패한 빌드(12-08 리뷰 B2 — 도장 → stamp.json.failed · BUILD-FAILED.txt · 압축 지움 · 설치기 · start.cjs 가 2) ·
//      체크아웃 그대로 = 늘 dirty(B3 — 깨끗한 트리여도 이름 -dirty) · 이미 있던 결과물은 안 건드린다
import './setup-testdb'; // src 를 불러오기 전에 DB_PATH 를 시험 DB 로(TOOL_MANIFEST 가 src/db 를 연다 — 없으면 cwd/hub.db)

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { archiveKind, buildPackage, FAILED_FILE, fileMode, gatePackage, main as buildMain, markFailed, NAPI_MIN, NODE_MAJOR, NODE_SUPPORTED, nodeInfo, packageBuildOptions, packageName, PKG_BANNER, relPaths, TOOL_GUARD, writeStamp } from '../scripts/build-package';
import { readIfaces, realCtx, scanFiles, walkFiles } from '../scripts/hygiene-scan';
import { readTarGz, writeTarGz } from '../scripts/package/tar';
import { readZip, writeZip } from '../scripts/package/zip';
import { stampInfo } from '../src/util/build-info';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { childEnv, cleanupKit, COMMIT, freePort, HERE_OS, killPid, miniPackage, packageBundles, REPO, restamp } from './package-kit';

let work = '';
before(() => {
  work = mkdtempSync(join(tmpdir(), 'package-build-test-'));
});
after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  cleanupKit();
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const esbuild = require(require.resolve('esbuild', { paths: [REPO] })) as typeof import('esbuild');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lb = require('../src/boot/live-bundle.cjs') as { BUNDLE_OPTIONS: Record<string, unknown> };

const put = (f: string, s: string) => {
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, s);
};

describe('① 상대 경로 판', () => {
  test('① 묶은 판을 두 자리에 옮겨도 __dirname · __filename 이 각자 제 자리(꾸러미 뿌리 + 원래 상대 경로) · 도구 자리(tools/)도', async () => {
    const root = join(work, 'rel-root');
    put(join(root, 'a', 'b', 'x.ts'), 'export const d: string = __dirname;\nexport const f: string = __filename;\n');
    put(join(root, 'node_modules', 'm', 'i.js'), 'exports.d = __dirname;\n');
    put(join(root, 'node_modules', 'm', 'package.json'), '{"name":"m","main":"i.js"}');
    put(join(root, 'entry.ts'), "import { d, f } from './a/b/x';\n// eslint-disable-next-line\nconst m = require('m');\nexport const out = { d, f, m: m.d };\n");
    // 꾸러미 판과 같은 옵션(머리의 도구 guard 만 뺀다 — 여긴 start.cjs 가 없다) · 묶는 자리(root)는 일하는 폴더(저장소) 밖 = 임시 worktree 와 같은 꼴
    const build = (rel: '' | 'tools', outfile: string) =>
      esbuild.build({ ...packageBuildOptions(root, rel, COMMIT), entryPoints: [join(root, 'entry.ts')], outfile, banner: { js: PKG_BANNER } });
    const out = join(work, 'rel-out');
    await build('', join(out, 'p.cjs'));
    await build('tools', join(out, 'tools', 'q.cjs'));
    for (const f of ['p.cjs', 'tools/q.cjs']) {
      const src = readFileSync(join(out, f), 'utf8');
      assert.ok(
        !src.includes(root.replace(/\\/g, '/')) && !src.includes(root) && !src.includes(JSON.stringify(root).slice(1, -1)),
        `${f} 에 묶은 자리의 절대 경로가 남았다(자리 바꾸기 · CJS 감싸개 이름 = absWorkingDir)`,
      );
    }
    for (const where of ['P1', 'P2']) {
      const P = join(work, where);
      cpSync(out, P, { recursive: true });
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const p = require(join(P, 'p.cjs')).out as { d: string; f: string; m: string };
      assert.deepEqual(p, { d: join(P, 'a', 'b'), f: join(P, 'a', 'b', 'x.ts'), m: join(P, 'node_modules', 'm') }, `${where} 의 뿌리 판`);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const q = require(join(P, 'tools', 'q.cjs')).out as { d: string };
      assert.equal(q.d, join(P, 'a', 'b'), `${where} 의 tools/ 판 — tools 에서 한 단계 위가 뿌리`);
    }
  });

  test('① 꾸러미 뿌리 밖의 입력이 __dirname 을 쓰면 묶지 않는다(절대 경로가 박히지 않게)', async () => {
    const root = join(work, 'rel-root2');
    const outside = join(work, 'outside', 'o.ts');
    put(outside, 'export const d = __dirname;\n');
    put(join(root, 'entry.ts'), `export { d } from ${JSON.stringify(outside.replace(/\\/g, '/'))};\n`);
    await assert.rejects(
      esbuild.build({ ...lb.BUNDLE_OPTIONS, entryPoints: [join(root, 'entry.ts')], outfile: join(work, 'rel-out2', 'p.cjs'), plugins: [relPaths(root, '')], banner: { js: PKG_BANNER } }),
      /꾸러미 뿌리 밖/,
    );
  });
});

describe('② 이 저장소의 꾸러미 판', () => {
  test('② 절대 경로 0 · 0xFF 넘는 글자 0 · 꾸러미 표시 · 네이티브는 밖 · UI 서버는 node_modules 0 · 도구 머리 · 소스맵 상대', async () => {
    const out = await packageBundles();
    const files = walkFiles(out).files.sort();
    assert.deepEqual(files, ['hub.cjs', 'hub.cjs.map', 'tools/apply-sql.cjs', 'tools/auth-reset.cjs', 'tools/backup-db.cjs', 'tools/make-hub-tls.cjs', 'ui-server.cjs']);
    // 결과물 위생 게이트 — 이 PC 값 + 저장소 · 묶은 자리(부모 없이)
    const s = scanFiles(out, files, realCtx(REPO, readIfaces(), [REPO, out]));
    assert.equal(s.read, files.length, '묶은 판을 다 읽었다');
    assert.deepEqual(s.hits.map((h) => `${h.file} ${h.rule}`), [], '꾸러미 판에 이 PC 의 경로 · 이름이 남았다(값은 안 찍는다)');
    const hub = readFileSync(join(out, 'hub.cjs'), 'utf8');
    let wide = -1;
    for (let i = 0; i < hub.length && wide < 0; i++) if (hub.charCodeAt(i) > 0xff) wide = i;
    assert.equal(wide, -1, '0xFF 넘는 글자 — V8 이 소스 전체를 두 바이트로 쥔다(live-bundle C4b)');
    assert.ok(!/\b__HUB_PACKAGE__\b/.test(hub), '__HUB_PACKAGE__ 가 꾸러미 판에 그대로 남았다(define 이 안 들어갔다)');
    assert.match(hub, /require\("better-sqlite3"\)/, 'better-sqlite3 는 밖에서');
    assert.ok(!hub.includes('require("sharp")') && hub.includes('import("sharp")'), 'sharp 는 늦게(동적 import)');
    assert.ok(hub.startsWith(PKG_BANNER), '꾸러미 판 머리(__hubAt)');
    for (const t of ['apply-sql', 'auth-reset', 'backup-db', 'make-hub-tls'])
      assert.match(readFileSync(join(out, 'tools', `${t}.cjs`), 'utf8').slice(0, 400), /start\.cjs"\)\)\.guard\("tool"\)/, `${t} 머리에 guard`);
    const map = JSON.parse(readFileSync(join(out, 'hub.cjs.map'), 'utf8')) as { sources: string[] };
    assert.ok(map.sources.length > 500, '소스맵 sources');
    assert.deepEqual(map.sources.filter((x) => /^\.\.|:|^\//.test(x)).slice(0, 3), [], '소스맵 sources 가 꾸러미 뿌리 기준 상대 경로가 아니다(드라이브 · file: · 위로)');
    assert.ok(map.sources.includes('src/index.ts'), map.sources.slice(0, 3).join(' '));
    const meta = await esbuild.build({ ...lb.BUNDLE_OPTIONS, stdin: { contents: "require('./hub-ui/ui-server.ts')", resolveDir: REPO, loader: 'js' }, write: false, outfile: join(work, 'u.cjs') });
    assert.deepEqual(Object.keys(meta.metafile!.inputs).filter((i) => i.includes('node_modules')), [], 'ui-server 가 node_modules 를 부른다(D8 — Node 기본 모듈만)');
  });
});

/** 자식 하나를 띄워 /health 를 기다린다 */
async function bootHub(dir: string, env: Record<string, string>, api: number) {
  const child: ChildProcess = spawn(process.execPath, [join(dir, 'start.cjs')], { cwd: dir, env, windowsHide: true });
  let log = '';
  child.stdout?.setEncoding('utf8').on('data', (c: string) => (log += c));
  child.stderr?.setEncoding('utf8').on('data', (c: string) => (log += c));
  let health: Record<string, unknown> | undefined;
  for (const t0 = Date.now(); Date.now() - t0 < 30_000 && !health && child.exitCode === null; ) {
    try {
      const r = await fetch(`http://127.0.0.1:${api}/health`);
      if (r.ok) health = (await r.json()) as Record<string, unknown>;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return { child, health, log: () => log };
}

describe('③ 작은 꾸러미를 진짜로 띄운다', () => {
  test('③ 이 OS prebuild 하나 · build/ 미끼 · 도구로 표 · start.cjs → /health = 도장 · 옆 파일 · DB · 기동 기록(git · tsx 없이)', async () => {
    const { dir } = await miniPackage('hub-pkg', { hub: true });
    const bs = join(dir, 'node_modules', 'better-sqlite3');
    assert.deepEqual(readdirSync(join(bs, 'prebuilds')), [`${HERE_OS}.node`], '시험 전제: 꾸러미엔 이 OS 의 prebuild 하나만(13.x 는 여덟 OS 판이 다 온다)');
    // 미끼 — 꾸러미 안에서 누가 소스로 다시 빌드한 자리(build/Release). nativeBinding 이 없으면 13.x 의 lib/binding.js 가 이것을 먼저 싣다
    // 깨진다 → 꾸러미는 도장이 잰 prebuild 를 바로 싣는다(src/db/sqlite-open.ts). 도장에 넣어 운영 카드의 파일 대조는 그대로 맞게.
    mkdirSync(join(bs, 'build', 'Release'), { recursive: true });
    writeFileSync(join(bs, 'build', 'Release', 'better_sqlite3.node'), 'decoy - not a native module\n');
    const stamp = restamp(dir);
    assert.ok(!existsSync(join(dir, 'node_modules', 'tsx')) && !existsSync(join(dir, '.git')), '꾸러미에 tsx · git 이 없다');
    const data = join(work, 'h-data');
    const keys = join(work, 'h-keys');
    const [mcp, api] = [await freePort(), await freePort()];
    const env = childEnv({ HUB_DATA_DIR: data, HUB_KEYS_DIR: keys, HUB_HOST: '127.0.0.1', HUB_TLS: 'off', PORT_MCP: String(mcp), PORT_API: String(api), NODE_PATH: '' });
    mkdirSync(data, { recursive: true });
    const sqls = readdirSync(join(dir, 'drizzle')).filter((f) => f.endsWith('.sql')).sort().map((f) => join(dir, 'drizzle', f));
    const a = spawnSync(process.execPath, [join(dir, 'tools', 'apply-sql.cjs'), '--create', ...sqls], { cwd: work, env, encoding: 'utf8', windowsHide: true });
    assert.equal(a.status, 0, `tools/apply-sql.cjs: ${a.stdout}${a.stderr}`);
    assert.ok(existsSync(join(data, 'hub.db')), 'HUB_DATA_DIR/hub.db');
    const h = await bootHub(dir, env, api);
    try {
      assert.ok(h.health, `꾸러미가 30초 안에 안 떴다:\n${h.log().slice(-2000)}`);
      assert.deepEqual(
        { boot: h.health.boot, commit: h.health.commit, version: h.health.version, dirty: h.health.dirty, tools: h.health.tools },
        { boot: 'package', commit: stamp.commit.slice(0, 7), version: stamp.version, dirty: false, tools: TOOL_MANIFEST.length },
        '/health 의 판 · 커밋 · dirty 는 도장에서 · boot = package',
      );
      const sh = await fetch(`http://127.0.0.1:${api}/scripts/wait-inbox.sh`);
      assert.equal(sh.status, 200, '옆 파일(src/agent-scripts) — 꾸러미 자리에서 못 읽었다');
      assert.match(await sh.text(), /^#!/);
      assert.equal((await fetch(`http://127.0.0.1:${api}/workspaces/summary`)).status, 200, `DB 길:\n${h.log().slice(-1500)}`);
      // 다시 정하기 명령 = 꾸러미 폴더의 묶은 도구(12-02 · src/auth/reset-command.ts — IN_PACKAGE 갈래라 묶은 판에서만 진짜로 본다 · tsx 쪽 = test/reset-command.test.ts)
      const helpKo = await (await fetch(`http://127.0.0.1:${api}/help/login`)).text();
      for (const w of ['꾸러미 폴더에서', 'node tools/auth-reset.cjs --list', 'node tools/auth-reset.cjs &lt;ID&gt; --all'])
        assert.ok(helpKo.includes(w), `꾸러미 허브의 /help/login 8 절에 "${w}" 가 없다`);
      assert.ok(!helpKo.includes('scripts/auth-reset.ts'), '꾸러미 허브의 /help/login 이 꾸러미에 없는 명령(npx tsx scripts/…)을 가리킨다');
      const helpEn = await (await fetch(`http://127.0.0.1:${api}/help/login`, { headers: { 'accept-language': 'en' } })).text();
      for (const w of ['in the package folder', 'node tools/auth-reset.cjs --list'])
        assert.ok(helpEn.includes(w), `꾸러미 허브의 /help/login 영어 판에 "${w}" 가 없다`);
      assert.ok(!helpEn.includes('scripts/auth-reset.ts'), '꾸러미 허브의 /help/login 영어 판이 꾸러미에 없는 명령을 가리킨다');
      const usage = spawnSync(process.execPath, [join(dir, 'tools', 'auth-reset.cjs'), '--help'], {
        cwd: work,
        env: { ...env, HUB_SCRIPT_LANG: 'ko' },
        encoding: 'utf8',
        windowsHide: true,
      });
      assert.equal(usage.status, 2, `tools/auth-reset.cjs --help 는 사용법 = 2: ${usage.stdout}${usage.stderr}`);
      assert.match(usage.stdout, /사용법: node tools\/auth-reset\.cjs --list \| <ID> \[--all\]/, '꾸러미 도구의 사용법 줄 = 꾸러미 명령');
      // the bundled tool keeps the output language switch (audit #3780 M3)
      const usageEn = spawnSync(process.execPath, [join(dir, 'tools', 'auth-reset.cjs'), '--help', '--lang', 'en'], {
        cwd: work,
        env,
        encoding: 'utf8',
        windowsHide: true,
      });
      assert.match(usageEn.stdout, /^Usage: node tools\/auth-reset\.cjs --list \| <ID> \[--all\]/, 'tools/auth-reset.cjs --lang en');
      // 인증서 만들기 명령 = 꾸러미 도구(12-02 · src/util/tls-command.ts — 대시보드 HTTPS 안내는 /auth/me 의 tlsCmd 를 그대로 싣는다 · tsx 쪽 = test/tls-command.test.ts)
      const me = (await (await fetch(`http://127.0.0.1:${api}/auth/me`)).json()) as { tlsCmd?: string };
      assert.equal(me.tlsCmd, 'node tools/make-hub-tls.cjs', '꾸러미 허브의 /auth/me tlsCmd 가 꾸러미 도구가 아니다(대시보드 HTTPS 안내가 개발 명령을 낸다)');
      // 관리 탭 운영 카드 = 꾸러미 규칙(11-28 · IN_PACKAGE 갈래 — 묶은 판에서만 참이라 여기서만 진짜로 본다) · .env = 설치기가 쓰는 꼴
      const slash = (p: string) => p.split('\\').join('/');
      writeFileSync(
        join(dir, '.env'),
        `HUB_DATA_DIR=${slash(data)}\nHUB_KEYS_DIR=${slash(keys)}\nLOG_DIR=${slash(join(work, 'h-logs'))}\nHUB_HOST=127.0.0.1\nPORT_MCP=${mcp}\nPORT_API=${api}\nPORT_UI=5293\n`,
      );
      const opsRes = await fetch(`http://127.0.0.1:${api}/admin/ops`);
      assert.equal(opsRes.status, 200, `/admin/ops:\n${h.log().slice(-1500)}`);
      const opsText = await opsRes.text();
      const ops = JSON.parse(opsText) as {
        mode: string;
        build: { boot: string; tone: string };
        package: { stamp: boolean; os: string; abi: string; machine: boolean } | null;
        env: { file: boolean; rows: { key: string; tone: string }[]; places: string | null; tone: string };
        deps: { dir: string; state: string; extra: number }[];
      };
      assert.deepEqual(
        { mode: ops.mode, boot: ops.build.boot, build: ops.build.tone, pkg: ops.package, env: [ops.env.file, ops.env.places, ops.env.tone], deps: ops.deps },
        {
          mode: 'package',
          boot: 'package',
          build: 'ok',
          pkg: { stamp: true, commitDate: stamp.commitDate, os: HERE_OS, node: process.version, abi: process.versions.modules, machine: true },
          env: [true, 'ok', 'ok'],
          deps: [{ dir: 'package', state: 'match', missing: 0, mismatched: 0, extra: 0, sample: [], tone: 'ok' }],
        },
        '꾸러미 허브의 운영 카드 — 꾸러미 .env · 자리 규칙 · 꾸러미 파일 ↔ 도장(실행 폴더 규칙 DB_PATH · lock 이 아니다)',
      );
      assert.deepEqual(ops.env.rows.map((r) => r.key), ['HUB_DATA_DIR', 'HUB_KEYS_DIR', 'LOG_DIR', 'HUB_TOKEN', 'HUB_HOST', 'PORT_MCP', 'PORT_API', 'PORT_UI']);
      for (const p of [dir, data, keys, work]) for (const y of [p, slash(p), JSON.stringify(p).slice(1, -1)]) assert.ok(!opsText.includes(y), `운영 카드에 자리가 실렸다: ${y}`);
      let boots: { boot_kind: string; build_commit: string | null }[] = [];
      for (const t1 = Date.now(); Date.now() - t1 < 5_000 && boots.length === 0; ) {
        const ro = new Database(join(data, 'hub.db'), { readonly: true });
        boots = ro.prepare('SELECT boot_kind, build_commit FROM hub_boots').all() as typeof boots;
        ro.close();
        if (boots.length === 0) await new Promise((r) => setTimeout(r, 100));
      }
      assert.deepEqual(boots, [{ boot_kind: 'package', build_commit: stamp.commit.slice(0, 7) }], '기동 기록이 HUB_DATA_DIR 의 DB 에 꾸러미로');
      assert.match(h.log(), new RegExp(`\\[Boot\\] 꾸러미 ${stamp.commit.slice(0, 7)} · 판 ${stamp.version.replace(/\./g, '\\.')} · ${HERE_OS}`), h.log().slice(0, 500));
      assert.doesNotMatch(h.log(), /\bError\b|error:/, `기동 로그에 오류:\n${h.log()}`);
      assert.ok(!existsSync(join(dir, 'hub.db')), '꾸러미 폴더에 DB 가 생겼다(cwd 기본 자리)');
    } finally {
      killPid(h.child.pid);
    }
  });
});

describe('④ start.cjs 가 멈추는 것', () => {
  /** 가짜 꾸러미 — hub.cjs = 표시 파일을 쓰는 한 줄 · tsx 자리에도 표시를 쓰는 가짜 */
  function fake(name: string, stamp: Record<string, unknown> | null, o: { hub?: boolean } = {}) {
    const dir = join(work, 'fake', name);
    mkdirSync(join(dir, 'node_modules', 'tsx'), { recursive: true });
    writeFileSync(join(dir, 'start.cjs'), readFileSync(join(REPO, 'scripts', 'package', 'start.cjs')));
    const mark = join(dir, 'ran.txt');
    if (o.hub !== false) writeFileSync(join(dir, 'hub.cjs'), `require('fs').writeFileSync(${JSON.stringify(mark)}, 'hub');\n`);
    writeFileSync(join(dir, 'node_modules', 'tsx', 'package.json'), '{"name":"tsx","main":"cjs.js"}');
    writeFileSync(join(dir, 'node_modules', 'tsx', 'cjs.js'), `require('fs').writeFileSync(${JSON.stringify(mark)}, 'tsx');\n`);
    if (stamp) writeFileSync(join(dir, 'stamp.json'), JSON.stringify(stamp));
    return { dir, mark };
  }
  const good = () => ({ name: 'mcphub', version: '1.0.0', commit: COMMIT, os: HERE_OS, node: { version: process.version, abi: process.versions.modules }, files: {} });
  const okEnv = (dir: string) => ({ HUB_DATA_DIR: join(dir, '..', `${dir.split(/[\\/]/).pop()}-data`), HUB_KEYS_DIR: join(dir, '..', `${dir.split(/[\\/]/).pop()}-keys`) });
  const run = (dir: string, env: Record<string, string>) => spawnSync(process.execPath, [join(dir, 'start.cjs')], { cwd: dir, env: childEnv(env), encoding: 'utf8', windowsHide: true });

  test('④ 맞으면 hub.cjs 를 싣는다 · [Boot] 줄', () => {
    const f = fake('ok', good());
    const r = run(f.dir, okEnv(f.dir));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(f.mark, 'utf8'), 'hub');
    assert.match(r.stdout, /\[Boot\] 꾸러미 ccccccc · 판 1\.0\.0/);
  });

  test('④ 도장 없음 · 깨짐 = 2 · Node ABI 다름 = 3(분명한 글) · OS 다름 = 3 — hub.cjs 를 싣지 않는다', () => {
    for (const [name, stamp, code, re] of [
      ['no-stamp', null, 2, /stamp\.json.*못 읽었다/],
      ['bad-stamp', { version: '1' }, 2, /판 · 커밋 · Node ABI/],
      ['abi', { ...good(), node: { version: 'v99.0.0', abi: '1' } }, 3, new RegExp(`Node v99\\.0\\.0\\(ABI 1\\)로 만들었다 — 지금 Node ${process.version.replace(/\./g, '\\.')}\\(ABI ${process.versions.modules}\\).*99\\.x`)],
      ['os', { ...good(), os: 'plan9-mips' }, 3, new RegExp(`plan9-mips 용이다 — 이 PC = ${HERE_OS}`)],
    ] as const) {
      const f = fake(name, stamp as Record<string, unknown> | null);
      const r = run(f.dir, okEnv(f.dir));
      assert.equal(r.status, code, `${name}: ${r.stderr}`);
      assert.match(r.stderr, re, name);
      assert.match(r.stderr, /code=package\./, name);
      assert.ok(!existsSync(f.mark), `${name} — 그래도 실었다`);
    }
  });

  test('④ 손으로 돌린 도구가 Node ABI 로 멈추면 그 큰 판으로 같은 명령(fnm · nvm) — 자리 = 지금 자리 기준 · / · 인자 그대로 · 띄어쓰기는 따옴표 · 도구 몸통은 안 돈다 · pm2 입구엔 없다(12-03 실기기)', () => {
    const f = fake('abi-tool', { ...good(), node: { version: 'v99.0.0', abi: '1' } });
    mkdirSync(join(f.dir, 'tools'), { recursive: true });
    writeFileSync(join(f.dir, 'tools', 't.cjs'), `${TOOL_GUARD}\nrequire('fs').writeFileSync(${JSON.stringify(f.mark)}, 'tool');\n`);
    const tool = (cwd: string, args: string[]) => spawnSync(process.execPath, args, { cwd, env: childEnv(okEnv(f.dir)), encoding: 'utf8', windowsHide: true });
    // 꾸러미 폴더에서(README · /help/login 의 꼴) — node tools/t.cjs …
    const a = tool(f.dir, [join('tools', 't.cjs'), 'acct', '--all', 'b c']);
    assert.equal(a.status, 3, a.stderr);
    const cmd = 'node tools/t.cjs acct --all "b c"';
    assert.ok(a.stderr.includes(`fnm exec --using=99 ${cmd}`), `fnm 줄: ${a.stderr}`);
    assert.ok(a.stderr.includes(`nvm use 99 뒤 ${cmd}`), `nvm 줄: ${a.stderr}`);
    assert.match(a.stderr, /로 만들었다 — 지금 Node .*code=package\.node_abi\s*$/, '옛 글 · code= 는 줄 끝 그대로');
    assert.ok(!existsSync(f.mark), '멈췄는데 도구 몸통이 돌았다');
    // 다른 자리에서 — 지금 자리 기준 상대 경로(\ 가 아닌 / — Git Bash 는 따옴표 없는 \ 를 지운다)
    const b = tool(join(f.dir, '..'), [join(f.dir, 'tools', 't.cjs'), '--list']);
    assert.equal(b.status, 3, b.stderr);
    assert.ok(b.stderr.includes('fnm exec --using=99 node abi-tool/tools/t.cjs --list'), `다른 자리: ${b.stderr}`);
    // pm2 입구(start.cjs) — 앱의 node 는 pm2 가 정한다 → 덧붙이지 않는다
    const h = run(f.dir, okEnv(f.dir));
    assert.equal(h.status, 3, h.stderr);
    assert.ok(!/fnm exec|nvm use/.test(h.stderr), `pm2 입구에 다시 돌릴 줄: ${h.stderr}`);
  });

  test('④ 지원 목록(12-05 · #3566 ②) — 큰 판이 목록 안 + N-API ≥ 하한이면 ABI 가 달라도 싣는다 · 목록 밖 · N-API 낮음 = 3 · 꼴이 틀린 목록 = 옛 규칙(ABI) · 도구 = 새 판 줄 + 나머지 판', () => {
    const MAJOR = Number(process.versions.node.split('.')[0]);
    const NAPI = Number(process.versions.napi);
    const ver = process.version.replace(/\./g, '\\.');
    // ABI '1' = 이 PC 와 다르다 — 목록 규칙이 ABI 를 안 보는지까지 본다(24 PC 가 26 으로 만든 꾸러미를 띄우는 꼴)
    const sup = (supported: unknown, napiMin: unknown) => ({ ...good(), node: { version: 'v99.0.0', abi: '1', supported, napiMin } });
    const ok = fake('sup-in', sup([99, MAJOR], NAPI));
    const r0 = run(ok.dir, okEnv(ok.dir));
    assert.equal(r0.status, 0, r0.stderr);
    assert.equal(readFileSync(ok.mark, 'utf8'), 'hub', '목록 안인데 안 실었다');
    for (const [name, stamp, re] of [
      ['sup-out', sup([99, 98], NAPI), new RegExp(`Node 98\\.x · 99\\.x 에서 돈다\\(만든 판 v99\\.0\\.0 · N-API ${NAPI} 이상\\) — 지금 Node ${ver}\\(N-API ${NAPI}\\)`)],
      ['napi-low', sup([MAJOR], NAPI + 1), new RegExp(`Node ${MAJOR}\\.x 에서 돈다\\(만든 판 v99\\.0\\.0 · N-API ${NAPI + 1} 이상\\) — 지금 Node ${ver}\\(N-API ${NAPI}\\)`)],
      ['sup-str', sup([String(MAJOR)], NAPI), /Node v99\.0\.0\(ABI 1\)로 만들었다/],
      ['sup-empty', sup([], NAPI), /Node v99\.0\.0\(ABI 1\)로 만들었다/],
    ] as const) {
      const f = fake(name, stamp);
      const r = run(f.dir, okEnv(f.dir));
      assert.equal(r.status, 3, `${name}: ${r.stderr}`);
      assert.match(r.stderr, re, name);
      assert.match(r.stderr, /code=package\.node_abi\s*$/, name);
      assert.ok(!existsSync(f.mark), `${name} — 그래도 실었다`);
    }
    // 손으로 돌린 도구 — 줄 = 가장 새 판 · 나머지 판은 --using 만 바꿔 적는다
    const t = fake('sup-tool', sup([98, 99], NAPI));
    mkdirSync(join(t.dir, 'tools'), { recursive: true });
    writeFileSync(join(t.dir, 'tools', 't.cjs'), `${TOOL_GUARD}\nrequire('fs').writeFileSync(${JSON.stringify(t.mark)}, 'tool');\n`);
    const a = spawnSync(process.execPath, [join('tools', 't.cjs'), '--list'], { cwd: t.dir, env: childEnv(okEnv(t.dir)), encoding: 'utf8', windowsHide: true });
    assert.equal(a.status, 3, a.stderr);
    assert.ok(
      a.stderr.includes('이 PC 에 Node 98.x · 99.x 가 이미 있으면(fnm · nvm 같은 판 관리자) 그 판으로 같은 명령 — fnm exec --using=99 node tools/t.cjs --list · 98.x 면 --using=98 · nvm 이면 nvm use 99 뒤 node tools/t.cjs --list'),
      `다시 돌릴 줄: ${a.stderr}`,
    );
    assert.ok(!existsSync(t.mark), '멈췄는데 도구 몸통이 돌았다');
  });

  test('④ 글 언어(12-05 · 1c) — HUB_SCRIPT_LANG › HUB_LANG(pm2 가 넘기는 .env 값) · 손으로 돌린 도구 = 셸이 안 골랐으면 꾸러미 .env 의 HUB_LANG · en 이면 한글 0', () => {
    const HANGUL = /[ㄱ-ㆎ가-힣]/;
    // pm2 입구 — 도장 깨짐 · 지원 목록 밖
    const broken = fake('lang-stamp', { version: '1' });
    const b = run(broken.dir, { ...okEnv(broken.dir), HUB_SCRIPT_LANG: 'en' });
    assert.equal(b.status, 2, b.stderr);
    assert.match(b.stderr, /The package stamp \(stamp\.json\) lacks version · commit · Node ABI · OS · file list.*code=package\.stamp/);
    assert.ok(!HANGUL.test(b.stderr), `en 인데 한글: ${b.stderr}`);
    const sup = { ...good(), node: { version: 'v99.0.0', abi: '1', supported: [98, 99], napiMin: 1 } };
    const out = fake('lang-sup', sup);
    const viaHubLang = run(out.dir, { ...okEnv(out.dir), HUB_SCRIPT_LANG: '', HUB_LANG: 'en' });
    assert.equal(viaHubLang.status, 3, viaHubLang.stderr);
    assert.match(viaHubLang.stderr, /This package runs on Node 98\.x · 99\.x \(built with v99\.0\.0 · N-API 1 or newer\) — this is Node /, 'HUB_LANG(pm2 가 .env 에서 넘긴다)');
    assert.ok(!HANGUL.test(viaHubLang.stderr), viaHubLang.stderr);
    const scriptWins = run(out.dir, { ...okEnv(out.dir), HUB_SCRIPT_LANG: 'ko', HUB_LANG: 'en' });
    assert.match(scriptWins.stderr, /Node 98\.x · 99\.x 에서 돈다/, 'HUB_SCRIPT_LANG 이 HUB_LANG 을 이긴다');
    // 손으로 돌린 도구 — 셸이 안 골랐으면 꾸러미 .env 의 HUB_LANG(셸 env 가 이긴다)
    mkdirSync(join(out.dir, 'tools'), { recursive: true });
    writeFileSync(join(out.dir, 'tools', 't.cjs'), `${TOOL_GUARD}\nrequire('fs').writeFileSync(${JSON.stringify(out.mark)}, 'tool');\n`);
    writeFileSync(join(out.dir, '.env'), 'HUB_LANG=en\n');
    const tool = (env: Record<string, string>) =>
      spawnSync(process.execPath, [join('tools', 't.cjs'), '--list'], { cwd: out.dir, env: childEnv({ ...okEnv(out.dir), ...env }), encoding: 'utf8', windowsHide: true });
    const fromEnvFile = tool({ HUB_SCRIPT_LANG: '' });
    assert.equal(fromEnvFile.status, 3, fromEnvFile.stderr);
    assert.ok(
      fromEnvFile.stderr.includes('If this PC already has Node 98.x · 99.x (a version manager such as fnm · nvm), run the same command with it — fnm exec --using=99 node tools/t.cjs --list · for 98.x use --using=98 · with nvm: nvm use 99, then node tools/t.cjs --list'),
      `.env 의 HUB_LANG=en: ${fromEnvFile.stderr}`,
    );
    assert.ok(!HANGUL.test(fromEnvFile.stderr), fromEnvFile.stderr);
    assert.match(tool({ HUB_SCRIPT_LANG: 'ko' }).stderr, /이 PC 에 Node 98\.x · 99\.x 가 이미 있으면/, '셸의 HUB_SCRIPT_LANG 이 .env 를 이긴다');
    assert.ok(!existsSync(out.mark), '멈췄는데 돌았다');
  });

  test('④ 만드는 판 · 지원 목록 · 도장의 node 칸 — 만드는 판은 목록 안 · 목록은 오름차순 · 겹침 없음 · 도장 = 지금 node + 목록 + N-API 하한', () => {
    assert.ok(NODE_SUPPORTED.includes(NODE_MAJOR), `만드는 판 ${NODE_MAJOR} 이 지원 목록 ${NODE_SUPPORTED.join(' · ')} 밖`);
    assert.deepEqual([...NODE_SUPPORTED], [...new Set(NODE_SUPPORTED)].sort((a, b) => a - b), '지원 목록 = 오름차순 · 겹침 없음');
    assert.ok(Number.isInteger(NAPI_MIN) && NAPI_MIN > 0);
    const n = nodeInfo();
    assert.deepEqual(n, {
      version: process.version,
      major: Number(process.versions.node.split('.')[0]),
      abi: process.versions.modules,
      napi: process.versions.napi ?? '',
      supported: [...NODE_SUPPORTED],
      napiMin: NAPI_MIN,
    });
    n.supported.push(1);
    assert.equal(nodeInfo().supported.length, NODE_SUPPORTED.length, '도장의 목록이 상수를 같이 쥐었다(바꾸면 상수가 바뀐다)');
  });

  test('④ 자리 — 없음 · 상대 · 키가 자료 안(또는 반대) · 같음 · 꾸러미 안 = 4', () => {
    const f = fake('places', good());
    const d = join(work, 'pl-data');
    const cases: [string, Record<string, string>, RegExp][] = [
      ['data 없음', { HUB_KEYS_DIR: join(work, 'pl-keys') }, /HUB_DATA_DIR/],
      ['keys 없음', { HUB_DATA_DIR: d }, /HUB_KEYS_DIR/],
      ['상대', { HUB_DATA_DIR: 'rel-data', HUB_KEYS_DIR: join(work, 'pl-keys') }, /절대 경로/],
      ['키가 자료 안', { HUB_DATA_DIR: d, HUB_KEYS_DIR: join(d, 'keys') }, /다른 자리/],
      ['자료가 키 안', { HUB_DATA_DIR: join(d, 'x'), HUB_KEYS_DIR: d }, /다른 자리/],
      ['같음(대소문자만)', { HUB_DATA_DIR: d, HUB_KEYS_DIR: process.platform === 'win32' ? d.toUpperCase() : d }, /다른 자리/],
      ['자료가 꾸러미 안', { HUB_DATA_DIR: join(f.dir, 'data'), HUB_KEYS_DIR: join(work, 'pl-keys') }, /HUB_DATA_DIR 가 꾸러미 폴더 안/],
      ['로그가 꾸러미 안', { ...okEnv(f.dir), LOG_DIR: join(f.dir, 'logs') }, /LOG_DIR 가 꾸러미 폴더 안/],
    ];
    for (const [name, env, re] of cases) {
      const r = run(f.dir, env);
      assert.equal(r.status, 4, `${name}: ${r.stderr}`);
      assert.match(r.stderr, re, name);
      assert.match(r.stderr, /node install\.cjs/, `${name} — 고치는 길`);
      assert.ok(!existsSync(f.mark), `${name} — 그래도 실었다`);
    }
  });

  test('④ hub.cjs 가 없으면 2 — tsx 로 넘어가지 않는다(꾸러미 자리에 tsx 가 있어도) · start.cjs 는 tsx · git 을 부르지 않는다', () => {
    const f = fake('no-hub', good(), { hub: false });
    const r = run(f.dir, okEnv(f.dir));
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /hub\.cjs 가 없다/);
    assert.ok(!existsSync(f.mark), 'tsx(가짜)를 실었다');
    const src = readFileSync(join(REPO, 'scripts', 'package', 'start.cjs'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /tsx|child_process|execFile|spawn/, 'start.cjs 가 tsx · 자식 프로세스(git)를 부른다');
  });
});

describe('⑤ 꾸러미에서만 달라지는 것', () => {
  test('⑤ 기본 저장소(mcp_hub) — 꾸러미 판엔 없다 · tsx 판엔 이 저장소', async () => {
    const probe = async (pkg: boolean) => {
      const outfile = join(work, `fresh-${pkg}.cjs`);
      const base = packageBuildOptions(REPO, '', COMMIT); // 꾸러미 판 그대로 · 아니면 define 만 뺀다(실행 폴더 판처럼 __HUB_PACKAGE__ 없음)
      await esbuild.build({
        ...base,
        stdin: { contents: "module.exports = require('./src/git/freshness.ts').resolveRepoPath('mcp_hub');", resolveDir: REPO, loader: 'js' },
        outfile,
        define: pkg ? base.define : {},
      });
      const env = process.env.FEATURE_GUIDE_REPOS;
      delete process.env.FEATURE_GUIDE_REPOS;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require(outfile) as string | null;
      } finally {
        if (env !== undefined) process.env.FEATURE_GUIDE_REPOS = env;
      }
    };
    assert.equal(await probe(true), null, '꾸러미 판이 mcp_hub 기본 저장소를 둔다(꾸러미 폴더는 git 저장소가 아니다)');
    assert.equal(await probe(false), work, '꾸러미 아닌 판 = 묶은 판 자리 기준 상대(여기선 임시 자리 — 두 단계 위가 아니라 뿌리)');
  });

  test('⑤ 도장 읽기 — 판 · 짧은 커밋 · dirty · 깨지면 모두 null', () => {
    const d = join(work, 'stamp-read');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'stamp.json'), JSON.stringify({ version: '1.2.3', commit: 'd'.repeat(40), dirty: true }));
    assert.deepEqual(stampInfo(d), { version: '1.2.3', commit: 'ddddddd', dirty: true });
    writeFileSync(join(d, 'stamp.json'), JSON.stringify({ version: '', commit: 'nothex', dirty: 'yes' }));
    assert.deepEqual(stampInfo(d), { version: null, commit: null, dirty: null });
    writeFileSync(join(d, 'stamp.json'), '{');
    assert.deepEqual(stampInfo(d), { version: null, commit: null, dirty: null });
  });

  test('⑤ 꾸러미에 묶이는 코드의 `new Database` 는 src/db/sqlite-open.ts 하나(나머지는 nativeBinding 없이 bindings 를 찾는다)', () => {
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(n) && /\bnew Database\(/.test(readFileSync(p, 'utf8'))) bad.push(relative(REPO, p).replace(/\\/g, '/'));
      }
    };
    walk(join(REPO, 'src'));
    for (const t of ['apply-sql', 'backup-db', 'make-hub-tls', 'auth-reset'])
      if (/\bnew Database\(/.test(readFileSync(join(REPO, 'scripts', `${t}.ts`), 'utf8'))) bad.push(`scripts/${t}.ts`);
    assert.deepEqual(bad, ['src/db/sqlite-open.ts']);
  });
});

describe('⑥ 압축', () => {
  test('⑥ 쓰고 다시 읽기 · 같은 입력 = 같은 바이트(차례가 달라도) · 저장 · deflate · 빈 파일 · 이상한 이름 거절', () => {
    const d = join(work, 'zip-src');
    put(join(d, 'b.txt'), 'b'.repeat(5000));
    put(join(d, 'a', 'z.bin'), Buffer.from([0, 1, 2, 3]) as unknown as string);
    put(join(d, 'empty'), '');
    const entries = [
      { name: 'top/b.txt', file: join(d, 'b.txt') },
      { name: 'top/a/z.bin', file: join(d, 'a', 'z.bin') },
      { name: 'top/empty', file: join(d, 'empty') },
    ];
    const at = new Date('2026-11-26T03:04:06Z');
    const z1 = join(work, 'one.zip');
    const z2 = join(work, 'two.zip');
    writeZip(z1, entries, at);
    writeZip(z2, [...entries].reverse(), at);
    assert.ok(readFileSync(z1).equals(readFileSync(z2)), '같은 입력인데 바이트가 다르다(차례 · 시각)');
    const back = readZip(z1);
    assert.deepEqual([...back.keys()], ['top/a/z.bin', 'top/b.txt', 'top/empty'], '이름순');
    assert.equal(back.get('top/b.txt')!.toString(), 'b'.repeat(5000));
    assert.deepEqual([...back.get('top/a/z.bin')!], [0, 1, 2, 3]);
    assert.equal(back.get('top/empty')!.length, 0);
    assert.ok(statSync(z1).size < 5000, 'deflate 했다');
    for (const bad of ['../x', '/abs', 'a\\b', ''])
      assert.throws(() => writeZip(join(work, 'bad.zip'), [{ name: bad, file: join(d, 'b.txt') }], at), /이상하다/, bad);
    const raw = readFileSync(z1);
    raw[raw.indexOf('top/b.txt') + 'top/b.txt'.length + 3] ^= 0xff; // 첫 항목 뒤 몸통 한 바이트
    writeFileSync(join(work, 'broken.zip'), raw);
    assert.throws(() => readZip(join(work, 'broken.zip')));
  });

  test('⑥ Windows 기본 tar(bsdtar)가 연다 — 받는 PC 에 도구가 없어도', { skip: process.platform !== 'win32' }, () => {
    const tar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    assert.ok(existsSync(tar), 'Windows 10+ 의 tar.exe');
    const d = join(work, 'zip-src2');
    put(join(d, 'x', 'y.txt'), 'hello');
    const z = join(work, 'tar.zip');
    writeZip(z, [{ name: 'pkg/x/y.txt', file: join(d, 'x', 'y.txt') }], new Date());
    const to = join(work, 'tar-out');
    mkdirSync(to);
    const r = spawnSync(tar, ['-xf', z, '-C', to], { encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(to, 'pkg', 'x', 'y.txt'), 'utf8'), 'hello');
  });

  // Linux · macOS 꾸러미(#3452 2단계) — scripts/package/tar.ts
  const LONG_SEG = `${'n'.repeat(120)}.txt`; // 한 칸이 100 바이트를 넘는다 → pax path
  const DEEP = `top/${'d'.repeat(60)}/${'e'.repeat(60)}/${'f'.repeat(60)}/leaf.js`; // 100 을 넘지만 앞자리(155)로 자를 수 있다
  function tarSrc(tag: string) {
    const d = join(work, `tar-src-${tag}`);
    put(join(d, 'b.txt'), 'b'.repeat(5000));
    put(join(d, 'run.sh'), '#!/bin/sh\necho hi\n');
    put(join(d, 'empty'), '');
    put(join(d, 'long'), 'long name');
    put(join(d, 'deep'), 'deep name');
    return [
      { name: 'top/b.txt', file: join(d, 'b.txt') },
      { name: 'top/a/run.sh', file: join(d, 'run.sh'), mode: 0o755 },
      { name: 'top/empty', file: join(d, 'empty') },
      { name: `top/a/${LONG_SEG}`, file: join(d, 'long') },
      { name: DEEP, file: join(d, 'deep') },
    ];
  }

  test('⑥ tar.gz 쓰고 다시 읽기 · 같은 입력 = 같은 바이트(차례가 달라도 · gzip 시각 0 · OS 칸 Unix) · 폴더 항목 먼저 · 모드 · 긴 이름(앞자리 · pax) · 이상한 이름 · 깨짐', () => {
    const entries = tarSrc('one');
    const at = new Date('2026-12-05T03:04:06Z');
    const t1 = join(work, 'one.tar.gz');
    const t2 = join(work, 'two.tar.gz');
    writeTarGz(t1, entries, at);
    writeTarGz(t2, [...entries].reverse(), at);
    const raw = readFileSync(t1);
    assert.ok(raw.equals(readFileSync(t2)), '같은 입력인데 바이트가 다르다(차례)');
    assert.deepEqual([raw[0], raw[1]], [0x1f, 0x8b], 'gzip');
    assert.equal(raw.readUInt32LE(4), 0, 'gzip 머리 시각 = 0');
    assert.equal(raw[9], 3, 'gzip OS 칸 = Unix(만드는 OS 와 상관없이)');
    const back = readTarGz(t1);
    assert.deepEqual([...back.files.keys()].sort(), entries.map((e) => e.name).sort());
    assert.equal(back.files.get('top/b.txt')!.data.toString(), 'b'.repeat(5000));
    assert.equal(back.files.get('top/b.txt')!.mode, 0o644, '기본 모드');
    assert.equal(back.files.get('top/a/run.sh')!.mode, 0o755, '실행 비트');
    assert.equal(back.files.get('top/empty')!.data.length, 0);
    assert.equal(back.files.get(`top/a/${LONG_SEG}`)!.data.toString(), 'long name', 'pax path');
    assert.equal(back.files.get(DEEP)!.data.toString(), 'deep name', 'ustar 앞자리');
    assert.deepEqual(back.dirs, ['top', 'top/a', `top/${'d'.repeat(60)}`, `top/${'d'.repeat(60)}/${'e'.repeat(60)}`, `top/${'d'.repeat(60)}/${'e'.repeat(60)}/${'f'.repeat(60)}`], '폴더 항목 = 그 안 파일보다 먼저 · 이름순');
    assert.ok(raw.length < 5000, 'gzip 했다');
    for (const bad of ['../x', '/abs', 'a\\b', '', 'a//b', 'a/./b', 'dir/'])
      assert.throws(() => writeTarGz(join(work, 'bad.tar.gz'), [{ name: bad, file: entries[0].file }], at), /이상하다/, bad);
    assert.throws(() => writeTarGz(join(work, 'bad.tar.gz'), [{ name: 'x', file: entries[0].file, mode: 0o600 }], at), /0644 · 0755 만/);
    assert.throws(() => writeTarGz(join(work, 'bad.tar.gz'), [entries[0], { ...entries[0] }], at), /겹친다/);
    assert.throws(() => writeTarGz(join(work, 'bad.tar.gz'), [{ name: 'top', file: entries[0].file }, entries[0]], at), /폴더이자 파일/);
    // 깨짐 — 첫 머리의 한 바이트를 바꾸면 검사합이 다르다
    const plain = gunzipSync(raw);
    plain[10] ^= 0x01;
    writeFileSync(join(work, 'broken.tar.gz'), gzipSync(plain));
    assert.throws(() => readTarGz(join(work, 'broken.tar.gz')), /검사합/);
  });

  test('⑥ 이 OS 의 기본 tar 가 tar.gz 를 연다(GNU tar · Windows bsdtar) — 긴 이름 · 앞자리 · 실행 비트(Linux · macOS)', () => {
    const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    const t = join(work, 'sys.tar.gz');
    writeTarGz(t, tarSrc('sys'), new Date('2026-12-05T03:04:06Z'));
    const to = join(work, 'sys-out');
    mkdirSync(to);
    const r = spawnSync(tar, ['-xzf', t, '-C', to], { encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(to, 'top', 'a', LONG_SEG), 'utf8'), 'long name', 'pax path');
    assert.equal(readFileSync(join(to, ...DEEP.split('/')), 'utf8'), 'deep name', 'ustar 앞자리');
    assert.equal(readFileSync(join(to, 'top', 'b.txt'), 'utf8'), 'b'.repeat(5000));
    if (process.platform !== 'win32') {
      assert.equal(statSync(join(to, 'top', 'a', 'run.sh')).mode & 0o777, 0o755, '실행 비트');
      assert.equal(statSync(join(to, 'top', 'b.txt')).mode & 0o111, 0, '실행 비트가 없어야');
    }
    assert.ok(!existsSync(join(to, 'PaxHeader')), 'pax 머리를 파일로 풀었다(pax 를 모르는 tar)');
  });

  test('⑥ 압축 꼴 = Windows zip · Linux · macOS tar.gz · 모드 = (Windows) .sh 만 0755 · (그 밖) 디스크의 실행 비트', () => {
    assert.equal(archiveKind('win32-x64'), 'zip');
    assert.equal(archiveKind('linux-x64'), 'tar.gz');
    assert.equal(archiveKind('darwin-arm64'), 'tar.gz');
    const d = join(work, 'mode-src');
    put(join(d, 'x.sh'), '#!/bin/sh\n');
    put(join(d, 'x.js'), '1');
    assert.equal(fileMode(join(d, 'x.sh'), 'src/x.sh', 'win32'), 0o755);
    assert.equal(fileMode(join(d, 'x.js'), 'x.js', 'win32'), 0o644);
    if (process.platform !== 'win32') {
      chmodSync(join(d, 'x.js'), 0o755);
      assert.equal(fileMode(join(d, 'x.js'), 'x.js', 'linux'), 0o755, '디스크의 실행 비트');
      chmodSync(join(d, 'x.sh'), 0o644);
      assert.equal(fileMode(join(d, 'x.sh'), 'x.sh', 'linux'), 0o644, 'Linux 는 이름이 아니라 디스크 비트');
    }
  });
});

describe('⑦ 도장 · 이름 · CLI', () => {
  test('⑦ 도장 = 파일마다 sha256(도장 자신 빼고 · 이름순) · 이름 = mcphub-<판>-<짧은 커밋>[-dirty]-<OS>', () => {
    const d = join(work, 'stamp-dir');
    put(join(d, 'b'), 'B');
    put(join(d, 'a', 'c'), 'C');
    put(join(d, 'stamp.json'), 'old');
    const s = writeStamp(d, { name: 'mcphub', version: '1.0.0', commit: COMMIT, commitDate: 'x', dirty: false, os: HERE_OS, node: { version: 'v26.0.0', major: 26, abi: '147', napi: '10', supported: [24, 26], napiMin: 10 } });
    assert.deepEqual(Object.keys(s.files), ['a/c', 'b']);
    assert.match(s.files.b, /^[0-9a-f]{64}$/);
    assert.deepEqual(JSON.parse(readFileSync(join(d, 'stamp.json'), 'utf8')), s);
    assert.equal(packageName({ version: '1.0.0', commit: COMMIT, dirty: false, os: 'win32-x64' }), 'mcphub-1.0.0-ccccccc-win32-x64');
    assert.equal(packageName({ version: '1.0.0', commit: COMMIT, dirty: true, os: 'win32-x64' }), 'mcphub-1.0.0-ccccccc-dirty-win32-x64');
  });

  test('⑦ 결과물 위생 게이트(gatePackage) — 깨끗 = [] · 묶은 체크아웃 자리(extra)가 든 파일 · 빈 폴더 = problems', () => {
    const d = join(work, 'gate');
    put(join(d, 'ok.txt'), 'hello\n');
    assert.deepEqual(gatePackage(d, []).problems, []);
    // 집 폴더 밖의 가짜 자리(임시 worktree 가 다른 드라이브에 있던 꼴) — extra 로만 걸린다
    const wt = ['X:', 'pkgbuild-tmp', 'wt'].join('/');
    put(join(d, 'leak.js'), `var at = ${JSON.stringify(`${wt}/node_modules/m/i.js`)};\n`);
    assert.deepEqual(gatePackage(d, []).problems, [], '시험 전제: 이 자리는 이 PC 규칙에 안 걸린다');
    const g = gatePackage(d, [wt]);
    assert.deepEqual(g.problems, ['위생 게이트 걸림 1곳(값은 안 찍는다)']);
    assert.deepEqual(g.scan.hits.map((h) => `${h.file}:${h.line} ${h.rule}`), ['leak.js:1 own-dir']);
    const empty = join(work, 'gate-empty');
    mkdirSync(empty, { recursive: true });
    assert.deepEqual(gatePackage(empty, []).problems, ['위생 게이트가 읽은 파일이 0 이다']);
  });

  test('⑦ 작은 꾸러미의 도장을 다시 쓰면 바꾼 파일이 들어간다(시험 도구 · 진짜 빌드와 같은 함수)', async () => {
    const { dir, stamp } = await miniPackage('restamp');
    writeFileSync(join(dir, 'drizzle', 'zz.sql'), 'select 1;');
    const s2 = restamp(dir);
    assert.ok(!stamp.files['drizzle/zz.sql'] && s2.files['drizzle/zz.sql']);
    renameSync(join(dir, 'drizzle', 'zz.sql'), join(dir, 'zz.sql'));
  });

  test('⑦ 실패한 빌드(12-08 리뷰 B2) — 도장 → stamp.json.failed · BUILD-FAILED.txt · 압축 · .sha256 지움 · start.cjs · 설치기 = 2 · 던진 빌드도 · 이미 있던 결과물은 그대로 · 체크아웃 그대로 = 늘 dirty(B3)', async () => {
    // ① markFailed — 도장 · 압축 · .sha256 이 다 있는 결과물(게이트 · 띄워 보기 · 압축 대조가 멈춘 꼴)
    const { dir } = await miniPackage('failed');
    const archive = `${dir}.zip`;
    writeFileSync(archive, 'zip');
    writeFileSync(`${archive}.sha256`, 'x  y\n');
    markFailed({ dir, archive }, ['위생 게이트 걸림 1곳(값은 안 찍는다)']);
    assert.ok(!existsSync(join(dir, 'stamp.json')) && existsSync(join(dir, 'stamp.json.failed')), '도장 → stamp.json.failed');
    assert.ok(!existsSync(archive) && !existsSync(`${archive}.sha256`), '압축 · .sha256 을 지운다');
    assert.match(readFileSync(join(dir, FAILED_FILE), 'utf8'), /설치하지 않는다[\s\S]*\n- 위생 게이트 걸림 1곳/);
    const env = childEnv({ LOCALAPPDATA: join(work, 'failed-lad') });
    for (const f of ['start.cjs', 'install.cjs']) {
      const r = spawnSync(process.execPath, [join(dir, f), ...(f === 'install.cjs' ? ['--yes', '--skip-pm2'] : [])], { cwd: dir, env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
      assert.equal(r.status, 2, `${f} 가 실패한 꾸러미를 받았다:\n${r.stdout}\n${r.stderr}`);
    }
    assert.ok(!existsSync(join(dir, '.env')) && !existsSync(join(work, 'failed-lad')), '설치기가 아무것도 안 썼다');

    // ② 체크아웃 그대로 · 깨끗한 트리 · 묶기가 던진다(이 자리엔 esbuild · src 가 없다) — 폴더 이름 -dirty(B3) · 표 · 던짐은 그대로 올라간다
    const repo = join(work, 'fake-checkout');
    put(join(repo, 'package.json'), JSON.stringify({ name: 'mcphub', version: '0.0.1' }));
    put(join(repo, 'hub-ui', 'dist', 'index.html'), '<!doctype html>\n');
    const git = (...a: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true });
    for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'c']]) assert.equal(git(...a).status, 0, a.join(' '));
    assert.equal(git('status', '--porcelain').stdout, '', '시험 전제: 깨끗한 트리');
    const out = join(work, 'fake-out');
    const o = { fromCheckout: repo, out, os: HERE_OS, smoke: false, log: () => {} };
    await assert.rejects(buildPackage(o));
    const names = readdirSync(out);
    assert.equal(names.length, 1, names.join(' · '));
    assert.match(names[0], new RegExp(`^mcphub-0\\.0\\.1-[0-9a-f]{7}-dirty-${HERE_OS}$`), '체크아웃 그대로 = 늘 dirty(깨끗한 트리여도 · 정식 꾸러미와 이름이 같으면 안 된다)');
    assert.ok(existsSync(join(out, names[0], FAILED_FILE)), '던진 빌드도 표를 남긴다');

    // ③ 이미 있다 = 사용법 거절 — 옛 결과물(여기선 바로 앞 결과)은 건드리지 않는다
    rmSync(join(out, names[0], FAILED_FILE));
    await assert.rejects(buildPackage(o), /이미 있다/);
    assert.ok(!existsSync(join(out, names[0], FAILED_FILE)), '이미 있던 결과물에 표를 남겼다');
  });

  test(
    '⑦ 실패한 빌드 — 결과가 ok=false 로 돌아와도 표(12-08 리뷰 B2 · 던진 빌드와 다른 길) — 이 체크아웃 그대로 · 다른 OS 의 네이티브가 없다 = 모으기 멈춤',
    { skip: !existsSync(join(REPO, 'hub-ui', 'dist', 'index.html')) && 'hub-ui/dist 없음(대시보드를 빌드 안 한 체크아웃)' },
    async () => {
      const out = join(work, 'other-os-out');
      const other = HERE_OS === 'win32-x64' ? 'linux-x64' : 'win32-x64';
      const r = await buildPackage({ fromCheckout: REPO, allowDirty: true, out, os: other, smoke: false, log: () => {} });
      assert.equal(r.ok, false, '다른 OS 의 네이티브가 이 node_modules 에 없는데 만들었다');
      assert.ok(r.problems.length > 0);
      assert.ok(existsSync(join(r.dir, FAILED_FILE)), 'ok=false 로 돌아온 빌드에 표가 없다');
      assert.ok(!existsSync(join(r.dir, 'stamp.json')), '실패한 꾸러미에 도장이 있다');
    },
  );

  test('⑦ CLI 사용법 = 2 — 커밋 · --from-checkout 둘 다 / 없음 · 다른 OS · 결과가 저장소 안 · 값 없는 인자', async () => {
    const quiet = process.stderr.write;
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      assert.equal(await buildMain([]), 2);
      assert.equal(await buildMain(['HEAD', '--from-checkout', REPO]), 2);
      assert.equal(await buildMain(['HEAD', '--os', HERE_OS === 'win32-x64' ? 'linux-x64' : 'win32-x64']), 2);
      assert.equal(await buildMain(['--from-checkout', REPO, '--out', join(REPO, 'node_modules', '.cache', 'x')]), 2);
      assert.equal(await buildMain(['HEAD', '--out']), 2);
      assert.equal(await buildMain(['HEAD', '--nope']), 2);
    } finally {
      process.stderr.write = quiet;
    }
  });
});
