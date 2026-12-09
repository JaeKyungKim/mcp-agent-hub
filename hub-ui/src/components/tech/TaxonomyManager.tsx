import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';

// Tech 탭 택소노미 관리 패널 — 하드코딩 6루트를 제거하고 큐레이터가 tech_categories 노드를 CRUD한다.
// RepoManager(Guides ⚙ repo 패널) 관례: 읽기 전용 대시보드에 게이트된 관리 지점 한 곳만. 쓰기는
// 문 = 대시보드 로그인 세션(관문 · 옛 HUB_TOKEN 칸은 사람 로그인 3단계 ② B 에서 걷음). 목록은 GET /api/tech/categories(빈 카테고리 포함),
// 쓰기는 POST/PATCH/DELETE /api/tech/categories(MCP set/rename/delete_tech_category와 커널 공유).
type Cat = { category: string; count: number; title: string | null };
type Msg = { text: string; tone: 'ok' | 'err' };
type ErrData = { error?: string; childCount?: number; memberCount?: number };

/** The category list, sorted — an empty list when it cannot be read. */
const fetchCats = (): Promise<Cat[]> =>
  axios
    .get<{ data: Cat[] }>('/api/tech/categories')
    .then(({ data }) => [...data.data].sort((a, b) => a.category.localeCompare(b.category)))
    .catch(() => []);

