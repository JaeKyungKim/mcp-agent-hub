// 설치 꾸러미 만들기 — git · tsx · vite 없이 다른 PC 에 까는 폴더 하나 + 압축 한 파일(ADR-005 #3171 ③ · D9 · D10 · D11 · D18 · 첫 판 = Windows x64 ·
//   Linux x64 = 공개 계획 #3452 2단계 · 그 OS 에서 만든다 P6).
//
// ■ 차례(배포와 같은 결 — 주어진 커밋을 **임시 worktree** 에서 · 결과는 **저장소 밖**)
//   ① 커밋을 40자로 · 임시 자리에 git worktree add --detach(브랜치 안 만듦) · 그 커밋에 꾸러미 파일(scripts/package/*)이 있어야 한다
//   ② 그 worktree 에서 npm ci(루트 · hub-ui) → 대시보드 빌드(hub-ui/dist) — 네이티브(better-sqlite3 · sharp)는 lock 의 미리 빌드된 판
//   ③ 묶기(그 worktree 의 esbuild · 옵션 = src/boot/live-bundle.cjs 의 BUNDLE_OPTIONS 와 같다):
//        hub.cjs(+ .map · src/index.ts) · ui-server.cjs(hub-ui/ui-server.ts 의 runFromEnv · dist = 꾸러미의 hub-ui/dist) ·
//        tools/{apply-sql,backup-db,make-hub-tls,auth-reset}.cjs(scripts/*.ts — 지금 npx tsx 로 돌던 것 · 머리에 start.cjs guard)
//      자리: 파일마다 __dirname · __filename 을 **꾸러미 자리 + 그 파일의 상대 경로**로(relPaths — 실행 폴더 판은 이 PC 의 절대 경로를 박는다 ·
//      꾸러미는 어디에 풀어도 같게) · define __HUB_PACKAGE__ = true(src/util/package-mode.ts — 도장 · nativeBinding · 기본 저장소)
//   ④ 모으기 — 꾸러미 파일 셋(start.cjs · install.cjs · ecosystem.config.js) · 묶은 판 · scripts/export-manifest.ts 의 꾸러미 목록
//      (설정 스크립트 · drizzle SQL · package.json · LICENSE · hub-ui/dist · 가지치기한 네이티브와 딸림 — better-sqlite3 prebuild 는 이 OS 판 하나)
//      + 의존성 고지 THIRD-PARTY-NOTICES.txt(scripts/package/notices.ts · 공개 1d — 묶은 JS 의존성의 라이선스 글이 묶기에서 빠지므로 ·
//        라이선스를 알 수 없는 꾸러미가 있으면 멈춘다)
//   ⑤ 도장 stamp.json — 이름 · 판 · 커밋 · 커밋 시각 · OS · Node(판 · ABI · N-API · 받는 큰 판 목록 · N-API 하한) · 파일마다 sha256(도장 자신 빼고)
//   ⑥ 결과물 위생 게이트(scripts/hygiene-scan.ts · ②) — 꾸러미 폴더 전부(글 · 바이너리) · 이 PC 값 + 꾸러미 · worktree 자리 · 걸림이 있으면 멈춘다
//   ⑦ 띄워 보기(--no-smoke 로 건너뜀) — 임시 자리 · 빈 포트 · 127.0.0.1 · 평문으로 tools/apply-sql.cjs → start.cjs → /health(boot = package ·
//      도장 커밋) · /scripts/wait-inbox.sh(옆 파일) — tsx · git 없는 꾸러미 그대로
//   ⑧ 압축 — Windows = <이름>.zip(scripts/package/zip.ts) · Linux · macOS = <이름>.tar.gz(scripts/package/tar.ts — 실행 비트를 싣는다) · 옆에 .sha256 ·
//      둘 다 새 의존성 없음 · 같은 입력이면 같은 바이트 · 다시 풀어 파일마다 도장과 대조
//      + 개발자용 설치 내비게이터(꾸러미 밖 · 압축 옆 · 그 커밋의 파일에 짝인 꾸러미 이름을 넣는다) — Windows = install-hub.ps1(N1 #3346) ·
//        Linux = install-hub.sh(#3452 P8 · 0755 · BOM 없음)
//   ⑨ 임시 worktree 를 걷는다(--keep-work 면 남김)
// ■ 쓰는 법
//   npx tsx scripts/build-package.ts <커밋> [--os win32-x64] [--out <폴더>] [--work <폴더>] [--repo <저장소>] [--keep-work] [--force] [--no-smoke]
//   npx tsx scripts/build-package.ts --from-checkout <폴더> [--allow-dirty] …   (worktree · npm ci 없이 그 폴더 그대로 — 개발 확인용 · 깨끗하지
//                                                                            않으면 --allow-dirty 가 있어야 하고 도장 dirty = true · 이름 끝 -dirty)
//   --out 기본 = 본 체크아웃 옆 mcphub-packages(저장소 안은 거절) · --work 기본 = OS 임시 폴더 · --os 는 이 PC 와 같아야(네이티브는 이 PC 의 npm ci 판)
//   종료 0 만듦 · 1 실패(목록 문제 · 게이트 걸림 · 띄워 보기 · 압축 대조 — 폴더는 남겨 본다) · 2 사용법 · 앞 조건(Node 큰 판 · OS · 이미 있는 결과)
// ■ 받는 PC 에 필요한 것 = Node 24.x 또는 26.x(도장의 지원 목록 · N-API 하한 — 만드는 판은 NODE_MAJOR) · pm2(npm i -g pm2 · D11) · openssl(D9 — PATH 또는 Git for Windows) — git · tsx · vite 는 없어도 된다.
// ⛔ 이 스크립트는 pm2 · 라이브 · 허브 DB 를 건드리지 않는다(띄워 보기는 임시 자리 · 빈 포트 · 끝나면 끈다).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuildOptions, Plugin } from 'esbuild';
import { OS_TARGETS, packageList, shippedFiles, type OsTarget } from './export-manifest';
import { RULE_LABEL, readIfaces, realCtx, scanTarget, walkFiles, type Hit } from './hygiene-scan';
import { NOTICES_FILE, writeNoticesFile } from './package/notices';
import { readTarGz, writeTarGz } from './package/tar';
import { readZip, writeZip } from './package/zip';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const lb = require('../src/boot/live-bundle.cjs') as { BUNDLE_OPTIONS: BuildOptions };

