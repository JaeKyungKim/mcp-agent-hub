// 내보낼 목록의 정본 — 한 정의에서 두 목록(ADR-005 #3170 ① · 한 파이프라인 두 출구)
//   (가) 공개 트리(D4) = PUBLIC_SCOPE 에 드는 git 추적 파일 — 추적 파일 위생 게이트(test/tree-hygiene.test.ts)의 범위도 이것이다.
//   (나) 꾸러미 입력(D9) = 소스에서 꾸러미로 복사할 것(PACKAGE_SOURCES) + node_modules 에서 실을 네이티브와 딸림(OS 마다).
//
// ■ (가) 공개 트리 — 서버 · 대시보드 · 설정 스크립트 · 시험 · 루트 설정 · 공개 문서 · .github. 12-01 리포트 #3464 C1(소유자 "권고대로" ·
//   공개 소스 관례 — 11-07 "빼고 가기"를 바꿈): 빼는 것 = 비밀 · 개인 · 이 PC 운영 노트 · 낡은 것뿐.
//   Since development moved to this public repository the scope is a guard rather than a filter: every tracked file must be
//   inside it (privateTracked · `public --check` · test/export-manifest.test.ts ①). What falls outside is the maintainer's
//   private notes, kept untracked next to the public tree on the maintainer's machine and never committed here:
//   • folder CLAUDE.md files · the root CLAUDE.local.md (the root CLAUDE.md is the public one-liner that loads AGENTS.md) ·
//     design PDFs · reconnect baselines (test/reconnect/baselines — measurement records no code reads) · bridge/ (paused
//     prototype) · the root nginx.conf.example · the settings plugin plugin/ · and the tests that only exercise those
//     (plugin-c2 · auth-client/e2e-plugin · hub-bridge · claude-md-budget).
//   • docs/ is an allow list (DOCS_PUBLIC): the README index · REST · the user guide · DESIGN-* · history/ · images/*.png
//     (screenshots of the READMEs and the guide, taken from a hub with sample data). A new document is public only when
//     its name matches, so nothing leaks quietly and the hygiene gate sees it when it is added.
//   Paths outside the include list (RestAPI and the like) are outside too — when that changes, change PUBLIC_SCOPE only.
// ■ (나) 꾸러미 입력 — 복사할 것만. 묶은 판(허브 hub.cjs · UI 서버 · 운영 스크립트 넷)과 stamp.json 은 ③ 빌드가 만든다(여기 밖).
//   • 추적 파일 입력은 모두 (가) 안이어야 한다(아니면 problems) — 그래야 추적 파일 위생 게이트가 이미 본 것만 싣는다.
//     추적 밖 입력(빌드 결과 hub-ui/dist · node_modules)은 결과물 게이트(scripts/hygiene-scan.ts)로 본다.
//   • 네이티브 닫힘 = package-lock.json 에서 — 이 PC 에 깔리지 않은 다른 OS 것도 lock 에는 os · cpu · libc 와 함께 있다.
//     NATIVE_ROOTS 에서 dependencies + 그 OS 에 맞는 optionalDependencies 를 따라가고, 빌드 때만 쓰는 것(INSTALL_ONLY)은 뺀다.
//     자리 찾기 = npm 과 같이 안쪽 node_modules 부터 바깥으로.
//   • OS = D13 차례(Windows x64 → Linux x64(glibc) → macOS arm64) · 네이티브만 OS 마다 다르다.
//   • 가지치기(11-25 소유자 "권고안으로"): 네이티브 꾸러미에서 빌드 · 문서 · 시험 전용 파일은 뺀다(PRUNE_DROP) — 라이선스 · 고지
//     (sharp OS 꾸러미 = libvips LGPL-3.0-or-later) · package.json · 네이티브 바이너리는 꼭 남긴다(PRUNE_KEEP · 먼저 본다).
//     단 better-sqlite3 13.x 의 prebuilds/ 는 여덟 OS 판이 다 온다 — 그 OS 판 하나만 남긴다(otherPrebuild · 먼저 본다 · #3566 04 ③).
//     뺀 뒤 실행에 꼭 필요한 파일(RUNTIME_FILES · package.json 의 입구)이 남았는지 본다 — 빠졌으면 problems.
//     sharp 의 .mjs 는 남긴다 — src/api/routes/images.ts 가 import('sharp') 로 부른다(import 조건 = dist/index.mjs).
// ■ CLI:
//     npx tsx scripts/export-manifest.ts public  [--root <저장소>] [--check]   (--check = every tracked file is in the public scope ·
//                                                                             relative .md links point at tracked files ·
//                                                                             no reader-facing path leads into private notes)
//     npx tsx scripts/export-manifest.ts package [--os win32-x64|linux-x64|darwin-arm64] [--root <저장소>] [--scan]   (--os 기본 = 이 PC)
//   stdout = 실을 파일 한 줄씩(저장소 기준 · 가지치기 뒤 · 이 node_modules 에 없는 꾸러미는 폴더째 끝에 /) · stderr = 요약 · 꾸러미마다
//   실음 · 뺌(수 · 크기) · 빠진 것. --scan = 실을 파일 모두에 결과물 위생 게이트(scripts/hygiene-scan.ts 와 같은 함수 · 값은 안 찍는다).
//   종료 0 = 다 있다(--scan 이면 깨끗까지) · 1 = 빠진 것 · 정의 문제 · 걸림(목록은 그래도 다 찍는다 — 다른 OS 의 네이티브는 그 OS 에서
//   npm ci 해야 생긴다) · 2 = 사용법.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { realCtx, readIfaces, RULE_LABEL, scanFiles, walkFiles } from './hygiene-scan';

