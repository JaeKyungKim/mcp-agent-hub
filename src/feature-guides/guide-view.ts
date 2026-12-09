// Casing-neutral view helpers for feature-guide serialization.
//
// The storage is the node model; the two read surfaces are the MCP tools (snake_case
// wire) and the REST routes (camelCase wire) — BOTH are live client contracts, so the
// casing must NOT be merged. What they DID share was hand-copied VALUE computation:
// freshness shaping, the folder fallback/note, the batch-input mapping, and the list's
// "group by repo → one git pass per group" pipeline (listFreshnessById · 묶음 G3). Those live
// here so a fix (e.g. the folder-guard) lands in one place; each caller only renames the
// fields at its edge.
//
// This module composes the two lower layers — nodes.ts (db/path, git-free) and
// git/freshness.ts (pure git, db-free) — so both of those stay independently testable.
import {
  freshnessNote,
  type Freshness,
  type FreshnessBatchItem,
  type FreshnessBatchResult,
} from '../git/freshness';
import { FRESHNESS_UNKNOWN, FRESHNESS_UNKNOWN_REASONS } from '../git/freshness-states';
// ⚠️ 원함수가 아니라 **캐시 래퍼**를 쓴다(시그니처 동일). freshness 는 execFileSync 로 git 을
// 부르므로 REST+MCP 가 공유하는 이벤트 루프를 통째로 막는다 — 자세한 근거는 freshness-cache.ts.
import { computeFreshnessBatchCached as computeFreshnessBatch } from '../git/freshness-cache';
import { type GuideNode, type KeyFile, parseJsonArray, isGuideNode } from './nodes';
import { tr } from '../i18n';

// Folder nodes are structural (no content of their own) — shown instead of a freshness note.
export const folderNote = (): string =>
  tr`📁 폴더 노드(구조 전용) — 자체 콘텐츠 없음. 하위 가이드를 여세요.`;

// key_files JSON → watched paths (freshness input).
export function keyFilePaths(node: GuideNode): string[] {
  return parseJsonArray<KeyFile>(node.keyFiles).map((k) => k.path);
}

// guide rows → computeFreshnessBatch inputs (folders are filtered out by the caller).
export function freshnessBatchInputs(guideRows: GuideNode[]): FreshnessBatchItem[] {
  return guideRows.map((r) => ({ anchor: r.anchorCommit as string, keyFiles: keyFilePaths(r) }));
}

/** 프로젝트 → 그 가이드를 잴 저장소 · ref(부르는 쪽이 준다 — 이 모듈은 DB 를 안 읽는다 · repo-registry resolveWorkspaceRepoRef). */
export type RepoRefOf = (project: string) => Promise<{ repoPath: string | null; ref: string }>;

// LIST freshness for many guides — the MCP list_feature_guides and the REST list route share this ONE pipeline
// (리포트 #2211 §05 · 묶음 G3 — 두 입구가 25줄을 손으로 베꼈다). Guides may span projects backed by DIFFERENT repos →
// resolve each guide's repo (memoized per project so git isn't re-spawned per row), group by (repoPath, ref) — same
// bucket ⇒ same clone AND same branch ref — and run ONE batched git pass per group (collapses the per-guide subprocess
// spawns that made large trees take ~15s on Windows). Folders have no anchor → the caller passes guide rows only.
export async function listFreshnessById(guideRows: GuideNode[], repoOf: RepoRefOf): Promise<Map<string, FreshnessBatchResult>> {
  const repoCache = new Map<string, Promise<{ repoPath: string | null; ref: string }>>();
  const repoFor = (nodeProject: string | null): Promise<{ repoPath: string | null; ref: string }> => {
    const key = nodeProject ?? '';
    let p = repoCache.get(key);
    if (!p) {
      p = repoOf(key).then(({ repoPath, ref }) => ({ repoPath, ref }));
      repoCache.set(key, p);
    }
    return p;
  };
  const byRepo = new Map<string, { repoPath: string | null; ref: string; rows: GuideNode[] }>();
  for (const r of guideRows) {
    const { repoPath, ref } = await repoFor(r.project);
    const gkey = JSON.stringify([repoPath, ref]); // unambiguous (repoPath, ref) group key
    const g = byRepo.get(gkey);
    if (g) g.rows.push(r);
    else byRepo.set(gkey, { repoPath, ref, rows: [r] });
  }
  // 저장소 묶음끼리는 동시에(git 동시 수는 src/git/run.ts 의 상한이 막는다) — 결과는 id 로 놓아 순서와 무관하다
  const freshById = new Map<string, FreshnessBatchResult>();
  await Promise.all(
    [...byRepo.values()].map(async ({ repoPath, ref, rows: gs }) => {
      const batch = await computeFreshnessBatch(repoPath, freshnessBatchInputs(gs), ref);
      gs.forEach((g, i) => freshById.set(g.id, batch[i]));
    }),
  );
  return freshById;
}

