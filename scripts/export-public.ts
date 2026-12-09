// 공개 저장소의 첫 커밋 만들기 — 개발 저장소의 한 커밋에서 공개 트리만 꺼내 새 저장소(커밋 하나)로 옮긴다
// (공개 계획 #3466 3단계 "옮기기 리허설" · ADR-005 #3170 의 출구 1 · 12-09).
//
// ■ 차례 — 앞 단계가 걸리면 뒤는 하지 않는다
//   ① 목록 = 그 커밋의 `git ls-tree -r -z`(작업 트리 · 인덱스가 아니라 커밋 객체 — dirty 무관) 중 공개 범위에 드는 것
//      (scripts/export-manifest.ts 의 inPublicScope — 범위의 정본) · 자리 = exportMap(이름 바꾸기 README.en.md → README.md 하나 ·
//      루트 CLAUDE.md = 공개용 한 줄은 그대로 · 이 PC 운영 규칙 CLAUDE.local.md 는 범위 밖 — 12-09 운영 노트 배치 1c6fbf0).
//      모드는 100644 · 100755 만(심볼릭 링크 120000 · 하위 모듈 160000 · 그 밖은 멈춘다).
//      exportMap 문제 · 공개 .md 의 상대 링크 문제(exportLinkProblems — `export-manifest public --map` 과 같은 검사)가 있으면 멈춘다.
//   ② 바이트 = `git cat-file --batch` 의 blob 그대로 --out 에 쓴다(100755 는 실행 비트를 켜서).
//   ③ 위생 = --out 전체(walkFiles)와 커밋 메시지에 scripts/hygiene-scan.ts 의 같은 함수(realCtx + scanFiles · findLeaks).
//      다른 팀 이름 규칙은 realCtx → readTeamNames 가 허브 DB 를 읽기 전용으로만 연다. 걸리면 git init 전에 멈춘다(쓴 파일은 남긴다).
//   ④ 새 저장소 = `git init -b main` · 객체 = `git hash-object -w --no-filters`(쓴 바이트 그대로 — 줄바꿈 변환 · 필터 없음) ·
//      인덱스 = `update-index --index-info` 에 원본 모드 그대로 · 커밋 하나 = commit-tree(author = committer = --author · 부모 없음) → main.
//      왜 git add 가 아닌가: 루트 .gitattributes 가 `* text=auto eol=lf` 라 빈 인덱스에 git add 하면 CRLF 로 든 blob 을 LF 로 바꾼다
//      (core.autocrlf=false 로도 못 막는다 — 속성이 이긴다). 모드를 직접 넣으니 core.filemode=false 인 PC(Windows)에서도
//      100755 가 남는다(`update-index --chmod=+x` 와 같은 결과). 새 저장소 쪽 git 은 core.autocrlf=false · fsmonitor 끔으로 부른다.
//   ⑤ 대조(verifyExport · commitProblems — 목록과 따로 다시 읽는다): 공개 목록의 파일마다 원본 blob sha = 새 커밋 blob sha · 모드 같음 ·
//      파일 수 = 공개 목록 수 · 남는 파일 없음 · CLAUDE.md 는 루트 하나 = 원본 루트 CLAUDE.md 바이트 · README.md = README.en.md 바이트 ·
//      CLAUDE.local.md · docs/claude/ · bridge/ · plugin/ 0(SAME_BYTES · MUST_NOT — EXPORT_RENAMES · PUBLIC_SCOPE 와 일부러 따로 적었다) ·
//      커밋 하나(부모 없음) ·
//      author = committer = --author · 새 저장소 작업 트리가 깨끗(git status).
//   ⑥ push 하지 않는다 — 원격 추가 · push 명령은 안내만 한다(사람이 승인한 뒤에 따로).
// ■ CLI
//     npx tsx scripts/export-public.ts --out <폴더> --author "Name <id+login@users.noreply.github.com>"
//                                      [--commit <rev>(기본 HEAD)] [--message-file <파일>] [--root <저장소>]
//   --out = 이 저장소의 어느 체크아웃(git worktree list — 본 체크아웃 · worktree · 실행 폴더)에도 들지 않는 자리 · 없거나 빈 폴더만.
//   --author = 공개 작성자 — email 이 @users.noreply.github.com 으로 끝나야 한다(값은 코드에 두지 않는다).
//   --message-file = 영어(한글이 있으면 거절) · 무엇 · 왜만 · 없으면 DEFAULT_MESSAGE 한 줄.
//   종료 0 = 만들고 대조까지 맞다 · 1 = 공개 목록 문제(모드 · 이름 바꾸기 · 링크) · 위생 걸림 · 대조 틀림 · 그 밖의 실패 ·
//   2 = 사용법 · 자리 거절(아무것도 쓰지 않는다).
//   출력에는 절대 경로 · 걸린 값을 싣지 않는다(파일 · 줄 · 규칙만 — hygiene-scan 과 같은 약속).
// ■ 시험 = test/export-public.test.ts · 돌연변이 = npm run mutate -- export-public
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { exportLinkProblems, exportMap, inPublicScope, REPO_ROOT } from './export-manifest';
import { findLeaks, readIfaces, realCtx, RULE_LABEL, scanFiles, teamLine, walkFiles, type Ctx } from './hygiene-scan';

