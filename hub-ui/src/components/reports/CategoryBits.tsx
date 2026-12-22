// 리포트 대분류 편집기 — 카드에서 사람만 고른다(11-23 소유자 "A안 대시보드만" · 에이전트는 템플릿으로만 · MCP 툴 없음).
// 모양 · 본문 · 주소는 categoryView.ts(순수) — 여기는 그리기와 서버 왕복만(상태 편집기 StatusBits.tsx 와 같은 결).
import { useState } from 'react';
import axios from 'axios';
import { categoryBody, categoryUrl, clearBody, type TemplateCatalog } from './categoryView';
import { t } from '../../i18n';

export function CategoryEditor({
  workspaceId,
  name,
  current,
  chosen,
  catalog,
  onDone,
  onCancel,
}: {
  workspaceId: string;
  name: string;
  /** 지금 대분류(서버 값) */
  current: string;
  /** 고른 줄이 있나 — 있을 때만 "템플릿 기본값으로" */
  chosen: boolean;
  catalog: TemplateCatalog;
  onDone: () => void;
  onCancel: () => void;
}) {
  const L = t().reports.cards;
  const B = t().reports.statusBits;
  const [pick, setPick] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clear = clearBody(name, catalog);

  const send = async (body: { name: string; category: string }) => {
    setBusy(true);
    setError(null);
    try {
      await axios.put(categoryUrl(workspaceId), body);
      onDone();
    } catch (e) {
      const msg = axios.isAxiosError(e) ? (e.response?.data as { error?: string } | undefined)?.error : undefined;
      setError(msg ?? B.saveFail);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mt-1 p-2 rounded border border-gray-600 bg-gray-900 flex flex-col gap-1.5 text-[11px] text-gray-300"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <label className="flex items-center gap-1.5">
        <span className="text-gray-500 w-16 flex-shrink-0">{L.category}</span>
        <select
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          className="flex-1 min-w-0 bg-gray-800 border border-gray-600 rounded px-1 py-0.5 text-gray-200"
        >
          {catalog.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {error && <div className="text-red-400">{error}</div>}
      <div className="flex items-center gap-1.5 justify-end">
        {chosen && clear && (
          <button
            disabled={busy}
            onClick={() => send(clear)}
            className="mr-auto text-gray-400 hover:text-white px-1.5 py-0.5"
            title={L.categoryClearTitle}
          >
            {L.categoryClear}
          </button>
        )}
        <button disabled={busy} onClick={onCancel} className="text-gray-400 hover:text-white px-1.5 py-0.5">
          {B.cancel}
        </button>
        <button
          disabled={busy}
          onClick={() => send(categoryBody(name, pick))}
          className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded px-2 py-0.5"
        >
          {B.save}
        </button>
      </div>
    </div>
  );
}
