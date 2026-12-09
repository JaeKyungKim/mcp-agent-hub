import { useState } from 'react';
import axios from 'axios';
import SearchResults from './SearchResults';
import { type SearchResponse } from './searchFormat';
import { SEARCH_INPUT_ID } from '../../nav/menu';
import { useStatusCatalog } from '../reports/useStatusCatalog';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';

// 대시보드에서 **문서를 본문으로 찾는** 화면. `search_hub` 가 MCP 에만 열려 있어서
// 사람이 여기까지 와서도 "그런 내용이 어딘가 있었는데"를 풀 수단이 없었다.
//
// ⛔ 이 화면의 제1 계약: **0건을 "없다"로 그리지 않는다.** 색인 범위 밖(entries·messages·
//    feature_guides·tech)이 항상 함께 보여야 하고, 색인이 아예 없는 상태(503)는 0건과
//    **다른 화면**이어야 한다. 그 둘을 섞으면 사용자가 없다고 단정한다.

export default function SearchPage({ workspaces }: { workspaces: string[] }) {
  const [q, setQ] = useState('');
  const [workspace, setWorkspace] = useState<string>('');
  const [all, setAll] = useState(false);
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [indexMissing, setIndexMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  // 리포트 상태 배지 색 = 서버 상태 표(한 번 받아 Reports 탭 · 메인 화면과 함께 쓴다 · 폴링 없음)
  const catalog = useStatusCatalog();
  const L = t().search.page;

  const run = async () => {
    const query = q.trim();
    if (!query) return;
    setBusy(true);
    setError(null);
    setIndexMissing(false);
    try {
      const params: Record<string, string> = { q: query, limit: '50' };
      if (all) params.scope = 'all';
      else if (workspace) params.workspace = workspace;
      const r = await axios.get<SearchResponse>('/api/search', { params });
      setRes(r.data);
    } catch (e) {
      setRes(null);
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      const body = axios.isAxiosError(e) ? (e.response?.data as { error?: string } | undefined) : undefined;
      // ⛔ 503(색인 없음)을 0건으로 그리지 않는다 — "없다"가 아니라 "찾을 수 없다"다.
      if (status === 503) setIndexMissing(true);
      setError(body?.error ?? L.searchFail);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-700 flex-shrink-0">
        <input
          // 위 막대 '찾기' · Ctrl K 가 여는 칸 — 열 때 초점(nav/menu.ts SEARCH_INPUT_ID)
          id={SEARCH_INPUT_ID}
          autoFocus
          aria-label={L.inputLabel}
          className="flex-1 text-xs bg-gray-800 border border-gray-600 rounded px-3 py-1.5 text-gray-200 focus:outline-none focus:border-blue-500"
          placeholder={L.placeholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void run(); }}
        />
        <select
          className="text-xs bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-gray-200 focus:outline-none disabled:opacity-40"
          value={workspace}
          disabled={all}
          onChange={(e) => setWorkspace(e.target.value)}
        >
          <option value="">{L.anyWorkspace}</option>
          {workspaces.map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
        <label className="text-xs text-gray-400 flex items-center gap-1">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          {L.all}
        </label>
        <button
          className="text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded px-3 py-1.5"
          onClick={() => void run()}
          disabled={busy || q.trim().length === 0}
        >
          {busy ? L.searching : L.search}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 py-3">
        {indexMissing && (
          <div className="text-xs text-amber-300 bg-amber-900/30 border border-amber-700 rounded p-3 mb-3">
            <div className="font-semibold mb-1">{L.indexMissing}</div>
            <div className="text-amber-200/80">{error}</div>
          </div>
        )}
        {error && !indexMissing && (
          <div className="text-xs text-red-400 bg-red-900/30 border border-red-800 rounded p-3 mb-3">{error}</div>
        )}

        {!res && !error && (
          <div className="text-xs text-gray-500">
            {rich(L.idle, {
              scope: <span className="text-gray-300">{L.idleScope}</span>,
              not: <span className="text-gray-300">{L.idleNot}</span>,
            })}
          </div>
        )}

        {res && <SearchResults res={res} catalog={catalog} />}

      </div>
    </div>
  );
}