/** 공개 저장소 이름(소유자 결정) — 안내 줄에만 쓴다 */
export const PUBLIC_REPO = 'mcp-agent-hub';
/** --message-file 이 없을 때의 커밋 메시지(영어 한 줄 · 무엇 · 왜) */
export const DEFAULT_MESSAGE = 'Initial public release of MCP Agent Hub, a LAN hub for targeted messaging between Claude agents';
/** 내보내는 모드(그 밖 = 심볼릭 링크 · 하위 모듈 … → 멈춘다) */
export const FILE_MODES: ReadonlySet<string> = new Set(['100644', '100755']);
/**
 * 대조의 따로 근거 — 새 트리의 이 자리 = 원본의 그 파일 바이트 · 둘 다 있어야(EXPORT_RENAMES 와 일부러 따로 — 목록이 틀려도 잡게).
 * 루트 CLAUDE.md = 공개용 한 줄(→ AGENTS.md) 그대로 — 원본 루트에 있어야 한다.
 */
export const SAME_BYTES: Readonly<Record<string, string>> = Object.freeze({ 'README.md': 'README.en.md', 'CLAUDE.md': 'CLAUDE.md' });
/** 새 트리에 0 이어야 하는 자리 — 이 PC 운영 규칙 · 운영 노트 · 비공개 시제품 · 설정 플러그인 · 루트 밖 CLAUDE.md(PUBLIC_SCOPE 와 일부러 따로) */
export const MUST_NOT: readonly RegExp[] = [/(^|\/)CLAUDE\.local\.md$/i, /^docs\/claude\//i, /^bridge\//i, /^plugin\//i, /\/CLAUDE\.md$/i];

export interface TreeEntry {
  mode: string;
  type: string;
  sha: string;
  path: string;
}
export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
}
export interface ExportOpts {
  /** 원본 저장소(아무 체크아웃) */
  root: string;
  /** 원본 커밋(rev) */
  commit: string;
  out: string;
  author: string;
  messageFile?: string;
  /** 위생 규칙의 이 PC 값 — 시험이 주입한다(없으면 realCtx(원본, 이 PC 인터페이스, [--out])) */
  ctx?: (out: string) => Ctx;
}
export interface CommitInfo {
  commits: number;
  parents: string[];
  author: string;
  committer: string;
}

const STDIO: Io = { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) };
const USAGE =
  'usage: npx tsx scripts/export-public.ts --out <폴더> --author "Name <id+login@users.noreply.github.com>" ' +
  '[--commit <rev>] [--message-file <파일>] [--root <저장소>]   (종료 0 만듦 · 1 걸림 · 2 사용법 · 자리 거절)';

// ─── git ─────────────────────────────────────────────
/** git 이 고를 저장소를 바꾸는 env(훅 안에서 돌 때의 GIT_DIR …) — 지워서 -C 가 짚은 자리만 보게 한다 */
const GIT_LOCATION_ENV = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX'];
/** 새 저장소 쪽 git — 바이트 · 상태가 이 PC 설정(core.autocrlf=true 등)에 흔들리지 않게 · 배경 데몬을 띄우지 않게 */
const NEW_REPO_CFG = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.fsmonitor=false'];

