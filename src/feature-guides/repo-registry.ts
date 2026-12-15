// (Workspace, project) → git repo registry for cross-machine feature-guide freshness.
//
// feature_guides freshness is computed by the hub via git, so the hub host must be able to
// read a workspace's repo. For the hub's own code (mcp_hub) the repo is co-located; for
// OTHER workspaces (repos on other laptops) an agent registers the repo's remote URL and the
// hub keeps a **bare --mirror clone** (no working tree ⇒ remote code is never checked out /
// executed — clone + fetch are the ONLY git operations). All the freshness commands
// (rev-parse / merge-base / rev-list / cat-file / diff --name-only) work on a bare repo.
//
// (0013) The registry is keyed by (workspace, project): a workspace can hold several projects
// backed by DIFFERENT repos (e.g. a core library vs a simulator). project='' is the workspace's
// DEFAULT repo (the pre-0013 single mirror). Resolution is a 2-tier fallback:
//   (a) exact (workspace, project) → (b) (workspace, '') default → (c) static resolver.
// So a project with no repo of its own falls back to the workspace default (backward compatible).
//
// This module owns the DB-backed registry + clone management and is a registry-aware SUPERSET
// of the pure resolveRepoPath() in ../git/freshness.ts (which stays DB-free so the freshness
// unit test remains isolated). Tools/REST resolve repos through resolveWorkspaceRepo() here.
//
// 공개 전 위험 셋(공개 계획 #3466 1b · 12-01 — 그 전 src/auth/access.ts register_feature_guide_repo 줄의 ⚠️):
//   ① 남의 등록 덮어쓰기 — 같은 bucket 에 **다른 주소**는 처음 등록한 에이전트(registered_by)만 · 사람은 대시보드(REST · 세션 관문)로.
//      같은 주소 다시 등록 · 새 bucket 은 그대로. registered_by 는 처음 등록 때만 정한다(다시 등록이 주인을 바꾸지 않는다) — overwriteRefusal.
//   ② 허브 PC 의 ssh 키로 복제 — 공개 기본 = https 만(소유자 P5). ssh(ssh:// · scp 꼴) · git:// 는 env FEATURE_GUIDE_REPO_PROTOCOLS 로 켠다
//      (등록 입구 · 저장된 행 · git 자식 GIT_ALLOW_PROTOCOL 세 겹이 같은 값) — enabledProtocols · protocolRefusal.
//   ③ 크기 상한 — 미러 하나 FEATURE_GUIDE_REPO_MAX_MB(기본 1024 · 0 = 끔). clone · fetch 동안 1초마다 재고 넘으면 git 을 나무째 끊는다 ·
//      끝난 뒤 한 번 더 재고 넘으면 미러를 지운다(localPath = null) · 첫 등록의 복제가 넘으면 등록을 이 호출 전으로 되돌린다(registerRepo).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db';
import { featureGuideRepos } from '../db/schema';
import { and, eq } from 'drizzle-orm';
import { resolveRepoPath as resolveStaticRepo, isGitRepo } from '../git/freshness';
import { runGit, type GitResult } from '../git/run';
import { hubReposDir } from '../util/data-dir';
import { guardJob } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

export type RepoRow = typeof featureGuideRepos.$inferSelect;

// Base dir for the hub's managed bare clones. Override with FEATURE_GUIDE_CLONES_DIR (or HUB_DATA_DIR/repos — src/util/data-dir.ts).
function clonesDir(): string {
  return hubReposDir();
}
// Deterministic clone dir per (workspace, project). project='' keeps the legacy `<ws>.git`
// path so pre-0013 clones are reused untouched; a named project gets `<ws>__<project>.git`.
export function cloneDirFor(workspace: string, project = ''): string {
  const safeWs = workspace.replace(/[^a-zA-Z0-9._-]/g, '_'); // no path traversal / odd chars
  if (!project) return path.join(clonesDir(), `${safeWs}.git`);
  const safeProj = project.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(clonesDir(), `${safeWs}__${safeProj}.git`);
}

/**
 * **네트워크를 타는 git 만** 이걸 쓴다(clone / fetch). 나머지 로컬 명령은 아래 동기 git().
 *
 * 왜 이것만 async 인가 (2026-08-14 실측): 허브는 REST(:4001)와 MCP(:4000)가 한 프로세스라
 * execFileSync 가 도는 동안 **모든 에이전트의 tool 호출이 멈춘다**. 등록된 미러에 fetch 를
 * 걸어보니 **3.0~6.1초**였다 — 그 시간만큼 허브 전체가 얼어붙는다는 뜻이다.
 * 로컬 명령(rev-parse 등)도 2026-10-20(B8)부터 비동기다(아래 git — src/git/run.ts): Windows 에서 번당 75~120ms 라
 * 기능 가이드 첫 조회가 git 26~39번 = 허브 전체 2.8~4.0초 정지였다.
 *
 * ⚠️ 타임아웃은 일부러 안 걸었다 — 최초 clone 은 정당하게 오래 걸릴 수 있고, 상한을 잘못 잡으면
 * 되던 등록이 깨진다. 대신 이제 **막혀도 다른 요청은 계속 처리된다**(그게 이 변경의 요점이다).
 */
