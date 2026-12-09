// 설치 꾸러미의 의존성 고지 — THIRD-PARTY-NOTICES.txt (공개 계획 1d · 리포트 #3466 · scripts/package/CLAUDE.md "아직 안 한 것" 의 셋째 줄)
//
// ■ 왜: 꾸러미는 JS 의존성(fastify · express · MCP SDK · React …)을 한 파일로 묶는다(hub.cjs · ui-server.cjs · tools/*.cjs · hub-ui/dist).
//   묶으면 그 꾸러미들의 LICENSE 파일이 빠진다 — MIT · BSD · ISC · Apache 는 "사본에 저작권 · 허락 글을 함께" 를 요구한다.
//   네이티브(better-sqlite3 · sharp …)는 node_modules 째 싣고 라이선스 파일을 가지치기에서 남기지만(export-manifest PRUNE_KEEP),
//   한 곳에서 다 보이게 여기에도 같이 적는다.
// ■ 무엇을 싣나(쓰임 셋)
//   • server    = esbuild metafile 의 입력(꾸러미 판 묶기 — 실제로 들어간 꾸러미만)
//   • dashboard = hub-ui/package-lock.json 의 실행 의존성 닫힘(dev 아닌 것 · 이 node_modules 에 깔린 것) — Vite 빌드의 입력 목록은
//                 빌드 밖에서 못 얻는다(hub-ui 설정을 바꾸지 않는다) → 넉넉히(나무 흔들기로 빠진 것이 몇 섞일 수 있다 · 글에 적는다)
//   • native    = 꾸러미에 node_modules 째 싣는 네이티브와 딸림(export-manifest nativeClosure)
// ■ 멈춤(problems — 빌드가 멈춘다): package.json 을 못 읽음 · 라이선스 칸도 파일도 없음(알 수 없음) · UNLICENSED · SEE LICENSE IN 인데 파일 없음.
//   라이선스 칸은 있는데 파일이 없는 꾸러미 = 경고(warnings · 고지에 "파일 없음 — package.json 의 라이선스" 로 적는다).
// ■ 파일 없는 꾸러미의 표준 전문(12-07 소유자 "표준 본문 붙이기"): 알려진 목록(KNOWN_NO_LICENSE_FILE — 이름 → package.json 라이선스)에 있고
//   라이선스가 그 값과 같으면 표준 전문을 붙이고 경고하지 않는다 — scripts/package/licenses/(Apache-2.0 · GPL-3.0 · LGPL-3.0 = Ubuntu base-files
//   의 공식 전문 그대로 · 바이트는 시험이 sha256 으로 고정 · MIT = 표준 틀에 package.json author 를 저작권 줄로). LGPL-3.0 은 GPL-3.0 을 함께 싣는다
//   (LGPL 3 판 4 절 b). 목록 밖 · 라이선스가 다르면 옛 경고 그대로(새로 온 것은 사람이 보고 목록에 넣는다).
// ■ 파일이 일부만 덮는 꾸러미(12-08 설치 꾸러미 리뷰 B1): 라이선스가 "A AND B"(괄호 · OR · WITH 없이)인데 꾸러미 파일에 그 몫의 글이 없으면
//   (TEXT_MARKERS 로 가른다) 그 몫의 표준 전문을 붙인다 — @img/sharp-win32-x64 = "Apache-2.0 AND LGPL-3.0-or-later" 인데 LICENSE 는 Apache 뿐이고
//   libvips DLL(LGPL)이 lib/ 에 같이 실린다(LGPL 구성 표가 든 README 는 가지치기로 빠진다). 표지 · 전문이 없는 몫 = 경고(사람이 본다).
// ■ 차례 · 바이트: 이름 → 판 순 · 같은 입력이면 같은 글(도장 · 압축이 같은 바이트 — zip.ts 와 같은 결).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const NOTICES_FILE = 'THIRD-PARTY-NOTICES.txt';

export type Use = 'server' | 'dashboard' | 'native';
const USE_ORDER: Use[] = ['server', 'dashboard', 'native'];

