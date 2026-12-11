import { useCallback, useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { MACHINES_POLL_MS } from '../../pollPolicy';
import {
  durationText,
  elapsedSince,
  claimBadge,
  eventDot,
  eventLabel,
  forceReasonOrStop,
  forceWarning,
  groupByDay,
  hhmm,
  holderEnd,
  holderProgress,
  localShort,
  modeRuleText,
  modeTone,
  queueEnd,
  refreshedText,
  ruleVersions,
  rulesDiff,
  splitAgent,
  statusHeadline,
  waitText,
  type EndedView,
  type EventView,
  type HeldView,
  type MachineDetail,
  type MachineSummary,
  type MachinesResponse,
  type QueueView,
} from './machinesView';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';

// Machines 탭 — 머신 잠금의 **사용자 화면**(설계 docs/DESIGN-machine-lock.md §10). 머신은 허브 전역이라 워크스페이스를 고르지 않는다.
// 강제 해제는 사용자 전용이고 이 탭이 그 유일한 입구다(에이전트 툴엔 없다 · 서버는 사람 로그인(대시보드 세션)으로 막는다 · ip·ua 기록).
// 폴링: machine_* 표는 write_gen 감시 대상이 아니라 live 로 못 바꾼다 — 이 탭이 열려 있을 때만 15초(MACHINES_POLL_MS — 메인 화면 머신 줄과 같은 주기 · pollPolicy.ts).
// 상세의 짜임(2026-10-12)은 Claude Design 시안("머신 상세 개선안")을 따랐다 — 상태 · 쥔 쪽/줄 · 잠금 단위 기록 · 규칙표 · 등록 에이전트.
// 판정(같이 돌 수 있나 · 바로 잡히나 · 왜 기다리나 · 기한 · 줄 생존)은 서버가 준 값만 쓴다(machinesView.ts 머리 · 끝 = effectiveExpiresAt · timesOutAt).

const API = '/api';

function usePolled<T>(
  url: string,
  tick: number,
  onLoaded: (at: number) => void,
): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = (silent: boolean) =>
      axios
        .get<T>(url)
        .then((r) => {
          if (!alive) return;
          setData(r.data);
          setError(null);
          onLoaded(Date.now());
        })
        .catch(() => {
          if (alive && !silent) setError(t().machines.page.loadFailed);
        });
    load(false);
    const timer = setInterval(() => load(true), MACHINES_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [url, tick, onLoaded]);
  return { data, error };
}

export default function MachinesPage() {
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const L = t().machines.page;
  return (
    <div className="flex flex-col h-full bg-gray-900 text-gray-100">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-700 text-xs flex-shrink-0">
        <button className="text-gray-400 hover:text-white" onClick={() => setOpen(null)}>
          Machines
        </button>
        {open && (
          <>
            <span className="text-gray-600">/</span>
            <span className="text-white font-medium">{open}</span>
          </>
        )}
        <span className="ml-auto text-gray-500">{refreshedText(loadedAt, now)}</span>
        <button className="px-2 py-1 rounded bg-gray-700 hover:bg-gray-600" onClick={reload}>
          {L.refresh}
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {open ? (
          <MachineView name={open} tick={tick} onChanged={reload} onLoaded={setLoadedAt} />
        ) : (
          <MachineList tick={tick} onOpen={setOpen} onLoaded={setLoadedAt} />
        )}
      </div>
    </div>
  );
}

