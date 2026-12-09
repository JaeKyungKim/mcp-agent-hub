import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import WorkspaceCardList from '../explorer/WorkspaceCardList';
import GuideTree, { type GuideMeta } from './GuideTree';
import GuideView from './GuideView';
import GuideProjectList from './GuideProjectList';
import RepoManager from './RepoManager';
import { ALL_PROJECTS, projectKey, type ProjectMeta } from './projectScope';
import { failReason } from './guideSync';
import { fmtDateTime } from '../../i18n/format';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';

// Workspaces → Project → 2-pane (left path tree + right detail). Both the guide list and the
// project list are fetched per workspace; the project layer (from GET .../projects) shows
// every project even before it has guides, and the tree is derived client-side from the
// guides. Matches the hub's 3-layer model (Workspace → Project → Agent).
type RepoBucket = { project: string; remoteUrl: string; branch: string; lastHead: string | null; lastSyncedAt: string | null };
type RepoStatus = {
  registered: boolean;
  syncable: boolean;
  colocated: boolean;
  hasRepo: boolean;
  remoteUrl: string | null;
  lastSyncedAt: string | null;
  lastHead: string | null;
  repos?: RepoBucket[];
};
type SyncState = { loading: boolean; msg: string | null; tone: 'change' | 'same' | 'err' };