export interface NoticeEntry {
  name: string;
  version: string;
  /** package.json 의 라이선스(SPDX 식 · 옛 꼴은 풀어서) — 없으면 '' */
  license: string;
  /** 꾸러미 맨 위의 라이선스 · 고지 파일(이름순 — LICENSE · COPYING · NOTICE 차례) */
  texts: { file: string; text: string }[];
  /** 소스 자리(package.json repository · 없으면 homepage) — MPL · EPL 은 소스를 어디서 받는지 알려야 한다 · 파일 없는 꾸러미의 단서 */
  source: string;
  /** package.json author(파일 없는 꾸러미의 저작권 단서) */
  author: string;
  usedIn: Use[];
  /** 파일 없는 알려진 꾸러미 · 파일이 일부만 덮는 꾸러미(partial)에 붙인 표준 전문(없으면 빈 배열/생략) */
  standard?: { file: string; text: string }[];
  /** 꾸러미 파일이 덮지 않는 AND 식의 몫(그 몫의 표준 전문을 standard 에 붙였다 · 12-08 B1) */
  partial?: string[];
}

/** 라이선스 파일이 없다고 알려진 꾸러미 → package.json 의 라이선스(같을 때만 표준 전문 · 12-07 · 공개 1d) */
export const KNOWN_NO_LICENSE_FILE: Readonly<Record<string, string>> = {
  'abstract-logging': 'MIT',
  'agent-base': 'MIT',
  'https-proxy-agent': 'MIT',
  'qrcode-generator': 'MIT',
  'drizzle-orm': 'Apache-2.0',
  '@img/sharp-libvips-linux-x64': 'LGPL-3.0-or-later',
};
/** SPDX → 표준 전문 파일(차례대로) */
const STANDARD_TEXTS: Readonly<Record<string, readonly string[]>> = {
  MIT: ['MIT.txt'],
  'Apache-2.0': ['Apache-2.0.txt'],
  'LGPL-3.0-or-later': ['LGPL-3.0.txt', 'GPL-3.0.txt'],
  'LGPL-3.0-only': ['LGPL-3.0.txt', 'GPL-3.0.txt'],
};
/** 라이선스 글에 그 몫이 들었나 가르는 표지(AND 식의 몫마다 · 12-08 B1) — 표준 전문 첫머리의 제목 · 첫 문장 */
export const TEXT_MARKERS: Readonly<Record<string, RegExp>> = {
  MIT: /Permission is hereby granted, free of charge/,
  'Apache-2.0': /Apache License/,
  'LGPL-3.0-or-later': /GNU LESSER GENERAL PUBLIC LICENSE/,
  'LGPL-3.0-only': /GNU LESSER GENERAL PUBLIC LICENSE/,
};
/** "A AND B" 의 몫 — AND 가 없거나 괄호 · OR · WITH 가 섞이면 null(고르는 식은 꾸러미 파일 하나로 덮인다고 본다) */
export function andParts(license: string): string[] | null {
  const s = license.trim();
  if (!/\sAND\s/i.test(s) || /[()]|\sOR\s|\sWITH\s/i.test(s)) return null;
  return s
    .split(/\s+AND\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
}
/** 표준 전문 자리 — 이 파일 옆(빌드를 돌리는 체크아웃의 판 · 옛 커밋을 묶어도 같은 글) */
export const LICENSES_DIR = path.join(__dirname, 'licenses');

/** 표준 전문(줄 끝 정리 · 끝 공백 걷기) — MIT 는 저작권 줄 = 저자(없으면 "the <이름> authors") · 모르는 라이선스 · 파일 없음 = null */
export function standardTexts(license: string, name: string, author: string, dir = LICENSES_DIR): { file: string; text: string }[] | null {
  const files = STANDARD_TEXTS[license];
  if (!files) return null;
  const out: { file: string; text: string }[] = [];
  for (const f of files) {
    const p = path.join(dir, f);
    if (!existsSync(p)) return null;
    const text = readFileSync(p, 'utf8').replace(/\r\n?/g, '\n').trimEnd();
    out.push({ file: f, text: text.replace('{{COPYRIGHT}}', author || `the ${name} authors`) });
  }
  return out;
}

/** 라이선스 · 고지 파일 이름(꾸러미 맨 위만) — LICENSE · LICENCE · COPYING · NOTICE 와 그 꼴(LICENSE.md · LICENSE-MIT · COPYING.LESSER) */
export const LICENSE_FILE_RE = /^(LICEN[CS]E|COPYING|NOTICE)([.-][^/]*)?$/i;
/** 이름은 맞아도 코드 · 자료인 것(license.js · notice.json …) — 라이선스 글이 아니다 */
const NOT_TEXT_RE = /\.(?:[cm]?[jt]sx?|json|map|node)$/i;
export const isLicenseFile = (f: string): boolean => LICENSE_FILE_RE.test(f) && !NOT_TEXT_RE.test(f);
const fileRank = (f: string): number => (/^LICEN[CS]E/i.test(f) ? 0 : /^COPYING/i.test(f) ? 1 : 2);

const posix = (p: string): string => p.replace(/\\/g, '/');

/**
 * esbuild metafile 입력(일하는 폴더 기준 · 슬래시) → 꾸러미 자리(그 기준 · `…/node_modules/<이름>` · 스코프면 두 마디).
 * 안쪽 node_modules 는 가장 안쪽 꾸러미 · node_modules 밖(저장소 소스) · `(disabled):` 같은 머리는 걷는다.
 */
export function packageDirsFromInputs(inputs: string[]): string[] {
  const out = new Set<string>();
  for (const raw of inputs) {
    const p = posix(raw).replace(/^\([^)]*\):/, '');
    let last: RegExpExecArray | null = null;
    const re = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g;
    for (let m = re.exec(p); m; m = re.exec(p)) last = m;
    if (!last) continue;
    out.add(p.slice(0, last.index + last[0].length).replace(/^\//, ''));
  }
  return [...out].sort();
}

/** lock 의 실행 의존성 자리(dev 아닌 것 · 뿌리 '' 빼고) — base 를 앞에 붙인 저장소 기준 자리 */
export function lockProductionDirs(lockFile: string, base: string): string[] {
  const lock = JSON.parse(readFileSync(lockFile, 'utf8')) as { packages?: Record<string, { dev?: boolean; link?: boolean }> };
  const out: string[] = [];
  for (const [k, v] of Object.entries(lock.packages ?? {})) {
    if (!k || v.dev || v.link) continue;
    out.push(base ? `${base.replace(/\/+$/, '')}/${k}` : k);
  }
  return out.sort();
}

/** package.json 의 라이선스 칸 → 글(문자열 · {type} · 옛 licenses 배열) */
export function licenseOf(pkg: { license?: unknown; licenses?: unknown }): string {
  const one = (x: unknown): string => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as { type?: unknown }).type === 'string' ? (x as { type: string }).type : '');
  if (pkg.license !== undefined) return one(pkg.license).trim();
  if (Array.isArray(pkg.licenses)) {
    const all = pkg.licenses.map(one).filter(Boolean);
    return all.length > 1 ? `(${all.join(' OR ')})` : (all[0] ?? '');
  }
  return '';
}

