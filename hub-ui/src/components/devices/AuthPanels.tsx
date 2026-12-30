import { Countdown } from '../../auth/SessionCountdown';
import { useNow } from '../../auth/useNow';
import { t } from '../../i18n';
import { localShort } from '../machines/machinesView';
import {
  DAILY_COUNT_NOTE,
  approvedViaText,
  browserName,
  clientKindText,
  clientKindTitle,
  clientNameView,
  dailyTotals,
  familyEndNote,
  familyExtendBlocked,
  leftText,
  noticeKindText,
  noticeTone,
  readiness,
  readTotals,
  shareBar,
  shellTotals,
  todoCount,
  unauthenticatedSources,
  untokenedReadSources,
  untokenedShellSources,
  waitingSub,
  waitingTitle,
  type AuthOverview,
  type NoticeView,
  type WaitingView,
} from './authView';
import type { AuthActions } from './useAuthOverview';
import { CardHead, Glyph, KV, Pill, Section, btnDanger, btnPrimary, btnSecondary, card } from './ui';

// 접속 기기 탭의 MCP 로그인 칸들(2a-1 ⑤ · 2a-2 ⑥ · 11-07 F2 · 11-09 Claude Design 2차 시안 개편) — 그리기만(자료 · 동작 = useAuthOverview.ts).
// 탭(DevicesPage)이 위에서 아래로: 할 일(TodoSection — 기다리는 요청 · 경고판) → 주소별 접속 → 로그인 · 자격(FamilyCard · PairedMachinesCard ·
//   BrowsersCard · 대시보드 로그인) → 지표(MetricsSection — 2a-3 준비 · 셸 쓰기 · MCP 세션 인증 갈래).
// 시안과 다른 곳(11-07 부모 세션 검토 · 시안 값은 샘플): MCP 로그인 줄은 주소 + 로그인 시각으로 가른다(클라이언트 이름은 모든 줄이 같다 —
//   에이전트는 싣지 않는다 · 소유자) · 경고판은 실제 알림 종류만 · 짝짓기는 머신 이름 · 주인(자기신고) · 승인 방식 = 첫 기기 코드 · 번호 맞추기.
// 흐르는 숫자는 줄마다 작은 컴포넌트(Countdown · Left)가 1초마다 그 줄만 다시 그린다 — 허브 시계와의 차(skewMs)를 뺀다.

export interface AuthPartProps {
  data: AuthOverview;
  skewMs: number;
  numbers: Record<string, string>;
  actions: AuthActions;
}

/** "N분 남음" — 1초마다 그 자리만(허브 시각 기준) */
function Left({ until, skewMs }: { until: string; skewMs: number }) {
  const now = useNow(1000);
  return <>{leftText(until, now + skewMs)}</>;
}

const rowLine = 'border-t border-gray-700/70 px-4 py-3';

// ─── 할 일 ─────────────────────────────────────────────

/** 할 일(있을 때만) — 기다리는 요청 · 경고판 · 수 = 기다리는 요청 + 열린 high 알림(머리 띠 · 탭 배지와 같은 기준) */
export function TodoSection({ data, skewMs, numbers, actions }: AuthPartProps) {
  const notices = data.notices ?? [];
  if (data.waiting.length === 0 && notices.length === 0) return null;
  const count = todoCount(data.waiting, notices);
  const both = data.waiting.length > 0 && notices.length > 0;
  return (
    <Section title={t().devices.panels.todo} badge={count > 0 ? <Pill tone="amber">{count}</Pill> : undefined}>
      <div className={`grid grid-cols-1 items-start gap-3 ${both ? 'lg:grid-cols-2' : ''}`}>
        {data.waiting.length > 0 && <WaitingCard data={data} skewMs={skewMs} numbers={numbers} actions={actions} />}
        {notices.length > 0 && <NoticeCard notices={notices} onAck={actions.onAckNotice} />}
      </div>
    </Section>
  );
}

