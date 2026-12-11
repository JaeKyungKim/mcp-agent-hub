import { useCallback, useState } from 'react';
import axios from 'axios';
import WorkspaceCardList from '../explorer/WorkspaceCardList';
import { usePolledResource } from '../../hooks/usePolledResource';
import { LIVE_DEPS } from '../../live/changes';
import FileVersions from './FileVersions';
import {
  filesUrl,
  formatBytes,
  scopeBadge,
  usageRatio,
  shortTime,
  tagChips,
  tagSuggestions,
  type FileItem,
  type FilesResponse,
  type TagCount,
} from './filesView';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';

// Files 탭 — 파일 보관소의 **사용자(관리자) 화면**. 소유자 결정(2026-10-01): 삭제·소유자 변경은 사용자만이고
// 이 탭이 그 유일한 입구다(에이전트 툴엔 삭제가 없다). 자신만(agent) 파일도 여기선 전부 보인다.
// 서버가 사람 로그인(대시보드 세션 · 지우기는 TOTP 다시 묻기)으로 막고, 바꾸는 동작은 ip·ua 와 함께 로그에 남긴다(src/auth/access.ts).
// 갱신: hub_files · hub_file_versions 가 바뀔 때(변경 이벤트) + 60초 안전망 — 다른 탭과 같은 계약(2026-10-23 ·
// drizzle/0035 가 그 표들을 감시 대상에 넣었다 · 그 전엔 15초 고정 폴링). 안 바뀐 응답은 서버가 본문 없이 304 를 준다.
// 삭제 · 소유자 변경 · 새로고침 뒤엔 reload() — 구독(EventSource)은 그대로 둔다(usePolledResource 머리).
// 꼬리표(관리 탭 3단계 D4 · 11-21): 사람만 여기서 달고(+ 꼬리표) 떼고(×) 거른다(위 거르개 · 줄의 꼬리표를 누르면 그것으로) — 규칙 · 거르기는 서버
// (src/files/tags.ts · GET /files?tag=) · 에이전트 툴엔 없다. 거르개를 바꾸면 주소가 바뀌어 그 목록을 새로 구독한다(사람이 고른 자원이 바뀐 것).

const API = '/api';

type View = { kind: 'workspaces' } | { kind: 'files'; workspaceId: string };

export default function FilesPage() {
  const [view, setView] = useState<View>({ kind: 'workspaces' });
  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-700 text-xs flex-shrink-0">
        <button className="text-gray-400 hover:text-white" onClick={() => setView({ kind: 'workspaces' })}>
          Workspaces
        </button>
        {view.kind === 'files' && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium">{view.workspaceId}</span>
          </>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {view.kind === 'workspaces' ? (
          <WorkspaceCardList onSelect={(workspaceId) => setView({ kind: 'files', workspaceId })} />
        ) : (
          <FileList workspaceId={view.workspaceId} />
        )}
      </div>
    </div>
  );
}