/** package.json 의 repository · homepage → 주소(git+ · .git 꼬리 · github: 줄임 꼴을 푼다) */
export function sourceOf(pkg: { repository?: unknown; homepage?: unknown }): string {
  const r = pkg.repository;
  let url = typeof r === 'string' ? r : r && typeof r === 'object' && typeof (r as { url?: unknown }).url === 'string' ? (r as { url: string }).url : '';
  if (/^(github|gitlab|bitbucket):/.test(url)) url = url.replace(/^(\w+):/, (_m, h: string) => `https://${h}.${h === 'bitbucket' ? 'org' : 'com'}/`);
  else if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
  url = url.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^ssh:\/\/git@/, 'https://').replace(/\.git$/, '');
  if (!url && typeof pkg.homepage === 'string') url = pkg.homepage;
  return url.trim();
}

/** package.json author → 글(문자열 · {name, email, url} 은 이름만 — 남의 연락처를 옮겨 적지 않는다) */
export function authorOf(pkg: { author?: unknown }): string {
  const a = pkg.author;
  if (typeof a === 'string') return a.replace(/\s*<[^>]*>/g, '').replace(/\s*\([^)]*\)/g, '').trim();
  if (a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string') return (a as { name: string }).name.trim();
  return '';
}

export interface Collected {
  entries: NoticeEntry[];
  problems: string[];
  warnings: string[];
}

