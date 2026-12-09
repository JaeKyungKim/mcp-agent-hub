// Git-backed freshness for feature guides.
//
// A guide stores an `anchor_commit` (HEAD at authoring time) + `key_files`. It is
// NEVER re-touched on ordinary code commits — instead freshness is COMPUTED here at
// read time by comparing the anchor to the repo's current tip. That keeps the guide
// honest for free: "how far has the territory moved since this map was drawn?"
//
// The tip is HEAD by default, but callers can pass a `ref` (e.g. `refs/heads/dev`) to
// measure against a specific branch instead — a bare `--mirror` clone holds every branch,
// so freshness can track a project's working branch without re-cloning. These functions
// stay PURE (no DB): the branch→ref mapping is the registry's job (repo-registry.ts).
//
// The check runs where the repo is. For the hub's own code (workspace `mcp_hub`) the
// repo is co-located with this process, so we can resolve it from __dirname. Other
// workspaces (on other laptops) have no repo here → `no_repo`, and the caller serves
// the content with a loud "맹신 금지" (do-not-trust) banner rather than a green light.
//
// ⚠️ 전부 **비동기**다(2026-10-20 B8): REST · MCP 가 한 프로세스라 동기 git(execFileSync)이 도는 동안 허브 전체가
// 멈췄다 — 기능 가이드 첫 조회가 git 26~39번 = 2.8~4.0초. 이제 src/git/run.ts 의 runGit(비동기 · 시간 제한 ·
// 프로세스 전체 동시 4개)으로 부르고, 배치는 서로 다른 앵커를 동시에 계산한다. 판정 · 순서 · 글자는 예전과 같다.
//
// ⛔ git 의 **종료 코드를 본다**(2026-11-12 · 리포트 #2211 M4): 실패 · 시간 초과면 출력이 비거나 모자란데, 옛 코드는 출력만 읽어
// diff 실패 = "바뀐 파일 0" → 🟢 fresh · ls-tree 실패 = "모두 있음" · merge-base 오류 = 🔴 diverged · 배치의 rev-list 실패 = diff 를
// 건너뛰어 🟢 였다(거짓 초록). 이제 예상한 실패(저장소 아님 · 앵커 없음 · 조상 아님 = merge-base 1)가 아닌 실패와 **모든 시간 초과**는
// 상태 unknown(판정 불가 · 이름 = freshness-states.ts) + reason(timeout | git_failed)이다 · 캐시하지 않는다(freshness-cache.ts) ·
// 저장소가 멀쩡하면 답은 예전과 바이트까지 같다(test/freshness-unknown.test.ts ⑥ · freshness-batch).
import path from 'node:path';
import { runGit, GIT_TIMEOUT_CODE } from './run';
import {
  FRESHNESS_UNKNOWN,
  FRESHNESS_UNKNOWN_REASONS,
  type FreshnessState,
  type FreshnessUnknownReason,
} from './freshness-states';
import { tr } from '../i18n';
import { IN_PACKAGE } from '../util/package-mode';

// workspace → local git repo path. Default: mcp_hub is the repo containing this file.
// FEATURE_GUIDE_REPOS env (JSON {workspace: absPath}) extends/overrides it — lets new
// workspaces (or tests) point at a checkout without a schema/code change.
// 설치 꾸러미(src/util/package-mode.ts)엔 기본이 없다 — 꾸러미 폴더는 git 저장소가 아니고, 다른 저장소 안에 풀렸으면 그 저장소의
// 신선도를 mcp_hub 것으로 말하게 된다(→ no_repo · FEATURE_GUIDE_REPOS 로는 그대로 잇는다).
function repoMap(): Record<string, string> {
  const base: Record<string, string> = IN_PACKAGE
    ? {}
    : {
        mcp_hub: path.resolve(__dirname, '..', '..'), // src/git → repo root
      };
  const env = process.env.FEATURE_GUIDE_REPOS;
  if (env) {
    try {
      const parsed = JSON.parse(env);
      if (parsed && typeof parsed === 'object') Object.assign(base, parsed);
    } catch {
      // malformed override → ignore, fall back to defaults
    }
  }
  return base;
}