function git(cwd: string, args: string[], opts: { input?: string; env?: NodeJS.ProcessEnv } = {}): Buffer {
  const env: NodeJS.ProcessEnv = { ...process.env, ...opts.env };
  for (const k of GIT_LOCATION_ENV) delete env[k];
  const r = spawnSync('git', ['-C', cwd, ...args], { input: opts.input, env, maxBuffer: 1 << 30, windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    const what = args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-c')[0];
    throw new Error(`git ${what} 실패(종료 ${r.status}) — ${r.stderr.toString('utf8').trim().split('\n')[0] ?? ''}`);
  }
  return r.stdout;
}

/** `git ls-tree -r -z` 출력 → 항목(경로는 따옴표 없이 그대로) */
export function parseLsTree(out: string): TreeEntry[] {
  return out
    .split('\0')
    .filter(Boolean)
    .map((rec) => {
      const tab = rec.indexOf('\t');
      const [mode, type, sha] = rec.slice(0, tab).split(' ');
      return { mode, type, sha, path: rec.slice(tab + 1) };
    });
}
const lsTree = (dir: string, rev: string, cfg: string[] = []): TreeEntry[] => parseLsTree(git(dir, [...cfg, 'ls-tree', '-r', '-z', '--full-tree', rev]).toString('utf8'));

/** `git cat-file --batch` 출력 → sha → 바이트(머리줄 `<sha> blob <크기>` + 본문 + LF) · 잘렸거나 blob 이 아니면 던진다 */
export function parseBatch(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let i = 0;
  while (i < buf.length) {
    const nl = buf.indexOf(0x0a, i);
    if (nl < 0) throw new Error('cat-file --batch 출력이 잘렸다(머리줄)');
    const head = buf.toString('utf8', i, nl).split(' ');
    if (head.length !== 3 || head[1] !== 'blob') throw new Error(`cat-file --batch — blob 이 아니다(${head.slice(1).join(' ')})`);
    const start = nl + 1;
    const end = start + Number(head[2]);
    if (!Number.isSafeInteger(end) || end >= buf.length || buf[end] !== 0x0a) throw new Error('cat-file --batch 출력이 잘렸다(본문)');
    out.set(head[0], buf.subarray(start, end));
    i = end + 1;
  }
  return out;
}

function readBlobs(root: string, shas: string[]): Map<string, Buffer> {
  const want = [...new Set(shas)];
  const got = parseBatch(git(root, ['cat-file', '--batch'], { input: want.map((s) => `${s}\n`).join('') }));
  for (const s of want) if (!got.has(s)) throw new Error(`blob ${s} 를 못 읽었다`);
  return got;
}

/** 이 저장소의 체크아웃 전부(본 체크아웃 · worktree · 실행 폴더) — --out 이 여기 들면 안 된다 */
function checkouts(top: string): string[] {
  const list = git(top, ['worktree', 'list', '--porcelain'])
    .toString('utf8')
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length));
  return [top, ...list];
}

// ─── 입력 검사 ───────────────────────────────────────
/** --author → 이름 · email · email 은 GitHub noreply 만(아니면 까닭 글) */
export function parseAuthor(s: string): { name: string; email: string } | string {
  const m = /^\s*([^<>]*?)\s*<([^<>\s]+)>\s*$/.exec(s);
  if (!m || !m[1]) return '--author 꼴은 "이름 <email>"';
  if (!/^[^@\s]+@users\.noreply\.github\.com$/i.test(m[2])) return '--author 의 email 이 GitHub noreply(…@users.noreply.github.com)가 아니다';
  return { name: m[1], email: m[2] };
}

/** 커밋 메시지 — 줄바꿈 LF · 끝 공백 없이 · 줄바꿈 하나로 끝 */
export const normMessage = (s: string): string => `${s.replace(/\r\n?/g, '\n').replace(/\s+$/, '')}\n`;
/** 공개 커밋 메시지(영어 · 비지 않게) — 문제면 까닭 글 */
export function messageProblem(msg: string): string | null {
  if (!msg.trim()) return '커밋 메시지가 비었다';
  if (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(msg)) return '커밋 메시지에 한글이 있다(공개 커밋 메시지는 영어)';
  return null;
}

/** 자리를 실제 경로로(없는 꼬리는 그대로 붙인다) — 정션 · 심링크 · 짧은 이름(8.3)을 풀어서 견준다 */
function realish(p: string): string {
  let head = resolve(p);
  const tail: string[] = [];
  while (!existsSync(head)) {
    const up = dirname(head);
    if (up === head) break;
    tail.unshift(basename(head));
    head = up;
  }
  try {
    head = realpathSync.native(head);
  } catch {
    // 그대로 견준다
  }
  return join(head, ...tail);
}
const CASELESS = process.platform === 'win32' || process.platform === 'darwin';
const cmpKey = (p: string): string => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return CASELESS ? s.toLowerCase() : s;
};
/** child 가 parent 자신이거나 그 아래인가(대소문자를 안 가리는 OS 에서는 무시) */
export const isInside = (child: string, parent: string): boolean => {
  const c = cmpKey(realish(child));
  const p = cmpKey(realish(parent));
  return c === p || c.startsWith(`${p}/`);
};