function gitAsync(args: string[], watch?: SizeWatch): Promise<NetResult> {
  return runWatched('git', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: gitNetEnv() }, watch);
}

// ─── ③ 크기 상한 ─────────────────────────────────────────────
export const DEFAULT_REPO_MAX_MB = 1024;
const MB = 1024 * 1024;
/** 감시 간격 — 넘친 뒤 끊기까지 이만큼 더 받을 수 있다(그래서 끝난 뒤 한 번 더 잰다) */
export const SIZE_WATCH_MS = 1000;

/** 미러 하나의 크기 상한(바이트) — env FEATURE_GUIDE_REPO_MAX_MB(MB · 0 = 끔 = Infinity · 숫자가 아니거나 음수면 기본) */
export function repoMaxBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.FEATURE_GUIDE_REPO_MAX_MB ?? '').trim();
  const n = raw === '' ? DEFAULT_REPO_MAX_MB : Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_REPO_MAX_MB * MB;
  return n === 0 ? Infinity : n * MB;
}
const capMb = (max: number) => (Number.isFinite(max) ? Math.round(max / MB) : 0);
/** 끝난 뒤 한 번 더 — 감시 간격 사이에 다 받은 것 · 끊기 전에 더 받은 것 */
const tooBig = (dir: string, max: number) => Number.isFinite(max) && dirBytes(dir) > max;

/** 폴더 아래 바이트 합(심링크 안 따라감 · 도는 동안 사라진 파일은 건너뜀 · 없는 자리 = 0) */
export function dirBytes(dir: string): number {
  let total = 0;
  const walk = (d: string) => {
    let names: string[];
    try {
      names = fs.readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      try {
        const st = fs.lstatSync(p);
        if (st.isDirectory()) walk(p);
        else if (st.isFile()) total += st.size;
      } catch {
        // git 이 tmp 파일을 옮기는 중 — 다음 감시에 센다
      }
    }
  };
  walk(dir);
  return total;
}

export interface SizeWatch {
  dir: string;
  maxBytes: number;
  everyMs?: number;
}
export interface NetResult {
  code: number;
  out: string;
  err: string;
  /** 감시가 상한을 넘겨 끊었다 */
  over: boolean;
}

/**
 * 자식과 그 아래(git → git-remote-https · index-pack)를 끊는다 — Windows 는 taskkill /T(child.kill 은 git.exe 하나만) · POSIX 는 프로세스 그룹
 * (runWatched 가 POSIX 에서 자식을 제 그룹으로 띄운다 — 부모 하나만 죽이면 손자가 받기를 이어 가고 stdio 를 쥐어 끝나지 않는다).
 */
function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

/** runWatched 의 설정 — gitAsync 가 예전 execFile 설정 그대로 넘긴다(encoding · windowsHide · maxBuffer · env) */
export interface RunOpts {
  encoding?: 'utf8';
  windowsHide?: boolean;
  /** stdout · stderr 를 이만큼까지만 모은다(넘는 것은 버린다) */
  maxBuffer?: number;
  env?: NodeJS.ProcessEnv;
}

/**
 * 자식 하나를 돌리며(던지지 않는다) watch.dir 의 크기를 재다 넘으면 나무째 끊는다 — gitAsync 의 몸(시험은 git 대신 node 로 부른다).
 * spawn 으로 띄운다 — execFile 은 detached 를 spawn 에 넘기지 않아 POSIX 에서 제 프로세스 그룹을 못 만든다(killTree 가 그룹을 끊는다).
 * 종료 코드 = 자식의 것(신호로 끝났거나 띄우지 못했으면 1) · 예전 execFile 과 같은 뜻.
 */