/**
 * 고지 모으기 — root(묶은 체크아웃) 기준 자리들. 없는 자리(다른 OS 의 optional 등 · 이 node_modules 에 안 깔림)는 건너뛴다
 * (dashboard 의 lock 닫힘은 넉넉하다 · server · native 자리는 실제로 있는 것만 온다).
 */
export function collectNotices(root: string, uses: Partial<Record<Use, string[]>>): Collected {
  const byKey = new Map<string, NoticeEntry>();
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const use of USE_ORDER) {
    for (const rel of uses[use] ?? []) {
      const dir = path.join(root, rel);
      const pj = path.join(dir, 'package.json');
      if (!existsSync(pj)) {
        if (use !== 'dashboard') problems.push(`${posix(rel)} — package.json 이 없다(${use})`);
        continue;
      }
      let pkg: { name?: string; version?: string; license?: unknown; licenses?: unknown; repository?: unknown; homepage?: unknown; author?: unknown };
      try {
        pkg = JSON.parse(readFileSync(pj, 'utf8')) as typeof pkg;
      } catch {
        problems.push(`${posix(rel)} — package.json 을 못 읽었다`);
        continue;
      }
      const name = pkg.name ?? path.basename(dir);
      const version = pkg.version ?? '';
      const key = `${name}@${version}`;
      const had = byKey.get(key);
      if (had) {
        if (!had.usedIn.includes(use)) had.usedIn.push(use);
        continue;
      }
      const files = readdirSync(dir)
        .filter((f) => isLicenseFile(f) && statSync(path.join(dir, f)).isFile())
        .sort((a, b) => fileRank(a) - fileRank(b) || (a < b ? -1 : a > b ? 1 : 0));
      const texts = files.map((f) => ({ file: f, text: readFileSync(path.join(dir, f), 'utf8').replace(/\r\n?/g, '\n').trimEnd() }));
      const license = licenseOf(pkg);
      if (/^UNLICEN[CS]ED$/i.test(license)) problems.push(`${key} — 라이선스가 UNLICENSED 다(다시 배포할 수 없다)`);
      else if (/^SEE LICEN[CS]E IN /i.test(license) && texts.length === 0) problems.push(`${key} — "${license}" 인데 라이선스 파일이 없다`);
      else if (!license && texts.length === 0) problems.push(`${key} — 라이선스를 알 수 없다(package.json 칸 · 파일 모두 없음)`);
      const author = authorOf(pkg);
      let standard: { file: string; text: string }[] = [];
      if (texts.length === 0 && license && KNOWN_NO_LICENSE_FILE[name] === license) {
        const st = standardTexts(license, name, author);
        if (st) standard = st;
        else problems.push(`${key} — 표준 전문 파일이 없다(${license} · scripts/package/licenses/)`);
      } else if (texts.length === 0 && license && !/^(UNLICEN[CS]ED|SEE LICEN[CS]E IN )/i.test(license))
        warnings.push(`${key} — 라이선스 파일이 없다(package.json = ${license})`);
      // 파일이 일부만 덮는다(12-08 B1) — AND 식의 몫마다 꾸러미 파일에 그 글이 있나 · 없으면 그 몫의 표준 전문(이미 붙인 파일은 다시 안 붙인다)
      const partial: string[] = [];
      for (const part of texts.length ? (andParts(license) ?? []) : []) {
        const mark = TEXT_MARKERS[part];
        if (mark && texts.some((t) => mark.test(t.text))) continue;
        const st = mark ? standardTexts(part, name, author) : null;
        if (!st) {
          warnings.push(`${key} — 라이선스 파일이 ${part} 몫을 담았는지 모른다(package.json = ${license})`);
          continue;
        }
        partial.push(part);
        for (const t of st) if (!standard.some((x) => x.file === t.file)) standard.push(t);
      }
      byKey.set(key, { name, version, license, texts, source: sourceOf(pkg), author, usedIn: [use], standard, ...(partial.length ? { partial } : {}) });
    }
  }
  const entries = [...byKey.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  for (const e of entries) e.usedIn.sort((a, b) => USE_ORDER.indexOf(a) - USE_ORDER.indexOf(b));
  return { entries, problems, warnings };
}