/** --out 자리 — 체크아웃 안 · 폴더 아님 · 비어 있지 않음이면 까닭 글(값은 싣지 않는다) */
export function outProblem(out: string, repoCheckouts: string[]): string | null {
  if (repoCheckouts.some((c) => isInside(out, c))) return '--out 이 이 저장소의 체크아웃 안이다(저장소 밖이어야 — 새 저장소가 이 저장소 안에 생긴다)';
  if (!existsSync(out)) return null;
  if (!statSync(out).isDirectory()) return '--out 이 폴더가 아니다';
  if (readdirSync(out).length > 0) return '--out 이 비어 있지 않다(없거나 빈 폴더만)';
  return null;
}

/** 공개 목록의 모드 문제 — blob 의 100644 · 100755 만 내보낸다 */
export function modeProblems(entries: TreeEntry[]): string[] {
  return entries
    .filter((e) => e.type !== 'blob' || !FILE_MODES.has(e.mode))
    .map((e) => `${e.path} — 모드 ${e.mode}(${e.type})는 내보내지 않는다(심볼릭 링크 · 하위 모듈 — 일반 파일로 바꾸거나 공개 범위에서 뺀다)`);
}

// ─── 대조 ────────────────────────────────────────────
const short = (sha: string) => sha.slice(0, 10);

/** 새 커밋의 트리(dst)가 공개 목록(src · map)과 맞나 — 문제 글 목록(빈 = 맞다) */
export function verifyExport(src: TreeEntry[], map: { from: string; to: string }[], dst: TreeEntry[]): string[] {
  const problems: string[] = [];
  const s = new Map(src.map((e) => [e.path, e]));
  const d = new Map(dst.map((e) => [e.path, e]));
  if (dst.length !== map.length) problems.push(`파일 수 ${dst.length} — 공개 목록은 ${map.length}`);
  const want = new Set<string>();
  for (const m of map) {
    want.add(m.to);
    const a = s.get(m.from);
    const b = d.get(m.to);
    if (!a) problems.push(`${m.from} — 공개 목록의 원본이 원본 트리에 없다`);
    else if (!b) problems.push(`${m.to} — 새 커밋에 없다(← ${m.from})`);
    else {
      if (a.sha !== b.sha) problems.push(`${m.to} — 바이트가 다르다(blob ${short(a.sha)} → ${short(b.sha)} · ← ${m.from})`);
      if (a.mode !== b.mode) problems.push(`${m.to} — 모드가 다르다(${a.mode} → ${b.mode})`);
    }
  }
  for (const e of dst) if (!want.has(e.path)) problems.push(`${e.path} — 공개 목록에 없는 파일이 새 커밋에 있다`);
  for (const [to, from] of Object.entries(SAME_BYTES)) {
    const a = s.get(from);
    const b = d.get(to);
    if (!a || !b || a.sha !== b.sha) problems.push(`${to} — ${from} 의 바이트가 아니다${!a ? `(원본에 ${from} 가 없다)` : !b ? '(새 커밋에 없다)' : ''}`);
  }
  for (const re of MUST_NOT) {
    const n = dst.filter((e) => re.test(e.path)).length;
    if (n > 0) problems.push(`${re} — 새 커밋에 ${n}개(0 이어야)`);
  }
  return problems;
}

/** 새 커밋 — 하나 · 부모 없음 · author = committer = --author */
export function commitProblems(c: CommitInfo, want: { name: string; email: string }): string[] {
  const w = `${want.name} <${want.email}>`;
  const problems: string[] = [];
  if (c.commits !== 1) problems.push(`커밋이 ${c.commits}개다(하나여야)`);
  if (c.parents.length > 0) problems.push('첫 커밋인데 부모가 있다');
  if (c.author !== w) problems.push('author 가 --author 와 다르다');
  if (c.committer !== w) problems.push('committer 가 --author 와 다르다');
  return problems;
}

