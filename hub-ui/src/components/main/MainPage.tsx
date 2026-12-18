import { useEffect, useMemo, useState } from 'react';
import AgentList from '../AgentList';
import DetailPanel from './DetailPanel';
import UserWaitingPanel from './UserWaitingPanel';
import type { LiveStatus } from '../../live/changes';
import type { MainData } from './mainData';
import {
  agentMarks,
  clock,
  filterLines,
  KIND_LABEL,
  lineActor,
  lineTarget,
  lineText,
  lockRows,
  nothingWaiting,
  rescope,
  scopeKey,
  shortAgent,
  sortThreads,
  threadSummary,
  waitingItems,
  type HistoryKind,
  type HistoryResponse,
  type Scoped,
  type Target,
  type ThreadsResponse,
  type WaitItem,
} from './mainView';
import { useStatusCatalog } from '../reports/useStatusCatalog';
import { liveTable, t } from '../../i18n';

// 메인 화면(Flow 탭 · 11-07 · 기획 hub-main-page-plan #2196) — 옛 통신 그래프 · 메시지 목록 자리에:
//   가운데 = 지금 기다리는 것(오래 기다린 순서) + 대화 줄기(+ 누른 항목) · 오른쪽 = 실행 히스토리(그날 · 크게 보기) · 왼쪽 = 에이전트(표시 셋).
//   폰(md 아래) = 기다리는 것 → 대화 줄기 → 히스토리 순으로 쌓고 누른 항목은 화면을 덮는다.
// 자료는 App.tsx 가 Flow 탭에서만 받는다(mainData.ts) — 여기는 그리기와 누름만. "N분째"는 30초마다 다시 그린다(응답은 시계를 안 읽는다).
export type OpenTab = 'reports' | 'machines' | 'files' | 'explorer';
interface Props {
  workspace: string | null;
  data: MainData;
  sseStatus: LiveStatus;
  /** 히스토리 · 줄기의 날짜(null = 오늘) */
  onDate: (date: string | null) => void;
  onOpenTab: (tab: OpenTab) => void;
  /** 시험용 — 주면 시계를 멈춘다 */
  nowMs?: number;
  initialSelected?: Target;
  initialWide?: boolean;
}

const targetKey = (t: Target) => (t ? `${t.kind}:${'id' in t ? t.id : 'key' in t ? t.key : t.tab}` : '');