/** 이 스크립트가 든 체크아웃 */
export const HERE = path.join(__dirname, '..');
/** D9 — 꾸러미를 만드는 Node 큰 판(12-05 · 리포트 #3566 ② — 지원 목록의 가장 새 판 · 내비게이터가 Node 를 깔 때 이 판) */
export const NODE_MAJOR = 26;
/** 받는 PC 가 쓸 수 있는 Node 큰 판(#3566 ① — LTS 두 줄 · 27 은 LTS 가 되는 2027-10 에 더하고 24 는 수명 끝 2028-04-30 전에 뺀다) —
 *  better-sqlite3 13.x · sharp 의 .node 는 N-API 라 한 .node 가 여러 큰 판에서 돈다(12-05 라이브 24 → 26 · 같은 node_modules) */
export const NODE_SUPPORTED: readonly number[] = Object.freeze([24, 26]);
/** 네이티브 .node 가 바라는 N-API 판 — 지원 목록 안의 큰 판이어도 이보다 낮으면 멈춘다(start.cjs machineProblem) */
export const NAPI_MIN = 10;
/** 도장의 node 칸 — 지금 돌고 있는 node(만드는 판) + 받는 쪽 규칙(지원 목록 · N-API 하한) */
export function nodeInfo(): Stamp['node'] {
  return {
    version: process.version,
    major: Number(process.versions.node.split('.')[0]),
    abi: process.versions.modules,
    napi: process.versions.napi ?? '',
    supported: [...NODE_SUPPORTED],
    napiMin: NAPI_MIN,
  };
}
/** 꾸러미 뿌리에 그대로 싣는 파일(꾸러미 자리 → 그 커밋의 자리) */
export const SHIP: Readonly<Record<string, string>> = Object.freeze({
  'start.cjs': 'scripts/package/start.cjs',
  'install.cjs': 'scripts/package/install.cjs',
  'ecosystem.config.js': 'scripts/package/ecosystem.config.js',
});
/** 개발자용 설치 내비게이터(N1 · 리포트 #3346) — 꾸러미 밖 · 결과 폴더에 zip 옆으로(옮길 것 = zip · .zip.sha256 · 이것) */
export const NAVIGATOR = 'scripts/package/install-hub.ps1';
export const NAVIGATOR_OUT = 'install-hub.ps1';
/** 내비게이터 안 짝인 꾸러미 이름의 자리(ps1 은 모양 `__*__` 으로 "안 바뀐 사본"을 안다) */
const NAV_SLOT = "'__HUB_PKG_NAME__'";
/**
 * 내비게이터 바이트 — 자리에 꾸러미 이름(작은따옴표 안 · 이름 모양만) · UTF-8 BOM 을 지킨다(Windows PowerShell 5.1 은 BOM 없는 파일을 ANSI 로 읽어
 * 한글이 깨진다). 자리가 정확히 한 번이 아니거나 BOM 이 없으면 던진다.
 */
export function navigatorBytes(src: Buffer, name: string): Buffer {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`꾸러미 이름이 이상하다: ${name}`);
  if (src[0] !== 0xef || src[1] !== 0xbb || src[2] !== 0xbf) throw new Error(`${NAVIGATOR} 에 UTF-8 BOM 이 없다(PowerShell 5.1 이 한글을 깨뜨린다)`);
  const text = src.subarray(3).toString('utf8');
  const n = text.split(NAV_SLOT).length - 1;
  if (n !== 1) throw new Error(`${NAVIGATOR} 의 꾸러미 이름 자리가 ${n}번이다(1번이어야)`);
  return Buffer.concat([src.subarray(0, 3), Buffer.from(text.replace(NAV_SLOT, `'${name}'`), 'utf8')]);
}
/**
 * 결과 폴더에 내비게이터를 쓴다(그 커밋에 있을 때 · 없으면 null) — 결과 폴더의 install-hub.ps1 은 마지막에 만든 꾸러미의 짝이다
 * (같은 폴더의 옛 zip 은 -Zip 로 · 짝이 아닌 zip 옆이면 ps1 이 "꾸러미 압축이 없다" 로 이름을 알린다).
 */
export function writeNavigator(root: string, out: string, name: string): string | null {
  if (!existsSync(path.join(root, NAVIGATOR))) return null;
  const to = path.join(out, NAVIGATOR_OUT);
  writeFileSync(to, navigatorBytes(readFileSync(path.join(root, NAVIGATOR)), name));
  return to;
}
/** Linux 내비게이터(#3452 2단계 · P8 — Windows 와 같은 단계) — tar.gz 옆으로(옮길 것 = tar.gz · .tar.gz.sha256 · 이것) */
export const NAVIGATOR_SH = 'scripts/package/install-hub.sh';
export const NAVIGATOR_SH_OUT = 'install-hub.sh';
/**
 * Linux 내비게이터 바이트 — 자리에 꾸러미 이름(ps1 과 같은 자리 글자 · 이름 모양만) · ⛔ BOM 이 있으면 던진다(#! 앞의 BOM 은 셸이 못 읽는다) ·
 * 자리가 정확히 한 번이 아니면 던진다 · CR 이 있으면 던진다(bash 가 $'\r' 로 깨진다).
 */
