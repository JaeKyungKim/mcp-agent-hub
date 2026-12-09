import { Fragment, useEffect, useState } from 'react';
import axios from 'axios';
import {
  formatBytes,
  shortTime,
  deleteVersionWarning,
  prunePlan,
  pruneWarning,
  PRUNE_KEEP_DEFAULT,
  type PrunePlan,
  type VersionItem,
  type VersionsResponse,
} from './filesView';
import { t } from '../../i18n';

const API = '/api';

interface Props {
  fileId: string;
  /** 바뀔 때마다 다시 가져온다(목록 쪽 새로고침과 맞춘다). */
  reloadKey: number;
  /** 판을 지운 뒤 — 목록(최신 판·용량)을 다시 가져오게 한다. */
  onChanged: () => void;
}

/** 판 이력 — 지운 판도 기록으로 남는다(바이트만 사라짐). 판 삭제는 사용자 전용 동작이다. */
export default function FileVersions({ fileId, reloadKey, onChanged }: Props) {
  const [data, setData] = useState<VersionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(0); // 이 패널에서 지운 뒤 다시 가져오기
  const [keep, setKeep] = useState(PRUNE_KEEP_DEFAULT);
  const [pruneAsking, setPruneAsking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [pruneMessage, setPruneMessage] = useState<string | null>(null);
  const L = t().files.versions;

  useEffect(() => {
    let alive = true;
    axios
      .get<VersionsResponse>(`${API}/files/${encodeURIComponent(fileId)}/versions`)
      .then((r) => {
        if (alive) {
          setData(r.data);
          setError(null);
        }
      })
      .catch(() => alive && setError(t().files.versions.loadFail));
    return () => {
      alive = false;
    };
  }, [fileId, reloadKey, mine]);

  const remove = async (v: VersionItem) => {
    setBusy(true);
    try {
      await axios.delete(`${API}/files/${encodeURIComponent(fileId)}/versions/${v.version}`);
      setConfirm(null);
      setMine((n) => n + 1);
      onChanged();
    } catch (e) {
      const m = axios.isAxiosError(e) ? (e.response?.data as { message?: string })?.message : null;
      setError(m ?? L.deleteFail);
    } finally {
      setBusy(false);
    }
  };

  // 옛 판 정리 — 화면에 보인 그 계획(plan)을 그대로 실행한다(다시 계산하지 않는다 · 확인한 것과 지우는 것이 같게).
  // 기존 판 삭제 주소를 오래된 것부터 하나씩 부르고, 실패하면 거기서 멈춘다(남는 쪽이 최신).
  const prune = async (plan: PrunePlan) => {
    setBusy(true);
    setPruneAsking(false);
    setPruneMessage(null);
    let done = 0;
    let freed = 0;
    let failure: string | null = null;
    setProgress({ done, total: plan.targets.length });
    for (const v of plan.targets) {
      try {
        await axios.delete(`${API}/files/${encodeURIComponent(fileId)}/versions/${v.version}`);
        done++;
        freed += v.size ?? 0;
        setProgress({ done, total: plan.targets.length });
      } catch (e) {
        const m = axios.isAxiosError(e) ? (e.response?.data as { message?: string })?.message : null;
        failure = L.stoppedAt(v.version, m ?? L.deleteFail);
        break;
      }
    }
    setProgress(null);
    setPruneMessage(
      L.pruned(done, plan.targets.length, formatBytes(freed)) + (failure ? ` ${failure}` : ''),
    );
    setBusy(false);
    setMine((n) => n + 1);
    onChanged();
  };

  if (error) return <div className="px-4 py-2 text-xs text-red-400">{error}</div>;
  if (!data) return <div className="px-4 py-2 text-xs text-gray-500">{L.loading}</div>;
  return (
    <VersionTable
      data={data}
      confirm={confirm}
      busy={busy}
      onAsk={setConfirm}
      onDelete={remove}
      prune={{
        keep,
        asking: pruneAsking,
        progress,
        message: pruneMessage,
        onKeep: setKeep,
        onAsk: setPruneAsking,
        onRun: prune,
      }}
    />
  );
}

/** 옛 판 정리 막대의 상태·동작 — 표시 쪽(VersionTable)은 그리기만 한다. */
export interface PruneUi {
  keep: number;
  asking: boolean;
  progress: { done: number; total: number } | null;
  message: string | null;
  onKeep: (n: number) => void;
  onAsk: (asking: boolean) => void;
  onRun: (plan: PrunePlan) => void;
}

/** "최신 N판만 남기기" 막대 — ready 판이 2개 이상일 때만. */
function PruneBar({ data, busy, prune }: { data: VersionsResponse; busy: boolean; prune: PruneUi }) {
  const plan = prunePlan(data.versions, prune.keep);
  const L = t().files.versions;
  return (
    <div className="mb-2 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2 text-gray-400">
        <span>{L.pruneLead}</span>
        <input
          type="number"
          min={1}
          value={prune.keep}
          disabled={busy}
          onChange={(e) => prune.onKeep(Math.max(1, Math.trunc(Number(e.target.value)) || 1))}
          className="w-14 px-1 py-0.5 rounded bg-gray-900 border border-gray-700 text-gray-200"
        />
        <span>{L.pruneTail}</span>
        {!prune.asking && !prune.progress && (
          <button
            disabled={busy || plan.targets.length === 0}
            className="px-2 py-0.5 rounded text-red-300 hover:bg-red-900/40 disabled:opacity-40 disabled:hover:bg-transparent"
            onClick={() => prune.onAsk(true)}
          >
            {L.pruneButton(plan.targets.length)}
          </button>
        )}
      </div>
      {prune.asking && !prune.progress && (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-red-300">{pruneWarning(plan)}</span>
          {plan.targets.length > 0 && (
            <button
              disabled={busy}
              className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-600 text-white disabled:opacity-50"
              onClick={() => prune.onRun(plan)}
            >
              {L.pruneConfirm(plan.targets.length)}
            </button>
          )}
          <button className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600" onClick={() => prune.onAsk(false)}>
            {L.cancel}
          </button>
        </span>
      )}
      {prune.progress && (
        <span className="text-amber-300">
          {L.pruning(prune.progress.done, prune.progress.total)}
        </span>
      )}
      {prune.message && <span className="text-gray-300">{prune.message}</span>}
    </div>
  );
}

/** 표시만 하는 부분 — SSR 테스트가 그대로 그린다(hub-ui/test/files-view.test.ts). */
export function VersionTable({
  data,
  confirm,
  busy,
  onAsk,
  onDelete,
  prune,
}: {
  data: VersionsResponse;
  confirm: number | null;
  busy: boolean;
  onAsk: (v: number | null) => void;
  onDelete: (v: VersionItem) => void;
  prune?: PruneUi;
}) {
  const ready = data.versions.filter((v) => v.status === 'ready').length;
  const L = t().files.versions;
  if (data.versions.length === 0)
    return <div className="px-4 py-2 text-xs text-gray-500">{L.empty}</div>;
  return (
    <div className="px-4 py-2 bg-gray-950/40 border-t border-gray-800 text-xs">
      {prune && (ready > 1 || prune.message) && <PruneBar data={data} busy={busy} prune={prune} />}
      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-500 text-left">
            <th className="py-1 pr-3 font-normal">{L.colVersion}</th>
            <th className="py-1 pr-3 font-normal">{L.colStatus}</th>
            <th className="py-1 pr-3 font-normal">{L.colSize}</th>
            <th className="py-1 pr-3 font-normal">sha256</th>
            <th className="py-1 pr-3 font-normal">{L.colUploader}</th>
            <th className="py-1 pr-3 font-normal">{L.colBase}</th>
            <th className="py-1 pr-3 font-normal">{L.colTime}</th>
            <th className="py-1 pr-3 font-normal">{L.colNote}</th>
            <th className="py-1 font-normal" />
          </tr>
        </thead>
        <tbody>
          {data.versions.map((v) => {
            const deleted = v.status === 'deleted';
            const asking = !deleted && confirm === v.version;
            return (
              <Fragment key={v.version}>
                <tr className={`border-t border-gray-800 ${deleted ? 'text-gray-600' : 'text-gray-300'}`}>
                  <td className="py-1 pr-3 font-mono whitespace-nowrap">
                    v{v.version}
                    {v.version === data.latestVersion && <span className="ml-1 text-green-400">{L.latest}</span>}
                  </td>
                  <td className="py-1 pr-3 whitespace-nowrap">{deleted ? L.deletedAt(shortTime(v.deletedAt)) : v.status}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{formatBytes(v.size)}</td>
                  <td className="py-1 pr-3 font-mono" title={v.sha256 ?? ''}>
                    {v.sha256 ? v.sha256.slice(0, 12) : '—'}
                  </td>
                  <td className="py-1 pr-3 truncate max-w-[14rem]" title={L.uploaderTitle}>
                    {v.uploadedBy}
                  </td>
                  <td className="py-1 pr-3">{v.baseVersion ? `v${v.baseVersion}` : '—'}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{shortTime(v.completedAt)}</td>
                  <td className="py-1 pr-3 truncate max-w-[16rem]" title={v.note ?? ''}>
                    {v.note ?? ''}
                  </td>
                  <td className="py-1 text-right whitespace-nowrap">
                    {!deleted && !asking && (
                      <button
                        className="px-2 py-0.5 rounded text-red-300 hover:bg-red-900/40"
                        onClick={() => onAsk(v.version)}
                      >
                        {L.deleteVersion}
                      </button>
                    )}
                  </td>
                </tr>
                {/* 확인은 그 판 아래 **전체 폭 줄**로 — 셀 안에 두면 좁은 화면에서 표가 찌그러지고 버튼이 잘린다(실측 800px). */}
                {asking && (
                  <tr>
                    <td colSpan={9} className="pb-2">
                      <span className="flex flex-wrap items-center justify-end gap-2">
                        <span className="text-red-300">{deleteVersionWarning(v, ready)}</span>
                        <button
                          disabled={busy}
                          className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-600 text-white disabled:opacity-50"
                          onClick={() => onDelete(v)}
                        >
                          {L.confirmDelete}
                        </button>
                        <button className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600" onClick={() => onAsk(null)}>
                          {L.cancel}
                        </button>
                      </span>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {data.pendingUploads > 0 && (
        <div className="mt-1 text-gray-500">{L.pending(data.pendingUploads)}</div>
      )}
    </div>
  );
}