export default function TaxonomyManager({ onChanged }: { onChanged: () => void }) {
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [newPath, setNewPath] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [rename, setRename] = useState<{ path: string; value: string } | null>(null);
  const [del, setDel] = useState<{ path: string; childCount: number; memberCount: number; reassignTo: string } | null>(null);

  const L = t().tech.taxonomy;

  const load = useCallback(async () => {
    setCats(await fetchCats());
  }, []);
  // First load: set state only once the response is in, never synchronously in the effect body
  // (react-hooks/set-state-in-effect), and drop a response that arrives after the panel is gone.
  useEffect(() => {
    let alive = true;
    void fetchCats().then((list) => {
      if (alive) setCats(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const afterWrite = async () => {
    await load();
    onChanged();
  };

  // 401/일반 에러 메시지. 409 category_not_empty는 삭제 흐름에서 별도 처리(여기선 무시).
  const reportErr = (e: unknown, fallback: string) => {
    const status = axios.isAxiosError(e) ? e.response?.status : undefined;
    const d = axios.isAxiosError(e) ? (e.response?.data as ErrData | undefined) : undefined;
    if (status === 401) {
      setMsg({ text: L.authFailed, tone: 'err' });
      return;
    }
    setMsg({ text: L.failed(d?.error ?? fallback), tone: 'err' });
  };

  const add = async () => {
    const path = newPath.trim();
    if (!path) {
      setMsg({ text: L.pathRequired, tone: 'err' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.post('/api/tech/categories', { path, title: newTitle.trim() || undefined });
      if (data.ok) {
        setMsg({ text: data.action === 'created' ? L.created(path) : L.updated(path), tone: 'ok' });
        setNewPath('');
        setNewTitle('');
        await afterWrite();
      } else {
        setMsg({ text: L.failed(data.error), tone: 'err' });
      }
    } catch (e) {
      reportErr(e, L.addError);
    } finally {
      setBusy(false);
    }
  };

  const doRename = async () => {
    if (!rename || !rename.value.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.patch('/api/tech/categories', { path: rename.path, newSlug: rename.value.trim() });
      if (data.ok) {
        setMsg({ text: L.renamed(data.oldPath, data.newPath), tone: 'ok' });
        setRename(null);
        await afterWrite();
      } else {
        setMsg({ text: L.failed(data.error), tone: 'err' });
      }
    } catch (e) {
      reportErr(e, L.renameError);
    } finally {
      setBusy(false);
    }
  };

  // 삭제: 기본 block 시도 → 409 category_not_empty면 확인 UI(cascade/reassign)로 전환.
  const doDelete = async (path: string, mode?: 'cascade' | 'reassign', reassignTo?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const { data } = await axios.delete('/api/tech/categories', { data: { path, mode, reassignTo } });
      if (data.ok) {
        setMsg({ text: L.deleted(path), tone: 'ok' });
        setDel(null);
        await afterWrite();
      } else {
        setMsg({ text: L.failed(data.error), tone: 'err' });
      }
    } catch (e) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const d = axios.isAxiosError(e) ? (e.response?.data as ErrData | undefined) : undefined;
      if (status === 409 && d?.error === 'category_not_empty') {
        setDel({ path, childCount: d.childCount ?? 0, memberCount: d.memberCount ?? 0, reassignTo: '' });
      } else {
        reportErr(e, L.deleteError);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-b border-gray-700 bg-gray-900/60 px-4 py-3 text-xs flex-shrink-0 max-h-[46vh] overflow-auto">
      <div className="font-semibold text-gray-200 mb-2">
        {L.title} <span className="text-gray-500 font-normal">{L.titleNote}</span>
      </div>

      {/* add form */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          value={newPath}
          onChange={(e) => setNewPath(e.target.value)}
          placeholder={L.pathPh}
          className="bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 flex-1 min-w-[200px] font-mono focus:outline-none focus:border-blue-500"
        />
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder={L.titlePh}
          className="bg-gray-800 border border-gray-600 rounded px-2 py-1 text-gray-200 w-36 focus:outline-none focus:border-blue-500"
        />
        <button
          onClick={add}
          disabled={busy}
          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
        >
          {busy ? L.busy : L.submit}
        </button>
      </div>

      {/* category list */}
      {cats === null ? (
        <div className="text-gray-500">{L.loading}</div>
      ) : cats.length === 0 ? (
        <div className="text-gray-500">{L.empty}</div>
      ) : (
        <div className="space-y-0.5">
          {cats.map((c) => {
            const depth = c.category.split('/').length - 1;
            const leaf = c.category.split('/').slice(-1)[0];
            return (
              <div key={c.category} className="flex items-center gap-2 py-0.5">
                <span className="font-mono text-gray-300 truncate" style={{ paddingLeft: `${depth * 14}px` }} title={c.category}>
                  {leaf}
                </span>
                {c.title && <span className="text-[11px] text-gray-500 truncate" title={c.title}>· {c.title}</span>}
                <span className="text-[10px] text-gray-600">{c.count > 0 ? L.techCount(c.count) : L.emptyCat}</span>
                {rename?.path === c.category ? (
                  <span className="flex items-center gap-1 ml-auto">
                    <input
                      value={rename.value}
                      onChange={(e) => setRename({ ...rename, value: e.target.value })}
                      placeholder={L.renamePh}
                      autoFocus
                      className="bg-gray-800 border border-gray-600 rounded px-1.5 py-0.5 text-gray-200 font-mono w-32 focus:outline-none focus:border-blue-500"
                    />
                    <button onClick={doRename} disabled={busy} className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white">
                      {L.save}
                    </button>
                    <button onClick={() => setRename(null)} className="px-1.5 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200">
                      ✕
                    </button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 ml-auto">
                    <button
                      onClick={() => setRename({ path: c.category, value: leaf })}
                      title={L.renameTitle}
                      className="px-1.5 py-0.5 rounded bg-gray-800 text-sky-300 hover:bg-gray-700"
                    >
                      {L.rename}
                    </button>
                    <button
                      onClick={() => doDelete(c.category)}
                      disabled={busy}
                      title={L.deleteTitle}
                      className="px-1.5 py-0.5 rounded bg-gray-800 text-red-300 hover:bg-red-900/50 disabled:opacity-50"
                    >
                      {L.delete}
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* non-empty delete confirm (cascade / reassign) */}
      {del && (
        <div className="mt-3 border border-red-800/60 rounded bg-red-950/30 p-2.5">
          <div className="text-red-300 mb-1.5">
            {rich(L.notEmpty(del.childCount, del.memberCount), { path: <b className="font-mono">{del.path}</b> })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => doDelete(del.path, 'cascade')}
              disabled={busy}
              title={L.cascadeTitle}
              className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white"
            >
              {L.cascade}
            </button>
            <span className="text-gray-500">{L.or}</span>
            <input
              value={del.reassignTo}
              onChange={(e) => setDel({ ...del, reassignTo: e.target.value })}
              placeholder={L.reassignPh}
              className="bg-gray-800 border border-gray-600 rounded px-1.5 py-0.5 text-gray-200 font-mono w-40 focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={() => del.reassignTo.trim() && doDelete(del.path, 'reassign', del.reassignTo.trim())}
              disabled={busy || !del.reassignTo.trim()}
              title={L.reassignTitle}
              className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-600 disabled:opacity-50 text-white"
            >
              {L.reassign}
            </button>
            <button onClick={() => setDel(null)} className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200">
              {L.cancel}
            </button>
          </div>
        </div>
      )}

      {msg && <div className={`mt-2 ${msg.tone === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</div>}
    </div>
  );
}
