// 리포트 상태 조각 — 배지 · 리포트 머리 띠 · 상태 편집기 · 상태 표 받기(2026-10-15).
// 모양과 거르개는 statusView.ts(순수) — 여기는 그리기와 서버 왕복만.
import { useState } from 'react';
import axios from 'axios';
import {
  FIELD_LABEL,
  FIELD_PLACEHOLDER,
  editorFields,
  statusBody,
  toneClass,
  type LapsedStatus,
  type ReportStatus,
  type StatusCatalog,
  type StatusField,
} from './statusView';
import { t } from '../../i18n';

export function StatusBadge({
  label,
  tone,
  title,
}: {
  label: string;
  tone?: string;
  title?: string;
}) {
  return (
    <span
      className={`text-[10px] font-medium border rounded px-1.5 py-0.5 ${toneClass(tone)}`}
      title={title}
    >
      {label}
    </span>
  );
}

/** 리포트를 열었을 때 맨 위 띠 — 옛 주소로 들어와도 폐기·철회·이관을 본다. */
export function StatusBanner({
  status,
  lapsed,
}: {
  status: ReportStatus | null;
  lapsed: LapsedStatus | null;
}) {
  if (!status && !lapsed) return null;
  const L = t().reports.statusBits;
  if (status) {
    return (
      <div
        className={`px-4 py-2 border-b text-xs flex items-start gap-2 ${toneClass(status.tone)}`}
        role="status"
      >
        <b className="flex-shrink-0">{status.label}</b>
        <span className="min-w-0 break-words">{status.notice}</span>
        <span className="ml-auto flex-shrink-0 opacity-70 font-mono" title={status.setAt}>
          {L.setAt(status.setBy === 'user' ? L.user : status.setBy, status.atReportId)}
        </span>
      </div>
    );
  }
  return (
    <div
      className="px-4 py-2 border-b border-gray-700 bg-gray-900 text-xs text-gray-300"
      role="status"
    >
      {lapsed!.notice}
    </div>
  );
}

/**
 * 상태 편집기(사용자 = 대시보드). 확정·종료를 포함해 모든 상태를 정한다 — 서버 표의 필수 칸을 그대로 받는다.
 * 저장하면 그 name 의 **지금 최신 판**에 묶인다(새 판이 오면 풀린다 — 서버 규칙).
 */
export function StatusEditor({
  workspaceId,
  name,
  current,
  catalog,
  onDone,
  onCancel,
}: {
  workspaceId: string;
  name: string;
  current: {
    state: string | null;
    reason?: string | null;
    target?: string | null;
    decider?: string | null;
    reviewAt?: string | null;
  };
  catalog: StatusCatalog;
  onDone: () => void;
  onCancel: () => void;
}) {
  const L = t().reports.statusBits;
  const [state, setState] = useState<string>(current.state ?? catalog.states[0]?.state ?? 'draft');
  const [values, setValues] = useState<Partial<Record<StatusField, string>>>({
    reason: current.reason ?? '',
    target: current.target ?? '',
    decider: current.decider ?? '',
    review_at: current.reviewAt ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spec = catalog.states.find((s) => s.state === state);
  const fields = editorFields(spec);

  const send = async (body: Record<string, string>) => {
    setBusy(true);
    setError(null);
    try {
      await axios.put(`/api/workspaces/${encodeURIComponent(workspaceId)}/reports/status`, body);
      onDone();
    } catch (e) {
      const msg = axios.isAxiosError(e)
        ? (e.response?.data as { error?: string } | undefined)?.error
        : undefined;
      setError(msg ?? L.saveFail);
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
        <span className="text-gray-500 w-16 flex-shrink-0">{L.state}</span>
        <select
          value={state}
          onChange={(e) => setState(e.target.value)}
          className="flex-1 min-w-0 bg-gray-800 border border-gray-600 rounded px-1 py-0.5 text-gray-200"
        >
          {catalog.states.map((s) => (
            <option key={s.state} value={s.state}>
              {s.label} — {s.meaning}
            </option>
          ))}
        </select>
      </label>
      {fields.map(({ field, required }) => (
        <label key={field} className="flex items-center gap-1.5">
          <span className="text-gray-500 w-16 flex-shrink-0">
            {FIELD_LABEL[field]}
            {required && <span className="text-red-400">*</span>}
          </span>
          <input
            type={field === 'review_at' ? 'date' : 'text'}
            value={values[field] ?? ''}
            maxLength={catalog.fieldMax[field]}
            placeholder={FIELD_PLACEHOLDER[field]}
            onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
            className="flex-1 min-w-0 bg-gray-800 border border-gray-600 rounded px-1 py-0.5 text-gray-200 placeholder-gray-600"
          />
        </label>
      ))}
      {error && <div className="text-red-400">{error}</div>}
      <div className="flex items-center gap-1.5 justify-end">
        {current.state && (
          <button
            disabled={busy}
            onClick={() => send({ name, state: catalog.clear })}
            className="mr-auto text-gray-400 hover:text-white px-1.5 py-0.5"
            title={L.clearTitle}
          >
            {L.clear}
          </button>
        )}
        <button
          disabled={busy}
          onClick={onCancel}
          className="text-gray-400 hover:text-white px-1.5 py-0.5"
        >
          {L.cancel}
        </button>
        <button
          disabled={busy}
          onClick={() => send(statusBody(name, state, spec, values))}
          className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded px-2 py-0.5"
        >
          {L.save}
        </button>
      </div>
    </div>
  );
}