function MachineList({
  tick,
  onOpen,
  onLoaded,
}: {
  tick: number;
  onOpen: (name: string) => void;
  onLoaded: (at: number) => void;
}) {
  const { data, error } = usePolled<MachinesResponse>(`${API}/machines`, tick, onLoaded);
  const L = t().machines.page;
  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!data) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;
  return (
    <div className="p-4 flex flex-col gap-3">
      <Notice />
      {data.machines.length === 0 ? (
        <div className="text-xs text-gray-500">{L.noMachines}</div>
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(18rem, 1fr))' }}
        >
          {data.machines.map((m) => (
            <MachineCard key={m.name} m={m} onOpen={() => onOpen(m.name)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function MachineCard({
  m,
  onOpen,
  now,
}: {
  m: MachineSummary;
  onOpen: () => void;
  now?: number;
}) {
  const L = t().machines.page;
  return (
    <button
      className="text-left bg-gray-800 border border-gray-700 hover:border-gray-500 rounded p-3 text-xs flex flex-col gap-1.5"
      onClick={onOpen}
    >
      <div className="flex items-center gap-2">
        <span className="text-white font-medium text-sm">{m.name}</span>
        <span className="text-gray-500 font-mono" title={L.fingerprintTitle}>
          {m.fingerprintShort}
        </span>
        <span className="ml-auto text-gray-400">{L.agents(m.online, m.members)}</span>
      </div>
      {m.holders.length === 0 ? (
        <span className="text-green-400">{L.idle}</span>
      ) : (
        m.holders.map((h) => {
          const r = holderEnd(h, now);
          return (
            <span
              key={h.claimId}
              className={r.overdue ? 'text-red-400' : 'text-amber-300'}
              title={r.title}
            >
              {h.mode} · {h.agentId}{L.expectedEnd(localShort(h.expectedEndAtLocal))} · {r.text}
            </span>
          );
        })
      )}
      <span className="text-gray-500">{L.queue(m.queueLength)}</span>
    </button>
  );
}

/** 안내 글 — 사전(i18n/ko/machines.ts page.notice · 부를 때마다 지금 언어) */
const NOTICE = () => t().machines.page.notice;
function Notice() {
  const L = t().machines.page;
  return (
    <div className="text-[11px] text-gray-500 bg-gray-800/60 border border-gray-700 rounded px-3 py-2">
      {rich(L.noticeRich, {
        coop: <b className="text-gray-300">{L.coop}</b>,
        force: <b className="text-gray-300">{L.forceUserOnly}</b>,
      })}
    </div>
  );
}

function errMessage(e: unknown, fallback: string): string {
  if (axios.isAxiosError(e)) {
    const m = (e.response?.data as { message?: string } | undefined)?.message;
    if (m) return m;
  }
  return fallback;
}

type ForceTarget = { claimId: string; agentId: string; mode: string; note: string | null };

function MachineView({
  name,
  tick,
  onChanged,
  onLoaded,
}: {
  name: string;
  tick: number;
  onChanged: () => void;
  onLoaded: (at: number) => void;
}) {
  const { data, error } = usePolled<MachineDetail>(
    `${API}/machines/${encodeURIComponent(name)}`,
    tick,
    onLoaded,
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const L = t().machines.page;
  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!data) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;

  const force = async (h: ForceTarget) => {
    if (!window.confirm(forceWarning(name, h))) return;
    const asked = forceReasonOrStop(window.prompt(L.reasonPrompt, ''));
    if (!asked.go) return; // cancel = stop (audit #3780 M11)
    const reason = asked.reason;
    setBusy(true);
    setMsg(null);
    try {
      await axios.post(
        `${API}/machines/${encodeURIComponent(name)}/claims/${encodeURIComponent(h.claimId)}/force-release`,
        { reason },
      );
      onChanged();
    } catch (e) {
      setMsg(errMessage(e, L.forceFailed));
    } finally {
      setBusy(false);
    }
  };

  return <MachineDetailView d={data} busy={busy} msg={msg} onForce={force} />;
}

type ActivityTab = 'claims' | 'raw';

/** 상세 — 그리기만(시험이 문자열로 단언한다). `initial` 은 처음 펼칠 상태(시험용 · 기본 = 잠금 단위 · 전체 · 이유 접힘). */
export function MachineDetailView({
  d,
  busy,
  msg,
  onForce,
  now,
  initial,
}: {
  d: MachineDetail;
  busy: boolean;
  msg: string | null;
  onForce: (h: ForceTarget) => void;
  now?: number;
  initial?: { tab?: ActivityTab; filter?: string; openReasons?: boolean };
}) {
  return (
    <div className="p-4 flex flex-col gap-4 text-xs">
      {msg && <div className="text-red-400">{msg}</div>}
      <StatusHero d={d} busy={busy} onForce={onForce} now={now} />
      <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Activity d={d} initialTab={initial?.tab} initialFilter={initial?.filter} />
        <div className="flex flex-col gap-4">
          <RulesCard d={d} openReasons={initial?.openReasons ?? false} />
          <MembersCard d={d} />
        </div>
      </div>
    </div>
  );
}

// ─── 상태 · 쥔 쪽 · 줄 ─────────────────────────────

function StatusHero({
  d,
  busy,
  onForce,
  now,
}: {
  d: MachineDetail;
  busy: boolean;
  onForce: (h: ForceTarget) => void;
  now?: number;
}) {
  const s = statusHeadline(d, now);
  const L = t().machines.page;
  const dot =
    s.tone === 'idle' ? 'bg-green-400' : s.tone === 'overdue' ? 'bg-red-400' : 'bg-amber-400';
  const lastUse = d.memberList
    .map((m) => m.lastClaimAtLocal)
    .filter((x): x is string => !!x)
    .sort()
    .pop();
  const stats: [string, string, string?][] = [
    [L.statHolders, String(d.holders.length)],
    [L.statQueue, String(d.queue.length)],
    [L.statOnline, `${d.online}/${d.members}`],
    [L.statToday, String(d.todayClaims), L.statTodayTitle(localShort(d.todaySince))],
  ];
  if (d.holders.length === 0)
    stats.push([
      L.statLastUse,
      lastUse ? hhmm(lastUse) : '—',
      lastUse ? localShort(lastUse) : undefined,
    ]);
  return (
    <section className="border border-gray-700 rounded-lg bg-gray-800/60 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-3 h-3 rounded-full flex-none ${dot} ring-4 ring-white/5`} />
          <div className="min-w-0">
            <div
              className={`text-lg font-semibold ${s.tone === 'overdue' ? 'text-red-300' : 'text-white'}`}
            >
              {s.title}
            </div>
            <div className="text-gray-400">{s.detail}</div>
          </div>
        </div>
        <div className="flex gap-6">
          {stats.map(([label, value, title]) => (
            <div key={label} className="flex flex-col min-w-[3.5rem]" title={title}>
              <span className="text-gray-500">{label}</span>
              <span className="text-base font-semibold text-white tabular-nums">{value}</span>
            </div>
          ))}
        </div>
      </div>

      {(d.holders.length > 0 || d.queue.length > 0) && (
        <div className="grid border-t border-gray-700 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="px-5 py-4 flex flex-col gap-4 lg:border-r border-gray-700">
            <Caption>{L.holdersCaption(d.holders.length)}</Caption>
            {d.holders.length === 0 ? (
              <span className="text-gray-500">{L.noHolders}</span>
            ) : (
              d.holders.map((h) => (
                <HolderCard key={h.claimId} h={h} d={d} busy={busy} onForce={onForce} now={now} />
              ))
            )}
          </div>
          <div className="px-5 py-4 flex flex-col gap-3 border-t border-gray-700 lg:border-t-0">
            <Caption>{L.queueCaption(d.queue.length)}</Caption>
            {d.queue.length === 0 ? (
              <span className="text-gray-500">{L.noQueue}</span>
            ) : (
              d.queue.map((q) => (
                <QueueRow key={q.claimId} q={q} d={d} busy={busy} onForce={onForce} now={now} />
              ))
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 px-5 py-2 border-t border-gray-700 bg-gray-900/40 text-[11px] text-gray-400">
        <span className="flex-none w-4 h-4 rounded-full border border-gray-500 flex items-center justify-center text-[9px] font-bold">
          i
        </span>
        <span>{NOTICE()}</span>
      </div>
    </section>
  );
}

function HolderCard({
  h,
  d,
  busy,
  onForce,
  now,
}: {
  h: HeldView;
  d: MachineDetail;
  busy: boolean;
  onForce: (h: ForceTarget) => void;
  now?: number;
}) {
  const r = holderEnd(h, now);
  const p = holderProgress(h, now);
  const bar = r.overdue || p.over ? 'bg-red-400' : 'bg-amber-400';
  const L = t().machines.page;
  return (
    <div
      className={`flex flex-col gap-2 rounded ${r.overdue ? 'bg-red-900/30 -mx-2 px-2 py-2' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <ModeChip mode={h.mode} modes={d.modes} />
        <AgentName agentId={h.agentId} workspace={h.workspace} strong />
      </div>
      <div className="text-gray-200">{h.note ?? L.noNote}</div>
      <div className="flex flex-col gap-1">
        <div className="h-1.5 rounded bg-gray-700 overflow-hidden">
          <div className={`h-full rounded ${bar}`} style={{ width: `${p.pct}%` }} />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-gray-400 tabular-nums">
          <span>
            {L.sinceElapsed(hhmm(h.grantedAt), p.elapsed)}{p.over ? L.overExpected : ''}
          </span>
          <span>
            {rich(
              h.expectedMinutes !== null
                ? L.planLease(h.expectedMinutes, h.leaseMinutes)
                : L.planLeaseNone(h.leaseMinutes),
              {
                left: (
                  <span className={r.overdue ? 'text-red-400' : 'text-gray-300'} title={r.title}>
                    {r.text}
                  </span>
                ),
              },
            )}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          className="px-3 py-1 rounded border border-red-700 text-red-300 hover:bg-red-900/40 disabled:opacity-50"
          disabled={busy}
          onClick={() => onForce(h)}
          title={L.forceTitle}
        >
          {L.force}
        </button>
        <span className="text-gray-500">{L.forceNote}</span>
      </div>
    </div>
  );
}

function QueueRow({
  q,
  d,
  busy,
  onForce,
  now,
}: {
  q: QueueView;
  d: MachineDetail;
  busy: boolean;
  onForce: (h: ForceTarget) => void;
  now?: number;
}) {
  const live = queueEnd(q, now);
  const L = t().machines.page;
  return (
    <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-2 items-start">
      <span className="w-6 h-6 rounded-full bg-gray-700 flex items-center justify-center font-semibold">
        {q.position}
      </span>
      <div className="flex flex-col gap-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <ModeChip mode={q.mode} modes={d.modes} />
          <AgentName agentId={q.agentId} workspace={q.workspace} />
        </div>
        {q.note && <span className="text-gray-300">{q.note}</span>}
        <span className="text-gray-400">{L.waited(waitText(q, d), elapsedSince(q.requestedAt, now))}</span>
        <span className={live.warn ? 'text-amber-400' : 'text-gray-500'} title={live.title}>
          {L.lastCheck(localShort(q.lastSeenAt))}
          {live.text}
        </span>
      </div>
      <button
        className="px-2 py-0.5 rounded border border-red-700 text-red-300 hover:bg-red-900/40 disabled:opacity-50"
        disabled={busy}
        onClick={() => onForce(q)}
        title={L.dequeueTitle}
      >
        {L.dequeue}
      </button>
    </div>
  );
}

// ─── 사용 기록 — 잠금 단위 / 원시 기록 ─────────────────────────────

function Activity({
  d,
  initialTab,
  initialFilter,
}: {
  d: MachineDetail;
  initialTab?: ActivityTab;
  initialFilter?: string;
}) {
  const [tab, setTab] = useState<ActivityTab>(initialTab ?? 'claims');
  const [filter, setFilter] = useState<string>(initialFilter ?? 'all');
  const modeOf = new Map<string, string>();
  for (const c of [...d.recentEnded, ...d.holders, ...d.queue]) modeOf.set(c.claimId, c.mode);
  const ended = d.recentEnded.filter((e) => filter === 'all' || e.mode === filter);
  const events = d.events.filter(
    (e) => filter === 'all' || (e.claimId !== null && modeOf.get(e.claimId) === filter),
  );
  const L = t().machines.page;
  return (
    <section className="border border-gray-700 rounded-lg bg-gray-800/60 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-gray-700">
        <div className="flex items-center gap-1 p-0.5 rounded bg-gray-900">
          {(
            [
              ['claims', L.tabClaims],
              ['raw', L.tabRaw],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={`px-3 py-1 rounded ${tab === k ? 'bg-gray-700 text-white font-semibold' : 'text-gray-400 hover:text-white'}`}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {['all', ...d.modes].map((k) => {
            const on = filter === k;
            const t = k === 'all' ? null : modeTone(k, d.modes);
            return (
              <button
                key={k}
                className={`px-2.5 py-0.5 rounded-full border font-mono ${
                  on
                    ? t
                      ? `${t.border} ${t.bg} ${t.text}`
                      : 'border-gray-400 bg-gray-700 text-white'
                    : 'border-gray-700 text-gray-400'
                }`}
                onClick={() => setFilter(k)}
              >
                {k === 'all' ? L.all : k}
              </button>
            );
          })}
        </div>
      </div>
      {tab === 'claims' ? <ClaimsList d={d} ended={ended} /> : <RawList d={d} events={events} />}
    </section>
  );
}

function ClaimsList({ d, ended }: { d: MachineDetail; ended: EndedView[] }) {
  const L = t().machines.page;
  if (ended.length === 0) return <div className="px-4 py-6 text-gray-500">{L.noEnded}</div>;
  return (
    <div className="flex flex-col">
      {groupByDay(ended).map((g) => (
        <div key={g.day}>
          <div className="px-4 pt-3 pb-1 text-gray-500 tabular-nums">{g.day}</div>
          {g.items.map((e) => {
            const b = claimBadge(e.status, e.endReason);
            const cls =
              b.tone === 'danger'
                ? 'text-red-400'
                : b.tone === 'warn'
                  ? 'text-amber-400'
                  : 'text-gray-400';
            return (
              <div
                key={e.claimId}
                className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] gap-3 px-4 py-2.5 border-t border-gray-700/60 items-start hover:bg-gray-700/20"
              >
                <ModeChip mode={e.mode} modes={d.modes} block />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-gray-200 break-words">{e.note ?? L.noNote}</span>
                  <span className="flex flex-wrap gap-x-3 text-gray-500">
                    <AgentName agentId={e.agentId} workspace={e.workspace} />
                    <span className="font-mono">{e.claimId}</span>
                  </span>
                </div>
                <div className="flex flex-col items-end gap-0.5 whitespace-nowrap tabular-nums">
                  <span className="text-gray-300">
                    {e.grantedAt ? hhmm(e.grantedAt) : L.notGranted} →{' '}
                    {hhmm(e.endedAtLocal ?? e.endedAt)}
                  </span>
                  <span>
                    <span className={cls}>{b.text}</span>
                    <span className="text-gray-500"> · {durationText(e.grantedAt, e.endedAt)}</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ))}
      <div className="px-4 py-2 border-t border-gray-700/60 text-gray-500">
        {L.recentEnded(d.recentEnded.length)}
      </div>
    </div>
  );
}

function RawList({ d, events }: { d: MachineDetail; events: EventView[] }) {
  const L = t().machines.page;
  return (
    <div className="overflow-auto">
      <table className="w-full">
        <thead className="text-gray-500">
          <tr>
            {[L.colAt, L.colWhat, L.colAgent, L.colClaim, L.colAddr].map((h) => (
              <th key={h} className="px-4 py-2 text-left font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className="border-t border-gray-700/60">
              <td className="px-4 py-1.5 text-gray-400 tabular-nums whitespace-nowrap">
                {localShort(e.atLocal)}
              </td>
              <td className="px-4 py-1.5 text-gray-200 whitespace-nowrap">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle ${eventDot(e.kind)}`}
                />
                {eventLabel(e.kind)}
              </td>
              <td className="px-4 py-1.5 min-w-[10rem]">
                {e.agentId ? (
                  <AgentName agentId={e.agentId} workspace={workspaceOf(d, e.agentId)} />
                ) : (
                  '—'
                )}
              </td>
              <td className="px-4 py-1.5 text-gray-500 font-mono whitespace-nowrap">
                {e.claimId ?? ''}
              </td>
              <td className="px-4 py-1.5 text-gray-500 whitespace-nowrap">
                {e.ip ? `${e.ip} · ${e.ua ?? '?'}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="px-4 py-2 border-t border-gray-700/60 text-gray-500">
        {L.rawFooter(d.events.length, events.length)}
      </div>
    </div>
  );
}

function workspaceOf(d: MachineDetail, agentId: string): string | undefined {
  return (
    d.memberList.find((m) => m.agentId === agentId)?.workspace ??
    [...d.holders, ...d.queue, ...d.recentEnded].find((c) => c.agentId === agentId)?.workspace
  );
}

// ─── 규칙표 · 등록 에이전트 ─────────────────────────────

function RulesCard({ d, openReasons }: { d: MachineDetail; openReasons: boolean }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const versions = ruleVersions(d.rulesHistory, d.rulesVersion);
  const latest = d.rulesHistory[0];
  const L = t().machines.page;
  return (
    <section className="border border-gray-700 rounded-lg bg-gray-800/60 px-4 py-3 flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-white">{L.rulesTitle}</h2>
        <span className="text-gray-500">
          v{d.rulesVersion}
          {latest ? ` · ${localShort(latest.atLocal)}` : ''}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {d.modes.map((m) => (
          <div key={m} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 items-start">
            <ModeChip mode={m} modes={d.modes} block />
            <span className="text-gray-300">{modeRuleText(m, d.modes, d.compatMatrix)}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-gray-500">{L.compat}</span>
        <div
          className="grid gap-0.5 font-mono"
          style={{ gridTemplateColumns: `5.5rem repeat(${d.modes.length}, minmax(0, 1fr))` }}
        >
          <span />
          {d.modes.map((m) => (
            <span key={m} className="text-center text-gray-500 py-1 truncate" title={m}>
              {m}
            </span>
          ))}
          {d.modes.map((row, i) => (
            <MatrixRow key={row} row={row} cells={d.compatMatrix[i] ?? []} />
          ))}
        </div>
      </div>
      {d.rulesHistory.length > 0 && (
        <div className="border-t border-gray-700 pt-3 flex flex-col gap-3">
          <span className="text-gray-500">{L.rulesHistory}</span>
          {d.rulesHistory.map((e) => {
            const isOpen = open[e.id] ?? openReasons;
            return (
              <div key={e.id} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white">v{versions.get(e.id) ?? '?'}</span>
                  <span className="text-gray-200">{eventLabel(e.kind)}</span>
                  <span className="ml-auto text-gray-500">{localShort(e.atLocal)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rulesDiff(e.before, e.after).map((c) => (
                    <span
                      key={c}
                      className="px-1.5 rounded bg-emerald-500/15 text-emerald-300 font-mono"
                    >
                      {c}
                    </span>
                  ))}
                </div>
                {e.reason && (
                  <>
                    <button
                      className="self-start text-sky-300 hover:underline"
                      onClick={() => setOpen((o) => ({ ...o, [e.id]: !isOpen }))}
                    >
                      {isOpen ? L.hideReason : L.showReason}
                    </button>
                    {isOpen && (
                      <div className="rounded bg-gray-900/60 px-3 py-2 text-gray-300 break-words">
                        {e.reason}
                        <div className="mt-1 text-gray-500">{e.agentId ?? '—'}</div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function MatrixRow({ row, cells }: { row: string; cells: boolean[] }) {
  const L = t().machines.page;
  return (
    <>
      <span className="text-gray-500 py-1 truncate" title={row}>
        {row}
      </span>
      {cells.map((ok, j) => (
        <span
          key={j}
          className={`text-center py-1 rounded font-sans ${ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}
        >
          {ok ? L.canRun : L.conflict}
        </span>
      ))}
    </>
  );
}

function MembersCard({ d }: { d: MachineDetail }) {
  const workspaces = [...new Set(d.memberList.map((m) => m.workspace))].join(' · ');
  const L = t().machines.page;
  return (
    <section className="border border-gray-700 rounded-lg bg-gray-800/60 px-4 py-3 flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">{L.membersTitle}</h2>
        <span className="text-gray-500 truncate">
          {L.membersOnline(d.online, d.members)}{workspaces ? ` · ${workspaces}` : ''}
        </span>
      </div>
      {d.memberList.map((m) => (
        <div
          key={m.agentId}
          className="grid grid-cols-[0.5rem_minmax(0,1fr)_auto] gap-2 items-center"
        >
          <span className={`w-2 h-2 rounded-full ${m.online ? 'bg-green-400' : 'bg-gray-600'}`} />
          <AgentName agentId={m.agentId} workspace={m.workspace} />
          <span className="text-gray-500 whitespace-nowrap">
            {m.lastClaimAtLocal ? L.usedAt(localShort(m.lastClaimAtLocal)) : L.neverUsed}
          </span>
        </div>
      ))}
      <div className="border-t border-gray-700 pt-2 text-gray-500">
        {rich(L.footer, {
          fp: <span className="font-mono">{d.fingerprintShort}</span>,
          by: d.createdBy,
          at: localShort(d.createdAt),
        })}
      </div>
    </section>
  );
}

// ─── 작은 조각 ─────────────────────────────

function ModeChip({ mode, modes, block }: { mode: string; modes: string[]; block?: boolean }) {
  const t = modeTone(mode, modes);
  return (
    <span
      className={`font-mono px-1.5 py-0.5 rounded ${t.bg} ${t.text} ${block ? 'text-center truncate' : ''}`}
      title={mode}
    >
      {mode}
    </span>
  );
}

function AgentName({
  agentId,
  workspace,
  strong,
}: {
  agentId: string;
  workspace?: string;
  strong?: boolean;
}) {
  const s = splitAgent(agentId, workspace);
  return (
    <span className="break-all" title={agentId}>
      <span className="text-gray-500">{s.pre}</span>
      <span className={strong ? 'font-semibold text-white' : 'text-gray-200'}>{s.rest}</span>
    </span>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return <div className="font-semibold text-gray-400 tracking-wide">{children}</div>;
}
