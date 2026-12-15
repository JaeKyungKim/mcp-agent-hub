import type { FastifyInstance } from 'fastify';
import { db } from '../../db';
import { workspaces } from '../../db/schema';
import { eq } from 'drizzle-orm';
import {
  resolveWorkspaceRepo,
  resolveWorkspaceRepoRef,
  resolveWorkspaceMirror,
  getRegisteredRepo,
  listWorkspaceRepos,
  ensureCloneAndFetch,
  registerRepo,
  setRepoBranch,
  pinRegisteredBranch,
  mirrorHasBranch,
  listMirrorBranches,
  looksLikeGitUrl,
  protocolRefusal,
} from '../../feature-guides/repo-registry';
import {
  getWorkspaceNodes,
  buildPathMap,
  resolvePathToNode,
  resolveRelated,
  parseJsonArray,
  isGuideNode,
  type KeyFile,
} from '../../feature-guides/nodes';
import { detailFreshness, detailVerification, listFreshness, listFreshnessById } from '../../feature-guides/guide-view';
import { tr } from '../../i18n';

// Read-only REST surface for the hub-ui "Guides" tab. Writes stay on the MCP side
// (set/move/delete_feature_guide). The storage is the (c) 위키모델 node model (stable
// id + parent_id), but the WIRE FORMAT stays PATH-based: the list returns one entry per
// *guide* node keyed by its DERIVED path (folders are structural — the client tree
// synthesizes them from guide paths, exactly as the shipped v1). So the tree/freshness/
// prefix UI is unchanged; the only new surface is `related` on the detail (id links
// rendered by current path → they survive moves). Freshness is NOT stored — it is
// computed per request from git via the shared src/git/freshness.ts.