export function runWatched(cmd: string, args: string[], opts: RunOpts, watch?: SizeWatch): Promise<NetResult> {
  return new Promise((resolve) => {
    let over = false;
    let timer: NodeJS.Timeout | undefined;
    let done = false;
    const cap = opts.maxBuffer ?? 1024 * 1024;
    const buf = { out: '', err: '' };
    const child = spawn(cmd, args, {
      env: opts.env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const take = (k: 'out' | 'err') => (d: string) => {
      if (buf[k].length < cap) buf[k] += d.slice(0, cap - buf[k].length);
    };
    child.stdout?.setEncoding('utf8').on('data', take('out'));
    child.stderr?.setEncoding('utf8').on('data', take('err'));
    const finish = (code: number, extraErr = '') => {
      if (done) return;
      done = true;
      if (timer) clearInterval(timer);
      const out = buf.out.trim();
      const errOut = (buf.err.trim() || extraErr).trim();
      if (code === 0 && !over) return resolve({ code: 0, out, err: '', over });
      resolve({ code: code === 0 ? 1 : code, out, err: errOut, over });
    };
    child.on('error', (e) => finish(1, e.message)); // 띄우지 못함(git 없음 등)
    child.on('close', (code) => finish(code ?? 1));
    if (watch && Number.isFinite(watch.maxBytes)) {
      const tick = () => {
        if (over || dirBytes(watch.dir) <= watch.maxBytes) return;
        over = true;
        clearInterval(timer);
        killTree(child);
      };
      timer = setInterval(guardJob('repo-size-watch', tick, EV.job.failed), watch.everyMs ?? SIZE_WATCH_MS);
    }
  });
}

// 로컬 명령 — 비동기 · 시간 제한 · 프로세스 전체 동시 상한(src/git/run.ts · 2026-10-20 B8). 네트워크(clone · fetch)는 위 gitAsync.
function git(args: string[]): Promise<GitResult> {
  return runGit(args);
}

// ─── 원격 주소 — 받는 꼴만(중-14 · 리포트 #2211 · 11-12 소유자 "주소 좁히기 먼저") ──────────────────────
// 받는 꼴 = `https://` · `ssh://` · `git://` · scp 꼴(`user@host:path` = ssh). 그 밖(평문 `http://` · `file://` · Windows 드라이브 ·
// UNC(`\\host\share` · `//host/share`) · 유닉스 절대 · 상대 경로 · 원격 도우미 `ext::`) · 맨 앞 `-` 는 주소가 아니다.
// 왜: git 은 argv(셸 없음)로 부르지만 git 자신이 맨 앞 `-` 를 옵션으로 읽는다 — 옛 scp 꼴의 앞 문자 집합에 `-` 가 있어 `-uX@h:…` 가
// 지나갔고 `clone --mirror <url>` 이 그것을 `-u`(--upload-pack)로 읽어 허브 PC 에서 명령이 돌았다(고치기 전 코드 재현). 로컬 · UNC ·
// file 은 허브 PC 의 다른 저장소를 미러로 읽게 하거나(UNC 면 바깥 SMB 로 붙는다) 등록한 쪽이 허브 디스크를 고르게 한다.
// 겹: ① 등록 입구 둘(MCP register_feature_guide_repo · REST POST …/feature-guide-repo)이 이 함수 ② 저장된 행도 clone · fetch 전에
// 같은 함수(ensureCloneAndFetch — 통과 못 하면 git 을 안 부른다) ③ clone · fetch 의 git 자식 env GIT_ALLOW_PROTOCOL(gitNetEnv —
// url.*.insteadOf · 리다이렉트로 file · ext · http 가 되어도 git 이 거절) ④ clone argv 는 `--` 뒤에 주소(mirrorCloneArgs).
// 시험의 로컬 원격(임시 bare repo)만 allowLocalRemotesForTest 로 연다 — 운영 env 스위치 없음(test/feature-guide-repo-url.test.ts ④).
const REMOTE_FORMS = [
  /^(https|ssh|git):\/\/(?!-)\S+/, // https · ssh · git URL — `://` 바로 뒤 `-`(옵션처럼 보이는 user · host)는 아니다
  /^[\w.+-]+@[\w.-]+:\S+/, // scp 꼴 git@host:org/repo.git(= ssh) — 맨 앞 `-` 는 아래 검사가 먼저 막는다
];
/** 시험의 로컬 원격 꼴(옛 검사가 받던 로컬 · file) — allowLocalRemotesForTest 가 켰을 때만 */
const LOCAL_FORMS = [/^file:\/\/\S+/, /^[a-zA-Z]:[\\/]\S+/, /^\\\\\S+/, /^\/\S+/];
let localRemotesForTest = false;

/** 꼴 검사(받는 꼴인가) — 그 전송이 이 허브에서 켜졌는지는 protocolRefusal(②) */
export function looksLikeGitUrl(u: string): boolean {
  if (u.startsWith('-')) return false;
  if (REMOTE_FORMS.some((re) => re.test(u))) return true;
  return localRemotesForTest && LOCAL_FORMS.some((re) => re.test(u));
}

// ─── ② 전송 — 공개 기본 = https 만(소유자 P5 · 12-01) ─────────────────────────────
export type RemoteProtocol = 'https' | 'ssh' | 'git';
/** 켤 수 있는 것 — 이 밖(file · http · ext …)은 env 에 적어도 켜지지 않는다 */
const OPTIONAL_PROTOCOLS: readonly RemoteProtocol[] = ['ssh', 'git'];

/** 켜진 전송 — https 는 늘 · ssh · git 은 env FEATURE_GUIDE_REPO_PROTOCOLS(쉼표 · 예 "ssh" · "ssh,git") */
export function enabledProtocols(env: NodeJS.ProcessEnv = process.env): RemoteProtocol[] {
  const asked = (env.FEATURE_GUIDE_REPO_PROTOCOLS ?? '').split(',').map((s) => s.trim().toLowerCase());
  return ['https', ...OPTIONAL_PROTOCOLS.filter((p) => asked.includes(p))];
}

/** 받는 꼴의 전송(scp 꼴 = ssh · 시험의 로컬 = file) — 받는 꼴이 아니면 null */
export function remoteProtocolOf(u: string): RemoteProtocol | 'file' | null {
  if (!looksLikeGitUrl(u)) return null;
  const scheme = /^(https|ssh|git):\/\//.exec(u);
  if (scheme) return scheme[1] as RemoteProtocol;
  return REMOTE_FORMS[1].test(u) ? 'ssh' : 'file';
}

/** 받는 꼴인데 이 허브에서 꺼진 전송이면 그 거절 글(통과 = null · 꼴 자체가 틀리면 null — 꼴 검사는 looksLikeGitUrl 이 먼저) */
export function protocolRefusal(u: string): string | null {
  const proto = remoteProtocolOf(u);
  if (proto === null || proto === 'file') return null; // 'file' = 시험 스위치가 켠 로컬 원격만
  const on = enabledProtocols();
  if (on.includes(proto)) return null;
  return tr`이 허브는 ${proto} 주소를 받지 않습니다 — 기본은 https:// 만입니다(ssh · git 은 허브 운영자가 환경 변수 FEATURE_GUIDE_REPO_PROTOCOLS 로 켭니다 · 지금 켜진 것: ${on.join(', ')}).`;
}

/**
 * 시험만 — 임시 로컬 bare repo 를 원격으로 쓰게 한다(검사 · git 전송 둘 다 file 을 더한다). 되돌리는 함수를 돌려준다.
 * ⛔ src 에서 부르지 않는다 · env 로 켜지 않는다(test/feature-guide-repo-url.test.ts ④ 가 소스로 본다).
 */
export function allowLocalRemotesForTest(on = true): () => void {
  const prev = localRemotesForTest;
  localRemotesForTest = on;
  return () => {
    localRemotesForTest = prev;
  };
}

/** clone · fetch(네트워크 git)의 env — 켜진 전송만(② · scp 꼴 = ssh). 검사를 지난 주소가 git 설정 · 리다이렉트로 바뀌어도 git 이 거절한다. */
function gitNetEnv(): NodeJS.ProcessEnv {
  const allowed: string[] = enabledProtocols();
  if (localRemotesForTest) allowed.push('file');
  return { ...process.env, GIT_ALLOW_PROTOCOL: allowed.join(':') };
}

/** 미러 clone argv — `--` 뒤에 주소(맨 앞 `-` 가 옵션으로 읽히지 않게 · 앞 겹이 막아도 마지막 겹으로 둔다). */
export function mirrorCloneArgs(url: string, dir: string): string[] {
  return ['clone', '--mirror', '--', url, dir];
}

// Exact (workspace, project) registry row (no fallback). project defaults to the ws default ('').
export function getRegisteredRepo(workspace: string, project = ''): RepoRow | undefined {
  return db
    .select()
    .from(featureGuideRepos)
    .where(and(eq(featureGuideRepos.workspaceId, workspace), eq(featureGuideRepos.project, project)))
    .get();
}

// ALL registered buckets for a workspace (every project), default bucket first then by project.
// For the repo-management UI, which lists/manages a workspace's per-project mirrors.
export function listWorkspaceRepos(workspace: string): RepoRow[] {
  return db
    .select()
    .from(featureGuideRepos)
    .where(eq(featureGuideRepos.workspaceId, workspace))
    .all()
    .sort((a, b) => (a.project === '' ? -1 : b.project === '' ? 1 : a.project.localeCompare(b.project)));
}

// The registry row that GOVERNS (workspace, project) via the 2-tier fallback: exact (ws,project)
// first, else the (ws,'') default. Returns the matched row AND the project key its clone lives
// under (so callers auto-clone/patch the right mirror). null when neither is registered.
export function resolveRegisteredRepo(workspace: string, project = ''): { row: RepoRow; project: string } | null {
  const exact = getRegisteredRepo(workspace, project);
  if (exact) return { row: exact, project };
  if (project !== '') {
    const dflt = getRegisteredRepo(workspace, '');
    if (dflt) return { row: dflt, project: '' };
  }
  return null;
}

// Registry-aware repo resolution: a registered+cloned (ws,project) [or its ws-default fallback]
// uses its bare clone; otherwise fall back to the static resolver (mcp_hub co-located +
// FEATURE_GUIDE_REPOS env). The clone path is derived (cloneDirFor) — deterministic per bucket.
// This variant ALSO returns the freshness `ref` (the git tip to measure against): a bucket may pin
// `branch` (0014) so freshness tracks `refs/heads/<branch>` instead of the mirror's default HEAD.
// '' branch ⇒ HEAD (unchanged). Static/co-located repos have no registry row ⇒ always HEAD.
export async function resolveWorkspaceRepoRef(
  workspace: string,
  project = '',
): Promise<{ repoPath: string | null; ref: string; branch: string }> {
  const reg = resolveRegisteredRepo(workspace, project);
  if (reg) {
    // Trust the clone only if the registry still points localPath at it: upsertRepo NULLs localPath
    // on a URL change and ensureCloneAndFetch re-sets it after a verified clone/fetch. So a stale
    // clone left on disk after a re-registration (localPath=null, not yet reconciled) is NOT trusted
    // — reads report no_repo rather than silently validating against the OLD remote's content. And a
    // registered workspace never falls back to the static resolver (that would resolve a DIFFERENT
    // repo than the one registered). Registered-but-not-yet-cloned ⇒ null ⇒ caller may auto-clone.
    const dir = cloneDirFor(workspace, reg.project);
    const repoPath = reg.row.localPath && (await isGitRepo(dir)) ? dir : null;
    const branch = reg.row.branch ?? '';
    return { repoPath, ref: branch ? `refs/heads/${branch}` : 'HEAD', branch };
  }
  return { repoPath: resolveStaticRepo(workspace), ref: 'HEAD', branch: '' };
}

// Path-only convenience (the pre-0014 signature) — delegates to resolveWorkspaceRepoRef. Callers
// that don't compute freshness (e.g. the repo gate's reachability check) use this.
export async function resolveWorkspaceRepo(workspace: string, project = ''): Promise<string | null> {
  return (await resolveWorkspaceRepoRef(workspace, project)).repoPath;
}

// Mirror provenance for a (ws,project) freshness read. Non-null ⇒ the repo is a hub-managed bare
// MIRROR (a registered remote), so freshness is bounded by the last sync — a mirror can't see the
// remote's unpushed OR un-synced commits, so a 🟢 fresh here means "unchanged vs the mirror tip",
// NOT "accurate vs the real branch". null ⇒ co-located/static repo (freshness is against live local
// HEAD, no sync lag). Feeds the read-time mirror caveat (guide-view.detailFreshness) so that trap is
// surfaced. Registered-but-not-yet-cloned still returns non-null, but then repoPath is null ⇒ the
// read is no_repo ⇒ the caveat isn't appended anyway (nothing was measured).
export function resolveWorkspaceMirror(workspace: string, project = ''): { lastSyncedAt: string | null } | null {
  const reg = resolveRegisteredRepo(workspace, project);
  return reg ? { lastSyncedAt: reg.row.lastSyncedAt } : null;
}

/**
 * ① 남의 등록 덮어쓰기(에이전트 — MCP 입구) — 같은 bucket 에 **다른 주소**를 쓰려는데 처음 등록한 에이전트가 아니면 거절(통과 = null).
 * 통과: bucket 이 없다 · 같은 주소 · 등록한 에이전트 본인(agentId = 세션 신원과 대조된 from_agent_id · 없으면 null). 등록한 쪽을 모르는 행
 * (registered_by 없음)도 에이전트는 못 바꾼다. 사람(대시보드 REST · 세션 관문)은 이 판정을 지나지 않는다 — 에이전트끼리의 덮어쓰기를 푸는 길.
 */
export function overwriteRefusal(workspace: string, project: string, url: string, agentId: string | null): { registeredBy: string | null } | null {
  const existing = getRegisteredRepo(workspace, project);
  if (!existing || existing.remoteUrl === url) return null;
  if (agentId && existing.registeredBy === agentId) return null;
  return { registeredBy: existing.registeredBy ?? null };
}

// Record/replace a (workspace, project)'s repo URL (does NOT clone — first sync/auto-patch clones).
// registered_by 는 처음 등록 때만 정한다 — 다시 등록(같은 주소든 · 사람이 바꾼 주소든)이 주인을 바꾸지 않는다(① — 남이 같은 주소로 다시 등록해
// 주인이 된 뒤 주소를 바꾸는 길을 막는다).
export function upsertRepo(workspace: string, project: string, remoteUrl: string, byAgent?: string): void {
  const now = new Date().toISOString();
  const existing = getRegisteredRepo(workspace, project);
  if (existing) {
    // URL changed ⇒ drop the stale clone path so the next sync re-clones from the new URL.
    // (ensureCloneAndFetch ALSO guards this by comparing the clone's origin remote — belt & braces.)
    const localPath = existing.remoteUrl === remoteUrl ? existing.localPath : null;
    db.update(featureGuideRepos)
      .set({ remoteUrl, localPath, updatedAt: now })
      .where(and(eq(featureGuideRepos.workspaceId, workspace), eq(featureGuideRepos.project, project)))
      .run();
  } else {
    db.insert(featureGuideRepos)
      .values({ workspaceId: workspace, project, remoteUrl, registeredBy: byAgent ?? null, createdAt: now, updatedAt: now })
      .run();
  }
}

// Set a (workspace, project)'s freshness branch WITHOUT re-cloning — the mirror is a bare --mirror
// clone that already holds every branch, so switching the freshness basis is a single column UPDATE
// (0 git spawns, no fetch). '' branch restores the mirror-default-HEAD behavior. Note: switching
// branch ≠ freshening it — if refs/heads/<branch> is stale in the mirror, run sync to fetch.
//
// EXACT bucket only — deliberately NOT the 2-tier fallback that resolve/sync use. `branch` is shared
// config read by every project that falls back to a bucket, so falling back here would let a
// `set branch` on project X silently repoint the (ws,'') DEFAULT bucket and skew X's SIBLINGS'
// freshness (a sibling's stale guide could flip to a false 🟢). So require the exact bucket to exist;
// '' targets the default. To pin a branch for a project that shares the default, register a bucket
// for that project first.
export function setRepoBranch(
  workspace: string,
  project = '',
  branch: string,
): { ok: boolean; project?: string; error?: string } {
  const exact = getRegisteredRepo(workspace, project);
  if (!exact) {
    return {
      ok: false,
      error: project
        ? tr`(${workspace}, project="${project}") 전용 repo bucket이 없습니다 — project별 freshness 브랜치는 그 project를 register_feature_guide_repo로 먼저 등록해야 지정할 수 있습니다(워크스페이스 기본 bucket을 바꾸려면 project를 비우세요).`
        : tr`워크스페이스 ${workspace}에 등록된 기본 repo가 없습니다. register_feature_guide_repo로 먼저 등록하세요.`,
    };
  }
  db.update(featureGuideRepos)
    .set({ branch, updatedAt: new Date().toISOString() })
    .where(and(eq(featureGuideRepos.workspaceId, workspace), eq(featureGuideRepos.project, project)))
    .run();
  return { ok: true, project };
}

// Does the EXACT (ws,project) bucket's local mirror contain `refs/heads/<branch>`? A write-time gate
// so a typo/absent branch is rejected up front (1 git spawn). null = can't check (no such bucket, or
// no local mirror yet) ⇒ caller accepts without proof and setRepoBranch's own exact check gates it.
// Exact (not fallback) so it validates against the SAME bucket setRepoBranch will write.
export async function mirrorHasBranch(workspace: string, project = '', branch: string): Promise<boolean | null> {
  const exact = getRegisteredRepo(workspace, project);
  if (!exact) return null;
  const dir = cloneDirFor(workspace, project);
  if (!exact.localPath || !(await isGitRepo(dir))) return null;
  return (await git(['-C', dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
}

// List the EXACT (ws,project) bucket mirror's local branches (refs/heads/*), sorted. The bare
// --mirror holds every branch, so this is the authoritative pick-list for the UI's branch dropdown
// (no free-text typo). [] when there's no such bucket or no clone yet (caller offers just the
// default-HEAD option). Note: reflects the LAST sync — a branch pushed since needs a sync to appear.
export async function listMirrorBranches(workspace: string, project = ''): Promise<string[]> {
  const exact = getRegisteredRepo(workspace, project);
  if (!exact || !exact.localPath) return [];
  const dir = cloneDirFor(workspace, project);
  if (!(await isGitRepo(dir))) return [];
  const out = (await git(['-C', dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/'])).out;
  return out ? out.split('\n').map((l) => l.trim()).filter(Boolean).sort() : [];
}

export interface SyncResult {
  ok: boolean;
  action?: 'cloned' | 'fetched';
  head?: string;
  previousHead?: string | null; // mirror HEAD (short) BEFORE this fetch (null on first clone)
  changed?: boolean; // did HEAD move (new commits pulled)? a fresh clone counts as changed
  newCommits?: number; // commits pulled this fetch (previousHead..HEAD); undefined on first clone
  localPath?: string;
  error?: string;
  /** 실패 갈래 — remote_protocol_disabled(②) · repo_too_large(③) · 그 밖 = 없음(주소 꼴 · git 실패) */
  code?: 'remote_protocol_disabled' | 'repo_too_large';
}

/** ③ 상한을 넘은 미러 — 지우고 localPath 를 비운다(받은 만큼도 남기지 않는다) */
function dropOversized(dir: string, setWhere: ReturnType<typeof and>, max: number): SyncResult {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // 끊긴 git 자식이 파일을 잠깐 쥘 수 있다
  } catch {
    // best-effort — 다음 clone 이 자리를 다시 비운다
  }
  db.update(featureGuideRepos).set({ localPath: null, updatedAt: new Date().toISOString() }).where(setWhere).run();
  return {
    ok: false,
    code: 'repo_too_large',
    error: tr`미러가 크기 상한 ${capMb(max)}MB 를 넘어 받기를 멈추고 지웠습니다 — 상한은 허브 운영자가 환경 변수 FEATURE_GUIDE_REPO_MAX_MB 로 바꿉니다(0 = 끔).`,
  };
}

// The "patch" op: clone (bare --mirror) if the hub has no copy yet, else fetch --prune.
// Read-only — never checks out or runs repo code. Updates the registry row. Returns HEAD.
//
// Q2 bug fix: the clone dir is derived (cloneDirFor) so a re-registered URL lands at the SAME
// path. If that stale dir still exists, a naive fetch would pull the OLD remote. So before
// fetching we compare the clone's `origin` remote URL to the registered URL and, on mismatch,
// discard + re-clone from the new URL.
//
// 같은 (워크스페이스, project) 미러에 동시에 온 호출은 **도는 하나를 기다려 그 결과를 나눠 받는다**(리포트 #2211 리포트-8 · 11-14 · 개연) —
// 잠금이 없어 둘이 같은 자리를 지우고 각자 clone 했고(하나는 "already exists" · 또는 서로의 미러를 지움) fetch 둘은 같은 ref 잠금에서
// 부딪쳤다. 자동 fetch(set · anchor · verify 게이트) · 동기화 툴 · REST 동기화 버튼이 같은 함수를 지난다. 끝나면 묶음을 지운다(다음 호출은 새로).
const mirrorRuns = new Map<string, Promise<SyncResult>>();
export async function ensureCloneAndFetch(workspace: string, project = ''): Promise<SyncResult> {
  const key = JSON.stringify([workspace, project]);
  const running = mirrorRuns.get(key);
  if (running) return running;
  const run = cloneAndFetch(workspace, project).finally(() => mirrorRuns.delete(key));
  mirrorRuns.set(key, run);
  return run;
}

async function cloneAndFetch(workspace: string, project: string): Promise<SyncResult> {
  const row = getRegisteredRepo(workspace, project);
  if (!row) {
    return {
      ok: false,
      error: tr`워크스페이스 ${workspace}${project ? `(project=${project})` : ''}에 등록된 repo가 없습니다. 먼저 register_feature_guide_repo로 remote_url을 등록하세요.`,
    };
  }
  // 저장된 행도 등록과 같은 검사 — 좁히기 전 등록 · 손으로 고친 행이 git 에 닿지 않게(겹 ② · 위 "원격 주소" 머리). git 을 부르지 않는다.
  if (!looksLikeGitUrl(row.remoteUrl)) {
    return {
      ok: false,
      error:
        tr`등록된 주소가 허브가 받는 꼴이 아닙니다(https:// · ssh:// · git:// · user@host:path 만) — git 을 부르지 않았습니다. ` +
        tr`받는 꼴로 다시 등록하세요(register_feature_guide_repo · workspace=${workspace}${project ? ` · project=${project}` : ''}).`,
    };
  }
  // ② 저장된 행도 — 켠 뒤 등록한 ssh 행을 끈 허브에서는 git 을 부르지 않는다(GIT_ALLOW_PROTOCOL 도 같은 값이라 git 도 거절한다)
  const off = protocolRefusal(row.remoteUrl);
  if (off) return { ok: false, code: 'remote_protocol_disabled', error: tr`${off} git 을 부르지 않았습니다.` };
  const dir = cloneDirFor(workspace, project);
  const now = new Date().toISOString();
  const setWhere = and(eq(featureGuideRepos.workspaceId, workspace), eq(featureGuideRepos.project, project));
  const max = repoMaxBytes(); // ③
  const watch: SizeWatch = { dir, maxBytes: max };

  // Is there a usable clone at the derived path whose origin matches the registered URL?
  let haveRepo = await isGitRepo(dir);
  if (haveRepo) {
    // Raw configured URL via `git config` — NOT `git remote get-url`, which EXPANDS url.*.insteadOf
    // rewrites and could spuriously mismatch a registered URL the host has an insteadOf rule for.
    const originUrl = (await git(['-C', dir, 'config', '--get', 'remote.origin.url'])).out;
    if (originUrl && originUrl !== row.remoteUrl) haveRepo = false; // URL was re-registered → stale mirror
  }

  let action: 'cloned' | 'fetched';
  let beforeFull: string | null = null; // mirror HEAD (full) captured BEFORE a fetch — for change detection

  if (!haveRepo) {
    fs.mkdirSync(clonesDir(), { recursive: true });
    try {
      fs.rmSync(dir, { recursive: true, force: true }); // clear any partial / stale-remote dir
    } catch {
      // best-effort
    }
    // 네트워크 — 이벤트 루프를 막지 않는다 · 받는 전송만(gitNetEnv) · `--` 뒤에 주소(mirrorCloneArgs) · 크기 감시(③)
    const r = await gitAsync(mirrorCloneArgs(row.remoteUrl, dir), watch);
    if (r.over || tooBig(dir, max)) return dropOversized(dir, setWhere, max);
    if (r.code !== 0) {
      db.update(featureGuideRepos).set({ localPath: null, updatedAt: now }).where(setWhere).run();
      return { ok: false, error: tr`clone 실패(${row.remoteUrl}): ${r.err || r.out || 'unknown git error'}` };
    }
    action = 'cloned';
  } else {
    beforeFull = (await git(['-C', dir, 'rev-parse', 'HEAD'])).out || null; // BEFORE the fetch
    const r = await gitAsync(['-C', dir, 'fetch', '--prune'], watch); // 네트워크 — 이벤트 루프를 막지 않는다 · 크기 감시(③)
    if (r.over || tooBig(dir, max)) return dropOversized(dir, setWhere, max);
    if (r.code !== 0) return { ok: false, error: tr`fetch 실패: ${r.err || r.out || 'unknown git error'}`, localPath: dir };
    action = 'fetched';
  }

  const afterFull = (await git(['-C', dir, 'rev-parse', 'HEAD'])).out || null;
  const head = (await git(['-C', dir, 'rev-parse', '--short', 'HEAD'])).out || null;
  // change detection: a fresh clone is "all new"; a fetch changed only if HEAD moved forward.
  const changed = action === 'cloned' ? true : !!(beforeFull && afterFull && beforeFull !== afterFull);
  const newCommits =
    action === 'cloned'
      ? undefined
      : changed && beforeFull && afterFull
        ? parseInt((await git(['-C', dir, 'rev-list', '--count', `${beforeFull}..${afterFull}`])).out, 10) || 0
        : 0;
  const previousHead = beforeFull ? beforeFull.slice(0, 7) : null;

  db.update(featureGuideRepos).set({ localPath: dir, lastSyncedAt: now, lastHead: head, updatedAt: now }).where(setWhere).run();
  return { ok: true, action, head: head ?? undefined, previousHead, changed, newCommits, localPath: dir };
}

/**
 * 등록 + 첫 복제(등록 입구 둘 — MCP register_feature_guide_repo · REST POST …/feature-guide-repo 가 같이 쓴다). 덮어쓰기(①) · 전송(②)
 * 검사는 부르는 쪽이 먼저 한다. 첫 복제가 크기 상한(③)을 넘으면 등록을 **이 호출 전으로** 되돌린다 — 새 행은 지우고 · 있던 행은 옛 주소로
 * (그 미러는 새 주소를 받으며 지워졌다 → localPath 없음 · 다음 동기화가 다시 받는다). 그대로 두면 자동 fetch 마다 상한까지 다시 받는다.
 */
export async function registerRepo(workspace: string, project: string, url: string, byAgent?: string): Promise<SyncResult & { reverted?: boolean }> {
  const before = getRegisteredRepo(workspace, project);
  upsertRepo(workspace, project, url, byAgent);
  const sync = await ensureCloneAndFetch(workspace, project);
  if (sync.ok || sync.code !== 'repo_too_large') return sync;
  const where = and(eq(featureGuideRepos.workspaceId, workspace), eq(featureGuideRepos.project, project));
  if (!before) db.delete(featureGuideRepos).where(where).run();
  else db.update(featureGuideRepos).set({ remoteUrl: before.remoteUrl, localPath: null, updatedAt: new Date().toISOString() }).where(where).run();
  return { ...sync, reverted: true };
}

/**
 * The freshness branch chosen together with a registration — one rule for both doors (MCP register_feature_guide_repo · REST POST
 * …/feature-guide-repo). Call it after registerRepo, so a fresh mirror can be asked. The registration outlives a failed first clone and the branch
 * stays with it: with no mirror to ask (mirrorHasBranch = null) it is stored unchecked and the next sync measures against it.
 *   'missing' = the mirror has no such branch → nothing stored, the caller warns · 'none' = no branch given, or the registration was reverted.
 */
export async function pinRegisteredBranch(
  workspace: string,
  project: string,
  branch: string,
  sync: { reverted?: boolean },
): Promise<'none' | 'set' | 'missing'> {
  if (!branch || sync.reverted) return 'none';
  if ((await mirrorHasBranch(workspace, project, branch)) === false) return 'missing';
  return setRepoBranch(workspace, project, branch).ok ? 'set' : 'none';
}