function WaitingCard({ data, skewMs, numbers, actions }: AuthPartProps) {
  const L = t().devices.panels;
  return (
    <div className={`${card} border-blue-800/70`}>
      <CardHead icon="link" title={L.waitingTitle} count={data.waiting.length} sub={L.waitingSub} />
      {!data.thisBrowserApproved && (
        <p className="px-4 py-2 text-xs text-amber-300">{L.notApproved}</p>
      )}
      {data.waiting.map((w) => (
        <WaitingRow key={w.id} w={w} skewMs={skewMs} number={numbers[w.id] ?? ''} approved={data.thisBrowserApproved} actions={actions} />
      ))}
      <p className="border-t border-gray-700/70 px-4 py-2 text-[11px] text-gray-500">
        {L.waitingFoot}
      </p>
    </div>
  );
}

function WaitingRow({ w, skewMs, number, approved, actions }: { w: WaitingView; skewMs: number; number: string; approved: boolean; actions: AuthActions }) {
  const L = t().devices.panels;
  return (
    <div data-row className={`${rowLine} flex flex-wrap items-center gap-x-4 gap-y-2`} title={waitingTitle(w)}>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="blue">{w.kind === 'pair' ? L.kindPair : L.kindBrowser}</Pill>
          <span className="font-mono text-sm text-white">{w.ip}</span>
          <span className="text-xs text-amber-300">
            <Left until={w.expiresAt} skewMs={skewMs} />
          </span>
        </div>
        <div className="mt-1 truncate text-xs text-gray-400">
          {L.requested(waitingSub(w), localShort(w.createdAt))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-gray-400" htmlFor={`num-${w.id}`}>
          {L.numberLabel}
        </label>
        <input
          id={`num-${w.id}`}
          aria-label={L.numberAria(w.ip)}
          className="w-14 rounded border border-gray-600 bg-gray-900 px-2 py-1 text-center font-mono text-sm"
          inputMode="numeric"
          maxLength={2}
          placeholder="00"
          value={number}
          onChange={(e) => actions.onNumber(w.id, e.target.value.replace(/\D/g, '').slice(0, 2))}
        />
        <button className={btnPrimary} disabled={!approved || number.length !== 2} onClick={() => actions.onDecide(w, true)}>
          {L.allow}
        </button>
        <button className={btnSecondary} disabled={!approved} onClick={() => actions.onDecide(w, false)}>
          {L.deny}
        </button>
      </div>
    </div>
  );
}

/** 경고판(2a-2 ⑤ ⑥) — 실제 알림 종류만(noticeKindText) · 열린 것 + [확인] · high = 빨강 · 지난 하루에 닫힌 것은 흐리게 */
function NoticeCard({ notices, onAck }: { notices: NoticeView[]; onAck: (id: string) => void }) {
  const open = notices.filter((n) => n.open);
  const closed = notices.filter((n) => !n.open);
  const L = t().devices.panels;
  return (
    <div className={`${card} ${open.length > 0 ? 'border-amber-700/70' : ''}`}>
      <CardHead icon="warn" title={L.noticeTitle} count={L.openCount(open.length)} sub={L.noticeSub} />
      {open.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{L.noOpen}</p>}
      {open.map((n) => (
        <div key={n.id} data-row className={`${rowLine} flex items-start gap-3 ${noticeTone(n) === 'high' ? 'bg-red-900/20' : ''}`}>
          <div className="min-w-0 flex-1">
            <div className="text-sm text-gray-100">
              <Pill tone={noticeTone(n) === 'high' ? 'red' : 'amber'}>{noticeKindText(n.kind)}</Pill> <span className="align-middle">{n.text}</span>
            </div>
            <div className="mt-1 text-xs text-gray-500">{L.raised(localShort(n.createdAt), n.toAgents)}</div>
          </div>
          <button className={btnSecondary} onClick={() => onAck(n.id)}>
            {L.ack}
          </button>
        </div>
      ))}
      {closed.length > 0 && (
        <div className="flex flex-col gap-0.5 border-t border-gray-700/70 px-4 py-2 text-xs text-gray-500 opacity-70">
          {closed.map((n) => (
            <div key={n.id} className="truncate">
              {n.ackedAt ? L.ackedAt(localShort(n.ackedAt)) : L.resolvedAt(localShort(n.resolvedAt ?? n.createdAt))} · {noticeKindText(n.kind)} · {n.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── 로그인 · 자격 ──────────────────────────────────────

const famCols = 'md:grid md:grid-cols-[minmax(0,1.7fr)_5.5rem_4.5rem_6.5rem_minmax(0,1.4fr)_auto] md:items-center md:gap-3';

/**
 * MCP 로그인(머신의 Claude Code) — 줄 = 주소 + 로그인 시각(클라이언트 이름은 작은 글 · 모든 줄이 같다 · 알려진 다리 이름이면 알아볼 이름 + 자기신고 이름 ·
 * 툴팁 = authView clientNameView) · 남은 시간 · 상한 · [연장] · [끊기] · 스크립트 토큰
 */
export function FamilyCard({ data, skewMs, actions }: AuthPartProps) {
  const L = t().devices.panels;
  return (
    <div className={card}>
      <CardHead title={L.famTitle} count={data.families.length} sub={L.famSub} right={L.famRight} />
      {data.families.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{L.none}</p>}
      {data.families.length > 0 && (
        <div className={`hidden border-b border-gray-700 px-4 py-2 text-[11px] text-gray-400 ${famCols}`}>
          <span>{L.colLogin}</span>
          <span>{L.colKind}</span>
          <span className="text-right">{L.colOpen}</span>
          <span>{L.colLastCall}</span>
          <span>{L.colLeft}</span>
          <span />
        </div>
      )}
      {data.families.map((f) => {
        const note = familyEndNote(f) ?? familyExtendBlocked(f);
        const name = clientNameView(f);
        return (
          <div key={f.id} data-row className={rowLine}>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${famCols}`}>
              <div className="min-w-0 basis-full md:basis-auto">
                <div className="flex items-center gap-2">
                  <span className="hidden h-7 w-7 flex-shrink-0 items-center justify-center rounded bg-gray-700/70 text-violet-300 md:flex">
                    <Glyph name="plug" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono text-sm text-white">{f.lastIp ?? f.startIp ?? '?'}</div>
                    <div className="truncate text-xs text-gray-400">
                      {L.signedInAt(localShort(f.startedAt))}
                      {name ? (
                        <span className="text-gray-500" title={name.title}>
                          {' · '}
                          {name.text}
                          {name.self ? <span className="text-gray-600"> · {name.self}</span> : null}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
              <span className="text-xs text-gray-300" title={clientKindTitle(f.clientKind)}>
                {clientKindText(f.clientKind)}
              </span>
              <span className="text-xs text-gray-300 md:text-right">
                <span className="text-gray-500 md:hidden">{L.openPre}</span>
                {f.openSessions}
              </span>
              <span className="font-mono text-xs text-gray-300">
                <span className="font-sans text-gray-500 md:hidden">{L.lastCallPre}</span>
                {f.lastCallAt ? localShort(f.lastCallAt) : L.noTime}
              </span>
              <div className="min-w-0">
                <span className="text-xs text-gray-500">{L.leftPre}</span>
                <Countdown
                  until={f.endsAt}
                  skewMs={skewMs}
                  className={`rounded-full border px-2 py-0.5 font-mono text-xs tabular-nums ${f.endingSoon ? 'border-amber-600/70 bg-amber-900/30 text-amber-300' : 'border-gray-600 text-gray-100'}`}
                  title={L.countdownTitle}
                />
                <div className="mt-1 text-[11px] text-gray-500">
                  {L.capAt(localShort(f.capAt))}
                  {f.atCap ? L.atCap : ''}
                  {f.extendedAt ? L.extendedAt(localShort(f.extendedAt)) : ''}
                </div>
              </div>
              <div className="ml-auto flex gap-2">
                <button className={btnSecondary} disabled={!!familyExtendBlocked(f)} title={familyExtendBlocked(f) ?? L.extendTitle} onClick={() => actions.onExtendFamily(f.id)}>
                  {L.extend}
                </button>
                <button className={btnDanger} title={L.disconnectTitle} onClick={() => actions.onRevokeFamily(f.id)}>
                  {L.disconnect}
                </button>
              </div>
            </div>
            {note && <div className="mt-2 text-xs text-amber-300">{note}</div>}
            {(f.scriptTokens ?? []).map((t) => (
              <div key={t.id} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-gray-900/60 px-3 py-2">
                <span className="text-gray-400">
                  <Glyph name="key" />
                </span>
                <div className="min-w-0 flex-1 basis-56">
                  <div className="truncate text-xs text-gray-200">
                    {L.scriptLine(t.note ?? L.scriptNoNote, t.issuedAgent ? L.scriptAgent(t.issuedAgent) : '', t.openSessions)}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    {L.scriptMeta(localShort(t.createdAt), t.issuedIp ?? '?', t.lastUsedAt ? localShort(t.lastUsedAt) : L.noTime, t.lastIp ? L.scriptLastIp(t.lastIp) : '')}
                  </div>
                </div>
                <button className={btnDanger} onClick={() => actions.onRevokeScript(t.id)}>
                  {L.revoke}
                </button>
              </div>
            ))}
          </div>
        );
      })}
      <p className="border-t border-gray-700/70 px-4 py-2 text-[11px] text-gray-500">
        {L.famFoot}
      </p>
    </div>
  );
}

/** 짝지은 머신(기기 토큰) — 열린 세션 · 주인(자기신고) · 끝났으면 빨강 · 곧 끝나면 노랑 */
export function PairedMachinesCard({ data, skewMs, actions }: AuthPartProps) {
  const L = t().devices.panels;
  return (
    <div className={card}>
      <CardHead title={L.pairedTitle} count={data.deviceTokens.length} sub={L.pairedSub} />
      {data.deviceTokens.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{L.pairedNone}</p>}
      {data.deviceTokens.map((t) => {
        const tone = t.expired ? 'text-red-300' : t.endingSoon ? 'text-amber-300' : 'text-gray-200';
        return (
          <div key={t.id} data-row className={`${rowLine} flex flex-col gap-1.5`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-sm font-semibold text-white">{t.name}</span>
              <span className="font-mono text-xs text-gray-400">{L.boundIp(t.boundIp)}</span>
              {t.expired && <Pill tone="red">{L.expired}</Pill>}
            </div>
            <KV k={L.kEnd} tone={tone}>
              {localShort(t.expiresAt)} (<Left until={t.expiresAt} skewMs={skewMs} />)
            </KV>
            <KV k={L.kLastUsed}>{t.lastUsedAt ? localShort(t.lastUsedAt) : L.noTime}</KV>
            <KV k={L.kOpen}>{t.openSessions}</KV>
            {t.ownerLabel && <KV k={L.kOwner}>{L.selfReported(t.ownerLabel)}</KV>}
            <div className="mt-1 flex gap-2">
              <button className={btnSecondary} onClick={() => actions.onExtendToken(t.id)}>
                {L.extend30}
              </button>
              <button className={btnDanger} onClick={() => actions.onRevokeToken(t.id)}>
                {L.revoke}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 승인된 브라우저 — 브라우저 이름(User-Agent 풀이) · 승인 방식(첫 기기 코드 · 번호 맞추기) · 승인 · 마지막 시각 · (이 브라우저) */
export function BrowsersCard({ data, actions }: AuthPartProps) {
  const L = t().devices.panels;
  return (
    <div className={card}>
      <CardHead title={L.browsersTitle} count={data.browsers.length} sub={L.browsersSub} />
      {data.browsers.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{L.browsersNone}</p>}
      {data.browsers.map((b) => (
        <div key={b.ref} data-row className={`${rowLine} flex items-start gap-3`}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-white" title={b.label ?? undefined}>
                {browserName(b.label) ?? L.unknownBrowser}
              </span>
              {b.current && <Pill tone="green">{L.thisBrowser}</Pill>}
            </div>
            <div className="font-mono text-xs text-gray-400">{b.ip ?? '?'}</div>
            <div className="mt-1 text-xs text-gray-400">{L.approvedVia(approvedViaText(b.approvedVia))}</div>
            <div className="text-xs text-gray-500">
              {L.approvedLast(localShort(b.approvedAt), b.lastSeenAt ? localShort(b.lastSeenAt) : L.noTime)}
            </div>
          </div>
          <button className={btnDanger} onClick={() => actions.onRevokeBrowser(b.ref)}>
            {L.revoke}
          </button>
        </div>
      ))}
    </div>
  );
}

// ─── 지표 ──────────────────────────────────────────────

const BAR_COLORS = ['bg-orange-400', 'bg-blue-400', 'bg-violet-400', 'bg-teal-400', 'bg-gray-500'];

/** 날 이름(오늘 먼저) — 부를 때의 언어 */
function dayNames(): string[] {
  const L = t().devices.panels;
  return [L.today, L.yesterday, L.dayBefore];
}

/** 지표 — 2a-3 준비(사흘 0) · 셸 쓰기 · MCP 세션 인증 갈래(하루에 시작한 세션 수) */
export function MetricsSection({ data }: { data: AuthOverview }) {
  const daily = dailyTotals(data.days, data.daily);
  const shell = shellTotals(data.days, data.shellDaily ?? []);
  const ready = readiness(daily, shell);
  const L = t().devices.panels;
  return (
    <Section title={L.metrics}>
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3">
        <div className={`${card} flex flex-col gap-4 p-4`}>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-white">{L.readyTitle}</h3>
              <Pill tone={ready.ready ? 'green' : 'amber'}>{ready.ready ? L.ready : L.notReady}</Pill>
            </div>
            <p className="mt-0.5 text-xs text-gray-500">{L.readySub}</p>
          </div>
          <DayBoxes title={L.mcpNone} zero={ready.mcp} values={daily.map((d) => d.none)} days={data.days} note={DAILY_COUNT_NOTE()} />
          <DayBoxes title={L.shellNone} zero={ready.shell} values={shell.map((d) => d.none)} days={data.days} />
          <p className="rounded bg-gray-900/60 px-3 py-2 text-xs text-gray-400">{L.countOnly}</p>
        </div>

        <div className={`${card} p-4`}>
          <h3 className="text-sm font-semibold text-white">{L.shellTitle}</h3>
          <p className="mt-0.5 text-xs text-gray-500">{L.shellSub}</p>
          <DayTable
            days={data.days}
            rows={[
              { label: L.rowNoToken, values: shell.map((t) => t.none), tone: 'amber' },
              { label: L.rowScript, values: shell.map((t) => t.script) },
              { label: L.rowDevice, values: shell.map((t) => t.device) },
              { label: L.rowInvalid, values: shell.map((t) => t.invalid), tone: 'red' },
              { label: L.rowOther, values: shell.map((t) => t.other) },
              { label: L.rowOps, values: shell.map((t) => t.ops) },
            ]}
          />
          <Sources title={L.shellSources} rows={untokenedShellSources(data.shellDaily ?? []).map((s) => ({ ip: s.ip, what: s.route, n: s.requests }))} />
        </div>

        <div className={`${card} p-4`}>
          <h3 className="text-sm font-semibold text-white">{L.sessionTitle}</h3>
          <p className="mt-0.5 text-xs text-gray-500">{L.sessionSub}</p>
          <DayTable
            days={data.days}
            rows={[
              { label: L.rowNoAuth, values: daily.map((t) => t.none), tone: 'amber' },
              { label: L.rowOauth, values: daily.map((t) => t.oauth) },
              { label: L.rowDevice, values: daily.map((t) => t.device) },
              { label: L.rowOps, values: daily.map((t) => t.ops) },
              { label: L.rowScript, values: daily.map((t) => t.script) },
            ]}
          />
          <Sources title={L.sessionSources} rows={unauthenticatedSources(data.daily).map((s) => ({ ip: s.ip, what: s.client || '?', n: s.sessions }))} />
        </div>

        {data.readDaily && <ReadCard days={data.days} rows={data.readDaily} />}
      </div>
    </Section>
  );
}

/** 읽기 셋(inbox · 머신 읽기 둘) 머리 갈래 — 3단계 ① 세기(막지 않는다 · 서버 src/auth/read-auth.ts) · 옛 서버(칸 없음)엔 안 그린다 */
function ReadCard({ days, rows }: { days: string[]; rows: NonNullable<AuthOverview['readDaily']> }) {
  const L = t().devices.panels;
  const read = readTotals(days, rows);
  return (
    <div className={`${card} p-4`}>
      <h3 className="text-sm font-semibold text-white">{L.readTitle}</h3>
      <p className="mt-0.5 text-xs text-gray-500">{L.readSub}</p>
      <DayTable
        days={days}
        rows={[
          { label: L.rowNoToken, values: read.map((r) => r.none), tone: 'amber' },
          { label: L.rowScript, values: read.map((r) => r.script) },
          { label: L.rowDevice, values: read.map((r) => r.device) },
          { label: L.rowSession, values: read.map((r) => r.session) },
          { label: L.rowHubPc, values: read.map((r) => r.hub_pc) },
          { label: L.rowOps, values: read.map((r) => r.ops) },
          { label: L.rowInvalid, values: read.map((r) => r.invalid), tone: 'red' },
          { label: L.rowOther, values: read.map((r) => r.other) },
        ]}
      />
      <Sources title={L.readSources} rows={untokenedReadSources(rows).map((s) => ({ ip: s.ip, what: L.readRoute[s.route] ?? s.route, n: s.requests }))} />
    </div>
  );
}

function DayBoxes({ title, zero, values, days, note }: { title: string; zero: boolean; values: number[]; days: string[]; note?: string }) {
  const L = t().devices.panels;
  const names = dayNames();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h4 className="text-xs font-semibold text-gray-200">{title}</h4>
        <span className="ml-auto">
          <Pill tone={zero ? 'green' : 'amber'}>{zero ? L.zero3 : L.notZero3}</Pill>
        </span>
      </div>
      {note && <p className="text-[11px] text-gray-500">{note}</p>}
      <div className="grid grid-cols-3 gap-2">
        {values.map((v, i) => (
          <div
            key={days[i] ?? i}
            className={`rounded border px-2 py-1.5 text-center ${v > 0 ? 'border-amber-700/70 bg-amber-900/20 text-amber-300' : 'border-green-800/70 bg-green-900/20 text-green-300'}`}
            title={days[i]}
          >
            <div className="text-[11px] text-gray-400">{names[i] ?? days[i]}</div>
            <div className="font-mono text-lg tabular-nums">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DayTable({ days, rows }: { days: string[]; rows: Array<{ label: string; values: number[]; tone?: 'amber' | 'red' }> }) {
  const names = dayNames();
  return (
    <table className="mt-3 w-full text-xs">
      <thead className="text-gray-400">
        <tr>
          <th className="py-1 text-left font-normal">{t().devices.panels.colBranch}</th>
          {days.map((d, i) => (
            <th key={d} className="py-1 text-right font-normal">
              <div>{names[i] ?? ''}</div>
              <div className="font-mono text-gray-500">{d.slice(5)}</div>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t border-gray-700/70">
            <td className="py-1.5 text-gray-300">{r.label}</td>
            {r.values.map((v, i) => (
              <td
                key={days[i] ?? i}
                className={`py-1.5 text-right font-mono tabular-nums ${v > 0 && r.tone === 'amber' ? 'text-amber-300' : v > 0 && r.tone === 'red' ? 'text-red-300' : v > 0 ? 'text-gray-100' : 'text-gray-500'}`}
              >
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Sources({ title, rows }: { title: string; rows: Array<{ ip: string; what: string; n: number }> }) {
  if (rows.length === 0) return null;
  const shares = shareBar(rows.map((r) => r.n));
  return (
    <div className="mt-4">
      <h4 className="text-xs font-semibold text-gray-200">{title}</h4>
      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-gray-700" aria-hidden="true">
        {shares.map((s, i) => (
          <span key={i} className={BAR_COLORS[Math.min(i, BAR_COLORS.length - 1)]} style={{ width: `${(s * 100).toFixed(2)}%` }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-col">
        {rows.map((r, i) => (
          <li key={`${r.ip}\u0000${r.what}`} className="flex items-center gap-2 border-t border-gray-700/70 py-1.5 text-xs">
            <span className={`h-2 w-2 flex-shrink-0 rounded-sm ${BAR_COLORS[Math.min(i, BAR_COLORS.length - 1)]}`} />
            <span className="font-mono text-gray-300">{r.ip}</span>
            <span className="min-w-0 flex-1 truncate text-gray-400">{r.what}</span>
            <span className="font-mono tabular-nums text-gray-100">{r.n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