export function navigatorShBytes(src: Buffer, name: string): Buffer {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`꾸러미 이름이 이상하다: ${name}`);
  if (src[0] === 0xef && src[1] === 0xbb && src[2] === 0xbf) throw new Error(`${NAVIGATOR_SH} 에 UTF-8 BOM 이 있다(셸이 #! 줄을 못 읽는다)`);
  const text = src.toString('utf8');
  if (!text.startsWith('#!/usr/bin/env bash\n')) throw new Error(`${NAVIGATOR_SH} 첫 줄이 #!/usr/bin/env bash 가 아니다`);
  if (text.includes('\r')) throw new Error(`${NAVIGATOR_SH} 에 CR 이 있다(LF 만)`);
  const n = text.split(NAV_SLOT).length - 1;
  if (n !== 1) throw new Error(`${NAVIGATOR_SH} 의 꾸러미 이름 자리가 ${n}번이다(1번이어야)`);
  return Buffer.from(text.replace(NAV_SLOT, `'${name}'`), 'utf8');
}
/** 결과 폴더에 Linux 내비게이터(그 커밋에 있을 때 · 없으면 null) — 실행 비트 0755 · 결과 폴더의 install-hub.sh 는 마지막에 만든 Linux 꾸러미의 짝 */
export function writeNavigatorSh(root: string, out: string, name: string): string | null {
  if (!existsSync(path.join(root, NAVIGATOR_SH))) return null;
  const to = path.join(out, NAVIGATOR_SH_OUT);
  writeFileSync(to, navigatorShBytes(readFileSync(path.join(root, NAVIGATOR_SH)), name), { mode: 0o755 });
  chmodSync(to, 0o755);
  return to;
}
/** 압축 꼴 — Windows = zip(탐색기 · 기본 bsdtar 가 푼다) · Linux · macOS = tar.gz(기본 tar · 실행 비트) */
export function archiveKind(target: string): 'zip' | 'tar.gz' {
  return target.startsWith('win32-') ? 'zip' : 'tar.gz';
}
/** tar 에 적을 모드 — Linux · macOS 에서 만들면 디스크의 실행 비트 그대로(npm ci 가 둔 값) · Windows(실행 비트 없음)면 .sh 만 0755.
 *  zip 은 모드를 안 적는다(바깥 속성 0). */
export function fileMode(abs: string, rel: string, platform: string = process.platform): 0o644 | 0o755 {
  if (platform === 'win32') return /\.sh$/.test(rel) ? 0o755 : 0o644;
  return statSync(abs).mode & 0o111 ? 0o755 : 0o644;
}
/** 묶는 운영 스크립트(scripts/<이름>.ts → tools/<이름>.cjs) */
export const TOOLS = ['apply-sql', 'backup-db', 'make-hub-tls', 'auth-reset'] as const;
/** 꾸러미 판의 머리 — relPaths 가 바꾼 자리를 이 파일 자리(꾸러미 안 그 자리) 기준으로 푼다 */
export const PKG_BANNER = 'var __hubAt=(r)=>require("node:path").join(__dirname,r);';
/** 도구 머리 — 도장 · 이 PC(Node ABI · OS)를 보고 꾸러미 .env 로 빈 env 칸을 채운다(start.cjs guard) */
export const TOOL_GUARD = 'require(require("node:path").join(__dirname,"..","start.cjs")).guard("tool");';
/** 대시보드 서버 입구 — serve-ui.cjs(tsx 로 ui-server.ts 를 싣는다)의 꾸러미 판 · dist = 꾸러미의 hub-ui/dist */
export const UI_ENTRY = [
  'const path = require("node:path");',
  'require("./hub-ui/ui-server.ts")',
  '  .runFromEnv({ distDir: path.join(__dirname, "hub-ui", "dist") })',
  '  .catch((err) => {',
  '    console.error(`[UI] dashboard server failed to load — ${err && err.stack ? err.stack : err} code=ui.load_failed`);',
  '    process.exit(1);',
  '  });',
].join('\n');

const posix = (p: string) => p.split(path.sep).join('/');

/**
 * 꾸러미의 자리 바꾸기 — 파일마다 __dirname · __filename 을 `__hubAt("<그 묶은 판 자리에서 원래 파일까지 상대 경로>")` 로.
 * pkgRoot = 꾸러미 뿌리가 될 폴더(묶는 worktree) · outRel = 이 묶은 판이 꾸러미 안에 놓일 폴더('' · 'tools').
 * 꾸러미 뿌리 밖의 입력(다른 드라이브 · 바깥 링크)은 상대 경로로 못 바꾼다 → 던진다(절대 경로가 박히지 않게).
 */
export function relPaths(pkgRoot: string, outRel: string): Plugin {
  const at = path.join(pkgRoot, outRel);
  return {
    name: 'rel-paths',
    setup(b) {
      b.onLoad({ filter: /\.[cm]?[jt]s$/ }, (args) => {
        const src = readFileSync(args.path, 'utf8');
        if (!/\b__(dirname|filename)\b/.test(src)) return undefined; // 그대로 — esbuild 기본 적재
        const inRoot = path.relative(pkgRoot, args.path);
        if (inRoot.startsWith('..') || path.isAbsolute(inRoot)) throw new Error(`꾸러미 뿌리 밖의 입력이 __dirname 을 쓴다: ${posix(inRoot)}`);
        const rel = (p: string) => posix(path.relative(at, p));
        const contents = src
          .replace(/\b__dirname\b/g, `__hubAt(${JSON.stringify(rel(path.dirname(args.path)))})`)
          .replace(/\b__filename\b/g, `__hubAt(${JSON.stringify(rel(args.path))})`);
        return { contents, loader: /\.[cm]?ts$/.test(args.path) ? 'ts' : 'js' };
      });
    },
  };
}

export interface BundleResult {
  /** 쓴 파일(outDir 기준) */
  files: string[];
  /** 묶은 판마다 입력 수 · 크기 · node_modules 입력 수 */
  parts: { out: string; inputs: number; modules: number; bytes: number }[];
  /** 묶은 판 모두의 입력(esbuild metafile · root 기준 · 이름순 · 겹침 없음) — 의존성 고지가 쓴다 */
  inputs: string[];
}

/**
 * 꾸러미 판의 esbuild 옵션(입구 · 출력 빼고) — bundleAll 과 시험이 같은 것을 쓴다.
 *   • 실행 폴더 판과 같은 옵션(live-bundle.cjs BUNDLE_OPTIONS) + 자리 바꾸기(relPaths) + 머리(__hubAt · 도구면 guard) + define
 *   • absWorkingDir = root — esbuild 는 CJS 모듈 감싸개의 이름(`__commonJS({"node_modules/…"(exports){…}})`)을 **일하는 폴더 기준 경로**로
 *     짓는다. 묶는 체크아웃이 일하는 폴더 밖이면(임시 worktree · 다른 드라이브) 그 이름이 절대 경로가 된다(11-26 시험 ① 이 잡았다 ·
 *     --from-checkout 은 둘이 같아 안 보였다).
 */