export function resolveRepoPath(workspace: string): string | null {
  return repoMap()[workspace] ?? null;
}

// ─── 로컬 git 시간 제한 (2026-10-15 · 보안·운영 비교 #1117 ④) — 정의는 run.ts 로 옮겼다(비동기 실행기와 함께 · 10-20 B8) ──
export { GIT_LOCAL_TIMEOUT_DEFAULT_MS, gitLocalTimeoutMs, noteGitTimeout } from './run';

// Run git non-throwing; return exit code + trimmed stdout (+ stderr — merge-base 판정만 읽는다 · ancestryFailure). (비동기 · 시간 제한 · 동시 상한 = run.ts)
async function git(repoPath: string, args: string[]): Promise<{ code: number; out: string; err: string }> {
  const r = await runGit(['-C', repoPath, ...args]);
  return { code: r.code, out: r.out, err: r.err };
}

export async function isGitRepo(repoPath: string): Promise<boolean> {
  return (await git(repoPath, ['rev-parse', '--git-dir'])).code === 0;
}

// Does this commit object exist in the repo? Used as a write gate (reject a fabricated
// or un-pushed anchor SHA) and a read guard (anchor survived history rewrites?).
export async function commitExists(repoPath: string, sha: string): Promise<boolean> {
  return (await probeCommit(repoPath, sha)) === 'exists';
}

// commitExists 와 같은 판정이되 시간 초과를 따로 낸다 — freshness 는 시간 초과를 "앵커 없음"(bad_anchor)으로 읽지 않는다(#2211 M4).
// cat-file 의 그 밖의 실패는 예전처럼 "없음"(꼴이 틀림 · 객체 없음 · 커밋이 아님이 모두 같은 종료 코드라 가를 수 없다).
async function probeCommit(repoPath: string, sha: string): Promise<'exists' | 'absent' | 'timeout'> {
  if (!/^[0-9a-fA-F]{7,40}$/.test(sha)) return 'absent';
  const r = await git(repoPath, ['cat-file', '-e', `${sha}^{commit}`]);
  if (r.code === 0) return 'exists';
  return r.code === GIT_TIMEOUT_CODE ? 'timeout' : 'absent';
}