export default function MainPage({ workspace, data, sseStatus, onDate, onOpenTab, nowMs: fixedNow, initialSelected = null, initialWide = false }: Props) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (fixedNow !== undefined) return;
    const t = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [fixedNow]);
  const nowMs = fixedNow ?? tick;
  // 누른 항목 = 그 워크스페이스에서만(11-14 #2211 대시보드-2) — 바뀌면 그려 보는 동안 비운다(효과 없이 · 옛 본문과 새 워크스페이스의 403 · 404 가 함께 안 그려진다)
  const pickScope = scopeKey(workspace);
  const [pick, setPick] = useState<Scoped<Target>>(() => ({ scope: pickScope, value: initialSelected }));
  const pickNow = rescope(pick, pickScope, null);
  if (pickNow !== pick) setPick(pickNow);
  const selected = pickNow.value;
  const setSelected = (t: Target) => setPick({ scope: pickScope, value: t });
  const [wide, setWide] = useState(initialWide);
  const L = t().main.page;

  const locks = useMemo(() => lockRows(data.machines, workspace), [data.machines, workspace]);
  const marks = useMemo(() => agentMarks(data.agents ?? [], data.now, data.machines, nowMs), [data.agents, data.now, data.machines, nowMs]);
  const open = (t: Target) => {
    if (!t) return;
    if (t.kind === 'tab') onOpenTab(t.tab);
    else setSelected(t);
  };
  const detail =
    selected && selected.kind !== 'tab' && workspace ? (
      <DetailPanel
        key={targetKey(selected)}
        workspace={workspace}
        target={selected}
        onOpen={open}
        onClose={() => setSelected(null)}
        className={
          wide
            ? 'fixed inset-0 z-40 md:static md:z-auto md:inset-auto md:w-[26rem] md:flex-shrink-0 md:border-l'
            : // Below xl the middle column is narrower than the panel's 26rem, so the panel ran over the history column.
              // There the opened item takes the place of the threads list; from xl on the two stand side by side.
              'fixed inset-0 z-40 md:static md:z-auto md:inset-auto md:flex-1 md:min-w-0 xl:flex-none xl:w-[26rem] xl:border-l'
        }
      />
    ) : null;

  const history = (
    <HistoryPanel
      workspace={workspace}
      history={data.history}
      nowMs={nowMs}
      wide={wide}
      onWide={setWide}
      onDate={onDate}
      onOpen={open}
    />
  );

  return (
    <div className="flex flex-1 min-h-0" data-main-page>
      {/* 왼쪽 — 에이전트(그대로 + 표시 셋) */}
      <aside className="hidden md:flex w-52 flex-shrink-0 bg-gray-900 border-r border-gray-700 overflow-hidden flex-col">
        <AgentList agents={data.agents ?? []} sseStatus={sseStatus} marks={marks} workspace={workspace} />
      </aside>
      {wide ? (
        <div className="flex flex-1 min-w-0 min-h-0">
          <main className="flex-1 min-w-0 flex flex-col min-h-0">{history}</main>
          {detail}
        </div>
      ) : (
        <div className="flex-1 min-w-0 flex flex-col overflow-y-auto md:overflow-hidden md:flex-row">
          <main className="flex flex-col min-w-0 md:flex-1 md:min-h-0">
            <UserWaitingPanel waiting={data.waiting} nowMs={nowMs} />
            <NowPanel workspace={workspace} data={data} locks={locks} nowMs={nowMs} onOpen={open} />
            <div className="flex md:flex-1 md:min-h-0 min-w-0">
              <ThreadsPanel
                workspace={workspace}
                threads={data.threads}
                onOpen={open}
                selectedId={selected?.kind === 'thread' ? selected.id : null}
                className={detail ? 'md:hidden xl:flex' : ''}
              />
              {detail}
            </div>
          </main>
          <aside className="flex flex-col min-w-0 border-t md:border-t-0 md:border-l border-gray-700 md:w-80 lg:w-96 md:flex-shrink-0 md:min-h-0">{history}</aside>
          {/* 폰 — 에이전트는 맨 아래 접어서 */}
          <details className="md:hidden border-t border-gray-700">
            <summary className="px-3 py-2 text-xs text-gray-300">{L.agents(data.agents?.length ?? 0)}</summary>
            <AgentList agents={data.agents ?? []} sseStatus={sseStatus} marks={marks} workspace={workspace} />
          </details>
        </div>
      )}
    </div>
  );
}

const KIND_TONE: Record<WaitItem['kind'], string> = {
  question: 'bg-amber-900/60 text-amber-200',
  handoff: 'bg-fuchsia-900/60 text-fuchsia-200',
  offline: 'bg-gray-700 text-gray-200',
  lock: 'bg-sky-900/60 text-sky-200',
  report: 'bg-emerald-900/60 text-emerald-200',
};
/** 기다리는 것 한 줄의 종류 배지 — 사전(i18n/ko/main.ts page.kindWord · 읽을 때마다 지금 언어) */
const KIND_WORD: Record<WaitItem['kind'], string> = liveTable((d) => d.main.page.kindWord);