export function packageBuildOptions(root: string, outRel: '' | 'tools', commit: string): BuildOptions {
  return {
    ...lb.BUNDLE_OPTIONS,
    absWorkingDir: root,
    plugins: [relPaths(root, outRel)],
    banner: { js: outRel === 'tools' ? PKG_BANNER + TOOL_GUARD : PKG_BANNER },
    define: { __HUB_BUNDLE__: JSON.stringify(commit.slice(0, 7)), __HUB_PACKAGE__: 'true' },
  };
}

/**
 * 꾸러미 판 묶기 — root(꾸러미 뿌리가 될 체크아웃)의 소스를 outDir 에 꾸러미 자리 그대로(hub.cjs · ui-server.cjs · tools/*.cjs).
 * esbuild 는 root 의 것(그 커밋의 의존성) · 소스맵의 sources 는 꾸러미 자리 기준 상대 경로(outDir 가 어디든).
 */
export async function bundleAll(root: string, outDir: string, o: { commit: string }): Promise<BundleResult> {
  if (!/^[0-9a-f]{40}$/.test(o.commit)) throw new Error(`도장 커밋이 40자 해시가 아니다: ${o.commit}`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const esbuild = require(require.resolve('esbuild', { paths: [root] })) as typeof import('esbuild');
  const jobs: { out: string; rel: '' | 'tools'; opts: BuildOptions }[] = [
    { out: 'hub.cjs', rel: '', opts: { entryPoints: [path.join(root, 'src', 'index.ts')], sourcemap: 'linked' } },
    { out: 'ui-server.cjs', rel: '', opts: { stdin: { contents: UI_ENTRY, resolveDir: root, sourcefile: 'ui-server-entry.cjs', loader: 'js' } } },
    ...TOOLS.map((t) => ({ out: `tools/${t}.cjs`, rel: 'tools' as const, opts: { entryPoints: [path.join(root, 'scripts', `${t}.ts`)] } })),
  ];
  const files: string[] = [];
  const parts: BundleResult['parts'] = [];
  const allInputs = new Set<string>();
  try {
    await bundleJobs();
  } finally {
    // esbuild 는 묶기마다 쓰는 자식(esbuild.exe — 그 체크아웃의 node_modules 안)을 살려 둔다 → Windows 는 그 파일을 못 지운다.
    // 멈추지 않으면 임시 worktree 걷기가 EPERM(11-26 손 확인 첫 빌드) · 다음 build 는 새 자식을 띄운다.
    await esbuild.stop();
  }
  return { files, parts, inputs: [...allInputs].sort() };

  async function bundleJobs(): Promise<void> {
    for (const j of jobs) {
      const outfile = path.join(outDir, j.out);
      mkdirSync(path.dirname(outfile), { recursive: true });
      const r = await esbuild.build({ ...packageBuildOptions(root, j.rel, o.commit), ...j.opts, outfile });
      if (r.warnings.length) throw new Error(`${j.out} 묶기 경고 ${r.warnings.length}개 — 첫째: ${r.warnings[0].text}`);
      const inputs = Object.keys(r.metafile?.inputs ?? {});
      for (const i of inputs) allInputs.add(i);
      parts.push({ out: j.out, inputs: inputs.length, modules: inputs.filter((i) => /(^|\/)node_modules\//.test(i)).length, bytes: statSync(outfile).size });
      files.push(j.out);
      if (j.opts.sourcemap) {
        // esbuild 는 sources 를 실제로 쓴 자리 기준으로 적는다(드라이브가 다르면 file:///D:/… 절대 주소) → 꾸러미 안 그 자리 기준 상대 경로로
        // (시험이 outDir 를 임시 자리로 줘도 · 결과가 다른 드라이브여도 같게 — 11-26 첫 시도에서 결과물 게이트가 잡았다)
        const mapFile = `${outfile}.map`;
        const map = JSON.parse(readFileSync(mapFile, 'utf8')) as { sources: string[] };
        const at = path.join(root, j.rel);
        map.sources = map.sources.map((s) => posix(path.relative(at, s.startsWith('file:') ? fileURLToPath(s) : path.resolve(path.dirname(outfile), s))));
        writeFileSync(mapFile, JSON.stringify(map));
        files.push(`${j.out}.map`);
      }
    }
  }
}

// ─── 도장 ────────────────────────────────────────────
export interface Stamp {
  name: string;
  version: string;
  commit: string;
  commitDate: string;
  /** 커밋 안 한 수정이 든 체크아웃에서 만들었나(--from-checkout --allow-dirty) */
  dirty: boolean;
  os: OsTarget;
  /** 만든 node(판 · ABI · N-API) + 받는 PC 규칙 — supported = 받는 큰 판 · napiMin = N-API 하한(12-05 · 없는 옛 도장은 ABI 가 같아야) */
  node: { version: string; major: number; abi: string; napi: string; supported: number[]; napiMin: number };
  /** 꾸러미 안 파일(슬래시 · 도장 자신 빼고) → sha256 */
  files: Record<string, string>;
}
export const sha256File = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');

/** dir 의 파일 모두(도장 빼고)를 재어 stamp.json 을 쓴다 */
export function writeStamp(dir: string, info: Omit<Stamp, 'files'>): Stamp {
  const files: Record<string, string> = {};
  for (const f of walkFiles(dir).files) if (f !== 'stamp.json') files[f] = sha256File(path.join(dir, f));
  const stamp: Stamp = { ...info, files };
  writeFileSync(path.join(dir, 'stamp.json'), `${JSON.stringify(stamp, null, 1)}\n`);
  return stamp;
}

/** 꾸러미 이름 = 폴더 · 압축의 맨 위 폴더 — mcphub-<판>-<짧은 커밋>[-dirty]-<OS> */
export const packageName = (s: { version: string; commit: string; dirty: boolean; os: string }): string =>
  `mcphub-${s.version}-${s.commit.slice(0, 7)}${s.dirty ? '-dirty' : ''}-${s.os}`;

// ─── 결과물 위생 게이트(②) ───────────────────────────
/**
 * 꾸러미 폴더 전부(글 · 바이너리)에 결과물 위생 게이트 — 이 PC 값(집 · 개발 폴더 · 대역 · 이름) + 꾸러미 자리 · extra(묶은 체크아웃 등 · 부모 없이).
 * problems 가 비어야 통과 — 걸림이 있거나 읽은 파일이 0 이면(빈 결과를 깨끗으로 읽지 않는다) 멈춘다. 허용 목록(D18 ④)은 아직 없다(걸림 0).
 */
export function gatePackage(dir: string, extra: string[], log: (s: string) => void = () => {}): { scan: ReturnType<typeof scanTarget>; problems: string[] } {
  const scan = scanTarget(dir, realCtx(HERE, readIfaces(), [dir, ...extra]));
  for (const h of scan.hits) log(`  🔴 위생 ${h.file}${h.line ? `:${h.line}` : ' [바이너리]'} ${h.rule} — ${RULE_LABEL[h.rule]}`);
  const problems: string[] = [];
  if (scan.read + scan.binary === 0) problems.push('위생 게이트가 읽은 파일이 0 이다');
  if (scan.hits.length) problems.push(`위생 게이트 걸림 ${scan.hits.length}곳(값은 안 찍는다)`);
  return { scan, problems };
}

// ─── 띄워 보기 ───────────────────────────────────────
async function freePort(): Promise<number> {
  return new Promise((ok, no) => {
    const s = createServer();
    s.once('error', no);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => ok(p));
    });
  });
}

/** 허브 · 꾸러미 자리 env 를 걷은 env(이 PC 의 라이브 자리가 새지 않게) + extra */
export function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env))
    if (/^(HUB_|PORT_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_|NODE_PATH$|NODE_OPTIONS$|MCPHUB_|NODE_EXTRA_CA_CERTS$)/i.test(k)) delete env[k];
  return { ...env, ...extra };
}

