import { useState } from 'react';
import axios from 'axios';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';
import { failReason, keptRegistration } from './guideSync';

// hub-ui repo-management panel (Guides tab). Lets a maintainer register/change the git repo that a
// (workspace, project) bucket mirrors, and sync each bucket. Writes hit
// POST /workspaces/:ws/feature-guide-repo behind the human-login session gate (the old HUB_TOKEN
// key field was removed in login stage 3 ② B — the dashboard login is the permission). The
// rest of the dashboard stays read-only; this is the one repo-admin surface, deliberately gated
// because register clones an ARBITRARY URL (bare mirror, no checkout / no code exec).
type Props = {
  workspaceId: string;
  repos: { project: string; remoteUrl: string; branch: string; lastHead: string | null; lastSyncedAt: string | null }[];
  onChanged: () => void; // bump the page refreshKey so guides + status re-fetch after a write
};

export default function RepoManager({ workspaceId, repos, onChanged }: Props) {
  const [project, setProject] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  // inline per-bucket branch editor. options = the mirror's branch pick-list (null = still loading).
  const [branchEdit, setBranchEdit] = useState<{ project: string; value: string; options: string[] | null } | null>(null);

  const L = t().guides.repo;

  const submit = async () => {
    const url = remoteUrl.trim();
    if (!url) {
      setMsg({ text: L.urlRequired, tone: 'err' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.post(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo`,
        { remoteUrl: url, project: project.trim(), branch: branch.trim() },
      );
      if (data.ok) {
        setMsg({
          text: L.registered(
            data.project || L.defaultProject,
            data.action === 'cloned' ? L.cloned : L.fetched,
            data.head || '',
            data.branch || '',
            data.branchWarning || '',
          ),
          tone: data.branchWarning ? 'err' : 'ok',
        });
        setRemoteUrl('');
        setBranch('');
        onChanged();
      } else {
        setMsg({ text: L.failed(data.error ?? L.unknown), tone: 'err' });
      }
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const errText = axios.isAxiosError(e) ? (e.response?.data as { error?: string })?.error : undefined;
      const kept = keptRegistration(e);
      const why = [errText ?? L.requestError, kept?.branchWarning].filter(Boolean).join(' · ');
      setMsg({
        text: status === 401 ? L.authFailedRight : L.failed(why),
        tone: 'err',
      });
      if (kept) onChanged(); // the row is there (with its branch) even though the clone failed
    } finally {
      setBusy(false);
    }
  };

  const syncBucket = async (proj: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.post(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo/sync`, { project: proj });
      if (data.syncable === false) {
        setMsg({ text: L.syncFailed(data.reason ?? L.unknown), tone: 'err' });
      } else if (data.changed) {
        setMsg({ text: L.syncChanged(proj || L.defaultProject, data.newCommits ?? 0, data.head), tone: 'ok' });
        onChanged();
      } else {
        setMsg({ text: L.syncSame(proj || L.defaultProject), tone: 'ok' });
      }
    } catch (e) {
      // 동기화 실패 = 502 { ok:false, error } — axios 가 던진다(옛 try 의 data.ok === false 갈래는 닿지 않았다) · 사유가 있으면 보인다(guideSync.ts)
      const why = failReason(e);
      setMsg({ text: why ? L.syncFailed(why) : L.syncRequestFailed, tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  // Re-registration-free freshness branch change (PATCH — column-only, no clone/fetch). '' = HEAD.
  const saveBranch = async (proj: string, value: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.patch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo/branch`,
        { project: proj, branch: value.trim() },
      );
      if (data.ok) {
        setMsg({ text: L.basisSaved(proj || L.defaultProject, data.basis), tone: 'ok' });
        setBranchEdit(null);
        onChanged();
      } else {
        setMsg({ text: L.failed(data.error ?? L.unknown), tone: 'err' });
      }
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const errText = axios.isAxiosError(e) ? (e.response?.data as { error?: string })?.error : undefined;
      setMsg({
        text: status === 401 ? L.authFailed : L.failed(errText ?? L.requestError),
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  // Open the inline editor for a bucket and lazily fetch the mirror's branch pick-list (dropdown).
  // The bare --mirror holds every branch, so the user picks from real branches (no free-text typo).
  const openBranchEdit = async (proj: string, current: string) => {
    setBranchEdit({ project: proj, value: current, options: null }); // null = loading
    try {
      const { data } = await axios.get(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guide-repo/branches`, { params: { project: proj } });
      const branches: string[] = Array.isArray(data.branches) ? data.branches : [];
      setBranchEdit((cur) => (cur && cur.project === proj ? { ...cur, options: branches } : cur));
    } catch {
      setBranchEdit((cur) => (cur && cur.project === proj ? { ...cur, options: [] } : cur));
    }
  };

  return (
    <div className="border-b border-gray-700 bg-gray-900/60 px-4 py-3 text-xs flex-shrink-0">
      <div className="font-semibold text-gray-200 mb-2">
        {L.title} <span className="text-gray-500 font-normal">{L.titleNote}</span>
      </div>

      {/* registered buckets + per-bucket sync/edit */}
      {repos.length > 0 ? (
        <div className="mb-3 space-y-1">
          {repos.map((r) => (
            <div key={r.project} className="flex items-center gap-2">
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-gray-800 text-amber-300 min-w-[92px] text-center">
                {r.project || L.defaultBucket}
              </span>
              <span className="font-mono text-gray-400 truncate flex-1" title={r.remoteUrl}>
                {r.remoteUrl}
              </span>
              {r.lastHead && <span className="font-mono text-gray-600">{r.lastHead}</span>}
              {branchEdit?.project === r.project ? (
                <span className="flex items-center gap-1">
                  {branchEdit.options === null ? (
                    <span className="text-gray-500 text-[11px] px-1">{L.branchLoading}</span>
                  ) : (
                    <select
                      value={branchEdit.value}
                      onChange={(e) => setBranchEdit({ ...branchEdit, value: e.target.value })}
                      className="bg-gray-800 border border-gray-600 rounded px-1.5 py-0.5 text-gray-200 font-mono text-[11px] focus:outline-none focus:border-blue-500"
                      autoFocus
                    >
                      <option value="">{L.mirrorHead}</option>
                      {branchEdit.options.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                      {/* keep an already-pinned branch selectable even if it's no longer in the mirror */}
                      {branchEdit.value && !branchEdit.options.includes(branchEdit.value) && (
                        <option value={branchEdit.value}>{L.notInMirror(branchEdit.value)}</option>
                      )}
                    </select>
                  )}
                  <button
                    onClick={() => saveBranch(r.project, branchEdit.value)}
                    disabled={busy || branchEdit.options === null}
                    className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                  >
                    {L.save}
                  </button>
                  <button onClick={() => setBranchEdit(null)} className="px-1.5 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200">
                    ✕
                  </button>
                </span>
              ) : (
                <button
                  onClick={() => openBranchEdit(r.project, r.branch ?? '')}
                  title={L.branchPickTitle}
                  className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-gray-800 text-sky-300 hover:bg-gray-700"
                >
                  ⌥ {r.branch || 'HEAD'}
                </button>
              )}
              <button
                onClick={() => syncBucket(r.project)}
                disabled={busy}
                title={L.syncBucketTitle}
                className="px-1.5 py-0.5 rounded bg-indigo-700 hover:bg-indigo-600 disabled:opacity-50 text-white"
              >
                🔄
              </button>
              <button
                onClick={() => {
                  setProject(r.project);
                  setRemoteUrl(r.remoteUrl);
                }}
                title={L.editTitle}
                className="px-1.5 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200"
              >
                ✎
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="mb-3 text-gray-500">{L.empty}</div>
      )}

      {/* add / change form */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={project}
          onChange={(e) => setProject(e.target.value)}
          placeholder={L.projectPh}
          className="bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 w-40 focus:outline-none focus:border-blue-500"
        />
        <input
          value={remoteUrl}
          onChange={(e) => setRemoteUrl(e.target.value)}
          placeholder={L.urlPh}
          className="bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 flex-1 min-w-[220px] font-mono focus:outline-none focus:border-blue-500"
        />
        <input
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          placeholder={L.branchPh}
          className="bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 w-40 font-mono focus:outline-none focus:border-blue-500"
        />
        <button
          onClick={submit}
          disabled={busy}
          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
        >
          {busy ? L.busy : L.submit}
        </button>
      </div>

      {/* clobber guardrail — an empty project overwrites the workspace-default bucket */}
      {!project.trim() && (
        <div className="mt-2 text-amber-400/90">
          {rich(L.clobberWarn, { repo: <b>{L.clobberRepo}</b> })}
        </div>
      )}
      {msg && <div className={`mt-2 ${msg.tone === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</div>}
    </div>
  );
}