function FileList({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const L = t().files.page;
  const { data, error, reload: reloadList } = usePolledResource<FilesResponse>(
    filesUrl(API, workspaceId, tag),
    { errorMessage: L.loadFail, live: { workspace: workspaceId, tables: LIVE_DEPS.files } },
  );
  // 열린 판 이력 패널(FileVersions)에 "다시 가져와라"를 알리는 수 — 목록의 구독과는 따로 둔다.
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => {
    setTick((t) => t + 1);
    reloadList();
  }, [reloadList]);

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!data) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;
  const st = data.storage;
  return (
    <div className="p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-6 text-xs">
        <Usage label={L.thisWorkspace} used={st.workspaceUsedBytes} limit={st.workspaceLimitBytes} />
        <Usage label={L.hubWide} used={st.hubUsedBytes} limit={st.hubLimitBytes} />
        <span className="text-gray-500">{L.perFile(formatBytes(st.maxFileBytes))}</span>
        <button className="ml-auto px-2 py-1 rounded bg-gray-700 hover:bg-gray-600" onClick={reload}>
          {L.refresh}
        </button>
      </div>
      <div className="text-[11px] text-gray-500 bg-gray-800/60 border border-gray-700 rounded px-3 py-2">
        {rich(L.notice, { only: <b className="text-gray-300">{L.noticeOnly}</b> })}
      </div>
      {(data.tags.length > 0 || tag !== null) && <TagFilter tags={data.tags} selected={tag} onPick={setTag} />}
      {data.files.length === 0 ? (
        <div className="text-xs text-gray-500">{tag === null ? L.empty : L.tagEmpty(tag)}</div>
      ) : (
        <div className="border border-gray-700 rounded overflow-hidden">
          {data.files.map((f) => (
            <FileRowView
              key={f.fileId}
              f={f}
              workspaceId={workspaceId}
              isOpen={open === f.fileId}
              onToggle={() => setOpen(open === f.fileId ? null : f.fileId)}
              onChanged={reload}
              reloadKey={tick}
              wsTags={data.tags}
              onPickTag={setTag}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 꼬리표 거르개 — [전부] + 워크스페이스 꼬리표(수) · 고른 것이 사라져도 0 으로 남는다(filesView tagChips) */
export function TagFilter({ tags, selected, onPick }: { tags: TagCount[]; selected: string | null; onPick: (tag: string | null) => void }) {
  const L = t().files.page;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" data-tag-filter>
      <span className="text-gray-500 mr-1">{L.tagFilter}</span>
      {tagChips(tags, selected).map((c) => (
        <button
          key={c.tag ?? ''}
          className={`px-2 py-0.5 rounded-full border whitespace-nowrap ${c.on ? 'bg-teal-800 border-teal-500 text-white' : 'border-gray-600 text-gray-300 hover:bg-gray-700'}`}
          aria-pressed={c.on}
          onClick={() => onPick(c.tag)}
        >
          {c.tag === null ? L.tagAll : `${c.tag} ${c.count}`}
        </button>
      ))}
    </div>
  );
}

function Usage({ label, used, limit }: { label: string; used: number; limit: number }) {
  const r = usageRatio(used, limit);
  const color = r >= 0.9 ? 'bg-red-500' : r >= 0.7 ? 'bg-amber-500' : 'bg-blue-500';
  return (
    <span className="flex items-center gap-2">
      <span className="text-gray-400">{label}</span>
      <span className="w-28 h-1.5 bg-gray-700 rounded overflow-hidden">
        <span className={`block h-full ${color}`} style={{ width: `${Math.round(r * 100)}%` }} />
      </span>
      <span className="text-gray-300">
        {formatBytes(used)} / {formatBytes(limit)}
      </span>
    </span>
  );
}

function errMessage(e: unknown, fallback: string): string {
  if (axios.isAxiosError(e)) {
    const m = (e.response?.data as { message?: string } | undefined)?.message;
    if (m) return m;
  }
  return fallback;
}

function FileRowView({
  f,
  workspaceId,
  isOpen,
  onToggle,
  onChanged,
  reloadKey,
  wsTags,
  onPickTag,
}: {
  f: FileItem;
  workspaceId: string;
  isOpen: boolean;
  onToggle: () => void;
  onChanged: () => void;
  reloadKey: number;
  wsTags: TagCount[];
  onPickTag: (tag: string) => void;
}) {
  const [mode, setMode] = useState<'idle' | 'delete' | 'owner' | 'tag'>('idle');
  const [newTag, setNewTag] = useState('');
  const [agents, setAgents] = useState<string[] | null>(null);
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const badge = scopeBadge(f.scope);
  const L = t().files.page;

  const openOwner = async () => {
    setMode('owner');
    setMsg(null);
    if (agents) return;
    try {
      const r = await axios.get<{ id: string }[]>(`${API}/agents?workspace=${encodeURIComponent(workspaceId)}`);
      setAgents(r.data.map((a) => a.id).filter((id) => id !== f.owner).sort());
    } catch (e) {
      setMsg(errMessage(e, L.agentsFail));
    }
  };

  const act = async (fn: () => Promise<unknown>, fail: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMode('idle');
      onChanged();
    } catch (e) {
      setMsg(errMessage(e, fail));
    } finally {
      setBusy(false);
    }
  };
  // 꼬리표 바꾸기 — 서버가 정리 · 검사한다(거절 글을 그대로 보인다) · 달기 뒤 칸을 비운다
  const patchTags = (body: { add?: string[]; remove?: string[] }) =>
    act(async () => {
      await axios.patch(`${API}/files/${encodeURIComponent(f.fileId)}/tags`, body);
      setNewTag('');
    }, L.tagFail);
  const listId = `tags-${f.fileId}`;

  return (
    <div className="border-b border-gray-800 last:border-b-0">
      <div className="flex items-center gap-3 px-3 py-2 text-xs hover:bg-gray-800/50">
        <button className="text-gray-500 w-4" onClick={onToggle} title={L.historyTitle}>
          {isOpen ? '▾' : '▸'}
        </button>
        <span className={`px-1.5 py-0.5 rounded border text-[10px] ${badge.cls}`} title={badge.title}>
          {badge.label}
        </span>
        <button className="text-white font-medium truncate max-w-[18rem] text-left" onClick={onToggle} title={f.fileId}>
          {f.name}
        </button>
        <span className="font-mono text-gray-400">{f.latestVersion ? `v${f.latestVersion}` : L.noVersion}</span>
        <span className="text-gray-400">{formatBytes(f.size)}</span>
        <span className="text-gray-500">{L.versions(f.versions)}</span>
        {f.pendingUploads > 0 && <span className="text-amber-400">{L.uploading(f.pendingUploads)}</span>}
        {f.tags.map((tg) => (
          <span key={tg} className="flex items-center rounded-full border border-teal-700 bg-teal-900/40 text-teal-200 text-[10px]" data-tag={tg}>
            <button className="pl-1.5 pr-1 py-0.5 hover:underline" title={L.tagPickTitle} onClick={() => onPickTag(tg)}>
              {tg}
            </button>
            <button
              disabled={busy}
              className="pr-1.5 py-0.5 text-teal-400 hover:text-white disabled:opacity-50"
              title={L.tagRemoveTitle(tg)}
              aria-label={L.tagRemoveTitle(tg)}
              onClick={() => patchTags({ remove: [tg] })}
            >
              ×
            </button>
          </span>
        ))}
        <span className="text-gray-400 truncate max-w-[14rem]" title={L.ownerTitle}>
          {L.owner(f.owner)}
        </span>
        <span className="text-gray-500 ml-auto whitespace-nowrap">{shortTime(f.updatedAt ?? f.createdAt)}</span>
        {mode === 'idle' && (
          <>
            <button
              className="px-2 py-0.5 rounded hover:bg-gray-700 text-gray-300 whitespace-nowrap"
              onClick={() => {
                setMode('tag');
                setMsg(null);
              }}
            >
              {L.addTag}
            </button>
            <button className="px-2 py-0.5 rounded hover:bg-gray-700 text-gray-300" onClick={openOwner}>
              {L.changeOwner}
            </button>
            <button className="px-2 py-0.5 rounded text-red-300 hover:bg-red-900/40" onClick={() => setMode('delete')}>
              {L.deleteFile}
            </button>
          </>
        )}
      </div>
      {/* 확인 줄은 넘치면 다음 줄로 흐르고 버튼 글자는 쪼개지지 않게(실측 800px 에서 "변/경" 으로 쪼개졌다). */}
      {mode === 'delete' && (
        <div className="flex flex-wrap items-center gap-2 px-10 pb-2 text-xs">
          <span className="text-red-300">
            {L.deleteConfirm(f.name, f.versions)}
          </span>
          <button
            disabled={busy}
            className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-600 text-white disabled:opacity-50 whitespace-nowrap"
            onClick={() => act(() => axios.delete(`${API}/files/${encodeURIComponent(f.fileId)}`), L.deleteFail)}
          >
            {L.confirmDelete}
          </button>
          <button className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600 whitespace-nowrap" onClick={() => setMode('idle')}>
            {L.cancel}
          </button>
        </div>
      )}
      {mode === 'owner' && (
        <div className="flex flex-wrap items-center gap-2 px-10 pb-2 text-xs">
          <span className="text-gray-400">{L.newOwner}</span>
          <select
            className="bg-gray-800 border border-gray-600 rounded px-2 py-0.5 text-gray-200"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">{L.pick}</option>
            {(agents ?? []).map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          <button
            disabled={busy || !owner}
            className="px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-600 text-white disabled:opacity-50 whitespace-nowrap"
            onClick={() =>
              act(
                () => axios.patch(`${API}/files/${encodeURIComponent(f.fileId)}/owner`, { ownerAgentId: owner }),
                L.ownerFail,
              )
            }
          >
            {L.change}
          </button>
          <button className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600 whitespace-nowrap" onClick={() => setMode('idle')}>
            {L.cancel}
          </button>
          <span className="text-gray-500">
            {L.ownerHint}
          </span>
        </div>
      )}
      {mode === 'tag' && (
        <form
          className="flex flex-wrap items-center gap-2 px-10 pb-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (newTag.trim()) void patchTags({ add: [newTag] });
          }}
        >
          <span className="text-gray-400">{L.newTag}</span>
          <input
            className="bg-gray-800 border border-gray-600 rounded px-2 py-0.5 text-gray-200 w-48"
            value={newTag}
            list={listId}
            onChange={(e) => setNewTag(e.target.value)}
            aria-label={L.newTag}
          />
          <datalist id={listId}>
            {tagSuggestions(wsTags, f.tags).map((tg) => (
              <option key={tg} value={tg} />
            ))}
          </datalist>
          <button
            type="submit"
            disabled={busy || !newTag.trim()}
            className="px-2 py-0.5 rounded bg-teal-700 hover:bg-teal-600 text-white disabled:opacity-50 whitespace-nowrap"
          >
            {L.tagAdd}
          </button>
          <button type="button" className="px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600 whitespace-nowrap" onClick={() => setMode('idle')}>
            {L.cancel}
          </button>
          <span className="text-gray-500">{L.tagHint}</span>
        </form>
      )}
      {msg && <div className="px-10 pb-2 text-xs text-red-400">{msg}</div>}
      {isOpen && <FileVersions fileId={f.fileId} reloadKey={reloadKey} onChanged={onChanged} />}
    </div>
  );
}