/** 꾸러미를 임시 자리에서 띄워 본다 — 표 만들기(tools/apply-sql.cjs) → start.cjs → /health · 옆 파일 · DB 길 */
export async function smoke(dir: string, stamp: Stamp, log: (s: string) => void): Promise<string[]> {
  const problems: string[] = [];
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'mcphub-pkg-smoke-'));
  const [api, mcp] = [await freePort(), await freePort()];
  const env = cleanEnv({
    HUB_DATA_DIR: path.join(tmp, 'data'),
    HUB_KEYS_DIR: path.join(tmp, 'keys'),
    HUB_HOST: '127.0.0.1',
    HUB_TLS: 'off',
    PORT_MCP: String(mcp),
    PORT_API: String(api),
  });
  let child: ReturnType<typeof spawn> | undefined;
  let out = '';
  try {
    mkdirSync(path.join(tmp, 'data'), { recursive: true });
    const sqls = readdirSync(path.join(dir, 'drizzle')).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dir, 'drizzle', f));
    const a = spawnSync(process.execPath, [path.join(dir, 'tools', 'apply-sql.cjs'), '--create', ...sqls], { cwd: tmp, env, encoding: 'utf8', windowsHide: true });
    if (a.status !== 0) {
      problems.push(`tools/apply-sql.cjs 종료 ${a.status}: ${(a.stderr || a.stdout).trim().split('\n').slice(-3).join(' / ')}`);
      return problems;
    }
    child = spawn(process.execPath, [path.join(dir, 'start.cjs')], { cwd: dir, env, windowsHide: true });
    child.stdout?.setEncoding('utf8').on('data', (c: string) => (out += c));
    child.stderr?.setEncoding('utf8').on('data', (c: string) => (out += c));
    let health: { boot?: string; commit?: string; version?: string; tools?: number; dirty?: boolean | null } | undefined;
    for (const t0 = Date.now(); Date.now() - t0 < 30_000 && !health && child.exitCode === null; ) {
      try {
        const r = await fetch(`http://127.0.0.1:${api}/health`);
        if (r.ok) health = (await r.json()) as typeof health;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    if (!health) {
      problems.push(`start.cjs 가 30초 안에 /health 를 안 냈다(종료 ${child.exitCode}): ${out.trim().split('\n').slice(-4).join(' / ')}`);
      return problems;
    }
    if (health.boot !== 'package') problems.push(`/health boot = ${health.boot}(package 여야)`);
    if (health.commit !== stamp.commit.slice(0, 7)) problems.push(`/health commit = ${health.commit}(도장 ${stamp.commit.slice(0, 7)})`);
    if (health.version !== stamp.version) problems.push(`/health version = ${health.version}(도장 ${stamp.version})`);
    if (health.dirty !== stamp.dirty) problems.push(`/health dirty = ${health.dirty}(도장 ${stamp.dirty})`);
    const sh = await fetch(`http://127.0.0.1:${api}/scripts/wait-inbox.sh`);
    if (sh.status !== 200) problems.push(`/scripts/wait-inbox.sh = ${sh.status}(옆 파일 자리)`);
    const ws = await fetch(`http://127.0.0.1:${api}/workspaces/summary`);
    if (ws.status !== 200) problems.push(`/workspaces/summary = ${ws.status}(DB 길)`);
    if (/\bError\b|error:/.test(out)) problems.push(`기동 로그에 오류: ${out.trim().split('\n').filter((l) => /\bError\b|error:/.test(l)).slice(0, 2).join(' / ')}`);
    log(`  띄워 보기: /health boot=${health.boot} · commit=${health.commit} · version=${health.version} · tools=${health.tools} · /scripts 200 · DB 200`);
  } finally {
    if (child && child.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGKILL');
      await new Promise((r) => setTimeout(r, 300));
    }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return problems;
}

// ─── 만들기 ──────────────────────────────────────────
export interface PackageOptions {
  /** 커밋(worktree 길) — fromCheckout 과 둘 중 하나 */
  commit?: string;
  /** 그 체크아웃 그대로(개발 확인용) */
  fromCheckout?: string;
  allowDirty?: boolean;
  repo?: string;
  os: OsTarget;
  out: string;
  work?: string;
  keepWork?: boolean;
  force?: boolean;
  smoke?: boolean;
  log?: (s: string) => void;
}
export interface PackageResult {
  ok: boolean;
  name: string;
  dir: string;
  /** 압축 한 파일(<이름>.zip · <이름>.tar.gz) */
  archive?: string;
  archiveBytes?: number;
  archiveSha256?: string;
  /** 압축 옆 내비게이터(Windows 꾸러미 · 그 커밋에 있을 때) */
  navigator?: string;
  files: number;
  bytes: number;
  hits: Hit[];
  problems: string[];
  stamp?: Stamp;
}

const git = (cwd: string, args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** npm 을 셸 없이 — node 옆 npm-cli.js(없으면 셸의 npm) */
function npm(cwd: string, args: string[], extraEnv: Record<string, string> = {}): void {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const env = { ...process.env, ...extraEnv };
  const r = existsSync(cli)
    ? spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
    : spawnSync('npm', args, { cwd, env, encoding: 'utf8', windowsHide: true, shell: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`npm ${args.join(' ')} (${cwd}) 종료 ${r.status}: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-5).join(' / ')}`);
}

/** a 가 b 와 같거나 b 안인가 */
const inside = (a: string, b: string) => {
  const rel = path.relative(path.resolve(b), path.resolve(a));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** 본 체크아웃(worktree 면 그 본체) */
export function mainCheckout(repo: string): string {
  try {
    return path.dirname(git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
  } catch {
    return repo;
  }
}

/** 실패한 빌드의 까닭 파일(꾸러미 폴더 안 · 12-08 B2) */
export const FAILED_FILE = 'BUILD-FAILED.txt';
/** 이 빌드가 만든 것 — 실패하면 표를 남길 자리(이미 있던 결과물은 들지 않는다 — "이미 있다" 거절은 옛 결과물을 안 건드린다) */
export interface Made {
  dir?: string;
  archive?: string;
}
/**
 * 실패한 결과물에 표(12-08 설치 꾸러미 리뷰 B2) — 폴더는 남겨 본다(계약) · 그러나 설치는 못 하게: 도장 stamp.json → stamp.json.failed(설치기 ·
 * start.cjs · 내비게이터가 "도장 없음" 2 로 멈춘다 — 전엔 게이트 · 띄워 보기가 멈춘 폴더도 도장 해시가 맞아 설치 검사를 지났다) · 압축 · .sha256 은
 * 지운다(다시 풀어 대조를 못 넘었거나 다 못 쓴 것 — 전엔 남아 완성품처럼 보였다) · 까닭 = BUILD-FAILED.txt.
 */
export function markFailed(made: Made, problems: string[]): void {
  if (made.archive) for (const f of [made.archive, `${made.archive}.sha256`]) rmSync(f, { force: true });
  if (!made.dir || !existsSync(made.dir)) return;
  const st = path.join(made.dir, 'stamp.json');
  if (existsSync(st)) {
    rmSync(`${st}.failed`, { force: true });
    renameSync(st, `${st}.failed`);
  }
  writeFileSync(path.join(made.dir, FAILED_FILE), `이 꾸러미는 만들다 멈췄다 — 설치하지 않는다(도장 = stamp.json.failed)\n${problems.map((x) => `- ${x}`).join('\n')}\n`);
}

/** 꾸러미 만들기 — 실패(결과 ok=false · 던짐)면 이 빌드가 만든 폴더 · 압축에 표를 남긴다(markFailed) */
export async function buildPackage(o: PackageOptions): Promise<PackageResult> {
  const made: Made = {};
  let r: PackageResult;
  try {
    r = await buildInner(o, made);
  } catch (e) {
    markFailed(made, [(e as Error).message]); // 사용법 거절(UsageError)은 폴더를 만들기 전이라 made 가 비었다 — 아무것도 안 한다
    throw e;
  }
  if (!r.ok) markFailed(made, r.problems);
  return r;
}

async function buildInner(o: PackageOptions, made: Made): Promise<PackageResult> {
  const log = o.log ?? ((s: string) => process.stderr.write(`${s}\n`));
  const repo = path.resolve(o.repo ?? HERE);
  const out = path.resolve(o.out);
  const t0 = Date.now();
  const step = (s: string) => log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);
  for (const c of new Set([repo, mainCheckout(repo), HERE, mainCheckout(HERE), ...(o.fromCheckout ? [path.resolve(o.fromCheckout)] : [])]))
    if (inside(out, c)) throw new UsageError(`--out 이 저장소(${c}) 안이다 — 결과는 저장소 밖에`);
  let root: string;
  let commit: string;
  let dirty = false;
  let wtParent: string | null = null;
  try {
    if (o.fromCheckout) {
      root = path.resolve(o.fromCheckout);
      commit = git(root, ['rev-parse', 'HEAD']);
      const changed = git(root, ['status', '--porcelain']).length > 0;
      if (changed && !o.allowDirty) throw new UsageError(`${root} 에 커밋 안 한 수정이 있다 — 개발 확인이면 --allow-dirty(도장 dirty = true · 이름 끝 -dirty)`);
      // 체크아웃 그대로 = 늘 dirty(12-08 설치 꾸러미 리뷰 B3) — 커밋을 새로 받지 않고(npm ci 없음 · 이 체크아웃의 node_modules · hub-ui/dist 가 낡았을 수 있다)
      // 묶었으니 "그 커밋 그대로"가 아니다. 전엔 깨끗한 트리면 dirty=false 라 이름 · 도장이 정식 꾸러미와 같았다(구별이 안 됐다)
      dirty = true;
      step(`체크아웃 그대로 ${root} · ${commit.slice(0, 7)} · dirty(체크아웃 그대로${changed ? ' · 커밋 안 한 수정' : ''})`);
      if (!existsSync(path.join(root, 'hub-ui', 'dist', 'index.html'))) throw new UsageError('hub-ui/dist 가 없다 — npm --prefix hub-ui run build 뒤 다시');
    } else {
      try {
        commit = git(repo, ['rev-parse', '--verify', `${o.commit}^{commit}`]);
      } catch {
        throw new UsageError(`커밋을 못 찾았다: ${o.commit}`);
      }
      wtParent = mkdtempSync(path.join(o.work ? path.resolve(o.work) : os.tmpdir(), `mcphub-pkg-${commit.slice(0, 7)}-`));
      root = path.join(wtParent, 'src');
      git(repo, ['worktree', 'add', '--detach', root, commit]);
      step(`① 임시 worktree ${commit.slice(0, 7)} → ${root}`);
      for (const f of Object.values(SHIP))
        if (!existsSync(path.join(root, f))) throw new UsageError(`이 커밋엔 꾸러미 파일 ${f} 이 없다 — ③ 꾸러미 빌드가 들어간 커밋만`);
      npm(root, ['ci', '--no-fund', '--no-audit', '--loglevel=error']);
      npm(path.join(root, 'hub-ui'), ['ci', '--no-fund', '--no-audit', '--loglevel=error']);
      step('② npm ci(루트 · hub-ui)');
      npm(path.join(root, 'hub-ui'), ['run', 'build'], { VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' });
      step('② 대시보드 빌드(hub-ui/dist)');
    }
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string; version: string };
    const commitDate = git(root, ['show', '-s', '--format=%cI', commit]);
    const info: Omit<Stamp, 'files'> = {
      name: pkg.name,
      version: pkg.version,
      commit,
      commitDate,
      dirty,
      os: o.os,
      node: nodeInfo(),
    };
    const name = packageName(info);
    const dir = path.join(out, name);
    const kind = archiveKind(o.os);
    const archive = `${dir}.${kind}`;
    if (existsSync(dir) || existsSync(archive)) {
      if (!o.force) throw new UsageError(`${dir}(.${kind}) 가 이미 있다 — 덮어쓰지 않는다(--force)`);
      rmSync(dir, { recursive: true, force: true });
      rmSync(archive, { force: true });
      rmSync(`${archive}.sha256`, { force: true });
    }
    mkdirSync(dir, { recursive: true });
    made.dir = dir;

    // ③ 묶기 — 바로 꾸러미 폴더에
    const b = await bundleAll(root, dir, { commit });
    step(`③ 묶기 ${b.parts.map((p) => `${p.out} ${(p.bytes / 1e6).toFixed(2)}MB(입력 ${p.inputs} · node_modules ${p.modules})`).join(' · ')}`);

    // ④ 모으기
    const list = packageList(root, o.os);
    if (list.problems.length) return fail(dir, name, list.problems);
    for (const [to, from] of Object.entries(SHIP)) copyFileSync(path.join(root, from), path.join(dir, to));
    for (const f of shippedFiles(list)) {
      mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      copyFileSync(path.join(root, f), path.join(dir, f));
    }
    const notices = writeNoticesFile(dir, root, { serverInputs: b.inputs, natives: list.natives.map((n) => n.path), product: { name: pkg.name, version: pkg.version, commit } });
    for (const w of notices.warnings) log(`  ⚠️ 고지 ${w}`);
    if (notices.problems.length) return fail(dir, name, notices.problems.map((p) => `고지: ${p}`));
    step(`④ 고지 ${NOTICES_FILE} — 꾸러미 ${notices.entries.length} · 라이선스 파일 없음(경고) ${notices.warnings.length}`);
    const shipped = walkFiles(dir).files;
    const bytes = shipped.reduce((a, f) => a + statSync(path.join(dir, f)).size, 0);
    step(`④ 모으기 파일 ${shipped.length} · ${(bytes / 1e6).toFixed(1)}MB(네이티브 ${list.natives.map((n) => n.name).join(' · ')})`);

    // ⑤ 도장
    const stamp = writeStamp(dir, info);
    step(`⑤ 도장 ${name} · Node ${info.node.version}(ABI ${info.node.abi}) · 받는 판 ${info.node.supported.join(' · ')} · N-API ${info.node.napiMin} 이상`);

    // ⑥ 결과물 위생 게이트 — 이 PC 값 + 꾸러미 · 묶은 체크아웃 자리(부모 없이)
    const g = gatePackage(dir, [root, repo], log);
    step(`⑥ 위생 게이트: 글 ${g.scan.read} · 바이너리 ${g.scan.binary}(이 PC 규칙만) · 심링크 ${g.scan.links} · 걸림 ${g.scan.hits.length}`);
    const base: PackageResult = { ok: false, name, dir, files: shipped.length + 1, bytes, hits: g.scan.hits, problems: [], stamp };
    if (g.problems.length) return { ...base, problems: g.problems };

    // ⑦ 띄워 보기
    if (o.smoke !== false) {
      const p = await smoke(dir, stamp, log);
      if (p.length) return { ...base, problems: p.map((x) => `띄워 보기: ${x}`) };
      step('⑦ 띄워 보기 끝');
    }

    // ⑧ 압축 + 다시 풀어 대조
    const entries = walkFiles(dir).files.map((f) => ({ name: `${name}/${f}`, file: path.join(dir, f), mode: fileMode(path.join(dir, f), f) }));
    made.archive = archive;
    const archiveBytes = kind === 'zip' ? writeZip(archive, entries, new Date(commitDate)) : writeTarGz(archive, entries, new Date(commitDate));
    const archiveSha256 = sha256File(archive);
    writeFileSync(`${archive}.sha256`, `${archiveSha256}  ${path.basename(archive)}\n`);
    const back = kind === 'zip' ? readZip(archive) : new Map([...readTarGz(archive).files].map(([n, e]) => [n, e.data]));
    const want = new Map(Object.entries(stamp.files).map(([f, h]) => [`${name}/${f}`, h]));
    want.set(`${name}/stamp.json`, sha256File(path.join(dir, 'stamp.json')));
    const archiveProblems: string[] = [];
    if (back.size !== want.size) archiveProblems.push(`압축 항목 ${back.size} · 도장 ${want.size}`);
    for (const [n, h] of want) {
      const d = back.get(n);
      if (!d) archiveProblems.push(`압축에 없다: ${n}`);
      else if (createHash('sha256').update(d).digest('hex') !== h) archiveProblems.push(`압축의 sha256 이 다르다: ${n}`);
    }
    if (archiveProblems.length) return { ...base, archive, problems: archiveProblems.slice(0, 10) };
    step(`⑧ 압축 ${path.basename(archive)} ${(archiveBytes / 1e6).toFixed(1)}MB · 다시 풀어 ${back.size} 파일 대조 같음 · sha256 ${archiveSha256.slice(0, 12)}…`);
    const navigator = kind === 'zip' ? writeNavigator(root, out, name) : o.os.startsWith('linux-') ? writeNavigatorSh(root, out, name) : null;
    const navName = kind === 'zip' ? NAVIGATOR_OUT : NAVIGATOR_SH_OUT;
    step(
      navigator
        ? `⑧ 내비게이터 ${navName}(짝 = ${name}) — 옮길 것 = ${path.basename(archive)} · ${path.basename(archive)}.sha256 · ${navName}`
        : o.os.startsWith('win32-') || o.os.startsWith('linux-')
          ? `⑧ 내비게이터 없음 — 이 커밋엔 ${kind === 'zip' ? NAVIGATOR : NAVIGATOR_SH} 이 없다(손 절차 = 풀고 node install.cjs)`
          : `⑧ 내비게이터 없음 — ${o.os} 내비게이터는 아직(손 절차 = 풀고 node install.cjs)`,
    );
    return { ...base, ok: true, archive, archiveBytes, archiveSha256, navigator: navigator ?? undefined };
  } finally {
    if (wtParent && !o.keepWork) {
      try {
        git(repo, ['worktree', 'remove', '--force', path.join(wtParent, 'src')]);
      } catch {
        // 못 걷었으면 지우고 기록을 치운다
      }
      let left = '';
      try {
        rmSync(wtParent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (e) {
        left = (e as NodeJS.ErrnoException).code ?? 'error'; // 걷기 실패가 만든 꾸러미의 결과를 덮지 않는다 — 알리고 남긴다
      }
      try {
        git(repo, ['worktree', 'prune']);
      } catch {
        // best-effort
      }
      step(left ? `⑨ ⚠️ 임시 worktree 를 다 못 걷었다(${left}) — 손으로 지운다: ${wtParent}` : '⑨ 임시 worktree 걷음');
    } else if (wtParent) step(`⑨ 임시 worktree 남김: ${wtParent}`);
  }

  function fail(dir: string, name: string, problems: string[]): PackageResult {
    return { ok: false, name, dir, files: 0, bytes: 0, hits: [], problems };
  }
}

export class UsageError extends Error {}

// ─── CLI ─────────────────────────────────────────────
const USAGE =
  'usage: npx tsx scripts/build-package.ts <커밋> | --from-checkout <폴더> [--allow-dirty]  [--os win32-x64] [--out <폴더>] [--work <폴더>] [--repo <저장소>] [--keep-work] [--force] [--no-smoke]';

export async function main(argv: string[]): Promise<number> {
  const err = (s: string) => process.stderr.write(`${s}\n`);
  const usage = (why: string) => {
    err(`${why}\n${USAGE}`);
    return 2;
  };
  const here = `${process.platform}-${process.arch}`;
  const o: Omit<Partial<PackageOptions>, 'os'> & { os?: string } = { os: here };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined || x.startsWith('--')) throw new UsageError(`${a} 에 값이 없다`);
      return x;
    };
    try {
      if (a === '--os') o.os = v();
      else if (a === '--out') o.out = v();
      else if (a === '--work') o.work = v();
      else if (a === '--repo') o.repo = v();
      else if (a === '--from-checkout') o.fromCheckout = v();
      else if (a === '--allow-dirty') o.allowDirty = true;
      else if (a === '--keep-work') o.keepWork = true;
      else if (a === '--force') o.force = true;
      else if (a === '--no-smoke') o.smoke = false;
      else if (!a.startsWith('-') && !o.commit) o.commit = a;
      else return usage(`모르는 인자: ${a}`);
    } catch (e) {
      return usage((e as Error).message);
    }
  }
  if (!!o.commit === !!o.fromCheckout) return usage('커밋 하나 또는 --from-checkout <폴더> 하나');
  if (!o.os || !(o.os in OS_TARGETS)) return usage(`--os 는 ${Object.keys(OS_TARGETS).join(' · ')} 중 하나`);
  if (o.os !== here) return usage(`--os ${o.os} 는 이 PC(${here})에서 못 만든다 — 네이티브는 이 PC 의 npm ci 판이다(그 OS 에서 만든다 · #3452 P6)`);
  const major = Number(process.versions.node.split('.')[0]);
  if (major !== NODE_MAJOR) return usage(`Node ${process.version} — 꾸러미는 Node ${NODE_MAJOR}.x 로 만든다(D9 · 받는 PC = 도장의 지원 목록 ${NODE_SUPPORTED.join(' · ')})`);
  o.out ??= path.join(path.dirname(mainCheckout(HERE)), 'mcphub-packages');
  let r: PackageResult;
  try {
    r = await buildPackage({ ...o, os: o.os as OsTarget } as PackageOptions);
  } catch (e) {
    if (e instanceof UsageError) return usage(e.message);
    err(`🔴 ${(e as Error).message}`);
    return 1;
  }
  for (const p of r.problems) err(`🔴 ${p}`);
  if (!r.ok) {
    err(`🔴 꾸러미를 못 만들었다 — 폴더는 남겨 둔다(설치는 못 한다 — 도장 = stamp.json.failed · 까닭 = ${FAILED_FILE} · 압축 없음): ${r.dir}`);
    return 1;
  }
  process.stdout.write(`${r.archive}\n`);
  err(`✅ ${r.name} — 폴더 ${r.files} 파일 · ${(r.bytes / 1e6).toFixed(1)}MB · 압축 ${((r.archiveBytes ?? 0) / 1e6).toFixed(1)}MB · sha256 ${r.archiveSha256}${r.navigator ? ` · 내비게이터 ${r.navigator}` : ''}`);
  return 0;
}

if (require.main === module) void main(process.argv.slice(2)).then((c) => process.exit(c));