// Resolve a ref (default HEAD, or a branch ref like refs/heads/dev) to its full commit SHA.
// null when unresolvable (no repo / unborn branch / bad ref). Used to default verify_feature_guide's
// verified_at to the current tip when the caller doesn't pin an explicit commit.
// `--verify --quiet ...^{commit}` peels to a commit and, crucially, exits non-zero WITHOUT output on a
// bad ref — plain `rev-parse <bad>` echoes the input ref to stdout, so without --verify this would
// return the ref string instead of null (a footgun for any caller that doesn't hex-gate the result).
export async function revParse(repoPath: string | null, ref = 'HEAD'): Promise<string | null> {
  if (!repoPath || !(await isGitRepo(repoPath))) return null;
  const r = await git(repoPath, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return r.code === 0 && r.out ? r.out : null;
}

// How many commits have landed since the guide's anchor (ANY file, not just
// key_files) — the "N커밋 미검증" signal: distinct from code drift, it says "the repo
// moved N commits since this guide was last (re-)anchored, even if the watched files
// didn't." null when unresolvable (no repo / anchor gone). Resets to 0 on re-anchor.
export async function commitsSince(repoPath: string | null, anchor: string, ref = 'HEAD'): Promise<number | null> {
  if (!repoPath || !(await isGitRepo(repoPath))) return null;
  if (!(await commitExists(repoPath, anchor))) return null;
  const out = (await git(repoPath, ['rev-list', '--count', `${anchor}..${ref}`])).out;
  const n = parseInt(out, 10);
  return Number.isFinite(n) ? n : null;
}

// Which watched paths actually resolve to a tracked file/dir at `ref`. ONE `ls-tree` lists the
// whole tree at that tip; a path is "present" if it's a tracked file, or a directory whose files
// are tracked (key_files are usually files, but a trailing-slash dir watch is valid — the hub's own
// feature-guide node watches one). Being a PURE function of (ref, path) — independent of the watched
// SET — single + batch agree by construction. This is what lets freshness tell "watched file
// unchanged" (→ fresh) apart from "watched path absent at tip" (a moved/renamed/deleted file, a
// typo, or a symbol crammed into the path like "foo.ts:bar") — the latter used to read as a silent
// 🟢 fresh because `git diff` returns empty for a path that matches nothing.
async function treePresence(repoPath: string, ref: string): Promise<{ code: number; isPresent: (path: string) => boolean }> {
  const r = await git(repoPath, ['ls-tree', '-r', '-z', '--name-only', ref]);
  // If ls-tree itself FAILED (non-zero) we can't determine presence. 옛 코드는 "모두 있음"으로 쳐서 오타 · 없는 경로가 🟢 fresh 로
  // 보였다(#2211 M4) — 이제 code 를 그대로 돌려주고 감시 파일이 있는 항목은 판정 불가가 된다(호출부). isPresent 는 code 0 일 때만 쓴다.
  // (A clean empty tree returns code 0 with no output → genuinely no files → absent is correct.)
  const files = r.code === 0 && r.out ? r.out.split('\0').filter(Boolean) : [];
  const fileSet = new Set(files);
  return {
    code: r.code,
    isPresent: (path: string) => {
      const p = path.replace(/\/+$/, ''); // tolerate a trailing slash on a directory watch
      if (!p) return false;
      if (fileSet.has(p)) return true; // exact tracked file
      const prefix = `${p}/`;
      return files.some((f) => f.startsWith(prefix)); // directory whose files are tracked
    },
  };
}

export type Freshness =
  | { state: 'fresh'; anchor: string; head: string }
  | { state: 'drift'; anchor: string; head: string; changed: string[] }
  // one or more watched key_files no longer resolve at the tip (moved/renamed/deleted/typo). `changed`
  // carries the surviving watched files that also changed; `missing` the absent ones. Worse than drift
  // (the map points at files that aren't there), but not measurement-invalid like diverged/bad_anchor.
  | { state: 'moved'; anchor: string; head: string; missing: string[]; changed: string[] }
  | { state: 'diverged'; anchor: string; head: string }
  | { state: 'bad_anchor'; anchor: string }
  | { state: 'no_repo' }
  // 판정 불가(#2211 M4) — git 이 실패했거나 시간을 넘겨 재지 못했다. 초록이 아니다. head 는 tip 을 읽었을 때만 싣는다.
  | { state: typeof FRESHNESS_UNKNOWN; anchor: string; head?: string; reason: FreshnessUnknownReason };

// 상태 이름 목록(freshness-states.ts — 대시보드 시험이 그것으로 배지 · 점 색 표를 대조한다)과 위 유니온이 같다 — 한쪽만 늘리면 컴파일이 멈춘다.
type SameSet<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Expect<T extends true> = T;
type _FreshnessStatesMatch = Expect<SameSet<Freshness['state'], FreshnessState>>;

// ─── 판정 불가 ─────────────────────────────────────────────────────────────
/** 실패한 git 들의 code → 판정 불가의 까닭 · 하나라도 시간 초과면 timeout · 모두 0 이면 null. */
function failureOf(...codes: number[]): FreshnessUnknownReason | null {
  const bad = codes.filter((c) => c !== 0);
  if (bad.length === 0) return null;
  return bad.includes(GIT_TIMEOUT_CODE) ? FRESHNESS_UNKNOWN_REASONS.timeout : FRESHNESS_UNKNOWN_REASONS.gitFailed;
}
/** merge-base --is-ancestor 는 0 = 조상 · 1 = 조상 아님(이탈) · 그 밖 = 못 쟀다(객체 누락 128 · 시간 초과 124).
 *  ⚠️ 옛 git(Ubuntu 24.04 기본 2.43 · 22.04 = 2.34)은 중간 커밋 객체가 빠져도 1 로 끝내고 stderr 에 `error: Could not read …` 만 남긴다
 *  (2.53 = 128) — 1 이라도 error · fatal 줄이 있으면 못 쟀다 · 진짜 이탈은 말없이 1(CI ubuntu 12-07 · 시험이 직접 부른다). */
export function ancestryFailure(r: { code: number; err: string }): FreshnessUnknownReason | null {
  if (r.code === 1 && /^(?:error|fatal):/m.test(r.err)) return FRESHNESS_UNKNOWN_REASONS.gitFailed;
  return r.code === 0 || r.code === 1 ? null : failureOf(r.code);
}
function unknownOf(anchor: string, reason: FreshnessUnknownReason, head = ''): Freshness {
  return head ? { state: FRESHNESS_UNKNOWN, anchor, head, reason } : { state: FRESHNESS_UNKNOWN, anchor, reason };
}

/**
 * 단건 · 배치가 같이 쓰는 앞 단계 — 저장소인가(rev-parse --git-dir) + tip(rev-parse --short ref). isGitRepo 와 같은 판정이되
 * 시간 초과는 따로(옛 = 저장소 아님 no_repo). 설정된 브랜치가 미러에 없으면 no_repo(재지 못함) · HEAD 는 있다고 본다(빈 head 그대로).
 */
async function probeTip(
  repoPath: string | null,
  ref: string,
): Promise<{ kind: 'no_repo' } | { kind: 'timeout' } | { kind: 'ok'; repo: string; head: string }> {
  if (!repoPath) return { kind: 'no_repo' };
  const r = await git(repoPath, ['rev-parse', '--git-dir']);
  if (r.code === GIT_TIMEOUT_CODE) return { kind: 'timeout' };
  if (r.code !== 0) return { kind: 'no_repo' };
  const h = await git(repoPath, ['rev-parse', '--short', ref]);
  if (h.code === GIT_TIMEOUT_CODE) return { kind: 'timeout' };
  if (ref !== 'HEAD' && !h.out) return { kind: 'no_repo' }; // configured branch not in mirror → can't measure
  return { kind: 'ok', repo: repoPath, head: h.out };
}

// 3-state (+ edge cases). The `merge-base --is-ancestor` gate is what distinguishes
// "moved forward" (drift) from "went backward / off-branch" (diverged) — a plain
// anchor..tip range or a timestamp compare would falsely report the latter as fresh.
// `ref` is the tip to compare against (default HEAD; a branch ref when configured). A
// configured branch ref that doesn't resolve ⇒ no_repo (can't measure); HEAD is assumed
// present, so its path is unchanged.
export async function computeFreshness(
  repoPath: string | null,
  anchor: string,
  keyFiles: string[],
  ref = 'HEAD',
): Promise<Freshness> {
  const tip = await probeTip(repoPath, ref);
  if (tip.kind === 'no_repo') return { state: 'no_repo' };
  if (tip.kind === 'timeout') return unknownOf(anchor, FRESHNESS_UNKNOWN_REASONS.timeout);
  const { repo, head } = tip;
  const probe = await probeCommit(repo, anchor);
  if (probe === 'timeout') return unknownOf(anchor, FRESHNESS_UNKNOWN_REASONS.timeout, head);
  if (probe === 'absent') return { state: 'bad_anchor', anchor };
  const anc = await git(repo, ['merge-base', '--is-ancestor', anchor, ref]);
  const ancFail = ancestryFailure(anc);
  if (ancFail) return unknownOf(anchor, ancFail, head); // 옛 = diverged
  if (anc.code !== 0) return { state: 'diverged', anchor, head };
  const paths = keyFiles.filter((p) => typeof p === 'string' && p.length > 0);
  if (paths.length === 0) return { state: 'fresh', anchor, head };
  // -z ⇒ NUL-separated, UNQUOTED paths — so a non-ASCII key_file matches `paths` / treePresence (both
  // raw) instead of git's octal-quoted `--name-only` default, which would drop it from `changed` and
  // mis-report a changed non-ASCII file as fresh. (ls-tree · diff 는 서로 독립 — 동시에)
  const [presence, diffRes] = await Promise.all([
    treePresence(repo, ref),
    git(repo, ['diff', '--name-only', '-z', anchor, ref, '--', ...paths]),
  ]);
  // 둘 중 하나라도 실패면 재지 못했다 — 옛 코드는 빈 출력을 "바뀐 것 없음 · 모두 있음"으로 읽어 🟢 였다(#2211 M4)
  const fail = failureOf(presence.code, diffRes.code);
  if (fail) return unknownOf(anchor, fail, head);
  const missing = paths.filter((p) => !presence.isPresent(p));
  const diffOut = diffRes.out;
  const diffSet = new Set(diffOut ? diffOut.split('\0').filter(Boolean) : []);
  // a deleted watched file shows in the diff too — keep it in `missing`, not `changed`. Both lists
  // are in key_files order (paths.filter) so single + batch stay byte-identical.
  const changed = paths.filter((p) => !missing.includes(p) && diffSet.has(p));
  if (missing.length) return { state: 'moved', anchor, head, missing, changed };
  return changed.length ? { state: 'drift', anchor, head, changed } : { state: 'fresh', anchor, head };
}

export interface FreshnessBatchItem {
  anchor: string;
  keyFiles: string[];
}
export interface FreshnessBatchResult {
  freshness: Freshness;
  commitsSince: number | null;
}

// Batched freshness for a whole list (a guide list can hold dozens of guides). Semantically
// identical to calling computeFreshness()+commitsSince() per item, but collapses the git
// subprocess spawns that dominate latency on Windows (process creation is ~expensive):
//   • isGitRepo + rev-parse HEAD run ONCE per request (not per guide).
//   • cat-file(exists) + merge-base(is-ancestor) + rev-list(count) are MEMOIZED per distinct
//     anchor — a list where every guide shares the current HEAD does this once, not N times.
//   • the per-guide `git diff` is SKIPPED when commitsSince === 0 (anchor == HEAD): nothing
//     could have changed since the anchor, so it is `fresh` without a diff.
//   • when an anchor IS behind HEAD, its full changed-file set (git diff anchor..HEAD with
//     NO pathspec) is computed ONCE and each guide's key_files are intersected against it in
//     memory — so a diff runs per-ANCHOR, not per-guide.
// For N guides over K distinct anchors this is ~2 + 4K git spawns regardless of N (vs ~8N).
// Results are identical to the per-item computeFreshness()+commitsSince() functions.
export async function computeFreshnessBatch(
  repoPath: string | null,
  items: FreshnessBatchItem[],
  ref = 'HEAD',
): Promise<FreshnessBatchResult[]> {
  const tip = await probeTip(repoPath, ref);
  // configured branch ref that doesn't resolve ⇒ every item is unmeasurable (can't compare to a
  // missing tip). HEAD is assumed present so its path is unchanged (byte-identical to pre-branch).
  if (tip.kind === 'no_repo') return items.map(() => ({ freshness: { state: 'no_repo' }, commitsSince: null }));
  if (tip.kind === 'timeout') {
    return items.map(({ anchor }) => ({ freshness: unknownOf(anchor, FRESHNESS_UNKNOWN_REASONS.timeout), commitsSince: null }));
  }
  const { repo, head } = tip;

  // Watched-path existence at the tip — ONE ls-tree for the whole batch (tip is constant), reused
  // across every item. Independent of anchor, so it also catches typo/absent paths on count-0 guides.
  // 앵커 계산과 동시에 돈다(아래 Promise.all).
  const presence = treePresence(repo, ref);

  // Per-anchor shared facts — the expensive part, computed at most once per distinct anchor.
  // 서로 다른 앵커는 **동시에** 계산한다(같은 앵커는 한 Promise 를 나눠 쓴다) — git 수는 예전과 같고, 동시 수는
  // run.ts 의 상한(4)이 막는다. 결과는 items 순서대로 놓으므로 예전과 같다.
  interface AnchorFacts {
    exists: boolean;
    /** 판정 불가 — 앵커가 있나 · 조상인가를 못 쟀다(감시 파일과 무관하게 이 앵커의 항목 전부 · 단건의 같은 단계와 같다) */
    unknown: FreshnessUnknownReason | null;
    isAncestor: boolean;
    count: number | null; // commits anchor..HEAD (matches commitsSince), null if unresolvable
    changed: Set<string> | null; // ALL files changed anchor..HEAD (only when is-ancestor & count≠0)
    diffCode: number; // 전체 diff 의 code(안 돌렸으면 0) — 실패면 감시 파일이 있는 항목만 판정 불가(단건도 그때만 diff 를 본다)
  }
  const memo = new Map<string, Promise<AnchorFacts>>();
  const computeFacts = async (anchor: string): Promise<AnchorFacts> => {
    const probe = await probeCommit(repo, anchor);
    if (probe !== 'exists') {
      const unknown = probe === 'timeout' ? FRESHNESS_UNKNOWN_REASONS.timeout : null; // 옛 = bad_anchor
      return { exists: false, unknown, isAncestor: false, count: null, changed: null, diffCode: 0 };
    }
    const [anc, rl] = await Promise.all([
      git(repo, ['merge-base', '--is-ancestor', anchor, ref]),
      git(repo, ['rev-list', '--count', `${anchor}..${ref}`]),
    ]);
    const n = parseInt(rl.out, 10);
    const count = rl.code === 0 && Number.isFinite(n) ? n : null;
    const ancFail = ancestryFailure(anc); // 옛 = diverged
    if (ancFail) return { exists: true, unknown: ancFail, isAncestor: false, count, changed: null, diffCode: 0 };
    const isAncestor = anc.code === 0;
    // one full diff for the whole anchor (no pathspec) → intersect per-guide in memory below.
    // 건너뛰는 것은 count 가 **0 이라고 잰 때만** — 못 셌으면(rev-list 실패 · 시간 초과) diff 로 잰다(옛 = 건너뛰어 🟢 · #2211 M4).
    let changed: Set<string> | null = null;
    let diffCode = 0;
    if (isAncestor && count !== 0) {
      const d = await git(repo, ['diff', '--name-only', '-z', anchor, ref]); // -z ⇒ raw NUL-separated paths (match treePresence / key_files; no octal-quoting)
      diffCode = d.code;
      if (d.code === 0) changed = new Set(d.out ? d.out.split('\0').filter(Boolean) : []);
    }
    return { exists: true, unknown: null, isAncestor, count, changed, diffCode };
  };
  const factsFor = (anchor: string): Promise<AnchorFacts> => {
    let p = memo.get(anchor);
    if (!p) {
      p = computeFacts(anchor);
      memo.set(anchor, p);
    }
    return p;
  };
  const [pres, factsList] = await Promise.all([presence, Promise.all(items.map(({ anchor }) => factsFor(anchor)))]);

  return items.map(({ anchor, keyFiles }, idx) => {
    const facts = factsList[idx];
    if (facts.unknown) return { freshness: unknownOf(anchor, facts.unknown, head), commitsSince: facts.count };
    if (!facts.exists) return { freshness: { state: 'bad_anchor', anchor }, commitsSince: null };
    if (!facts.isAncestor) return { freshness: { state: 'diverged', anchor, head }, commitsSince: facts.count };
    const paths = keyFiles.filter((p) => typeof p === 'string' && p.length > 0);
    if (paths.length === 0) return { freshness: { state: 'fresh', anchor, head }, commitsSince: facts.count };
    // ls-tree · 전체 diff 가 실패했으면 감시 파일을 재지 못했다 — 단건과 같은 규칙(#2211 M4)
    const fail = failureOf(pres.code, facts.diffCode);
    if (fail) return { freshness: unknownOf(anchor, fail, head), commitsSince: facts.count };
    // existence is anchor-independent (measured at the tip) — checked even when facts.count === 0
    // (anchor == tip): a typo'd / absent watched path is `moved`, not a silent fresh.
    const missing = paths.filter((p) => !pres.isPresent(p));
    const changedSet = facts.changed ?? new Set<string>(); // null when count === 0 ⇒ nothing changed
    const changed = paths.filter((p) => !missing.includes(p) && changedSet.has(p)); // in-memory (no git)
    if (missing.length) return { freshness: { state: 'moved', anchor, head, missing, changed }, commitsSince: facts.count };
    return {
      freshness: changed.length ? { state: 'drift', anchor, head, changed } : { state: 'fresh', anchor, head },
      commitsSince: facts.count,
    };
  });
}

// Human-facing one-liner — the "맹신 금지" contract lives here so every read surfaces it.
export function freshnessNote(f: Freshness): string {
  switch (f.state) {
    case 'fresh':
      return tr`🟢 최신 — 작성 앵커(${f.anchor}) 이후 key_files 변화 없음. 단, 내용의 정확성 자체를 보장하진 않음(참고용).`;
    case 'drift':
      return tr`🟡 드리프트 — key_files ${f.changed.length}개가 앵커(${f.anchor})→HEAD(${f.head}) 사이 변경됨: ${f.changed.join(', ')}. 해당 파일 중심으로 재확인 필요.`;
    case 'moved':
      return tr`🟠 경로 없음 — key_files ${f.missing.length}개가 현재 tip(${f.head})에 없음: ${f.missing.join(', ')}. 파일 이동·이름변경·삭제 또는 경로 오타 추정 → 감시 경로 갱신 필요(set_feature_guide 재작성).${f.changed.length ? tr` 그 외 변경: ${f.changed.join(', ')}.` : ''}`;
    case 'diverged':
      return tr`🔴 이탈 — 작성 앵커(${f.anchor})가 현재 HEAD(${f.head}) 히스토리에 없음(롤백/브랜치전환/rewrite 추정). 전체 재검증 필요, 맹신 금지.`;
    case 'bad_anchor':
      return tr`🔴 앵커 없음 — 작성 앵커(${f.anchor})가 repo에서 확인되지 않음(history rewrite?). 전체 재검증 필요, 맹신 금지.`;
    case 'no_repo':
      return tr`🔴 검증 불가 — 이 워크스페이스는 허브에서 git repo에 접근할 수 없어 freshness를 계산할 수 없음. 내용은 참고만 하고 맹신 금지.`;
    case FRESHNESS_UNKNOWN:
      return f.reason === FRESHNESS_UNKNOWN_REASONS.timeout
        ? tr`⚪ 판정 불가 — git 명령이 시간 안에 끝나지 않아 freshness를 재지 못함(초록 아님). 잠시 뒤 다시 조회하고, 그때까지 맹신 금지.`
        : tr`⚪ 판정 불가 — git 명령이 실패해 freshness를 재지 못함(초록 아님 · 저장소 객체 누락·손상 추정 → 허브 운영자 확인). 맹신 금지.`;
  }
}
