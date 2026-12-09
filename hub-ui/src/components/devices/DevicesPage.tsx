import { useCallback, useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { localShort } from '../machines/machinesView';
import { LoginSessions } from '../../auth/LoginSessions';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';
import { BrowsersCard, FamilyCard, MetricsSection, PairedMachinesCard, TodoSection } from './AuthPanels';
import { authBadge, authBadgeCounts } from './authView';
import { useAuthOverview, type AuthModel } from './useAuthOverview';
import {
  NOTES,
  addressWarning,
  agentsText,
  clientParts,
  emptyText,
  openText,
  splitLoopback,
  type ClientView,
  type DeviceView,
  type DevicesResponse,
} from './devicesView';
import { Glyph, Pill, Section, btnSecondary, card, type GlyphName } from './ui';
import { DEVICES_POLL_MS } from '../../pollPolicy';

// 접속 기기 탭(11-03 · 설계 docs/DESIGN-devices-page.md · 11-09 Claude Design 2차 시안 개편 — 대시보드 회색 계열로 옮김).
// 위에서 아래로(폰도 같은 순서로 한 칸씩): 머리(갱신 · 새로고침 · 알림 켜기) → 할 일(있을 때만 · 기다리는 요청 · 경고판) →
//   주소별 접속(숫자 셋 · 주소 카드 · 허브 PC 운영 스크립트 접기) → 로그인 · 자격(MCP 로그인 · 짝지은 머신 · 승인된 브라우저 · 대시보드 로그인) →
//   지표(2a-3 준비 · 셸 쓰기 · MCP 세션 인증 갈래). MCP 로그인 칸들(할 일 · 로그인 · 자격 · 지표)은 로그인이 켜진 허브에서만.
// 폴링: /devices 는 출처가 허브 메모리라 변경 이벤트가 없다 — 이 탭이 열려 있을 때만 15초(Machines · 옛 Files 탭과 같은 결) + 새로고침.
//   /auth/overview 는 changed auth + 15초(useAuthOverview.ts) · /auth/sessions 는 탭을 열 때 · 새로고침 · 회수 뒤.

const API = '/api';
const REFRESH_MS = DEVICES_POLL_MS;

export default function DevicesPage() {
  const [data, setData] = useState<DevicesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const auth = useAuthOverview(tick);

  useEffect(() => {
    let alive = true;
    const load = (silent: boolean) =>
      axios
        .get<DevicesResponse>(`${API}/devices`)
        .then((r) => {
          if (!alive) return;
          setData(r.data);
          setError(null);
          setLoadedAt(Date.now());
        })
        .catch(() => {
          if (alive && !silent) setError(t().devices.page.loadFail);
        });
    load(false);
    const timer = setInterval(() => load(true), REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tick]);

  async function askPermission() {
    if (typeof Notification === 'undefined') return;
    setPerm(await Notification.requestPermission());
  }

  return (
    <DevicesTabView
      devices={data}
      devicesErr={error}
      loadedAt={loadedAt}
      auth={auth.authenticated ? auth : null}
      notifyPermission={perm}
      onReload={reload}
      onAskPermission={() => void askPermission()}
      loginSessions={<LoginSessions tick={tick} />}
    />
  );
}

export interface DevicesTabViewProps {
  devices: DevicesResponse | null;
  devicesErr: string | null;
  loadedAt: number | null;
  /** 로그인이 꺼진 허브(루프백 전용) · 계정 0개면 null — MCP 로그인 칸들이 없다 */
  auth: Pick<AuthModel, 'data' | 'err' | 'msg' | 'clearMsg' | 'skewMs' | 'numbers' | 'actions'> | null;
  notifyPermission: string;
  onReload: () => void;
  onAskPermission: () => void;
  /** 대시보드 로그인 카드(제 자료를 스스로 읽는다 — LoginSessions) */
  loginSessions: ReactNode;
}

/** 탭 전체(그리기만 · 시험이 순서를 본다) */
export function DevicesTabView(p: DevicesTabViewProps) {
  const a = p.auth;
  const parts = a?.data ? { data: a.data, skewMs: a.skewMs, numbers: a.numbers, actions: a.actions } : null;
  const L = t().devices.page;
  return (
    <div className="flex h-full flex-col bg-gray-900 text-gray-100">
      <div className="min-h-0 flex-1 overflow-auto">
        {a?.msg && (
          <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-blue-900 bg-gray-900/95 px-4 py-2 text-xs text-blue-200 md:px-6" role="status">
            <span className="min-w-0 flex-1">{a.msg}</span>
            <button className="text-gray-400 hover:text-white" aria-label={L.closeMsg} onClick={a.clearMsg}>
              ✕
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-6xl flex-col gap-8 p-4 md:p-6">
          <header className="flex flex-col gap-3 md:flex-row md:items-end">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold text-white">{L.title}</h1>
              <ul className="mt-2 flex flex-wrap gap-2">
                {NOTES.map((n) => (
                  <li key={n} className="rounded-full border border-gray-700 px-2.5 py-0.5 text-[11px] text-gray-400">
                    {n}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-gray-500">
                {rich(L.updated, {
                  at: <span className="font-mono text-gray-200">{p.loadedAt === null ? '—' : localShort(new Date(p.loadedAt).toISOString())}</span>,
                })}
              </span>
              <button className={btnSecondary} onClick={p.onReload}>
                <Glyph name="refresh" className="h-3.5 w-3.5" />
                {L.refresh}
              </button>
              {a && p.notifyPermission === 'default' && (
                <button className={btnSecondary} onClick={p.onAskPermission}>
                  <Glyph name="bell" className="h-3.5 w-3.5" />
                  {L.enableNotify}
                </button>
              )}
            </div>
          </header>

          {a?.err && <p className="text-xs text-red-300">{a.err}</p>}
          {parts && <TodoSection {...parts} />}

          <Section title={L.byAddress}>
            {p.devicesErr && <p className="text-xs text-red-400">{p.devicesErr}</p>}
            {!p.devices && !p.devicesErr && <p className="text-xs text-gray-500">{L.loading}</p>}
            {p.devices && <DevicesView data={p.devices} />}
          </Section>

          {a && (
            <Section title={L.credentials}>
              {!parts && !a.err && <p className="text-xs text-gray-500">{L.loadingLogins}</p>}
              {parts && <FamilyCard {...parts} />}
              <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3">
                {parts && <PairedMachinesCard {...parts} />}
                {parts && <BrowsersCard {...parts} />}
                {p.loginSessions}
              </div>
            </Section>
          )}

          {parts && <MetricsSection data={parts.data} />}
        </div>
      </div>
    </div>
  );
}

/** 주소별 접속 — 숫자 셋(폰에서도 한 줄 세 칸) · 주소 카드(서버가 준 순서) · 허브 PC 운영 스크립트(루프백)는 맨 아래 접기 */
export function DevicesView({ data }: { data: DevicesResponse }) {
  const { main, loopback } = splitLoopback(data.devices);
  const L = t().devices.page;
  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="grid grid-cols-3 gap-2 md:gap-3">
        <Metric icon="layers" label={L.openNow} value={String(data.totals.openSessions)} />
        <Metric icon="globe" label={L.addresses} value={`${data.totals.liveAddresses} / ${data.totals.seenAddresses}`} />
        <Metric icon="clock" label={L.hubBoot} value={localShort(data.bootedAt)} />
      </div>
      {data.devices.length === 0 && <p className="text-gray-500">{emptyText(localShort(data.bootedAt))}</p>}
      {main.map((d) => (
        <DeviceCard key={d.ip} d={d} />
      ))}
      {loopback.map((d) => (
        <details key={d.ip} className="rounded-lg border border-dashed border-gray-600 bg-gray-800/40">
          <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-gray-400">
            <Glyph name="gear" />
            <span className="text-sm text-gray-200">{L.opsScripts}</span>
            <span className="font-mono">{d.ip}</span>
            <span className="ml-auto font-mono text-gray-300">{d.clients.map((c) => c.name).join(' · ')}</span>
            <Pill>{L.openN(d.open)}</Pill>
            <span>{L.sinceBootN(d.clients.reduce((n, c) => n + c.sessionsSinceBoot, 0))}</span>
            <span>{rich(L.lastAt, { at: <span className="font-mono text-gray-200">{localShort(d.lastSeenAt)}</span> })}</span>
          </summary>
          <div className="px-2 pb-2">
            {d.clients.map((c) => (
              <ClientRow key={`${c.kind}:${c.name}`} c={c} />
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

function Metric({ icon, label, value }: { icon: GlyphName; label: string; value: string }) {
  return (
    <div className={`${card} flex items-center gap-3 px-3 py-2.5 md:px-4 md:py-3`}>
      <span className="hidden h-9 w-9 flex-shrink-0 items-center justify-center rounded bg-gray-700/70 text-gray-300 md:flex">
        <Glyph name={icon} />
      </span>
      <div className="min-w-0">
        <div className="text-[11px] leading-tight text-gray-400">{label}</div>
        <div className="font-mono text-sm text-white tabular-nums md:text-xl">{value}</div>
      </div>
    </div>
  );
}

const clientCols = 'md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.6fr)_3.5rem_7rem_1rem] md:items-center md:gap-3';

export function DeviceCard({ d }: { d: DeviceView }) {
  const warn = addressWarning(d);
  const L = t().devices.page;
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${d.open > 0 ? 'bg-green-400' : 'bg-gray-500'}`}
          title={d.open > 0 ? L.liveDot : L.idleDot}
        />
        <span className="font-mono text-base font-semibold text-white">{d.ip}</span>
        {d.hubPc && <Pill tone="blue">{L.hubPc}</Pill>}
        {d.laptops.length > 0 && (
          <span className="flex flex-wrap items-center gap-1 text-gray-400">
            {L.laptops}
            {d.laptops.map((l) => (
              <span key={l} className="rounded border border-gray-600 px-1.5 font-mono text-[11px] text-gray-200">
                {l}
              </span>
            ))}
          </span>
        )}
        <span className="ml-auto text-gray-400">
          {rich(L.lastAt, { at: <span className="font-mono text-gray-200">{localShort(d.lastSeenAt)}</span> })}
        </span>
      </div>
      {warn && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded border border-amber-700/70 bg-amber-900/20 px-3 py-2 text-amber-300">
          <Glyph name="warn" />
          {warn}
        </div>
      )}
      <div className={`hidden border-t border-gray-700 px-4 py-2 text-[11px] text-gray-400 ${clientCols}`}>
        <span>{L.colConn}</span>
        <span>{L.colAuth}</span>
        <span>{L.colOpen}</span>
        <span>{L.colAgent}</span>
        <span className="text-right">{L.colSinceBoot}</span>
        <span className="text-right">{L.colLast}</span>
        <span />
      </div>
      {d.clients.map((c) => (
        <ClientRow key={`${c.kind}:${c.name}`} c={c} />
      ))}
    </div>
  );
}

const CLIENT_ICON: Record<ClientView['kind'], GlyphName> = { code_tab: 'terminal', cli: 'terminal', mcp_remote: 'plug', script: 'script' };

/** 클라이언트 한 줄 — 인증 배지(열린 세션의 갈래를 묶어 · 인증 없음 = 노랑) · 열림 · 듣기 · 에이전트 · 누르면 세션 줄 */
export function ClientRow({ c }: { c: ClientView }) {
  const [open, setOpen] = useState(false);
  const canOpen = c.sessions.length > 0;
  const parts = clientParts(c);
  const badges = authBadgeCounts(c.sessions);
  const L = t().devices.page;
  return (
    <div className="border-t border-gray-700/70">
      <button
        className={`w-full px-4 py-2.5 text-left ${canOpen ? 'hover:bg-gray-700/30' : 'cursor-default'}`}
        onClick={() => canOpen && setOpen(!open)}
        aria-expanded={canOpen ? open : undefined}
      >
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${clientCols}`}>
          <span className="flex min-w-0 basis-full items-center gap-2 md:basis-auto">
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded bg-gray-700/70 text-gray-300">
              <Glyph name={CLIENT_ICON[c.kind]} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm text-white">{parts.title}</span>
              {parts.sub && <span className="block truncate font-mono text-[11px] text-gray-400">{parts.sub}</span>}
            </span>
          </span>
          <span className="flex flex-wrap gap-1">
            {badges.length === 0 && <span className="text-gray-500">—</span>}
            {badges.map((b) => (
              <Pill key={b.kind} tone={b.warn ? 'amber' : 'green'}>
                {b.warn ? '⚠ ' : '✓ '}
                {b.label} {b.n}
              </Pill>
            ))}
            {c.open > c.sessions.length && <Pill>{L.otherN(c.open - c.sessions.length)}</Pill>}
          </span>
          <span className="flex gap-1" title={openText(c)}>
            <Pill tone={c.open > 0 ? 'green' : 'gray'}>{L.openN(c.open)}</Pill>
            {c.streams > 0 && <Pill tone="blue">{L.listenN(c.streams)}</Pill>}
          </span>
          <span className="min-w-0 truncate font-mono text-gray-300" title={c.agents.join('\n')}>
            <span className="font-sans text-gray-500 md:hidden">{L.agentPre}</span>
            {agentsText(c.agents, c.open)}
          </span>
          <span className="text-gray-400 md:text-right">
            <span className="md:hidden">{L.sinceBootPre}</span>
            {c.sessionsSinceBoot}
          </span>
          <span className="font-mono text-gray-200 md:text-right">
            <span className="font-sans text-gray-500 md:hidden">{L.lastPre}</span>
            {localShort(c.lastSeenAt)}
          </span>
          <span className="text-gray-500">{canOpen ? (open ? '▾' : '▸') : ''}</span>
        </div>
      </button>
      {open && (
        <div className="mx-4 mb-3 flex flex-col gap-0.5 rounded bg-gray-900/60 p-2 font-mono text-[11px] text-gray-400">
          {c.sessions.map((s) => (
            <div key={s.ref}>
              {L.sessionLine(s.ref, authBadge(s.auth), localShort(s.startedAt), localShort(s.lastReqAt), s.reqCount, s.openStreams)}
              {s.agentId ? ` · ${s.agentId}` : ''}
            </div>
          ))}
          {c.open > c.sessions.length && <div>{L.moreSessions(c.open - c.sessions.length)}</div>}
        </div>
      )}
    </div>
  );
}