export default function GuidesPage() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null); // null = project not picked yet
  const [selected, setSelected] = useState<string | null>(null); // selected featureKey
  const [refreshKey, setRefreshKey] = useState(0); // bump to re-fetch guides (freshness) after a sync
  const [showRepo, setShowRepo] = useState(false); // repo-management panel toggle

  // keyed by workspaceId (avoids a synchronous setState in the effect)
  const [loaded, setLoaded] = useState<{
    ws: string | null;
    guides: GuideMeta[] | null;
    projects: ProjectMeta[] | null;
    error: string | null;
  }>({ ws: null, guides: null, projects: null, error: null });

  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    Promise.all([
      axios.get<{ data: GuideMeta[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guides`),
      axios.get<{ data: ProjectMeta[] }>(`/api/workspaces/${encodeURIComponent(workspaceId)}/projects`),
    ])
      .then(([g, p]) => {
        if (!cancelled) setLoaded({ ws: workspaceId, guides: g.data.data, projects: p.data.data, error: null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ ws: workspaceId, guides: null, projects: null, error: t().guides.page.loadFail });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, refreshKey]);

  // mirror/sync status for the current workspace (drives the 동기화 button). Keyed by ws (like
  // `loaded`) so we never setState synchronously in the effect body — a stale ws is filtered on read.
  const [repo, setRepo] = useState<{ ws: string | null; status: RepoStatus | null }>({ ws: null, status: null });
  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    axios
      .get<RepoStatus>(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo`)
      .then((r) => {
        if (!cancelled) setRepo({ ws: workspaceId, status: r.data });
      })
      .catch(() => {
        if (!cancelled) setRepo({ ws: workspaceId, status: null });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, refreshKey]);
  const repoStatus = repo.ws === workspaceId ? repo.status : null;

  // manual sync: fetch the hub mirror, then report whether anything changed (변경 있음/없음).
  const [sync, setSync] = useState<SyncState>({ loading: false, msg: null, tone: 'same' });
  const L = t().guides.page;
  const handleSync = async () => {
    if (!workspaceId) return;
    setSync({ loading: true, msg: L.syncing, tone: 'same' });
    try {
      const { data } = await axios.post(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo/sync`);
      if (data.syncable === false) {
        setSync({ loading: false, msg: data.reason ?? L.notSyncable, tone: 'same' });
      } else if (data.changed) {
        const detail =
          data.action === 'cloned' ? L.initialClone : L.newCommits(data.newCommits ?? 0, data.previousHead, data.head);
        setSync({ loading: false, msg: L.changed(detail), tone: 'change' });
        setRefreshKey((k) => k + 1); // reload guides so freshness badges reflect the new HEAD
      } else {
        setSync({ loading: false, msg: L.unchanged, tone: 'same' });
      }
    } catch (e) {
      // 동기화 실패 = 502 { ok:false, error } — axios 가 던진다(옛 try 의 data.ok === false 갈래는 닿지 않았다) · 사유가 있으면 보인다(guideSync.ts)
      const why = failReason(e);
      setSync({ loading: false, msg: why ? L.failed(why) : L.syncRequestFailed, tone: 'err' });
    }
  };

  const guides = loaded.ws === workspaceId ? loaded.guides : null;
  const projects = loaded.ws === workspaceId ? loaded.projects : null;
  const error = loaded.ws === workspaceId ? loaded.error : null;

  // guides scoped to the picked project ("전체" = all, else a specific project)
  const projectGuides = useMemo(() => {
    if (!guides) return null;
    if (!projectId || projectId === ALL_PROJECTS) return guides;
    return guides.filter((g) => projectKey(g) === projectId);
  }, [guides, projectId]);

  // direct children of the selected node (overview auto child list), within the project scope
  const children = useMemo(() => {
    if (!selected || !projectGuides) return [];
    const prefix = `${selected}/`;
    return projectGuides.filter((g) => g.featureKey.startsWith(prefix) && !g.featureKey.slice(prefix.length).includes('/'));
  }, [selected, projectGuides]);

  const pickWorkspace = (ws: string) => {
    setWorkspaceId(ws);
    setProjectId(null);
    setSelected(null);
    setSync({ loading: false, msg: null, tone: 'same' });
  };
  const pickProject = (proj: string) => {
    setProjectId(proj);
    setSelected(null);
  };

  const projectLabel = projectId === ALL_PROJECTS ? L.allProjects : projectId;

  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      {/* breadcrumb: Workspaces / ws / project / selected */}
      <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-700 text-xs flex-shrink-0">
        <button
          className="text-gray-400 hover:text-white"
          onClick={() => {
            setWorkspaceId(null);
            setProjectId(null);
            setSelected(null);
          }}
        >
          Workspaces
        </button>
        {workspaceId && (
          <>
            <span className="text-gray-600">/</span>
            <button
              className="text-gray-400 hover:text-white"
              onClick={() => {
                setProjectId(null);
                setSelected(null);
              }}
            >
              {workspaceId}
            </button>
          </>
        )}
        {workspaceId && projectId && (
          <>
            <span className="text-gray-600">/</span>
            <button className="text-gray-400 hover:text-white font-mono" onClick={() => setSelected(null)}>
              {projectLabel}
            </button>
          </>
        )}
        {selected && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium font-mono truncate">{selected}</span>
          </>
        )}
        {workspaceId && (
          <div className="ml-auto flex items-center gap-2 pl-2">
            {sync.msg && (
              <span className={sync.tone === 'change' ? 'text-amber-300' : sync.tone === 'err' ? 'text-red-400' : 'text-gray-400'}>
                {sync.msg}
              </span>
            )}
            {repoStatus?.syncable ? (
              <button
                onClick={handleSync}
                disabled={sync.loading}
                title={
                  repoStatus.lastSyncedAt
                    ? L.lastSynced(fmtDateTime(repoStatus.lastSyncedAt))
                    : L.syncTitle
                }
                className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white"
              >
                {sync.loading ? L.syncing : L.syncButton}
              </button>
            ) : repoStatus?.colocated ? (
              <span className="text-[10px] text-gray-500" title={L.colocatedTitle}>
                {L.colocated}
              </span>
            ) : null}
            <button
              onClick={() => setShowRepo((v) => !v)}
              title={L.repoToggleTitle}
              className={`px-2 py-0.5 rounded text-white ${showRepo ? 'bg-gray-600' : 'bg-gray-700 hover:bg-gray-600'}`}
            >
              ⚙ repo
            </button>
          </div>
        )}
      </div>

      {workspaceId && showRepo && (
        <RepoManager workspaceId={workspaceId} repos={repoStatus?.repos ?? []} onChanged={() => setRefreshKey((k) => k + 1)} />
      )}

      <div className="flex-1 min-h-0">
        {!workspaceId ? (
          <div className="h-full overflow-auto">
            <WorkspaceCardList onSelect={pickWorkspace} />
          </div>
        ) : error ? (
          <div className="p-3 text-xs text-red-400">{error}</div>
        ) : !guides || !projects ? (
          <div className="p-3 text-xs text-gray-500">{L.loading}</div>
        ) : projects.length === 0 && guides.length === 0 ? (
          <div className="p-6 text-[11px] text-gray-500">
            {rich(L.noProjects, { tool: <code className="text-amber-300">register_agent</code> })}
          </div>
        ) : !projectId ? (
          // project picker (Workspace → Project) — all projects, guide-less ones included
          <div className="h-full overflow-auto">
            <GuideProjectList projects={projects} guides={guides} onSelect={pickProject} />
          </div>
        ) : (
          // Project → 2-pane tree + detail (scoped to the project)
          <div className="flex h-full min-h-0">
            <aside className="w-64 flex-shrink-0 border-r border-gray-700 bg-gray-900/50 min-h-0">
              {projectGuides && projectGuides.length > 0 ? (
                <GuideTree guides={projectGuides} selected={selected} onSelect={setSelected} />
              ) : (
                <div className="p-3 text-[11px] text-gray-500">
                  {rich(L.noGuides, { tool: <code className="text-amber-300">set_feature_guide</code> })}
                </div>
              )}
            </aside>
            <main className="flex-1 min-h-0 overflow-auto">
              {selected ? (
                <GuideView workspaceId={workspaceId} featureKey={selected} childGuides={children} onSelect={setSelected} refreshKey={refreshKey} />
              ) : (
                <div className="p-8 text-sm text-gray-600">{L.pickGuide}</div>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}