/** 고지 글 — 머리 · 요약 표 · 꾸러미마다 라이선스 글(영어 · 받는 사람이 읽는다) */
export function renderNotices(entries: NoticeEntry[], product: { name: string; version: string; commit: string }): string {
  const rule = '='.repeat(78);
  const lines: string[] = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '',
    `${product.name} ${product.version} (commit ${product.commit.slice(0, 7)}) includes the third-party software listed below.`,
    'Each component is distributed under its own license; the license texts follow the summary.',
    '',
    '  server     bundled into hub.cjs, ui-server.cjs and tools/*.cjs',
    '  dashboard  bundled into hub-ui/dist (every production dependency of the dashboard is listed;',
    '             the build may have left a few of them out)',
    '  native     shipped as-is under node_modules/, each with its own license files',
    '',
    `SUMMARY (${entries.length} components)`,
    '',
  ];
  for (const e of entries) lines.push(`  ${e.name}@${e.version} — ${e.license || 'see license text'} — ${e.usedIn.join(', ')}`);
  for (const e of entries) {
    lines.push('', rule, `${e.name}@${e.version}`, `License: ${e.license || 'see below'} · Used in: ${e.usedIn.join(', ')}`);
    if (e.source) lines.push(`Source: ${e.source}`);
    lines.push(rule, '');
    const std = e.texts.length === 0 || e.partial?.length ? (e.standard ?? []) : [];
    if (e.texts.length === 0) {
      const follows = std.length ? ` The standard ${e.license} text follows${e.license === 'MIT' ? ' (copyright line from package.json)' : ''}.` : '';
      lines.push(`(The package ships no license file. Its package.json declares the license ${e.license}${e.author ? ` and the author ${e.author}` : ''}.${follows})`);
    }
    const stdTexts = () => {
      for (const t of std) {
        if (std.length > 1) lines.push(`\n--- ${t.file} ---`);
        lines.push('', t.text);
      }
    };
    if (e.texts.length === 0) stdTexts();
    for (const [i, t] of e.texts.entries()) {
      if (e.texts.length > 1) lines.push(`${i ? '\n' : ''}--- ${t.file} ---`, '');
      lines.push(t.text);
    }
    if (e.texts.length && e.partial?.length) {
      lines.push('', `(The package's own license file does not include the ${e.partial.join(', ')} text that its package.json declares (${e.license}). The standard text follows.)`);
      stdTexts();
    }
  }
  return `${lines.join('\n')}\n`;
}

/** 꾸러미 폴더에 고지를 쓴다(빌드 ④ — 도장 전) · problems 가 있으면 쓰지 않는다 */
export function writeNoticesFile(
  dir: string,
  root: string,
  o: { serverInputs: string[]; natives: string[]; product: { name: string; version: string; commit: string } },
): Collected & { file?: string } {
  const uiLock = path.join(root, 'hub-ui', 'package-lock.json');
  const c = collectNotices(root, {
    server: packageDirsFromInputs(o.serverInputs),
    dashboard: existsSync(uiLock) ? lockProductionDirs(uiLock, 'hub-ui') : [],
    native: o.natives,
  });
  if (!existsSync(uiLock)) c.problems.push('hub-ui/package-lock.json 이 없다 — 대시보드 의존성을 모른다');
  if (c.entries.length === 0) c.problems.push('고지할 의존성이 0 이다(입력 목록이 비었나)');
  if (c.problems.length) return c;
  const file = path.join(dir, NOTICES_FILE);
  writeFileSync(file, renderNotices(c.entries, o.product));
  return { ...c, file };
}