export const REPO_ROOT = join(__dirname, '..');

// ─── (가) 공개 트리 ──────────────────────────────────
/** 공개 문서(docs 허용 목록) — 색인 · REST · 설계 · 기록(history/) */
export const DOCS_PUBLIC = /^docs\/(?:README\.md|REST\.md|USER-GUIDE(?:\.ko)?\.md|DESIGN-[^/]+\.md|history\/[^/]+\.md|images\/[^/]+\.png)$/;
/** 공개 트리 = 이 범위의 추적 파일 · 밖 = 머리 주석 (가) */
export const PUBLIC_SCOPE = {
  include: [/^(src|hub-ui|test|scripts|drizzle|\.github)\//, /^[^/]+$/, DOCS_PUBLIC],
  exclude: [
    /\/CLAUDE\.md$/,
    /^CLAUDE\.local\.md$/,
    /^test\/reconnect\/baselines\//,
    /\.pdf$/i,
    /^nginx\.conf\.example$/,
    /^test\/(hub-bridge\.test\.ts|plugin-c2\.test\.ts|auth-client\/e2e-plugin\.ts|claude-md-budget\.test\.ts)$/,
  ],
};
export const inPublicScope = (file: string): boolean =>
  PUBLIC_SCOPE.include.some((r) => r.test(file)) && !PUBLIC_SCOPE.exclude.some((r) => r.test(file));

export function trackedFiles(root = REPO_ROOT): string[] {
  return execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    .split('\0')
    .filter(Boolean);
}

/** (가) 공개 트리 목록 */
export function publicList(root = REPO_ROOT, tracked = trackedFiles(root)): string[] {
  return tracked.filter(inPublicScope);
}

/** Tracked files outside the public scope — there must be none here (a private note committed by mistake). */
export function privateTracked(tracked: string[]): string[] {
  return tracked.filter((f) => !inPublicScope(f));
}

/**
 * Relative links in the .md files that do not resolve to one of the files or folders given — code blocks, code spans,
 * URLs (scheme:) and #anchors are skipped. A link into the private notes works on the maintainer's machine and is broken
 * for everyone who clones the repository.
 */
export function mdLinkProblems(files: string[], read: (file: string) => string): { checked: number; problems: string[] } {
  const out = new Set(files);
  const dirs = new Set<string>();
  for (const t of out) for (let d = posix.dirname(t); d !== '.'; d = posix.dirname(d)) dirs.add(d);
  const problems: string[] = [];
  let checked = 0;
  for (const f of files) {
    if (!/\.md$/i.test(f)) continue;
    const text = read(f)
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`\n]*`/g, '');
    for (const x of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = x[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) continue;
      let p = href.split('#')[0];
      try {
        p = decodeURIComponent(p);
      } catch {
        // keep it as written
      }
      if (!p) continue;
      checked++;
      const target = posix.normalize(posix.join(posix.dirname(f), p)).replace(/\/+$/, '');
      if (!out.has(target) && !dirs.has(target)) problems.push(`${f} — 링크 ${href} 가 공개 트리 밖을 가리킨다(${target})`);
    }
  }
  return { checked, problems };
}