export function registerFeatureGuideRoutes(app: FastifyInstance) {
  // ─── GET /workspaces/:ws/feature-guide-repo → mirror / sync status ──
  // Drives the UI's "동기화" button: only a registered remote (mirror-backed) workspace is
  // syncable; a co-located repo (mcp_hub, env) is always live so there is nothing to fetch.
  // Distinct path ("feature-guide-repo") so it never collides with the /feature-guides/* wildcard.
  app.get<{ Params: { ws: string } }>('/workspaces/:ws/feature-guide-repo', async (req) => {
    const ws = req.params.ws;
    const row = getRegisteredRepo(ws); // default bucket (project='') — drives the header sync button
    const repoPath = await resolveWorkspaceRepo(ws);
    return {
      workspace: ws,
      registered: !!row,
      syncable: !!row, // only a registered remote mirror can be fetched
      colocated: !row && !!repoPath, // co-located / env repo → always live, nothing to fetch
      hasRepo: !!repoPath,
      remoteUrl: row?.remoteUrl ?? null,
      lastSyncedAt: row?.lastSyncedAt ?? null,
      lastHead: row?.lastHead ?? null,
      // ALL registered buckets for the repo-management panel (default bucket first).
      repos: listWorkspaceRepos(ws).map((r) => ({
        project: r.project,
        remoteUrl: r.remoteUrl,
        branch: r.branch ?? '', // '' = 미러 기본 HEAD 기준
        lastHead: r.lastHead ?? null,
        lastSyncedAt: r.lastSyncedAt ?? null,
      })),
    };
  });

  // ─── GET /workspaces/:ws/feature-guide-repo/branches?project= → mirror branch pick-list ──
  // Read-only: enumerates the bucket mirror's refs/heads/* so the UI offers a branch DROPDOWN
  // instead of free-text (no typo → the PATCH 400 path becomes unreachable from the UI). Ungated
  // like the other GET repo reads. current = the pinned branch ('' = mirror default HEAD).
  app.get<{ Params: { ws: string }; Querystring: { project?: string } }>(
    '/workspaces/:ws/feature-guide-repo/branches',
    async (req) => {
      const ws = req.params.ws;
      const project = (req.query?.project ?? '').trim();
      const row = getRegisteredRepo(ws, project);
      return {
        workspace: ws,
        project,
        registered: !!row,
        current: row?.branch ?? '',
        branches: await listMirrorBranches(ws, project),
      };
    },
  );

  // ─── POST /workspaces/:ws/feature-guide-repo → register / change a (ws,project) repo URL ──
  // WRITE surface for the hub-ui repo-management panel. Gated by the human login session (REST gate
  // src/auth/gate.ts — the old HUB_TOKEN key gate was removed in login stage 3 ② B) because — unlike sync (re-fetch of an ALREADY-registered repo) —
  // this accepts an ARBITRARY URL the hub will bare --mirror clone (no checkout / no code exec, but
  // a wider surface than sync). Shares the upsert+clone path with the MCP register_feature_guide_repo
  // tool via repo-registry helpers so both BEHAVE identically — but they do NOT gate identically: the
  // MCP twin is open (agent self-service — every live registration used it). Owner decision 2026-10-10
  // (ⓐ): the target grade for both is `member` (src/auth/access.ts); this token check stays until the
  // auth bundle replaces it with a membership check.
  app.post<{ Params: { ws: string }; Body: { remoteUrl?: string; project?: string; branch?: string } }>(
    '/workspaces/:ws/feature-guide-repo',
    async (req, reply) => {
      const ws = req.params.ws;
      const wsRow = db.select().from(workspaces).where(eq(workspaces.id, ws)).get();
      if (!wsRow) {
        reply.status(404);
        return { ok: false, error: `workspace ${ws} not found` };
      }
      const url = (req.body?.remoteUrl ?? '').trim();
      if (!looksLikeGitUrl(url)) {
        reply.status(400);
        return {
          ok: false,
          error:
            tr`remoteUrl 은 https:// · ssh:// · git:// · user@host:path(scp 꼴)만 받습니다 — 평문 http · file:// · 로컬 · UNC 경로 · 맨 앞 \`-\` 는 받지 않습니다 (예: https://host/org/repo.git, git@host:org/repo.git).`,
        };
      }
      const off = protocolRefusal(url); // ② 공개 기본 = https 만(MCP 쌍둥이와 같은 검사)
      if (off) {
        reply.status(400);
        return { ok: false, code: 'remote_protocol_disabled', error: off };
      }
      const project = (req.body?.project ?? '').trim();
      // ① 덮어쓰기 — 여기는 사람(대시보드 · 세션 관문)이라 다른 주소로 바꿀 수 있다(에이전트끼리의 덮어쓰기를 푸는 길 · repo-registry.ts
      // overwriteRefusal 은 MCP 입구만) · 처음 등록한 에이전트(registered_by)는 그대로 둔다. ③ 첫 복제가 상한을 넘으면 등록을 되돌린다.
      const sync = await registerRepo(ws, project, url); // URL change ⇒ localPath nulled; ensureCloneAndFetch re-clones on origin mismatch
      // optional freshness branch — the same rule as the MCP twin (pinRegisteredBranch): it stays with a registration whose first clone failed.
      // Absent branch ⇒ keep default HEAD + surface a warning (don't silently pin a bad ref).
      const branch = (req.body?.branch ?? '').trim();
      const pinned = await pinRegisteredBranch(ws, project, branch, sync);
      const branchApplied = pinned === 'set';
      const branchWarning = pinned === 'missing' ? tr`브랜치 '${branch}'가 미러에 없어 freshness 브랜치는 미설정(기본 HEAD 유지).` : undefined;
      if (!sync.ok) {
        reply.status(sync.code === 'repo_too_large' ? 422 : 502); // 상한 = 허브 정책(서버 오류가 아니다 — error 로그에 안 남게)
        return {
          ok: false,
          workspace: ws,
          project,
          remoteUrl: url,
          registered: !sync.reverted,
          branch: branchApplied ? branch : '',
          branchWarning,
          error: sync.error,
          ...(sync.code ? { code: sync.code } : {}),
        };
      }
      return {
        ok: true,
        workspace: ws,
        project,
        remoteUrl: url,
        registered: true,
        branch: branchApplied ? branch : '',
        branchWarning,
        action: sync.action,
        head: sync.head ?? null,
        previousHead: sync.previousHead ?? null,
        changed: !!sync.changed,
        newCommits: sync.newCommits ?? 0,
      };
    },
  );

  // ─── PATCH /workspaces/:ws/feature-guide-repo/branch → set a bucket's freshness branch ──
  // Re-registration-FREE branch switch: the bare --mirror already holds every branch, so this is a
  // single column UPDATE (no clone/fetch, 0 extra git beyond the one existence check). Session-
  // gated like register — it changes how freshness is computed for everyone reading this bucket.
  // '' branch restores the mirror-default HEAD basis.
  app.patch<{ Params: { ws: string }; Body: { project?: string; branch?: string } }>(
    '/workspaces/:ws/feature-guide-repo/branch',
    async (req, reply) => {
      const ws = req.params.ws;
      const project = (req.body?.project ?? '').trim();
      const branch = (req.body?.branch ?? '').trim();
      // a non-empty branch must exist in the mirror (reject typos up front). null = no local mirror
      // yet ⇒ accept without proof (read-time shows no_repo until it appears/syncs).
      if (branch && (await mirrorHasBranch(ws, project, branch)) === false) {
        reply.status(400);
        return { ok: false, error: tr`미러에 브랜치 '${branch}'가 없습니다. 이름을 확인하거나 먼저 동기화(sync)하세요.` };
      }
      const r = setRepoBranch(ws, project, branch);
      if (!r.ok) {
        reply.status(404);
        return { ok: false, error: r.error };
      }
      return { ok: true, workspace: ws, project: r.project, branch, basis: branch ? `refs/heads/${branch}` : tr`HEAD(미러 기본)` };
    },
  );

  // ─── POST /workspaces/:ws/feature-guide-repo/sync → fetch the hub mirror + report change ──
  // A WRITE surface (like POST /images): runs the git fetch, then answers whether HEAD moved
  // (변경 있음/없음). Only registered remotes are syncable — this can only re-fetch a repo that
  // an agent already registered (no arbitrary-URL fetch), a LAN-trust write like POST /images.
  app.post<{ Params: { ws: string }; Body: { project?: string } }>('/workspaces/:ws/feature-guide-repo/sync', async (req, reply) => {
    const ws = req.params.ws;
    const project = (req.body?.project ?? '').trim(); // '' = 워크스페이스 기본 bucket (기존 헤더 버튼 호환)
    if (!getRegisteredRepo(ws, project)) {
      const repoPath = await resolveWorkspaceRepo(ws, project);
      return {
        workspace: ws,
        project,
        syncable: false,
        colocated: !!repoPath,
        reason: repoPath
          ? tr`이 워크스페이스는 허브와 동거한 로컬 repo라 항상 라이브입니다 — 동기화(fetch) 대상이 아닙니다.`
          : project
            ? tr`이 워크스페이스(project=${project})에 등록된 repo가 없습니다.`
            : tr`이 워크스페이스에 등록된 repo가 없습니다. 에이전트가 register_feature_guide_repo로 먼저 등록해야 합니다.`,
      };
    }
    const r = await ensureCloneAndFetch(ws, project);
    if (!r.ok) {
      reply.status(r.code === 'repo_too_large' ? 422 : 502);
      return { workspace: ws, project, syncable: true, ok: false, error: r.error, ...(r.code ? { code: r.code } : {}) };
    }
    return {
      workspace: ws,
      project,
      syncable: true,
      ok: true,
      action: r.action,
      changed: !!r.changed,
      previousHead: r.previousHead ?? null,
      head: r.head ?? null,
      newCommits: r.newCommits ?? 0,
    };
  });

  // ─── GET /workspaces/:ws/feature-guides → { data: [meta + freshness] } ──
  // Guide nodes only, keyed by derived path — same shape the v1 tree consumes
  // (folders are synthesized client-side from these paths). Newest-updated first.
  app.get<{ Params: { ws: string } }>('/workspaces/:ws/feature-guides', async (req) => {
    const ws = req.params.ws;
    const rows = getWorkspaceNodes(ws);
    const pm = buildPathMap(rows);
    const guideRows = rows.filter(isGuideNode);
    // 저장소별로 묶어 묶음마다 git 한 번(큰 트리가 Windows 에서 ~15초 걸리던 가이드별 git 띄우기를 접는다) — MCP
    // list_feature_guides 와 같은 함수(src/feature-guides/guide-view.ts listFreshnessById)
    const freshById = await listFreshnessById(guideRows, (project) => resolveWorkspaceRepoRef(ws, project));
    const data = guideRows
      .map((r) => {
        const lf = listFreshness(r, freshById.get(r.id));
        return {
          featureKey: pm.get(r.id) ?? r.slug,
          project: r.project,
          summary: r.summary,
          verified: r.verified === 1,
          keyFilesCount: parseJsonArray<KeyFile>(r.keyFiles).length,
          anchorCommit: r.anchorCommit,
          authorAgentId: r.authorAgentId,
          updatedAt: r.updatedAt,
          freshness: lf.state,
          changedCount: lf.changedCount,
          missingCount: lf.missingCount,
          commitsSinceAnchor: lf.commitsSinceAnchor,
        };
      })
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    return { data };
  });

  // ─── GET /workspaces/:ws/feature-guides/*  → full guide + freshness + related ──
  // Wildcard captures nested paths ("report/blocks"). related = this guide's outgoing
  // links, resolved from stored node ids to CURRENT paths (survive target moves).
  app.get<{ Params: { ws: string; '*': string } }>(
    '/workspaces/:ws/feature-guides/*',
    async (req, reply) => {
      const ws = req.params.ws;
      const key = req.params['*'];
      const node = resolvePathToNode(ws, key);
      if (!node) {
        reply.status(404);
        return { error: `feature guide '${key}' not found in ${ws}` };
      }
      const rows = getWorkspaceNodes(ws);
      const pm = buildPathMap(rows);
      const keyFiles = parseJsonArray<KeyFile>(node.keyFiles);
      const { repoPath, ref, branch } = await resolveWorkspaceRepoRef(ws, node.project ?? ''); // node's project → repo bucket + freshness ref
      const mirror = resolveWorkspaceMirror(ws, node.project ?? ''); // non-null for remote (mirror) ws → freshness-basis caveat
      // folder / anchor 없는 노드는 git freshness를 계산하지 않는다 — MCP guideDetail과 동일한
      // 계산을 guide-view.detailFreshness가 공유(가드 없으면 folder가 'bad_anchor'로 오배너).
      const [fv, vv] = await Promise.all([
        detailFreshness(node, repoPath, ref, branch, mirror),
        detailVerification(node, repoPath, ref), // verified_at 기준 "검증 신선도"(E 강화안)
      ]);
      const related = resolveRelated(rows, parseJsonArray<string>(node.related))
        .filter((l) => l.exists)
        .map((l) => ({ featureKey: l.path, title: l.title, summary: l.summary, kind: l.kind }));
      return {
        workspaceId: node.workspaceId,
        featureKey: pm.get(node.id) ?? node.slug,
        id: node.id,
        parentId: node.parentId,
        kind: node.kind,
        title: node.title,
        project: node.project,
        summary: node.summary,
        entryPoints: parseJsonArray<string>(node.entryPoints),
        keyFiles,
        extendHere: node.extendHere,
        gotchas: parseJsonArray<string>(node.gotchas),
        gates: node.gates,
        anchorCommit: node.anchorCommit,
        authorAgentId: node.authorAgentId,
        verified: node.verified === 1,
        verifiedBy: vv.verifiedBy,
        verifiedAt: vv.verifiedAt,
        verification: vv.verification, // verified_at 대비 freshness (null=미검증)
        verificationNote: vv.verificationNote,
        updatedAt: node.updatedAt,
        related,
        freshness: fv.freshness,
        freshnessNote: fv.freshnessNote,
        commitsSinceAnchor: fv.commitsSinceAnchor,
      };
    },
  );
}
