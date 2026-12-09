// Feature Guide — 기능별 코드맵/온보딩 기록 (위키모델: 안정 ID 노드 기반).
//
// 목적: 신규 세션이 "기능 A를 고쳐줘"를 받았을 때 소스·디렉토리·수정지점을 매번
// 재분석하지 않도록, 메인 기능별로 "어디를 보고 어디를 고치는지 + 함정"을 남긴다.
//
// (c) 위키모델: 사람/에이전트는 경로("report/blocks")로 보고 입력하지만, 시스템은 안정
// ID 노드(id·parent_id·slug)로 저장한다. 경로는 parent 체인에서 파생(저장 안 함) — 그래서
//   • 이동 = reparent(parent_id만 변경) → id·링크 불변, 경로만 새로 파생됨.
//   • 링크(related) = node id로 저장 → 대상이 이동해도 안 깨지고 현재 경로로 렌더.
//   • 입력 인터페이스는 여전히 경로 — set(feature_key="report/blocks")이면 서버가 중간
//     세그먼트를 folder 노드로 자동생성하고 리프에 id를 발급한다. 경험은 안 바뀐다.
//
// 신뢰 모델(불변): freshness를 저장하지 않고 read-time에 git으로 계산(anchor_commit vs HEAD,
// merge-base 3-state)한다. git repo에 접근 못 하면 content는 주되 "맹신 금지" 신호를 붙인다.
// 쓰기는 repo·anchor 실재를 요구하는 하드 게이트. 열람 범위 = workspace(cross-project open).
//
// ── 이 디렉토리의 구성 (툴 8종을 하는 일로 나눔) ──────────────────────────────
//   _shared.ts   이 파일 — provenance + **쓰기 하드 게이트**(set·anchor·verify 공유)
//   write.ts     set_feature_guide            (콘텐츠 전체 대체 · 검증 리셋)
//   patch.ts     set_feature_guide_anchor · verify_feature_guide · link_feature_guide
//                → 전부 **한 축만** 패치한다(콘텐츠 불변). 나눈 기준이 이것이다.
//   read.ts      get_feature_guide · list_feature_guides (+ guideDetail 직렬화)
//   structure.ts move_feature_guide · delete_feature_guide (노드 위치·존재)
//
// ⚠️ 새 툴을 더하면 `src/tools/registry.ts` 의 TOOL_REGISTRARS 에 넣어야 하고,
//    `test/tool-set.test.ts` 의 고정 목록도 함께 고쳐야 한다(안 고치면 거기서 빨개진다 —
//    그게 의도다: 툴이 조용히 늘거나 사라지지 않는다).
import { db } from '../../db';
import { agents, featureGuides } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { isGitRepo, commitExists } from '../../git/freshness';
import {
  resolveWorkspaceRepo,
  resolveRegisteredRepo,
  ensureCloneAndFetch,
} from '../../feature-guides/repo-registry';
import { err } from '../_response';
import { tr } from '../../i18n';

export type GuidePatch = Partial<typeof featureGuides.$inferInsert>;

// project/author provenance from the writing agent (like reports).
export function provenance(fromAgentId?: string): { project: string | null; authorId: string | null } {
  if (!fromAgentId) return { project: null, authorId: null };
  const a = db.select().from(agents).where(eq(agents.id, fromAgentId)).get();
  return a ? { project: a.projectId ?? null, authorId: fromAgentId } : { project: null, authorId: null };
}

// 쓰기 하드 게이트(공유): (1) repo 접근 가능(등록 원격이면 auto-clone) + (2) anchor_commit이 그 repo에
// 실재(등록 원격이면 미러 stale일 때 auto-fetch 1회 후 재확인). set_feature_guide와
// set_feature_guide_anchor가 **한 게이트**를 공유하도록 추출 — 보안 관련 게이트를 두 곳에 복사해
// 두면 한쪽만 강화될 때 조용히 갈라진다(re-anchor가 set보다 약해질 위험). proj = 가이드 project의
// repo bucket(freshness가 읽는 것과 동일 repo)이어야 한다.
export type GateResult =
  | { ok: true; repoPath: string; reg: ReturnType<typeof resolveRegisteredRepo> }
  | { ok: false; error: ReturnType<typeof err> };
export async function assertRepoAndAnchor(workspace: string, proj: string, anchorCommit: string): Promise<GateResult> {
  // Hard gate 1 — repo must be reachable (registered-but-not-cloned remote is auto-cloned).
  const reg = resolveRegisteredRepo(workspace, proj);
  let repoPath = await resolveWorkspaceRepo(workspace, proj);
  if ((!repoPath || !(await isGitRepo(repoPath))) && reg) {
    await ensureCloneAndFetch(workspace, reg.project); // auto-clone the registered remote
    repoPath = await resolveWorkspaceRepo(workspace, proj);
  }
  if (!repoPath || !(await isGitRepo(repoPath))) {
    return {
      ok: false,
      error: err(
        'repo_unreachable',
        tr`git repo에 접근할 수 없습니다 — 이 워크스페이스(${workspace})는 허브 호스트에 repo가 없어 freshness를 검증할 수 없습니다. (원격 워크스페이스면 register_feature_guide_repo로 repo를 먼저 등록하세요)`,
        { gate: 'no_repo', workspace },
      ),
    };
  }
  // Hard gate 2 — the anchor must exist. Registered remote + missing hash ⇒ mirror likely stale ⇒
  // AUTO-FETCH once and re-check (self-heal: the flow collapses to "push → set_feature_guide[_anchor]").
  if (!(await commitExists(repoPath, anchorCommit))) {
    if (reg) {
      const patched = await ensureCloneAndFetch(workspace, reg.project); // auto-patch
      if (!patched.ok) {
        return {
          ok: false,
          error: err(
            'anchor_unreachable',
            tr`anchor_commit(${anchorCommit})을 못 찾아 자동 fetch를 시도했으나 실패했습니다: ${patched.error}`,
            { gate: 'bad_anchor', anchor: anchorCommit, auto_patch: 'failed' },
          ),
        };
      }
    }
    if (!(await commitExists(repoPath, anchorCommit))) {
      return {
        ok: false,
        error: err(
          'anchor_unreachable',
          tr`anchor_commit(${anchorCommit})이 repo에서 확인되지 않습니다 — ${reg ? tr`자동 fetch 후에도 없습니다. push 됐는지 확인하세요` : tr`오타이거나 push되지 않았을 수 있습니다. git rev-parse HEAD 값을 push된 상태로 넣으세요`}.`,
          { gate: 'bad_anchor', anchor: anchorCommit, ...(reg ? { auto_patch: 'fetched_but_absent' } : {}) },
        ),
      };
    }
  }
  return { ok: true, repoPath, reg };
}