export function NowPanel({ workspace, data, locks, nowMs, onOpen }: { workspace: string | null; data: MainData; locks: ReturnType<typeof lockRows>; nowMs: number; onOpen: (t: Target) => void }) {
  // Reports the user decides stand in the list above, for every workspace — here only the ones others decide
  const now = data.now && data.waiting ? { ...data.now, reports: data.now.reports.filter((r) => r.decider !== 'user') } : data.now;
  const { items, folded } = waitingItems(now, locks, workspace, nowMs);
  const empty = nothingWaiting(now, nowMs, locks);
  const L = t().main.page;
  return (
    <section className="flex-shrink-0 md:max-h-[45%] flex flex-col min-h-0 border-b border-gray-700" aria-label={L.nowTitle}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-800">
        <span className="text-xs font-semibold text-gray-200">{L.nowTitle}</span>
        <span className="text-[10px] text-gray-500">{L.nowHint(data.now?.questionAfterMinutes ?? 30)}</span>
        {items.length > 0 && <span className="ml-auto text-[10px] text-amber-300">{items.length}</span>}
      </div>
      <div className="overflow-y-auto min-h-0">
        {!data.now ? (
          <div className="px-3 py-2 text-xs text-gray-500">{L.loading}</div>
        ) : empty ? (
          <div className="px-3 py-2 text-xs text-gray-400">{L.nothingWaiting}</div>
        ) : (
          <ul>
            {items.map((it) => (
              <li key={it.key}>
                <button type="button" onClick={() => onOpen(it.target)} className="w-full text-left px-3 py-1.5 hover:bg-gray-800 flex items-baseline gap-2 border-b border-gray-800/60" data-wait={it.kind}>
                  <span className={`text-[9px] px-1 rounded flex-shrink-0 ${KIND_TONE[it.kind]}`}>{KIND_WORD[it.kind]}</span>
                  <span className="text-xs text-gray-100 truncate shrink-0 max-w-[65%]">{it.title}</span>
                  <span className="text-[10px] text-gray-400 truncate min-w-0">{it.detail}</span>
                </button>
              </li>
            ))}
            {folded > 0 && <li className="px-3 py-1.5 text-[10px] text-gray-500">{L.folded(folded)}</li>}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ThreadsPanel({ workspace, threads, onOpen, selectedId, className = '' }: { workspace: string | null; threads: ThreadsResponse | null; onOpen: (t: Target) => void; selectedId: number | null; className?: string }) {
  const list = threads ? sortThreads(threads.threads) : [];
  const openCount = list.filter((t) => t.open).length;
  const L = t().main.page;
  return (
    <section className={`flex-1 min-w-0 flex flex-col min-h-0 ${className}`} aria-label={L.threadsTitle}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-800">
        <span className="text-xs font-semibold text-gray-200">{L.threadsTitle}</span>
        <span className="text-[10px] text-gray-500">
          {threads ? L.threadsMeta(`${threads.date}${threads.today ? L.todayMark : ''}`, list.length, threads.messages) : ''}
        </span>
        {openCount > 0 && <span className="ml-auto text-[10px] text-amber-300">{L.openCount(openCount)}</span>}
      </div>
      <div className="overflow-y-auto min-h-0 md:flex-1">
        {!threads ? (
          <div className="px-3 py-2 text-xs text-gray-500">{L.loading}</div>
        ) : list.length === 0 ? (
          <div className="px-3 py-2 text-xs text-gray-400">{L.noMessages}</div>
        ) : (
          <ul>
            {list.map((t) => {
              const s = threadSummary(t, workspace);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpen({ kind: 'thread', id: t.id })}
                    className={`w-full text-left px-3 py-1.5 border-b border-gray-800/60 hover:bg-gray-800 ${selectedId === t.id ? 'bg-gray-800' : ''}`}
                    data-thread={t.id}
                  >
                    <div className="flex items-baseline gap-2">
                      <span className={`text-[9px] px-1 rounded flex-shrink-0 ${t.open ? 'bg-amber-900/60 text-amber-200' : 'bg-gray-800 text-gray-400'}`}>{t.open ? L.open : L.closed}</span>
                      <span className="text-xs text-gray-100 truncate">{s.people}</span>
                      {t.cross && <span className="text-[9px] px-1 rounded bg-indigo-900/60 text-indigo-200 flex-shrink-0">DM</span>}
                      <span className="ml-auto text-[10px] text-gray-500 flex-shrink-0">{clock(t.lastAt)}</span>
                    </div>
                    <div className="text-[10px] text-gray-400 ml-9 truncate">{s.meta}</div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

interface HistoryFilter {
  kind: HistoryKind | '';
  agent: string;
}
const NO_FILTER: HistoryFilter = { kind: '', agent: '' };

export function HistoryPanel({
  workspace,
  history,
  nowMs,
  wide,
  onWide,
  onDate,
  onOpen,
}: {
  workspace: string | null;
  history: HistoryResponse | null;
  nowMs: number;
  wide: boolean;
  onWide: (w: boolean) => void;
  onDate: (d: string | null) => void;
  onOpen: (t: Target) => void;
}) {
  // 거르개 = 그 워크스페이스의 그날에만(11-14 #2211 대시보드-2) — 날짜 · 워크스페이스가 바뀌면 "전부"로(새 날에 없는 종류 · 사람이 남아 다 걸러지지 않게)
  const filterScope = scopeKey(workspace, history?.date);
  const [filter, setFilter] = useState<Scoped<HistoryFilter>>(() => ({ scope: filterScope, value: NO_FILTER }));
  const filterNow = rescope(filter, filterScope, NO_FILTER);
  if (filterNow !== filter) setFilter(filterNow);
  const { kind, agent } = filterNow.value;
  const setKind = (k: HistoryKind | '') => setFilter({ scope: filterScope, value: { ...filterNow.value, kind: k } });
  const setAgent = (a: string) => setFilter({ scope: filterScope, value: { ...filterNow.value, agent: a } });
  const lines = history ? (wide ? filterLines(history.lines, { kind, agent }) : history.lines) : [];
  // 리포트 상태 이름 = 서버 상태 표(한 번 받아 Reports 탭과 함께 쓴다 · 폴링 없음)
  const catalog = useStatusCatalog();
  const actors = useMemo(() => [...new Set((history?.lines ?? []).map(lineActor).filter((x): x is string => !!x))].sort(), [history]);
  const L = t().main.page;
  return (
    <section className="flex flex-col min-h-0 md:flex-1" aria-label={L.historyTitle}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-800">
        <span className="text-xs font-semibold text-gray-200">{L.historyTitle}</span>
        {history && (
          <span className="flex items-center gap-1 text-[10px] text-gray-400">
            <button type="button" className="px-1 rounded hover:bg-gray-800" onClick={() => onDate(history.prevDate)} aria-label={L.prevDay}>
              ◀
            </button>
            <span className="text-gray-300">{history.date}{history.today ? L.todayMark : ''}</span>
            <button
              type="button"
              className="px-1 rounded hover:bg-gray-800 disabled:opacity-30"
              disabled={!history.nextDate}
              onClick={() => onDate(history.nextDate && !history.today ? history.nextDate : null)}
              aria-label={L.nextDay}
            >
              ▶
            </button>
            {!history.today && (
              <button type="button" className="px-1 rounded text-blue-300 hover:bg-gray-800" onClick={() => onDate(null)}>
                {L.today}
              </button>
            )}
          </span>
        )}
        <button type="button" className="ml-auto text-[10px] px-1.5 py-0.5 rounded border border-gray-700 text-gray-300 hover:bg-gray-800" onClick={() => onWide(!wide)}>
          {wide ? L.narrow : L.wide}
        </button>
      </div>
      {wide && history && (
        <div className="flex flex-wrap gap-2 px-3 py-1.5 border-b border-gray-800 text-[11px]">
          <select className="bg-gray-800 border border-gray-700 rounded px-1 py-0.5" value={kind} onChange={(e) => setKind(e.target.value as HistoryKind | '')} aria-label={L.kind}>
            <option value="">{L.kindAll}</option>
            {Object.keys(history.counts).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k as HistoryKind] ?? k} {history.counts[k]}
              </option>
            ))}
          </select>
          <select className="bg-gray-800 border border-gray-700 rounded px-1 py-0.5" value={agent} onChange={(e) => setAgent(e.target.value)} aria-label={L.actor}>
            <option value="">{L.actorAll}</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {shortAgent(a, workspace)}
              </option>
            ))}
          </select>
          <span className="text-gray-500 self-center">{L.lineCount(lines.length)}</span>
        </div>
      )}
      <div className="overflow-y-auto min-h-0 md:flex-1">
        {!history ? (
          <div className="px-3 py-2 text-xs text-gray-500">{L.loading}</div>
        ) : lines.length === 0 ? (
          <div className="px-3 py-2 text-xs text-gray-400">{L.noEvents}</div>
        ) : (
          <ol>
            {lines.map((l, i) => {
              const t = lineTarget(l);
              const body = (
                <>
                  <span className="text-[10px] text-gray-500 font-mono flex-shrink-0">{clock(l.at)}</span>
                  <span className="text-[9px] px-1 rounded bg-gray-800 text-gray-400 flex-shrink-0">{KIND_LABEL[l.kind]}</span>
                  <span className={`text-[11px] text-gray-200 ${wide ? '' : 'truncate'}`}>{lineText(l, workspace, nowMs, catalog)}</span>
                </>
              );
              return (
                <li key={`${l.kind}:${l.at}:${i}`} data-line={l.kind}>
                  {t ? (
                    <button type="button" onClick={() => onOpen(t)} className="w-full text-left px-3 py-1 flex items-baseline gap-2 hover:bg-gray-800 border-b border-gray-800/40">
                      {body}
                    </button>
                  ) : (
                    <div className="px-3 py-1 flex items-baseline gap-2 border-b border-gray-800/40">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {history && (history.truncated || history.skipped.length > 0) && (
          <div className="px-3 py-1.5 text-[10px] text-gray-500">
            {history.truncated ? L.truncated : ''}
            {history.skipped.length > 0 ? L.skipped(history.skipped.join(', ')) : ''}
          </div>
        )}
      </div>
    </section>
  );
}