// DETAIL freshness (single node, per-item git). Non-guide/folder nodes skip git entirely so a
// folder never renders as 'bad_anchor'. Returns the casing-neutral value bundle both the MCP
// `guideDetail` and the REST detail route spread into their snake/camel objects.
export async function detailFreshness(
  node: GuideNode,
  repoPath: string | null,
  ref = 'HEAD',
  branch = '',
  // Non-null ⇒ the repo is a hub-managed bare MIRROR — freshness is bounded by the last sync (the
  // mirror can't see the remote's unpushed/un-synced commits), so even a 🟢 fresh gets a caveat.
  // The CALLER resolves this (resolveWorkspaceMirror) — this module stays DB-free.
  mirror: { lastSyncedAt: string | null } | null = null,
): Promise<{ freshness: Freshness | { state: 'folder' }; freshnessNote: string; commitsSinceAnchor: number | null }> {
  // Reuse the batched path with a single item so detail + list compute freshness the
  // SAME way and share git spawns (isGitRepo/rev-parse run once) — instead of a separate
  // computeFreshness() + commitsSince() pair that re-spawns those. `ref` = the tip to
  // measure against (a branch ref when the bucket pins one; HEAD otherwise).
  const res = isGuideNode(node)
    ? (await computeFreshnessBatch(repoPath, [{ anchor: node.anchorCommit as string, keyFiles: keyFilePaths(node) }], ref))[0]
    : null;
  const fresh = res ? res.freshness : null;
  const note = fresh
    ? freshnessNote(fresh)
    : node.kind === 'folder'
      ? folderNote()
      : freshnessNote({ state: 'no_repo' });
  // The branch basis is surfaced ONLY when git actually compared the anchor to the branch tip
  // (fresh/drift/diverged). no_repo (tip/branch unresolvable) and bad_anchor (anchor absent) did
  // NOT measure against the branch, so "(기준 브랜치=…)" there would contradict the note.
  // 판정 불가(unknown · #2211 M4)도 재다가 못 끝냈다 — 기준 브랜치 · 미러 꼬리를 붙이면 "그 기준으로 잰 답"처럼 읽힌다.
  const measuredVsTip = !!fresh && fresh.state !== 'no_repo' && fresh.state !== 'bad_anchor' && fresh.state !== FRESHNESS_UNKNOWN;
  let composedNote = note;
  if (measuredVsTip && branch) composedNote += tr` (기준 브랜치=${branch})`;
  // Mirror caveat — only when we actually measured against the tip (a no_repo/bad_anchor read never
  // touched the mirror). This is what stops a 🟢 fresh on a remote workspace from being misread as
  // "accurate vs the real branch" when the mirror itself may lag (unpushed/un-synced commits).
  if (measuredVsTip && mirror) {
    const synced = mirror.lastSyncedAt ? mirror.lastSyncedAt.slice(0, 16).replace('T', ' ') : tr`아직 없음`;
    composedNote += tr` · 🔭 미러 기준(마지막 동기화 ${synced}) — 원격의 미push/미sync 커밋은 안 보임, 최신은 동기화 후 재확인.`;
  }
  return {
    freshness: fresh ?? { state: node.kind === 'folder' ? 'folder' : 'no_repo' },
    freshnessNote: composedNote,
    commitsSinceAnchor: res ? res.commitsSince : null,
  };
}

