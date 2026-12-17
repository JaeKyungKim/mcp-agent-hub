import { useEffect, useState, useRef, useCallback } from 'react';
import axios from 'axios';
import MessageContent from './MessageContent';
import { EntryChanges, EntryItemList, type EntryNumbered } from '../entries/EntryItems';
import { escapeHtml } from '../../util/escapeHtml';
import { subscribeChanges, unionTables, LIVE_DEPS } from '../../live/changes';
import { SAFETY_NET_MS } from '../../pollPolicy';
import { fmtDateTime, fmtNum } from '../../i18n/format';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';

// ⚠️ 이건 **주 경로가 아니라 안전망**이다. 평소 갱신은 `changed` 이벤트가 한다(아래 effect).
// 5초 폴링이었을 때 이 화면 하나가 5초마다 conversations(764KB)·entries·context 를 물었다 —
// 실제 이벤트는 시간당 약 10건. SSE 가 끊겼을 때만 의미가 있으므로 크게 잡는다.
const BACKSTOP_INTERVAL = SAFETY_NET_MS;
/** 이 화면이 보는 세 자원이 의존하는 표의 합집합 — 서버 라우트 선언과 짝(live-policy 테스트). */
const DETAIL_TABLES = unionTables(LIVE_DEPS.conversations, LIVE_DEPS.context, LIVE_DEPS.entries);

interface MessageTarget {
  toAgentId: string | null;
  status: string | null;
  readAt: string | null;
}

interface ConversationMessage {
  id: number;
  fromAgentId: string | null;
  workspaceId: string | null;
  content: string;
  type: string | null;
  refMsgId: number | null;
  isDirect: number | null;
  createdAt: string | null;
  targets: MessageTarget[];
  direction: 'in' | 'out';
}

interface ConversationResponse {
  agentId: string;
  workspaceId: string;
  /** 돌려받은 수. ⚠️ 이건 **총계가 아니다** — 아래 total 과 다를 수 있다. */
  count: number;
  /** 자르기 전 전체 수. */
  total: number;
  /** 서버가 적용한 상한. */
  limit: number;
  /** 잘렸는가. 서버가 **항상** 싣는다(false 여도). */
  truncated: boolean;
  messages: ConversationMessage[];
}

interface ContextItem {
  key: string;
  workspaceId: string;
  summary: string | null;
  ownerId: string | null;
  updatedAt: string | null;
  size: number;
}

interface ContextDetail extends ContextItem {
  value: string | null;
}

/** 목록 줄 — 서버는 본문 칸을 싣지 않는다(10-28 소유자 "목록은 요약만, 본문은 펼칠 때" · 요약 앞 160자).
 *  본문은 팝업이 열릴 때 `GET /entries/:id`(EntryFull). */
interface EntryItem {
  id: number;
  workspaceId: string;
  kind: string;
  fromAgentId: string | null;
  toRole: string;
  summary: string | null;
  status: string;
  supersedesId: number | null;
  createdAt: string | null;
  ackedAt: string | null;
  ackedBy: string | null;
}

/** 한 건 본문 — `GET /api/entries/:id?workspace=`(MCP get_entry 와 같은 조회 · 요약 전체 + 본문 칸). */
interface EntryFull extends EntryItem, EntryNumbered {
  decided: string | null;
  pending: string | null;
  nextActions: string | null;
  pointers: string | null;
}

/** 접힌 달 하나 — 오래되고 끝난 엔트리를 묶는 이름표(서버 src/entries/fold.ts). */
interface MonthDrawer {
  month: string;
  count: number;
  acked: number;
  superseded: number;
}

interface EntriesResponse {
  agentId: string;
  role: string | null;
  /** 돌려받은 수(펼친 것). ⚠️ 총계가 아니다 — total 을 볼 것. */
  count: number;
  /** 이 role 앞으로 온 전체 수. */
  total: number;
  /** 기본 보기면 접힌 것의 색인 — 진행 중 + 최근 days 일 + 최근 minRecent 건만 본문이 온다. */
  folded?: { days: number; minRecent: number; since: string; count: number; months: MonthDrawer[] };
  entries: EntryItem[];
}

/** 서랍 하나의 상태 — 열 때 그 달을 받아 온다(원본은 서버에 그대로 · 접기는 보기일 뿐). */
type DrawerState = { status: 'loading' } | { status: 'error' } | { status: 'ok'; entries: EntryItem[] };