/** Design notes are records of their time, and the docs index says the notes they mention are not published. */
export const NOTE_REF_SKIP = /^docs\/(?:DESIGN-[^/]+|README)\.md$/;
/** A path that starts at a top folder of the repository, or names a CLAUDE.md — URL paths and patterns do not match. */
const NOTE_REF_TOKEN =
  /(?<![\w./<>$-])((?:src|hub-ui|test|scripts|drizzle|docs|plugin|bridge|RestAPI|\.github)\/[\w./-]*|(?:[\w.-]+\/)*CLAUDE(?:\.local)?\.md)/g;

/**
 * Paths a reader is told to follow that lead outside the public tree — a folder CLAUDE.md, docs/claude/, plugin/ and the
 * like are the maintainer's own notes, there on the maintainer's machine and missing for everyone else. Read: the public
 * .md files (code spans included, except NOTE_REF_SKIP) and the echo / printf lines of the public .sh files (comments are
 * left alone). A folder counts as inside when a public file is in it or the scope would take a file there.
 */
export function noteRefProblems(files: string[], read: (file: string) => string): { checked: number; problems: string[] } {
  const dirs = new Set<string>();
  for (const t of files) for (let d = posix.dirname(t); d !== '.'; d = posix.dirname(d)) dirs.add(d);
  const problems: string[] = [];
  let checked = 0;
  for (const f of files) {
    let lines: string[];
    if (/\.md$/i.test(f)) {
      if (NOTE_REF_SKIP.test(f)) continue;
      lines = read(f).split('\n');
    } else if (/\.sh$/.test(f)) {
      lines = read(f)
        .split('\n')
        .map((l) => (/^\s*#/.test(l) ? '' : (l.match(/\b(?:echo|printf)\b.*/)?.[0] ?? '')));
    } else continue;
    lines.forEach((line, n) => {
      for (const x of line.matchAll(NOTE_REF_TOKEN)) {
        const p = x[1].replace(/\.+$/, '');
        checked++;
        const q = p.replace(/\/+$/, '');
        const folder = p.endsWith('/') || !/\.\w+$/.test(posix.basename(q));
        const outside = folder ? !dirs.has(q) && !inPublicScope(`${q}/x`) : !inPublicScope(q);
        if (outside) problems.push(`${f}:${n + 1} — ${p} 는 공개 트리 밖(유지 관리자 노트)을 가리킨다`);
      }
    });
  }
  return { checked, problems };
}

// ─── (나) 꾸러미 입력 — 소스 쪽 ──────────────────────
export type PackageSource =
  | { kind: 'tracked'; pattern: RegExp; why: string }
  | { kind: 'build'; dir: string; why: string; hint: string };

/** 소스에서 꾸러미로 복사할 것(D9) — 모두 하나 이상 있어야 한다 */
export const PACKAGE_SOURCES: PackageSource[] = [
  { kind: 'tracked', pattern: /^src\/agent-scripts\/[^/]+\.(?:sh|ps1)$/, why: 'catalog.ts 가 __dirname 옆에서 읽어 GET /scripts 로 내준다' },
  { kind: 'tracked', pattern: /^drizzle\/[^/]+\.sql$/, why: '새 DB 의 표 · 마이그레이션(apply-sql)' },
  { kind: 'tracked', pattern: /^package\.json$/, why: '판 · type commonjs · engines' },
  { kind: 'tracked', pattern: /^LICENSE$/, why: 'MIT' },
  { kind: 'build', dir: 'hub-ui/dist', why: '대시보드 빌드 결과(gitignore)', hint: 'npm --prefix hub-ui run build' },
];

/** 소스 쪽 입력 — 추적 파일 + 빌드 결과 · problems = 빠진 것 · (가) 밖 추적 입력 */
export function packageSources(root = REPO_ROOT, tracked = trackedFiles(root), sources: PackageSource[] = PACKAGE_SOURCES): { files: string[]; problems: string[] } {
  const files: string[] = [];
  const problems: string[] = [];
  for (const s of sources) {
    if (s.kind === 'tracked') {
      const got = tracked.filter((f) => s.pattern.test(f));
      if (got.length === 0) problems.push(`${s.pattern} 에 맞는 추적 파일이 0 이다(${s.why})`);
      for (const f of got) {
        if (!inPublicScope(f)) problems.push(`${f} — 꾸러미 입력인데 공개 트리(PUBLIC_SCOPE) 밖이다(추적 파일 위생 게이트가 안 본다)`);
        if (!existsSync(join(root, f))) problems.push(`${f} — 추적 파일인데 작업 폴더에 없다`);
        files.push(f);
      }
    } else {
      const abs = join(root, s.dir);
      const got = existsSync(abs) ? walkFiles(abs).files.map((f) => `${s.dir}/${f}`) : [];
      if (got.length === 0) problems.push(`${s.dir}/ 가 없다 · 비었다(${s.why}) — ${s.hint}`);
      files.push(...got);
    }
  }
  return { files, problems };
}

// ─── (나) 꾸러미 입력 — 네이티브와 딸림 ────────────────
/** D13 차례 · lock 의 os · cpu · libc 칸과 견준다 */
export const OS_TARGETS = {
  'win32-x64': { os: 'win32', cpu: 'x64' },
  'linux-x64': { os: 'linux', cpu: 'x64', libc: 'glibc' },
  'darwin-arm64': { os: 'darwin', cpu: 'arm64' },
} as const satisfies Record<string, Target>;
export type OsTarget = keyof typeof OS_TARGETS;
export interface Target {
  os: string;
  cpu: string;
  libc?: string;
}

/** 실어야 하는 네이티브 — .node 를 실행 때 찾는다(묶은 판 밖 · live-bundle.cjs 의 EXTERNAL 중 실행 때 쓰는 둘) */
export const NATIVE_ROOTS = ['better-sqlite3', 'sharp'];
/**
 * 빌드 때만 쓰는 딸림(부모 → 딸림) — 꾸러미엔 만들어진 .node(prebuilds/)가 이미 있다.
 * better-sqlite3 13.x 의 node-addon-api = N-API C++ 헤더(소스에서 다시 빌드할 때만). 12.x 의 prebuild-install · bindings 는 13.x 에 없다.
 */
export const INSTALL_ONLY: Record<string, string[]> = { 'better-sqlite3': ['node-addon-api'] };

export interface LockPkg {
  version?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  os?: string[];
  cpu?: string[];
  libc?: string[];
  dev?: boolean;
}
export interface Lock {
  packages: Record<string, LockPkg>;
}
export interface Native {
  name: string;
  /** lock 의 자리(node_modules/… · 저장소 기준) */
  path: string;
  version: string;
}

/** npm 의 os · cpu · libc 칸 — 없으면 아무 데나 · `!x` 는 뺀다 · 대상에 그 값이 없으면(libc 는 linux 만) 안 본다 */
const allowed = (list: string[] | undefined, v: string | undefined): boolean => {
  if (!list || list.length === 0 || v === undefined) return true;
  if (list.includes(`!${v}`)) return false;
  const pos = list.filter((x) => !x.startsWith('!'));
  return pos.length === 0 || pos.includes(v);
};
export const fits = (p: LockPkg, t: Target): boolean => allowed(p.os, t.os) && allowed(p.cpu, t.cpu) && allowed(p.libc, t.libc);

/** from(꾸러미 자리 · '' = 뿌리)에서 name 을 찾는 lock 자리 — 안쪽 node_modules 부터 바깥으로(npm 과 같이) */
export function resolveIn(lock: Lock, from: string, name: string): string | null {
  let base = from;
  for (;;) {
    const key = `${base ? `${base}/` : ''}node_modules/${name}`;
    if (lock.packages[key]) return key;
    if (!base) return null;
    const i = base.lastIndexOf('/node_modules/');
    base = i < 0 ? '' : base.slice(0, i);
  }
}

/** 네이티브 닫힘(OS 마다) — 자리순 · problems = lock 에 없는 딸림 · dev 꾸러미 */
export function nativeClosure(lock: Lock, target: Target): { natives: Native[]; problems: string[] } {
  const seen = new Map<string, Native>();
  const problems: string[] = [];
  const visit = (from: string, name: string) => {
    const key = resolveIn(lock, from, name);
    if (!key) {
      problems.push(`${name} — lock 에 없다(${from || '뿌리'} 의 딸림)`);
      return;
    }
    if (seen.has(key)) return;
    const p = lock.packages[key];
    seen.set(key, { name, path: key, version: p.version ?? '' });
    if (p.dev) problems.push(`${key} — dev 꾸러미다(실행 의존성이어야)`);
    const skip = INSTALL_ONLY[name] ?? [];
    for (const d of Object.keys(p.dependencies ?? {})) if (!skip.includes(d)) visit(key, d);
    for (const d of Object.keys(p.optionalDependencies ?? {})) {
      const k = resolveIn(lock, key, d);
      if (k && fits(lock.packages[k], target)) visit(key, d);
    }
  };
  for (const r of NATIVE_ROOTS) visit('', r);
  return { natives: [...seen.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)), problems };
}

/** 이 node_modules 에 그 판이 깔려 있나 — 빠진 것만 */
export function nativePresence(root: string, natives: Native[]): string[] {
  const out: string[] = [];
  for (const n of natives) {
    let v: string | undefined;
    try {
      v = (JSON.parse(readFileSync(join(root, n.path, 'package.json'), 'utf8')) as { version?: string }).version;
    } catch {
      v = undefined;
    }
    if (v !== n.version) out.push(`${n.path}/ (${n.version}) — 이 node_modules 에 ${v === undefined ? '없다' : `다른 판 ${v}`}(그 OS 에서 npm ci)`);
  }
  return out;
}

export function readLock(root = REPO_ROOT): Lock {
  return JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as Lock;
}

// ─── (나) 네이티브 꾸러미 가지치기 ───────────────────
/** 안쪽 node_modules — 꾸러미 자리째 닫힘이 따로 싣는다(남은 것은 실행 딸림이 아니다) · KEEP 보다 먼저 */
const NESTED = /(^|\/)node_modules\//;
/** 라이선스 · 고지 파일 — 꼭 남기고(PRUNE_KEEP) · 빠졌는지 따로 본다(packProblems) */
export const LICENSE_RE = /(^|\/)(LICEN[CS]E|NOTICE|COPYING)[^/]*$/i;
/** 꼭 남긴다(DROP 보다 먼저) */
export const PRUNE_KEEP: { re: RegExp; why: string }[] = [
  { re: LICENSE_RE, why: '라이선스 · 고지(sharp OS 꾸러미 = libvips LGPL-3.0-or-later)' },
  { re: /^package\.json$/, why: '판 · 입구(main · exports)' },
  { re: /\.(node|dll|so(\.\d+)*|dylib)$/, why: '네이티브 바이너리' },
];
/** 뺀다 — 빌드 · 문서 · 시험 전용(실행 때 안 읽는다) · 실제 꾸러미(11-25 win32-x64 여덟)를 보고 정했다 */
export const PRUNE_DROP: { re: RegExp; why: string }[] = [
  { re: /^(deps|install)\//, why: '네이티브 빌드 입력(sqlite3 원본 · gyp) · 깔 때 스크립트' },
  { re: /^build\//, why: 'node-gyp 빌드 찌꺼기(.node 는 KEEP 이 남긴다 · 이 PC 에서 다시 빌드하면 config.gypi 에 이 PC 경로)' },
  { re: /(^|\/)binding\.gyp$|\.(gypi?|c|cc|cpp|h|hpp|patch)$/, why: 'C/C++ 소스 · 빌드 입력' },
  { re: /(^|\/)(test|tests|__tests__|docs?|benchmarks?|examples?)\//, why: '시험 · 문서' },
  { re: /^bin\//, why: '명령 줄 도구(실행 때 안 부른다)' },
  { re: /\.(md|markdown)$|(^|\/)(README|CHANGELOG|HISTORY)(\.[^/]*)?$/i, why: '문서' },
  { re: /\.d\.[cm]?ts$|\.map$/, why: '타입 · 소스맵' },
  { re: /(^|\/)\.[^/]+$/, why: '점 파일(.travis.yml · .npmignore …)' },
];
/** 실행에 꼭 필요한 파일(가지치기 뒤에도 남아야) — 꾸러미 이름 꼴마다 · 닫힘의 꾸러미는 모두 한 줄 이상에 들어야(새 딸림이 오면 여기부터) */
export const RUNTIME_FILES: { name: RegExp; files: RegExp[] }[] = [
  { name: /^better-sqlite3$/, files: [/^prebuilds\/[^/]+\.node$/, /^lib\/index\.js$/, /^lib\/binding\.js$/, /^lib\/database\.js$/] },
  { name: /^sharp$/, files: [/^dist\/index\.cjs$/, /^dist\/index\.mjs$/, /^dist\/sharp\.cjs$/, /^dist\/libvips\.cjs$/] },
  { name: /^@img\/colour$/, files: [/^index\.cjs$/, /^color\.cjs$/] },
  { name: /^detect-libc$/, files: [/^lib\/detect-libc\.js$/] },
  { name: /^semver$/, files: [/^index\.js$/, /^classes\/semver\.js$/] },
  { name: /^@img\/sharp-(win32|linux|darwin)-[^/]+$/, files: [/\.node$/] },
  { name: /^@img\/sharp-win32-[^/]+$/, files: [/^lib\/libvips-[^/]*\.dll$/] }, // win32 = libvips 가 같은 꾸러미
  { name: /^@img\/sharp-libvips-[^/]+$/, files: [/\.(so(\.\d+)*|dylib)$/] },
];

/** better-sqlite3 13.x 의 prebuild 이름 — 대상 OS 판(src/db/sqlite-open.ts prebuildName 과 같은 꼴 · 시험이 맞춘다) */
export function prebuildOf(target: Target): string {
  return `${target.libc === 'musl' ? 'linuxmusl' : target.os}-${target.cpu}`;
}
/** 다른 OS 의 prebuild(prebuilds/<os>-<arch>.node 중 대상 판이 아닌 것) — 대상을 안 주면 아무것도 아니다 */
export function otherPrebuild(f: string, target?: Target): boolean {
  const m = /^prebuilds\/([^/]+)\.node$/.exec(f);
  return !!(m && target && m[1] !== prebuildOf(target));
}

/** 꾸러미 안 파일(꾸러미 기준 상대) → 실음 · 뺌 — target 을 주면 다른 OS 의 prebuild 도 뺀다 */
export function prunePack(files: string[], target?: Target): { keep: string[]; drop: string[] } {
  const keep: string[] = [];
  const drop: string[] = [];
  for (const f of files) {
    if (NESTED.test(f) || otherPrebuild(f, target)) drop.push(f);
    else if (PRUNE_KEEP.some((k) => k.re.test(f))) keep.push(f);
    else if (PRUNE_DROP.some((d) => d.re.test(f))) drop.push(f);
    else keep.push(f);
  }
  return { keep, drop };
}

/** package.json 의 입구 — main · exports 의 실행 쪽(types 조건 · * 꼴은 뺀다) · 둘 다 없으면 index.js */
export function entryFiles(pkg: { main?: string; exports?: unknown }): string[] {
  const out = new Set<string>();
  const add = (t: string) => {
    if (!t.includes('*')) out.add(t.replace(/^\.\//, ''));
  };
  const walk = (e: unknown, key?: string): void => {
    if (key === 'types') return;
    if (typeof e === 'string') add(e);
    else if (Array.isArray(e)) e.forEach((x) => walk(x));
    else if (e && typeof e === 'object') for (const [k, v] of Object.entries(e)) walk(v, k);
  };
  if (pkg.exports !== undefined) walk(pkg.exports);
  if (pkg.main) add(pkg.main);
  if (pkg.exports === undefined && !pkg.main) add('index.js');
  return [...out];
}

/** 한 꾸러미의 가지치기 검사 — 실행 파일 목록 · 입구 · 라이선스가 남았나(꾸러미 기준 상대 경로) */
export function packProblems(name: string, files: string[], keep: string[], pkg: { main?: string; exports?: unknown }): string[] {
  const all = new Set(files);
  const kept = new Set(keep);
  const out: string[] = [];
  const rows = RUNTIME_FILES.filter((r) => r.name.test(name));
  if (rows.length === 0) out.push('실행 파일 목록(RUNTIME_FILES)에 이 꾸러미가 없다 — 실을 파일을 보고 한 줄 더한다');
  for (const re of rows.flatMap((r) => r.files)) {
    const hit = files.filter((f) => re.test(f));
    if (hit.length === 0) out.push(`${re} — 실행에 꼭 필요한 파일이 꾸러미에 없다(목록이 낡았나)`);
    else if (!hit.some((f) => kept.has(f))) out.push(`${re} — 실행에 꼭 필요한데 가지치기에 빠졌다`);
  }
  for (const t of entryFiles(pkg)) {
    const f = [t, `${t}.js`, `${t}.json`, `${t}/index.js`].find((c) => all.has(c));
    if (f && !kept.has(f)) out.push(`${f} — 입구(package.json)인데 가지치기에 빠졌다`);
  }
  for (const f of files) if (!kept.has(f) && !NESTED.test(f) && LICENSE_RE.test(f)) out.push(`${f} — 라이선스 · 고지를 뺐다`);
  return out;
}

export interface Pack {
  native: Native;
  keep: string[];
  drop: string[];
  keepBytes: number;
  dropBytes: number;
}

/** 깔린 네이티브마다 가지치기 — 이 node_modules 에 없는 꾸러미는 건너뛴다(nativePresence 가 따로 잡는다) */
export function nativePacks(root: string, natives: Native[], target?: Target): { packs: Pack[]; problems: string[] } {
  const packs: Pack[] = [];
  const problems: string[] = [];
  for (const n of natives) {
    const dir = join(root, n.path);
    let pkg: { main?: string; exports?: unknown };
    try {
      pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as typeof pkg;
    } catch {
      continue;
    }
    const files = walkFiles(dir).files;
    const { keep, drop } = prunePack(files, target);
    const bytes = (fs: string[]) => fs.reduce((a, f) => a + statSync(join(dir, f)).size, 0);
    packs.push({ native: n, keep, drop, keepBytes: bytes(keep), dropBytes: bytes(drop) });
    for (const p of packProblems(n.name, files, keep, pkg)) problems.push(`${n.path} — ${p}`);
  }
  return { packs, problems };
}

/** (나) 꾸러미 입력 목록 — 소스 + 빌드 + 네이티브(OS · 가지치기 뒤) */
export function packageList(root: string, target: OsTarget): { files: string[]; natives: Native[]; packs: Pack[]; problems: string[] } {
  const src = packageSources(root);
  const nat = nativeClosure(readLock(root), OS_TARGETS[target]);
  const pk = nativePacks(root, nat.natives, OS_TARGETS[target]);
  return { files: src.files, natives: nat.natives, packs: pk.packs, problems: [...src.problems, ...nat.problems, ...nativePresence(root, nat.natives), ...pk.problems] };
}

/** 실을 파일 전부(저장소 기준) — 소스 · 빌드 · 가지치기 뒤 네이티브 */
export const shippedFiles = (r: { files: string[]; packs: Pack[] }): string[] => [...r.files, ...r.packs.flatMap((p) => p.keep.map((f) => `${p.native.path}/${f}`))];

// ─── CLI ─────────────────────────────────────────────
const USAGE = `usage: npx tsx scripts/export-manifest.ts public|package [--os ${Object.keys(OS_TARGETS).join('|')}] [--root <저장소>] [--scan] [--check]`;
const kb = (n: number) => `${(n / 1024).toFixed(0)}KB`;

export function main(argv: string[]): number {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  const err = (s: string) => process.stderr.write(`${s}\n`);
  const usage = (why: string) => {
    err(`${why}\n${USAGE}`);
    return 2;
  };
  const [what, ...rest] = argv;
  let root = REPO_ROOT;
  const here = `${process.platform}-${process.arch}`;
  let os: string | undefined = here in OS_TARGETS ? here : undefined;
  let scan = false;
  let check = false;
  for (let i = 0; i < rest.length; i += 2) {
    const [k, v] = [rest[i], rest[i + 1]];
    if (k === '--scan' && what === 'package') {
      scan = true;
      i--;
    } else if (k === '--check' && what === 'public') {
      check = true;
      i--;
    } else if (k === '--root' && v) root = v;
    else if (k === '--os' && v && what === 'package') os = v;
    else return usage(`모르는 인자: ${k}`);
  }
  if (what === 'public') {
    let tracked: string[];
    try {
      tracked = trackedFiles(root);
    } catch {
      return usage('git ls-files 를 못 돌렸다(저장소가 아닌가)');
    }
    const files = publicList(root, tracked);
    const problems = files.filter((f) => !existsSync(join(root, f))).map((f) => `${f} — 추적 파일인데 작업 폴더에 없다`);
    if (files.length === 0) problems.push('공개 트리가 0 파일이다(저장소를 잘못 짚었나)');
    if (check) {
      // The list is printed either way; --check adds the two repository invariants to the exit code.
      problems.push(...privateTracked(tracked).map((f) => `${f} — 추적 파일인데 공개 범위(PUBLIC_SCOPE) 밖이다(비공개 노트를 커밋했나)`));
      const readIn = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
      problems.push(...mdLinkProblems(files, readIn).problems);
      problems.push(...noteRefProblems(files, readIn).problems);
    }
    files.forEach((f) => out(f));
    err(`공개 트리(D4): 파일 ${files.length}`);
    problems.forEach((p) => err(`🔴 ${p}`));
    return problems.length ? 1 : 0;
  }
  if (what === 'package') {
    if (!os || !(os in OS_TARGETS)) return usage(`--os 는 ${Object.keys(OS_TARGETS).join(' · ')} 중 하나(이 PC = ${here})`);
    let r: ReturnType<typeof packageList>;
    try {
      r = packageList(root, os as OsTarget);
    } catch (e) {
      return usage(`목록을 못 만들었다: ${(e as Error).message.split('\n')[0]}`);
    }
    r.files.forEach((f) => out(f));
    for (const n of r.natives) {
      const p = r.packs.find((x) => x.native === n);
      if (p) p.keep.forEach((f) => out(`${n.path}/${f}`));
      else out(`${n.path}/`); // 이 node_modules 에 없다 — 폴더째(가지치기는 그 OS 에서)
    }
    const build = r.files.filter((f) => PACKAGE_SOURCES.some((s) => s.kind === 'build' && f.startsWith(`${s.dir}/`))).length;
    err(`꾸러미 입력(D9 · ${os}): 소스 ${r.files.length - build} · 빌드 ${build} · 네이티브 ${r.natives.length} 꾸러미(${r.natives.map((n) => n.name).join(' · ')})`);
    for (const p of r.packs) err(`  ${p.native.name}@${p.native.version}: 실음 ${p.keep.length}(${kb(p.keepBytes)}) · 뺌 ${p.drop.length}(${kb(p.dropBytes)})`);
    const sum = (f: (p: Pack) => number) => r.packs.reduce((a, p) => a + f(p), 0);
    err(`  네이티브 합: 실음 ${sum((p) => p.keep.length)}(${kb(sum((p) => p.keepBytes))}) · 뺌 ${sum((p) => p.drop.length)}(${kb(sum((p) => p.dropBytes))}) · 가지치기한 꾸러미 ${r.packs.length}/${r.natives.length}`);
    r.problems.forEach((p) => err(`🔴 ${p}`));
    let hits = 0;
    if (scan) {
      const abs = resolve(root);
      const s = scanFiles(abs, shippedFiles(r), realCtx(abs, readIfaces()));
      for (const h of s.hits) err(`🔴 위생 ${h.file}${h.line ? `:${h.line}` : ' [바이너리]'} ${h.rule} — ${RULE_LABEL[h.rule]}`);
      err(`위생(결과물 게이트 · 값은 안 찍는다): 글 ${s.read} · 바이너리 ${s.binary}(이 PC 규칙만) · 걸림 ${s.hits.length}곳 · 파일 ${new Set(s.hits.map((h) => h.file)).size}`);
      hits = s.hits.length;
    }
    return r.problems.length || hits ? 1 : 0;
  }
  return usage('첫 인자는 public | package');
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