// ─── 내보내기 ─────────────────────────────────────────
export function exportPublic(o: ExportOpts, io: Io = STDIO): number {
  const usage = (why: string) => {
    io.err(`${why}\n${USAGE}`);
    return 2;
  };
  const stop = (title: string, problems: string[], tail?: string) => {
    io.err(`🔴 ${title} ${problems.length}:`);
    problems.forEach((p) => io.err(`  ${p}`));
    if (tail) io.err(tail);
    return 1;
  };

  // 입력 — 여기까지는 아무것도 쓰지 않는다
  const author = parseAuthor(o.author);
  if (typeof author === 'string') return usage(author);
  let message = DEFAULT_MESSAGE;
  if (o.messageFile !== undefined) {
    try {
      message = readFileSync(o.messageFile, 'utf8');
    } catch {
      return usage('--message-file 을 못 읽었다');
    }
  }
  message = normMessage(message);
  const bad = messageProblem(message);
  if (bad) return usage(bad);
  let top: string;
  try {
    top = git(o.root, ['rev-parse', '--show-toplevel']).toString('utf8').trim();
  } catch {
    return usage('--root 가 git 저장소가 아니다');
  }
  let commit: string;
  try {
    commit = git(top, ['rev-parse', '--verify', '--quiet', `${o.commit}^{commit}`]).toString('utf8').trim();
  } catch {
    return usage('--commit 을 커밋으로 풀지 못했다');
  }
  const where = outProblem(o.out, checkouts(top));
  if (where) return usage(where);
  const out = resolve(o.out);

  try {
    // ① 목록 — 그 커밋의 트리 · 공개 범위 · 이름 바꾸기 · 모드 · 링크
    const pub = lsTree(top, commit).filter((e) => inPublicScope(e.path));
    const byPath = new Map(pub.map((e) => [e.path, e]));
    const { map, problems } = exportMap(pub.map((e) => e.path));
    problems.unshift(...modeProblems(pub));
    if (pub.length === 0) problems.push('공개 목록이 0 파일이다(커밋 · 저장소를 잘못 짚었나)');
    if (problems.length) return stop('공개 목록 문제', problems, '아무것도 쓰지 않았다.');
    const blobs = readBlobs(
      top,
      pub.map((e) => e.sha),
    );
    const bytesOf = (from: string): Buffer => blobs.get(byPath.get(from)!.sha)!;
    const links = exportLinkProblems(map, (from) => bytesOf(from).toString('utf8')).problems;
    if (links.length) return stop('공개 목록 문제(.md 링크)', links, '아무것도 쓰지 않았다.');
    const execs = pub.filter((e) => e.mode === '100755').length;
    io.out(`원본 커밋 ${short(commit)} · 공개 목록 ${map.length}(이름 바꾸기 ${map.filter((m) => m.from !== m.to).length} · 실행 비트 ${execs})`);

    // ② 바이트 그대로 쓴다
    mkdirSync(out, { recursive: true });
    for (const m of map) {
      const f = join(out, m.to);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, bytesOf(m.from));
      if (byPath.get(m.from)!.mode === '100755') chmodSync(f, 0o755); // POSIX 의 작업 트리도 실행 비트(Windows 는 아무 일 없다)
    }

    // ③ 위생 — 쓴 폴더 전체 + 커밋 메시지 · 걸리면 git init 전에 멈춘다
    const ctx = (o.ctx ?? ((dir: string) => realCtx(top, readIfaces(), [dir])))(out);
    const listed = walkFiles(out);
    const scan = scanFiles(out, listed.files, ctx);
    const msgHits = findLeaks(message, ctx);
    if (listed.files.length !== map.length || listed.links > 0 || scan.read + scan.binary !== map.length)
      return stop('위생 게이트가 쓴 파일을 다 못 봤다', [`쓴 ${map.length} · 폴더 ${listed.files.length} · 심링크 ${listed.links} · 읽음 ${scan.read + scan.binary}`], '커밋하지 않았다.');
    if (scan.hits.length || msgHits.length) {
      for (const h of scan.hits) io.err(`🔴 위생 ${h.file}${h.line ? `:${h.line}` : ' [바이너리]'} ${h.rule} — ${RULE_LABEL[h.rule]}`);
      for (const h of msgHits) io.err(`🔴 위생 (커밋 메시지):${h.line} ${h.rule} — ${RULE_LABEL[h.rule]}`);
      io.err(teamLine(ctx));
      io.err(`🔴 위생 걸림 ${scan.hits.length + msgHits.length}곳(값은 찍지 않는다 — 규칙은 scripts/hygiene-scan.ts 머리) · 커밋하지 않았다 — --out 에 쓴 파일은 남겼다(확인 뒤 지운다)`);
      return 1;
    }
    io.out(`위생: 글 ${scan.read} · 바이너리 ${scan.binary}(이 PC 규칙만) · 걸림 0 · ${teamLine(ctx)}`);

    // ④ 새 저장소 — 쓴 바이트 그대로 객체로 · 원본 모드 그대로 인덱스로 · 커밋 하나
    const g = (args: string[], input?: string, env?: NodeJS.ProcessEnv) => git(out, [...NEW_REPO_CFG, ...args], { input, env });
    g(['init', '-q', '-b', 'main']);
    const hashed = g(['hash-object', '-w', '--no-filters', '--stdin-paths'], map.map((m) => `${m.to}\n`).join(''))
      .toString('utf8')
      .split('\n')
      .filter(Boolean);
    if (hashed.length !== map.length) throw new Error(`hash-object 가 ${hashed.length}개만 답했다(${map.length})`);
    g(['update-index', '-z', '--index-info'], map.map((m, i) => `${byPath.get(m.from)!.mode} ${hashed[i]}\t${m.to}\0`).join(''));
    const tree = g(['write-tree']).toString('utf8').trim();
    const env = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email };
    const made = g(['commit-tree', tree], message, env).toString('utf8').trim();
    g(['update-ref', 'refs/heads/main', made]);

    // ⑤ 대조 — 새 커밋을 다시 읽는다
    const dst = lsTree(out, 'HEAD', NEW_REPO_CFG);
    const [parents, a, c] = g(['log', '-1', '--format=%P%x00%an <%ae>%x00%cn <%ce>']).toString('utf8').replace(/\n$/, '').split('\0');
    const info: CommitInfo = { commits: Number(g(['rev-list', '--count', 'HEAD']).toString('utf8').trim()), parents: parents.split(' ').filter(Boolean), author: a, committer: c };
    const dirty = g(['status', '--porcelain', '-z', '--untracked-files=all']).toString('utf8').split('\0').filter(Boolean);
    const wrong = [...verifyExport(pub, map, dst), ...commitProblems(info, author)];
    if (dirty.length) wrong.push(`새 저장소 작업 트리가 깨끗하지 않다(git status ${dirty.length}줄)`);
    if (wrong.length) return stop('대조가 틀렸다', wrong, '새 저장소(--out)는 남겼다 — 쓰지 말고 지운다.');
    io.out(`대조: 파일 ${dst.length} = 공개 목록 · blob sha · 모드 모두 같음 · CLAUDE.md 루트 하나 = 원본 루트 CLAUDE.md · README.md = README.en.md · CLAUDE.local.md · docs/claude · bridge · plugin 0 · 커밋 하나 · 작업 트리 깨끗`);
    io.out(`✅ 새 커밋 ${made} (main · author = committer = --author · 원격 없음)`);
    io.out(`push 하지 않았다 — 사람이 승인한 뒤에 새 저장소 폴더(--out)에서:`);
    io.out(`  git remote add origin git@github.com:<owner>/${PUBLIC_REPO}.git`);
    io.out('  git push -u origin main');
    return 0;
  } catch (e) {
    io.err(`🔴 멈춤 — ${(e as Error).message.split('\n')[0]}`);
    return 1;
  }
}

// ─── CLI ─────────────────────────────────────────────
const FLAGS: Record<string, 'out' | 'author' | 'commit' | 'messageFile' | 'root'> = {
  '--out': 'out',
  '--author': 'author',
  '--commit': 'commit',
  '--message-file': 'messageFile',
  '--root': 'root',
};

export function main(argv: string[], io: Io = STDIO): number {
  const o: Partial<ExportOpts> = { root: REPO_ROOT, commit: 'HEAD' };
  for (let i = 0; i < argv.length; i += 2) {
    const k = FLAGS[argv[i]];
    const v = argv[i + 1];
    if (!k || v === undefined || v.startsWith('--')) {
      io.err(`모르는 인자 · 값 없음: ${argv[i]}\n${USAGE}`);
      return 2;
    }
    o[k] = v;
  }
  if (!o.out || !o.author) {
    io.err(`--out 과 --author 는 꼭 준다\n${USAGE}`);
    return 2;
  }
  return exportPublic(o as ExportOpts, io);
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