type RightTab = 'context' | 'handoffs';

interface Props {
  workspaceId: string;
  agentId: string;
}

export default function AgentDetail({ workspaceId, agentId }: Props) {
  const [conv, setConv] = useState<ConversationResponse | null>(null);
  const [contextItems, setContextItems] = useState<ContextItem[] | null>(null);
  const [contextDetail, setContextDetail] = useState<ContextDetail | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [entriesData, setEntriesData] = useState<EntriesResponse | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<EntryItem | null>(null);
  const [drawers, setDrawers] = useState<Record<string, DrawerState>>({});
  const [rightTab, setRightTab] = useState<RightTab>('context');

  // 에이전트가 바뀌면 열어 둔 서랍을 닫는다(다른 role 의 달이다). "adjust during render" — setState-in-effect 회피.
  const [prevAgentId, setPrevAgentId] = useState(agentId);
  if (agentId !== prevAgentId) {
    setPrevAgentId(agentId);
    setDrawers({});
  }

  /** 위에 펼쳐 둔 엔트리 — 서랍에서는 뺀다. */
  const openIds = new Set((entriesData?.entries ?? []).map((e) => e.id));

  const toggleDrawer = useCallback(
    (month: string) => {
      if (drawers[month]) {
        setDrawers((d) => {
          const next = { ...d };
          delete next[month];
          return next;
        });
        return;
      }
      setDrawers((d) => ({ ...d, [month]: { status: 'loading' } }));
      axios
        .get<EntriesResponse>(`/api/agents/${encodeURIComponent(agentId)}/entries?month=${encodeURIComponent(month)}`)
        .then((r) => setDrawers((d) => (d[month] ? { ...d, [month]: { status: 'ok', entries: r.data.entries } } : d)))
        .catch(() => setDrawers((d) => (d[month] ? { ...d, [month]: { status: 'error' } } : d)));
    },
    [agentId, drawers],
  );
  const [error, setError] = useState<string | null>(null);

  // 대화창 스크롤 컨테이너 — 새 메시지 도착 시 자동 스크롤 판단용
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastMsgIdRef = useRef<number | null>(null);

  // 데이터 조회 (폴링 재사용). silent=true면 에러 무시(폴링 중 일시 실패 무시)
  const fetchData = useCallback((silent = false) => {
    axios.get<ConversationResponse>(`/api/agents/${encodeURIComponent(agentId)}/conversations`)
      .then((r) => {
        setConv((prev) => {
          // 내용 동일하면 갱신 생략 (불필요한 리렌더/깜빡임 방지).
          // ⛔ 옛 판정은 `count` 와 마지막 id 만 봤다 — 그러면 **읽음 전이(targets.status pending→read)
          //    가 영원히 안 보인다**(둘 다 안 바뀌니까). 5초 폴링 때도 그랬고, 2순위에서 그 축이
          //    이벤트로 오게 되자 격리 인스턴스 실측에서 드러났다(이벤트·재조회는 됐는데 화면은 그대로).
          //    본문 전체를 비교한다 — 764KB 직렬화 두 번은 수 ms 이고, 재조회는 이제 이벤트 때만 온다.
          if (prev && JSON.stringify(prev) === JSON.stringify(r.data)) return prev;
          return r.data;
        });
        setError(null); // 성공 로드는 이전 에러(에이전트 전환·일시 폴링 실패)를 해제
      })
      .catch(() => { if (!silent) setError(t().explorer.detail.convFail); });
    axios.get<ContextItem[]>(`/api/context?workspace=${encodeURIComponent(workspaceId)}`)
      .then((r) => setContextItems(r.data))
      .catch(() => { /* context optional */ });
    axios.get<EntriesResponse>(`/api/agents/${encodeURIComponent(agentId)}/entries`)
      .then((r) => setEntriesData(r.data))
      .catch(() => { /* entries optional */ });
  }, [agentId, workspaceId]);

  useEffect(() => {
    lastMsgIdRef.current = null; // error 초기화는 fetchData 성공 경로에서 처리
    fetchData(false);
    // 바뀔 때만 다시 가져온다 — 메시지·읽음 전이·컨텍스트·인계 어느 쪽이든 `changed` 로 온다.
    // (4단계의 이름 있는 이벤트엔 읽음 전이·인계 훅이 없어 60초 전엔 안 바뀌던 축이다.)
    const unsubscribe = subscribeChanges(workspaceId, DETAIL_TABLES, () => fetchData(true));
    const timer = setInterval(() => fetchData(true), BACKSTOP_INTERVAL);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [fetchData, workspaceId]);

  // 새 메시지 도착 시: 사용자가 맨 아래 근처에 있으면 자동 스크롤 (위로 보는 중이면 방해 안 함)
  useEffect(() => {
    const el = scrollRef.current;
    const lastId = conv?.messages.at(-1)?.id ?? null;
    if (!el || lastId === null) return;
    const isNew = lastMsgIdRef.current !== null && lastId !== lastMsgIdRef.current;
    const firstLoad = lastMsgIdRef.current === null;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (firstLoad || (isNew && nearBottom)) {
      el.scrollTop = el.scrollHeight;
    }
    lastMsgIdRef.current = lastId;
  }, [conv]);

  // 선택 키가 바뀌면 stale 상세를 렌더 중 초기화(React 권장 "adjust during render" — setState-in-effect 회피).
  const [prevSelectedKey, setPrevSelectedKey] = useState(selectedKey);
  if (selectedKey !== prevSelectedKey) {
    setPrevSelectedKey(selectedKey);
    setContextDetail(null);
  }
  useEffect(() => {
    if (!selectedKey) return;
    axios.get<ContextDetail>(`/api/context/${encodeURIComponent(selectedKey)}?workspace=${encodeURIComponent(workspaceId)}`)
      .then((r) => setContextDetail(r.data))
      .catch(() => setContextDetail(null));
  }, [selectedKey, workspaceId]);

  // Close modals on Esc
  useEffect(() => {
    if (!selectedKey && !selectedEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setSelectedKey(null); setSelectedEntry(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedKey, selectedEntry]);

  const L = t().explorer.detail;
  return (
    <div className="flex h-full">
      {/* Conversation */}
      <div className="flex-1 min-w-0 flex flex-col border-r border-gray-700">
        <div className="px-4 py-2 border-b border-gray-700 text-xs flex items-center gap-2 flex-shrink-0">
          <span className="font-semibold text-gray-300 uppercase tracking-wide">Conversation</span>
          {/* ⚠️ 잘렸으면 **잘렸다고 말한다.** 옛 화면은 상한(200)을 총계처럼 찍어서,
              실제 1,489건인 에이전트를 "200 messages" 로 보여줬다(2026-09-18 실측). */}
          {conv &&
            (conv.truncated ? (
              <span className="text-gray-500">
                {L.recent} <span className="text-amber-400">{fmtNum(conv.count)}</span>
                {' / '}
                {fmtNum(conv.total)} messages
                <span className="ml-1 text-[10px] text-amber-500/80" title={L.capTitle(conv.limit)}>
                  {L.cut}
                </span>
              </span>
            ) : (
              <span className="text-gray-500">· {fmtNum(conv.count)} messages</span>
            ))}
          <span className="ml-auto flex items-center gap-1 text-[10px] text-green-500" title={L.liveTitle}>
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
            live
          </span>
        </div>
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {error && <div className="text-xs text-red-400">{error}</div>}
          {!conv && !error && <div className="text-xs text-gray-500">{L.loading}</div>}
          {conv && conv.messages.length === 0 && (
            <div className="text-xs text-gray-500">{L.noMessages}</div>
          )}
          {conv?.messages.map((m) => {
            const isOut = m.direction === 'out';
            return (
              <div key={m.id} className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] rounded-lg px-3 py-2 ${
                  m.isDirect
                    ? 'bg-fuchsia-900/30 border border-fuchsia-700/60'
                    : isOut ? 'bg-blue-900/40 border border-blue-800' : 'bg-gray-800 border border-gray-700'
                }`}>
                  <div className="flex items-center gap-2 text-[10px] text-gray-400 mb-1">
                    <span className="font-mono">{isOut ? '→' : '←'}</span>
                    <span className="font-medium text-gray-300">
                      {isOut ? `to ${m.targets.map((t) => t.toAgentId).filter(Boolean).join(', ') || '—'}` : `from ${m.fromAgentId ?? '—'}`}
                    </span>
                    {m.isDirect ? (
                      <span className="px-1 rounded bg-fuchsia-800/60 text-fuchsia-200 font-medium" title="cross-workspace direct message">DM</span>
                    ) : null}
                    {m.type && (
                      <span className="px-1 rounded bg-gray-700 text-gray-300">{m.type}</span>
                    )}
                    <span className="ml-auto">{m.createdAt ? fmtDateTime(m.createdAt) : ''}</span>
                  </div>
                  <MessageContent content={m.content} />
                  {m.targets.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-gray-500">
                      {m.targets.map((t, i) => (
                        <span key={i} className="px-1 rounded bg-gray-900 border border-gray-700">
                          {t.toAgentId}: {t.status ?? 'pending'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right panel: Context / Handoffs tabs */}
      <aside className="w-80 flex-shrink-0 flex flex-col bg-gray-950">
        <div className="flex border-b border-gray-700 flex-shrink-0">
          <button
            onClick={() => setRightTab('context')}
            className={`flex-1 px-3 py-2 text-xs font-semibold uppercase tracking-wide ${
              rightTab === 'context' ? 'text-white border-b-2 border-blue-500 bg-gray-900' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            Context{contextItems ? ` (${contextItems.length})` : ''}
          </button>
          <button
            onClick={() => setRightTab('handoffs')}
            className={`flex-1 px-3 py-2 text-xs font-semibold uppercase tracking-wide ${
              rightTab === 'handoffs' ? 'text-white border-b-2 border-fuchsia-500 bg-gray-900' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            Handoffs{entriesData ? ` (${entriesData.total ?? entriesData.count})` : ''}
          </button>
        </div>

        {/* Context tab */}
        {rightTab === 'context' && (
          <div className="flex-1 overflow-y-auto">
            {!contextItems && <div className="p-3 text-xs text-gray-500">{L.loading}</div>}
            {contextItems?.length === 0 && (
              <div className="p-3 text-xs text-gray-500">{L.noContext}</div>
            )}
            {contextItems?.map((c) => (
              <button
                key={c.key}
                onClick={() => setSelectedKey(c.key === selectedKey ? null : c.key)}
                className={`w-full text-left px-3 py-2 border-b border-gray-800 hover:bg-gray-800 ${
                  selectedKey === c.key ? 'bg-gray-800' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-blue-300 truncate">{c.key}</span>
                  <span className="ml-auto text-[10px] text-gray-500">{formatBytes(c.size)}</span>
                </div>
                {c.summary && (
                  <div className="text-[10px] text-gray-400 mt-0.5 line-clamp-2">{c.summary}</div>
                )}
                <div className="flex items-center gap-2 text-[10px] text-gray-600 mt-0.5">
                  {c.ownerId && <span>owner: {c.ownerId}</span>}
                  {c.updatedAt && <span>· {fmtDateTime(c.updatedAt)}</span>}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Handoffs tab */}
        {rightTab === 'handoffs' && (
          <div className="flex-1 overflow-y-auto">
            {!entriesData && <div className="p-3 text-xs text-gray-500">{L.loading}</div>}
            {entriesData && entriesData.role === null && (
              <div className="p-3 text-xs text-gray-500">{L.noRole}</div>
            )}
            {entriesData && entriesData.role !== null && (entriesData.total ?? entriesData.count) === 0 && (
              <div className="p-3 text-xs text-gray-500">
                {rich(L.noEntries, { role: <span className="font-mono text-fuchsia-300">{entriesData.role}</span> })}
              </div>
            )}
            {entriesData?.entries.map((e) => (
              <EntryRow key={e.id} entry={e} onOpen={setSelectedEntry} />
            ))}
            {/* 지난 기록 — 오래되고 끝난 것은 달별 서랍으로 접혀 온다(원본은 그대로 · 열면 그 달을 받아 온다). */}
            {entriesData?.folded && entriesData.folded.months.length > 0 && (
              <div className="border-t border-gray-700">
                <div
                  className="px-3 py-2 text-[10px] text-gray-500"
                  title={L.foldTitle(entriesData.folded.days, entriesData.folded.minRecent)}
                >
                  {L.foldHead(entriesData.folded.since, entriesData.folded.count)}
                </div>
                {entriesData.folded.months.map((m) => {
                  const st = drawers[m.month];
                  return (
                    <div key={m.month} className="border-b border-gray-800">
                      <button
                        onClick={() => toggleDrawer(m.month)}
                        className="w-full text-left px-3 py-1.5 flex items-center gap-2 text-xs hover:bg-gray-800"
                        aria-expanded={!!st}
                      >
                        <span className="text-gray-500 w-3">{st ? '▾' : '▸'}</span>
                        <span className="font-mono text-gray-300">{m.month}</span>
                        <span className="text-gray-500">{L.monthCount(m.count)}</span>
                        <span className="ml-auto text-[10px] text-gray-600">
                          acked {m.acked}
                          {m.superseded > 0 ? ` · superseded ${m.superseded}` : ''}
                        </span>
                      </button>
                      {st?.status === 'loading' && <div className="px-6 py-1 text-[10px] text-gray-500">{L.monthLoading}</div>}
                      {st?.status === 'error' && <div className="px-6 py-1 text-[10px] text-red-400">{L.monthFail}</div>}
                      {st?.status === 'ok' && (
                        <div className="bg-gray-900/40">
                          {/* `?month=` 는 그 달 **전부**를 준다 — 위에 이미 펼친 것(최근 14일·진행 중·최근 5건)은 빼야 서랍 머리의
                              건수와 맞고 중복이 안 생긴다(격리 허브 + 실제 데이터로 화면을 열어 보고 찾은 중복). */}
                          {st.entries
                            .filter((e) => !openIds.has(e.id))
                            .map((e) => (
                              <EntryRow key={e.id} entry={e} onOpen={setSelectedEntry} />
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Context Modal */}
      {selectedKey && (
        <ContextModal
          contextKey={selectedKey}
          detail={contextDetail}
          onClose={() => setSelectedKey(null)}
        />
      )}

      {/* Entry Modal */}
      {selectedEntry && (
        <EntryModal key={selectedEntry.id} entry={selectedEntry} onClose={() => setSelectedEntry(null)} />
      )}
    </div>
  );
}

interface ModalProps {
  contextKey: string;
  detail: ContextDetail | null;
  onClose: () => void;
}

function ContextModal({ contextKey, detail, onClose }: ModalProps) {
  const formatted = formatValue(detail?.value);
  const [rawMode, setRawMode] = useState(false);
  const canToggle = formatted.lang === 'markdown' || formatted.lang === 'json';
  const L = t().explorer.detail;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
      onClick={onClose}
    >
      <div
        className="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl flex flex-col w-full max-w-5xl max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-3 border-b border-gray-700 flex-shrink-0">
          <div className="flex flex-col min-w-0 flex-1">
            <span className="text-sm font-mono text-blue-300 truncate">{contextKey}</span>
            {detail && (
              <div className="flex items-center gap-3 text-[11px] text-gray-500 mt-0.5">
                {detail.ownerId && <span>owner: {detail.ownerId}</span>}
                {detail.updatedAt && <span>· updated {fmtDateTime(detail.updatedAt)}</span>}
                <span className="ml-auto px-2 py-0.5 rounded bg-gray-800 text-gray-300">
                  {formatted.lang}
                </span>
                <span>{formatBytes(detail.value?.length ?? 0)}</span>
              </div>
            )}
            {detail?.summary && (
              <div className="text-[11px] text-gray-400 mt-1 line-clamp-2">{detail.summary}</div>
            )}
          </div>
          {canToggle && (
            <button
              onClick={() => setRawMode(!rawMode)}
              className="text-[10px] px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300"
              title={L.rawToggleTitle}
            >
              {rawMode ? 'Rendered' : 'Raw'}
            </button>
          )}
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white text-xl leading-none px-2"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-gray-950 p-4">
          {!detail ? (
            <div className="text-xs text-gray-500">{L.loading}</div>
          ) : detail.value === null || detail.value === '' ? (
            <div className="text-xs text-gray-500">(empty)</div>
          ) : rawMode ? (
            <pre className="text-[12px] text-gray-200 whitespace-pre-wrap break-words font-mono leading-relaxed">
              {detail.value}
            </pre>
          ) : formatted.lang === 'json' ? (
            <JsonView text={formatted.text} />
          ) : formatted.lang === 'markdown' ? (
            <MessageContent content={formatted.text} collapsible={false} />
          ) : (
            <pre className="text-[12px] text-gray-200 whitespace-pre-wrap break-words font-mono leading-relaxed">
              {formatted.text}
            </pre>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-2 border-t border-gray-700 flex-shrink-0">
          <button
            onClick={() => detail?.value && navigator.clipboard.writeText(detail.value)}
            className="text-xs px-3 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300"
            disabled={!detail?.value}
          >
            Copy
          </button>
          <button
            onClick={onClose}
            className="text-xs px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white"
          >
            Close (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}

type Lang = 'json' | 'markdown' | 'text';

function formatValue(raw: string | null | undefined): { text: string; lang: Lang } {
  if (!raw) return { text: '', lang: 'text' };
  const trimmed = raw.trim();
  // 1) JSON 우선 감지
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);
      return { text: JSON.stringify(parsed, null, 2), lang: 'json' };
    } catch {
      // fall through
    }
  }
  // 2) Markdown 휴리스틱 — 시그널 점수가 임계 이상이면 markdown
  if (isLikelyMarkdown(raw)) {
    return { text: raw, lang: 'markdown' };
  }
  return { text: raw, lang: 'text' };
}

function isLikelyMarkdown(raw: string): boolean {
  let score = 0;
  // 헤더 — 줄 시작에 #, ##, ### 등
  if (/(^|\n)#{1,6}\s/.test(raw)) score += 2;
  // 코드블록 (펜스)
  if (/```[\s\S]*?```/.test(raw)) score += 2;
  // 표 — 헤더 구분선 패턴
  if (/\n\|[-:\s|]+\|/.test(raw)) score += 2;
  // 리스트 (- / * / 1.)
  if (/(^|\n)\s*[-*]\s/.test(raw) || /(^|\n)\s*\d+\.\s/.test(raw)) score += 1;
  // 인라인 강조
  if (/\*\*[^*\n]+\*\*/.test(raw)) score += 1;
  if (/`[^`\n]+`/.test(raw)) score += 1;
  // 링크
  if (/\[[^\]]+\]\([^)]+\)/.test(raw)) score += 1;
  // 인용
  if (/(^|\n)>\s/.test(raw)) score += 1;
  return score >= 2;
}

// Lightweight JSON syntax highlighter (no deps)
function JsonView({ text }: { text: string }) {
  const html = highlightJson(text);
  return (
    <pre
      className="text-[12px] font-mono leading-relaxed whitespace-pre-wrap break-words"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function highlightJson(json: string): string {
  const escaped = escapeHtml(json);
  return escaped.replace(
    /("(\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let cls = 'text-amber-300'; // number
      if (/^"/.test(match)) {
        cls = /:$/.test(match) ? 'text-sky-300' : 'text-emerald-300'; // key vs string
      } else if (/true|false/.test(match)) {
        cls = 'text-purple-300';
      } else if (/null/.test(match)) {
        cls = 'text-gray-500';
      }
      return `<span class="${cls}">${match}</span>`;
    },
  );
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function EntryRow({ entry: e, onOpen }: { entry: EntryItem; onOpen: (e: EntryItem) => void }) {
  return (
    <button onClick={() => onOpen(e)} className="w-full text-left px-3 py-2 border-b border-gray-800 hover:bg-gray-800">
      <div className="flex items-center gap-1.5">
        <span className={`text-[9px] px-1 rounded ${e.kind === 'handoff' ? 'bg-fuchsia-900/50 text-fuchsia-200' : 'bg-cyan-900/50 text-cyan-200'}`}>
          {e.kind}
        </span>
        <EntryStatusBadge status={e.status} />
        <span className="ml-auto text-[10px] text-gray-600">#{e.id}</span>
      </div>
      <div className="text-xs text-gray-200 mt-1 line-clamp-2">{e.summary || '(no summary)'}</div>
      <div className="flex items-center gap-2 text-[10px] text-gray-600 mt-0.5">
        {e.fromAgentId && <span className="truncate">from {e.fromAgentId}</span>}
        {e.createdAt && <span className="ml-auto flex-shrink-0">{fmtDateTime(e.createdAt)}</span>}
      </div>
    </button>
  );
}

function EntryStatusBadge({ status }: { status: string }) {
  const cls = status === 'active'
    ? 'bg-green-900/50 text-green-300'
    : status === 'acked'
    ? 'bg-blue-900/50 text-blue-300'
    : 'bg-gray-800 text-gray-500'; // superseded
  return <span className={`text-[9px] px-1 rounded ${cls}`}>{status}</span>;
}

interface EntryModalProps {
  entry: EntryItem;
  onClose: () => void;
}

function EntryModal({ entry: row, onClose }: EntryModalProps) {
  // 본문은 열 때 받는다(10-28 · 목록은 요약만) — 받기 전엔 목록 줄(머리 칸 + 요약 앞부분)을 그대로 보여 준다.
  // 엔트리마다 새로 뜬다(부르는 쪽 key={id}) — 그래서 여기서 상태를 되돌리지 않는다.
  const [full, setFull] = useState<EntryFull | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    axios
      .get<EntryFull>(`/api/entries/${row.id}?workspace=${encodeURIComponent(row.workspaceId)}`)
      .then((r) => { if (alive) setFull(r.data); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [row.id, row.workspaceId]);
  const entry: EntryItem = full ?? row;
  const decided = parseJsonArr(full?.decided ?? null);
  const pending = parseJsonArr(full?.pending ?? null);
  const nextActions = parseJsonArr(full?.nextActions ?? null);
  const pointers = parseJsonObj(full?.pointers ?? null);
  const L = t().explorer.detail;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose}>
      <div
        className="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl flex flex-col w-full max-w-3xl max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-700 flex-shrink-0">
          <span className={`text-[10px] px-1.5 py-0.5 rounded ${entry.kind === 'handoff' ? 'bg-fuchsia-900/50 text-fuchsia-200' : 'bg-cyan-900/50 text-cyan-200'}`}>
            {entry.kind}
          </span>
          <EntryStatusBadge status={entry.status} />
          <span className="text-xs font-mono text-gray-400">#{entry.id}</span>
          {entry.supersedesId && (
            <span className="text-[10px] text-gray-500">supersedes #{entry.supersedesId}</span>
          )}
          <button onClick={onClose} className="ml-auto text-gray-500 hover:text-white text-xl leading-none px-2" aria-label="Close">×</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-gray-950 p-5 space-y-4 text-xs text-gray-200">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
            {entry.fromAgentId && <span>from: <span className="text-gray-300">{entry.fromAgentId}</span></span>}
            <span>to_role: <span className="text-fuchsia-300 font-mono">{entry.toRole}</span></span>
            {entry.createdAt && <span>created: {fmtDateTime(entry.createdAt)}</span>}
            {entry.ackedBy && <span>acked by: <span className="text-blue-300">{entry.ackedBy}</span> {entry.ackedAt ? `(${fmtDateTime(entry.ackedAt)})` : ''}</span>}
          </div>

          {entry.summary && (
            <Section title="Summary"><div className="whitespace-pre-wrap">{entry.summary}</div></Section>
          )}
          {!full && !failed && <div className="text-[11px] text-gray-500">{L.bodyLoading}</div>}
          {failed && (
            <div className="text-[11px] text-red-400">{L.bodyFail}</div>
          )}
          {full?.changes && <EntryChanges changes={full.changes} />}
          {decided.length > 0 && <Section title="Decided">{full?.items?.decided ? <EntryItemList items={full.items.decided} /> : <BulletList items={decided} />}</Section>}
          {pending.length > 0 && <Section title="Pending">{full?.items?.pending ? <EntryItemList items={full.items.pending} /> : <BulletList items={pending} />}</Section>}
          {nextActions.length > 0 && <Section title="Next Actions">{full?.items?.nextActions ? <EntryItemList items={full.items.nextActions} /> : <BulletList items={nextActions} />}</Section>}
          {pointers && (
            <Section title="Pointers">
              <pre className="text-[11px] font-mono text-gray-300 whitespace-pre-wrap break-words bg-black/40 rounded p-2">
                {JSON.stringify(pointers, null, 2)}
              </pre>
            </Section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-5 py-2 border-t border-gray-700 flex-shrink-0">
          <button onClick={onClose} className="text-xs px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white">Close (Esc)</button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-gray-500 font-semibold mb-1">{title}</div>
      {children}
    </div>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc list-outside pl-5 space-y-0.5">
      {items.map((it, i) => <li key={i} className="marker:text-gray-600">{it}</li>)}
    </ul>
  );
}

function parseJsonArr(v: string | null): string[] {
  if (!v) return [];
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch { return []; }
}

function parseJsonObj(v: string | null): Record<string, unknown> | null {
  if (!v) return null;
  try {
    const parsed = JSON.parse(v);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}