// Verification freshness → human note. Same 3-state machine as freshnessNote, but framed as "has the
// map moved since it was VERIFIED (verified_at)" — pairs the maintainer's confirmation with git so a
// stale confirmation can't masquerade as current. `f.anchor` here is the verified_at commit.
export function verificationNote(f: Freshness): string {
  switch (f.state) {
    case 'fresh':
      return tr`✅ 검증(${f.anchor.slice(0, 10)}) 이후 key_files 변화 없음 — 지도 신뢰 가능.`;
    case 'drift':
      return tr`⚠️ 검증(${f.anchor.slice(0, 10)}) 이후 key_files ${f.changed.length}개 변경: ${f.changed.join(', ')} — 재검증 필요.`;
    case 'moved':
      return tr`⚠️ 검증(${f.anchor.slice(0, 10)}) 이후 감시 경로 ${f.missing.length}개 이동/삭제: ${f.missing.join(', ')} — 지도+검증 갱신 필요.`;
    case 'diverged':
      return tr`⚠️ 검증 커밋(${f.anchor.slice(0, 10)})이 현재 히스토리에 없음(롤백/브랜치전환/rewrite 추정) — 재검증 필요.`;
    case 'bad_anchor':
      return tr`⚠️ 검증 커밋(${f.anchor.slice(0, 10)})이 repo에서 확인되지 않음 — 재검증 필요.`;
    case 'no_repo':
      return tr`검증 신선도를 계산할 수 없음(repo 접근 불가).`;
    case FRESHNESS_UNKNOWN:
      return tr`⚪ 검증 신선도 판정 불가 — git ${f.reason === FRESHNESS_UNKNOWN_REASONS.timeout ? tr`시간 초과` : tr`실패`}로 검증(${f.anchor.slice(0, 10)}) 이후 변화를 재지 못함(신뢰 표시 아님). 잠시 뒤 다시 조회.`;
  }
}

// Verification bundle for the DETAIL surface. verified_at is the commit a maintainer confirmed the map
// at; reuse the SAME freshness engine (computeFreshnessBatch, single item) with verified_at as the
// baseline → "how far has the map moved since it was verified". null when unverified (no verified_at).
// DB-free: the caller passes node (in-memory) + repoPath, mirroring detailFreshness.
export async function detailVerification(
  node: GuideNode,
  repoPath: string | null,
  ref = 'HEAD',
): Promise<{ verifiedBy: string | null; verifiedAt: string | null; verification: Freshness | null; verificationNote: string | null }> {
  const verifiedAt = node.verifiedAt ?? null;
  if (!verifiedAt || !isGuideNode(node)) {
    return { verifiedBy: null, verifiedAt: null, verification: null, verificationNote: null };
  }
  const v = (await computeFreshnessBatch(repoPath, [{ anchor: verifiedAt, keyFiles: keyFilePaths(node) }], ref))[0].freshness;
  return { verifiedBy: node.verifiedBy ?? null, verifiedAt, verification: v, verificationNote: verificationNote(v) };
}

// LIST freshness (node + its precomputed batch result). Folders / rows with no batch entry
// collapse to a bare state string, matching the per-item detail fallback.
export function listFreshness(
  node: GuideNode,
  res: FreshnessBatchResult | undefined,
): { state: string; changedCount: number | undefined; missingCount: number | undefined; commitsSinceAnchor: number | null } {
  const f = res ? res.freshness : null;
  return {
    state: f ? f.state : node.kind === 'folder' ? 'folder' : 'no_repo',
    changedCount: f && f.state === 'drift' ? f.changed.length : undefined,
    missingCount: f && f.state === 'moved' ? f.missing.length : undefined,
    commitsSinceAnchor: res ? res.commitsSince : null,
  };
}
