import { useEffect, useRef, useState, type ReactNode } from 'react';
import axios from 'axios';
import { t } from '../../i18n';
import { rich } from '../../i18n/rich';
import { localShort } from '../machines/machinesView';
import { formatBytes } from '../files/filesView';
import { clientLabel } from '../devices/devicesView';
import { authBadge, authBadgeCounts } from '../devices/authView';
import { Glyph, Pill, Section, btnDanger, btnSecondary, card } from '../devices/ui';
import { KIND_LABEL, clock, lineTarget, lineText, rescope, scopeKey, type HistoryKind, type Scoped } from '../main/mainView';
import { useStatusCatalog } from '../reports/useStatusCatalog';
import type { StatusCatalog } from '../reports/statusView';
import type { Tab } from '../../nav/menu';
import { EMPTY_ADMIN, startAdminData, startAdminHistory, startAdminStats, type AdminData, type AdminHandle, type AdminPart } from './adminData';
import { CLOSED_BACKUPS, fetchBackups, pruneBackupsNow, type BackupsPanel } from './backupsData';
import {
  STATS_PERIODS,
  agentText,
  barPct,
  bootKindText,
  clientText,
  commitText,
  dayShort,
  depsText,
  diskText,
  downText,
  envRowText,
  filterHubLines,
  flowRows,
  groupText,
  idleText,
  keepWhyText,
  machineText,
  moreText,
  num,
  pkgNodeText,
  pruneResultText,
  scanText,
  sessionRows,
  tlsText,
  todayCells,
  tonePill,
  toneText,
  updatedText,
  workspaceOptions,
  type FlowRow,
  type HubFilter,
  type StatsPeriod,
  type Tone,
} from './adminView';

// 관리 탭(11-18 · 기획 #2411 1단계 = 읽기 칸 · 11-21 2단계 = 이용 · 오류 · 경고 · 문서 docs/claude/admin.md). 위에서 아래로 운영 카드(C) → 저장 공간(D) →
// 오늘 · 이용 · 오류 · 경고(A · B — 오늘 칸 넷 · 7 · 30일 흐름 · 위 열) → 세션(F) → 허브 전체 히스토리(E)(기획 05 "꼴"). 칸마다 "자세히 = 그 탭"(Files · 접속 기기 · Machines — 히스토리 줄).
// 바꾸는 단추는 하나 — 백업 정리(3단계 D5 · 미리 보기 → [N개 지우기] · 6자리 다시 · 요청 = backupsData.ts 하나). 세션 끊기는 만들지 않는다(3단계 F —
// 세션 칸엔 접속 기기 탭 [끊기]로 가는 길만). 판정(tone · 남길 것 · 지울 후보)은 서버 값만 그린다.
// 갱신 = adminData.ts(운영 · 저장 공간 60초 · 세션 15초 · 히스토리 · 이용 · 오류 = changed + 60초) — 이 화면이 그려질 때만.

export default function AdminPage({ onOpenTab }: { onOpenTab: (tab: Tab) => void }) {
  const [data, setData] = useState<AdminData>(EMPTY_ADMIN);
  const [errors, setErrors] = useState<Partial<Record<AdminPart, boolean>>>({});
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [days, setDays] = useState<StatsPeriod>(STATS_PERIODS[0]);
  const [scanning, setScanning] = useState(false);
  const [backups, setBackups] = useState<BackupsPanel>(CLOSED_BACKUPS);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const handle = useRef<AdminHandle | null>(null);
  const day = useRef<{ reload(): void } | null>(null);
  const stats = useRef<{ reload(): void } | null>(null);
  const catalog = useStatusCatalog();

  const handlers = {
    data: (patch: Partial<AdminData>) => {
      setData((d) => ({ ...d, ...patch }));
      setErrors((e) => {
        const next = { ...e };
        for (const k of Object.keys(patch) as AdminPart[]) delete next[k];
        return next;
      });
      setLoadedAt(Date.now());
      setNowMs(Date.now());
    },
    error: (part: AdminPart) => setErrors((e) => ({ ...e, [part]: true })),
  };

  useEffect(() => {
    const h = startAdminData(handlers);
    handle.current = h;
    return () => {
      h.stop();
      handle.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 처리기는 setState 만 부른다(바뀌어도 같은 일)
  }, []);
  useEffect(() => {
    const h = startAdminHistory(date, handlers);
    day.current = h;
    return () => {
      h.stop();
      day.current = null;
      setData((d) => ({ ...d, history: null }));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 날짜만 따른다
  }, [date]);
  useEffect(() => {
    const h = startAdminStats(days, handlers);
    stats.current = h;
    return () => {
      h.stop();
      stats.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 기간만 따른다(바꾸는 동안 옛 값을 그대로 두고 새 값이 오면 바꾼다)
  }, [days]);

  return (
    <AdminTabView
      data={data}
      errors={errors}
      loadedAt={loadedAt}
      nowMs={nowMs}
      scanning={scanning}
      catalog={catalog}
      days={days}
      onDays={setDays}
      onReload={() => {
        handle.current?.reload();
        day.current?.reload();
        stats.current?.reload();
      }}
      onScan={() => {
        if (!handle.current || scanning) return;
        setScanning(true);
        void handle.current.scanImages().finally(() => setScanning(false));
      }}
      onDate={setDate}
      onOpenTab={onOpenTab}
      backups={backups}
      onBackupsPreview={() => {
        setBackups({ ...CLOSED_BACKUPS, open: true, loading: true });
        fetchBackups().then(
          (plan) => setBackups((b) => (b.open ? { ...b, loading: false, plan } : b)),
          (e) => setBackups((b) => (b.open ? { ...b, loading: false, error: serverMessage(e, t().admin.backups.loadFail) } : b)),
        );
      }}
      onBackupsPrune={() => {
        const plan = backups.plan;
        if (!plan || backups.busy || plan.targets.length === 0) return;
        setBackups((b) => ({ ...b, busy: true, error: null, result: null }));
        pruneBackupsNow(plan).then(
          (r) => {
            setBackups((b) => ({ ...b, busy: false, result: r, plan: r.after }));
            handle.current?.reload(); // 저장 공간 칸(백업 수 · 크기)도 곧바로
          },
          (e) => setBackups((b) => ({ ...b, busy: false, error: serverMessage(e, t().admin.backups.pruneFail) })),
        );
      }}
      onBackupsClose={() => setBackups(CLOSED_BACKUPS)}
    />
  );
}

function serverMessage(e: unknown, fallback: string): string {
  if (axios.isAxiosError(e)) {
    const m = (e.response?.data as { message?: string } | undefined)?.message;
    if (m) return m;
  }
  return fallback;
}

export interface AdminTabViewProps {
  data: AdminData;
  errors: Partial<Record<AdminPart, boolean>>;
  loadedAt: number | null;
  nowMs: number;
  scanning: boolean;
  catalog: StatusCatalog | null;
  days: StatsPeriod;
  onDays: (d: StatsPeriod) => void;
  onReload: () => void;
  onScan: () => void;
  onDate: (d: string | null) => void;
  onOpenTab: (tab: Tab) => void;
  backups: BackupsPanel;
  onBackupsPreview: () => void;
  onBackupsPrune: () => void;
  onBackupsClose: () => void;
}

const tabName = (tab: Tab) => t().nav.label[tab];

function ToneBadge({ tone }: { tone: Tone | undefined }) {
  return <Pill tone={tonePill(tone)}>{toneText(tone)}</Pill>;
}

function MoreLink({ tab, onOpenTab }: { tab: Tab; onOpenTab: (tab: Tab) => void }) {
  return (
    <button type="button" className="text-xs text-blue-300 hover:underline" data-more={tab} onClick={() => onOpenTab(tab)}>
      {t().admin.page.moreTo(tabName(tab))}
    </button>
  );
}

/** 작은 카드 — 제목 · 판정 · 줄들 */
function Box({ title, tone, children, wide }: { title: string; tone?: Tone; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-2 p-4 ${wide ? 'md:col-span-2' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        {tone && <ToneBadge tone={tone} />}
      </div>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
      <span className="w-28 flex-shrink-0 text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-gray-200">{children}</span>
    </div>
  );
}

const Loading = ({ fail, what }: { fail: boolean | undefined; what: string }) =>
  fail ? <p className="text-xs text-red-400">{t().admin.page.loadFail(what)}</p> : <p className="text-xs text-gray-500">{t().admin.page.loading}</p>;

/** 탭 전체(그리기만 · 시험이 순서 · 단추를 본다) */
export function AdminTabView(p: AdminTabViewProps) {
  const L = t().admin;
  return (
    <div className="flex h-full flex-col bg-gray-900 text-gray-100">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 p-4 md:p-6">
          <header className="flex flex-col gap-3 md:flex-row md:items-end">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold text-white">{L.page.title}</h1>
              <ul className="mt-2 flex flex-wrap gap-2">
                {[L.page.noteHub, L.page.noteRead, L.page.noteValues].map((n) => (
                  <li key={n} className="rounded-full border border-gray-700 px-2.5 py-0.5 text-[11px] text-gray-400">
                    {n}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-gray-500">{rich(L.page.updated, { at: <span className="font-mono text-gray-200">{updatedText(p.loadedAt)}</span> })}</span>
              <button className={btnSecondary} onClick={p.onReload}>
                <Glyph name="refresh" className="h-3.5 w-3.5" />
                {L.page.refresh}
              </button>
            </div>
          </header>

          <Section title={L.ops.title} badge={p.data.ops ? <ToneBadge tone={p.data.ops.tone} /> : undefined}>
            {p.data.ops ? <OpsCards ops={p.data.ops} /> : <Loading fail={p.errors.ops} what={L.ops.title} />}
          </Section>

          <Section
            title={L.storage.title}
            badge={
              <>
                {p.data.storage && <ToneBadge tone={p.data.storage.tone} />}
                <MoreLink tab="files" onOpenTab={p.onOpenTab} />
              </>
            }
            note={L.storage.note}
          >
            {p.data.storage ? (
              <StorageCards s={p.data.storage} scanning={p.scanning} onScan={p.onScan} backups={p.backups} onPreview={p.onBackupsPreview} onPrune={p.onBackupsPrune} onClose={p.onBackupsClose} />
            ) : (
              <Loading fail={p.errors.storage} what={L.storage.title} />
            )}
          </Section>

          <Section title={L.stats.title} badge={p.data.issues ? <ToneBadge tone={p.data.issues.today.tone} /> : undefined} note={L.stats.note}>
            {p.data.usage || p.data.issues ? (
              <StatsBlock data={p.data} days={p.days} onDays={p.onDays} errors={p.errors} />
            ) : (
              <Loading fail={p.errors.usage || p.errors.issues} what={L.stats.title} />
            )}
          </Section>

          <Section title={L.sessions.title} badge={<MoreLink tab="devices" onOpenTab={p.onOpenTab} />} note={L.sessions.note}>
            {p.data.devices ? <SessionTable d={p.data} nowMs={p.nowMs} onOpenTab={p.onOpenTab} /> : <Loading fail={p.errors.devices} what={L.sessions.title} />}
          </Section>

          <HistorySection data={p.data} nowMs={p.nowMs} catalog={p.catalog} fail={p.errors.history} onDate={p.onDate} onOpenTab={p.onOpenTab} />
        </div>
      </div>
    </div>
  );
}

/** A · B — 오늘 칸 넷 · 기간 단추 · 흐름(줄마다 제 척도 — 축 하나에 두 척도를 섞지 않는다) · 표로 보기 · 위 열 */
function StatsBlock({ data, days, onDays, errors }: { data: AdminData; days: StatsPeriod; onDays: (d: StatsPeriod) => void; errors: Partial<Record<AdminPart, boolean>> }) {
  const L = t().admin.stats;
  const rows = flowRows(data.usage, data.issues);
  const u = data.usage;
  const i = data.issues;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-today>
        {todayCells(u, i).map((c) => (
          <div key={c.key} className={`${card} flex flex-col gap-1 p-3`} data-cell={c.key}>
            <span className="text-xs text-gray-500">{c.label}</span>
            <span className="font-mono text-2xl font-semibold text-white">{c.value === null ? '—' : num(c.value)}</span>
          </div>
        ))}
      </div>
      {(errors.usage || errors.issues) && <p className="text-xs text-red-400">{t().admin.page.loadFail(errors.usage ? L.mcp : L.errors)}</p>}

      <Box title={L.flow} wide>
        <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={L.periodLabel} data-periods>
          {STATS_PERIODS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === days}
              className={`rounded-full border px-2.5 py-0.5 ${d === days ? 'border-blue-400 text-white' : 'border-gray-700 text-gray-400 hover:text-gray-200'}`}
              onClick={() => onDays(d)}
              data-period={d}
            >
              {L.period(d)}
            </button>
          ))}
          {u && <span className="text-[11px] text-gray-500">{`${u.since} ~ ${u.date}`}</span>}
        </div>
        <div className="flex flex-col gap-3" data-flow>
          {rows.map((r) => (
            <FlowBars key={r.key} r={r} />
          ))}
        </div>
        <details className="text-xs text-gray-300">
          <summary className="cursor-pointer text-gray-400">{L.tableView}</summary>
          <table className="mt-2 w-full text-left font-mono text-[11px]" data-flow-table>
            <thead className="text-gray-500">
              <tr>
                <th className="py-0.5 pr-3 font-normal">{L.colDate}</th>
                {rows.map((r) => (
                  <th key={r.key} className="py-0.5 pr-3 font-normal">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(rows[0]?.days ?? []).map((d, k) => (
                <tr key={d.date} className="border-t border-gray-800">
                  <td className="py-0.5 pr-3 text-gray-400">{d.date}</td>
                  {rows.map((r) => (
                    <td key={r.key} className="py-0.5 pr-3">
                      {num(r.days[k]?.n ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Box>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-tops>
        <TopList title={L.tools} more={u?.more.tools ?? 0} items={(u?.tools ?? []).map((x) => ({ k: x.name, label: x.name, right: num(x.n) }))} />
        <TopList title={L.agents} more={u?.more.agents ?? 0} items={(u?.agents ?? []).map((x) => ({ k: x.agent ?? '', label: agentText(x.agent), right: num(x.n) }))} />
        <TopList title={L.routes} more={u?.more.routes ?? 0} items={(u?.routes ?? []).map((x) => ({ k: x.name, label: x.name, right: num(x.n) }))} />
        <TopList
          title={L.clients}
          more={u?.more.clients ?? 0}
          items={(u?.clients ?? []).map((x, k) => ({ k: `${x.tail}|${k}`, label: clientText(x), right: `${L.colMcp} ${num(x.mcp)} · ${L.colRest} ${num(x.rest)}` }))}
        />
        <div className="md:col-span-2">
          <TopList
            title={L.keys}
            more={i?.more ?? 0}
            items={(i?.keys ?? []).map((x) => ({
              k: x.key,
              label: x.key,
              right: `${L.level[x.level] ?? x.level} ${num(x.n)} · ${L.lastAt(localShort(x.lastAt))}`,
            }))}
          />
        </div>
      </div>
      {u && i && <p className="text-[11px] text-gray-500">{L.keep(u.retentionDays, i.retentionDays)}</p>}
    </div>
  );
}

/** 흐름 한 줄 — 날마다 막대 하나(그 줄의 가장 큰 날 = 100%) · 막대마다 마우스 글 · 바닥 선 */
function FlowBars({ r }: { r: FlowRow }) {
  const L = t().admin.stats;
  const color = r.key === 'errors' ? 'bg-red-500' : r.key === 'warns' ? 'bg-amber-500' : 'bg-blue-400';
  return (
    <div className="flex flex-col gap-1" data-flow-row={r.key}>
      <div className="flex flex-wrap items-baseline gap-x-3 text-xs">
        <span className="font-semibold text-gray-200">{r.label}</span>
        <span className="text-gray-500">{L.rowSum(num(r.total), num(r.max))}</span>
      </div>
      <div className="flex h-10 items-end gap-[2px] border-b border-gray-600" role="img" aria-label={`${r.label} — ${L.rowSum(num(r.total), num(r.max))}`}>
        {r.days.map((d) => (
          <div key={d.date} className="flex h-full min-w-0 flex-1 items-end" title={L.barTitle(r.label, d.date, num(d.n))} data-bar={d.date}>
            <div className={`w-full rounded-t ${color}`} style={{ height: `${d.pct}%` }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-gray-500">
        <span>{r.days[0] ? dayShort(r.days[0].date) : ''}</span>
        <span>{r.days.length ? dayShort(r.days[r.days.length - 1].date) : ''}</span>
      </div>
    </div>
  );
}

/** 위 열 하나 — 이름 · 오른쪽 수 · 위 밖 수 */
function TopList({ title, items, more }: { title: string; items: Array<{ k: string; label: string; right: string }>; more: number }) {
  const L = t().admin.stats;
  const extra = moreText(more);
  return (
    <Box title={title}>
      {items.length === 0 ? (
        <p className="text-xs text-gray-500">{L.none}</p>
      ) : (
        <ol className="flex flex-col gap-0.5 text-xs" data-top={title}>
          {items.map((x) => (
            <li key={x.k} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-gray-300" title={x.label}>
                {x.label}
              </span>
              <span className="flex-shrink-0 font-mono text-gray-400">{x.right}</span>
            </li>
          ))}
        </ol>
      )}
      {extra && <p className="text-[11px] text-gray-500">{extra}</p>}
    </Box>
  );
}

function OpsCards({ ops }: { ops: NonNullable<AdminData['ops']> }) {
  const L = t().admin.ops;
  const last = ops.boots.recent[0];
  // 꾸러미(서버 mode) — 글만 바꾼다 · 판정은 서버 tone 그대로
  const pkg = ops.mode === 'package' ? ops.package : null;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Box title={L.build} tone={ops.build.tone}>
        <Row label={pkg ? L.pkgCommit : L.commit}>
          <span className="font-mono">{commitText(ops.build, ops.mode)}</span>
        </Row>
        {pkg && <Row label={L.pkgCommitDate}>{pkg.commitDate ? localShort(pkg.commitDate) : '—'}</Row>}
        <Row label={L.boot}>{bootKindText(ops.build.boot)}</Row>
        <Row label={L.version}>{ops.build.version ?? '—'}</Row>
        {pkg && (
          <>
            <Row label={L.pkgOs}>
              <span className="font-mono">{pkg.os ?? '—'}</span>
            </Row>
            <Row label={L.pkgNode}>{pkgNodeText(pkg)}</Row>
            <Row label={L.pkgMachine}>
              <span data-machine>{machineText(pkg.machine)}</span>
            </Row>
          </>
        )}
        <Row label={pkg ? L.nodeNow : L.node}>{ops.build.node}</Row>
        <Row label={L.tools}>{ops.toolCount}</Row>
      </Box>
      <Box title={L.tls} tone={ops.tls.tone}>
        <Row label={L.tls}>{tlsText(ops.tls)}</Row>
        <p className="text-[11px] text-gray-500">{L.tlsWarn(ops.tls.warnDays)}</p>
      </Box>
      <Box title={L.boots}>
        {ops.boots.skipped ? (
          <p className="text-xs text-amber-300">{L.bootsSkipped}</p>
        ) : (
          <>
            <Row label={L.lastBoot}>{last ? `${localShort(last.startedAt)} · ${downText(last)}` : '—'}</Row>
            {!ops.boots.current && <p className="text-xs text-amber-300">{L.notCurrent}</p>}
            <p className="text-[11px] text-gray-500">{L.bootsN(ops.boots.inWindow, ops.boots.windowDays)}</p>
            <ol className="flex flex-col gap-0.5 text-[11px] text-gray-400" data-boots>
              {ops.boots.recent.map((b) => (
                <li key={b.startedAt} className="font-mono">
                  {localShort(b.startedAt)} · {b.commit ?? '—'}
                  {b.dirty ? ' · dirty' : ''} · {bootKindText(b.boot)}
                </li>
              ))}
            </ol>
          </>
        )}
      </Box>
      <Box title={pkg ? L.envPkg : ops.mode === 'source' ? L.envSrc : L.env} tone={ops.env.tone}>
        <p className="text-[11px] text-gray-500">{ops.mode === 'source' ? L.envSrcNote : L.envNote}</p>
        {!ops.env.file && ops.mode !== 'source' && <p className="text-xs text-red-300">{pkg ? L.envNoFilePkg : L.envNoFile}</p>}
        <ul className="flex flex-col gap-1" data-env>
          {ops.env.rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-40 flex-shrink-0 font-mono text-gray-300">{r.key}</span>
              <span className="text-gray-400">{envRowText(r)}</span>
              <ToneBadge tone={r.tone} />
            </li>
          ))}
          {ops.env.places !== null && (
            <li className="flex flex-wrap items-center gap-2 text-xs" data-places>
              <span className="w-40 flex-shrink-0 text-gray-300">{L.places}</span>
              <span className="min-w-0 flex-1 break-words text-gray-400">{L.placesNote}</span>
              <ToneBadge tone={ops.env.places} />
            </li>
          )}
        </ul>
      </Box>
      <Box title={pkg ? L.pkgFiles : L.deps} wide>
        <ul className="flex flex-col gap-1" data-deps>
          {ops.deps.map((d) => (
            <li key={d.dir} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-16 flex-shrink-0 text-gray-300">{L.depsDir[d.dir] ?? d.dir}</span>
              <ToneBadge tone={d.tone} />
              <span className="min-w-0 flex-1 break-words text-gray-400">{depsText(d)}</span>
            </li>
          ))}
        </ul>
      </Box>
    </div>
  );
}

function StorageCards({
  s,
  scanning,
  onScan,
  backups,
  onPreview,
  onPrune,
  onClose,
}: {
  s: NonNullable<AdminData['storage']>;
  scanning: boolean;
  onScan: () => void;
  backups: BackupsPanel;
  onPreview: () => void;
  onPrune: () => void;
  onClose: () => void;
}) {
  const L = t().admin.storage;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Box title={L.db}>
        <Row label={L.db}>{formatBytes(s.db.bytes)}</Row>
        <Row label={L.wal}>{formatBytes(s.db.walBytes)}</Row>
      </Box>
      <Box title={L.disk} tone={s.disk?.tone ?? 'unknown'}>
        <Row label={L.disk}>{s.disk ? diskText(s.disk) : '—'}</Row>
      </Box>
      <Box title={L.backups} wide={backups.open}>
        <Row label={L.backups}>{groupText(s.backups, L.backupsLine, L.none)}</Row>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!backups.open && (
            <button className={btnSecondary} onClick={onPreview} data-backups-preview>
              {t().admin.backups.preview}
            </button>
          )}
          <span className="text-[11px] text-gray-500">{L.backupsNote}</span>
        </div>
        {backups.open && <BackupsPanelView b={backups} onPrune={onPrune} onClose={onClose} />}
      </Box>
      <Box title={L.logs}>
        <Row label={L.logs}>{s.logs ? groupText(s.logs, L.logsLine, L.none) : L.logsUnknown}</Row>
      </Box>
      <Box title={L.files} tone={s.files.tone} wide>
        <p className="text-xs text-gray-400">{L.filesHub(formatBytes(s.files.hubUsed), formatBytes(s.files.hubLimit))}</p>
        {s.files.workspaces.length === 0 && <p className="text-xs text-gray-500">{L.filesNone}</p>}
        <ul className="flex flex-col gap-1.5" data-files>
          {s.files.workspaces.map((w) => (
            <li key={w.workspace} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-32 flex-shrink-0 truncate font-mono text-gray-300" title={w.workspace}>
                {w.workspace}
              </span>
              <span className="h-1.5 min-w-[6rem] flex-1 overflow-hidden rounded bg-gray-700" aria-hidden="true">
                <span className={`block h-full ${w.tone === 'bad' ? 'bg-red-500' : w.tone === 'warn' ? 'bg-amber-500' : 'bg-blue-500'}`} style={{ width: `${barPct(w.used, w.limit)}%` }} />
              </span>
              <span className="text-gray-400">{L.wsLine(formatBytes(w.used), formatBytes(w.limit))}</span>
              <ToneBadge tone={w.tone} />
            </li>
          ))}
        </ul>
      </Box>
      <Box title={L.images} tone={s.images.tone} wide>
        <Row label={L.images}>{L.imagesLine(s.images.images, formatBytes(s.images.totalBytes), formatBytes(s.images.limitBytes))}</Row>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button className={btnSecondary} onClick={onScan} disabled={scanning} data-scan>
            {scanning ? L.scanning : s.images.scan ? L.rescan : L.scan}
          </button>
          <span className="text-[11px] text-gray-500">{L.scanNote}</span>
        </div>
        {s.images.scan && (
          <p className="text-xs text-gray-300">
            {scanText(s.images.scan)} · <span className="text-gray-500">{L.scanAt(localShort(s.images.scan.countedAt), s.images.scan.reportsScanned)}</span>
            {!s.images.scan.upToDate && <span className="ml-2 text-amber-300">{L.scanStale}</span>}
          </p>
        )}
      </Box>
    </div>
  );
}

/** D5 백업 정리 — 서버가 준 판정(남길 것 · 지울 후보)을 그대로 · 단추 하나(지울 후보 그대로 보낸다 · 서버가 다시 판정) */
function BackupsPanelView({ b, onPrune, onClose }: { b: BackupsPanel; onPrune: () => void; onClose: () => void }) {
  const L = t().admin.backups;
  const plan = b.plan;
  return (
    <div className="flex flex-col gap-2 border-t border-gray-700 pt-2" data-backups-panel>
      {b.loading && <p className="text-xs text-gray-500">{L.reading}</p>}
      {plan && (
        <>
          {plan.unreadable && <p className="text-xs text-red-400">{L.unreadable}</p>}
          <p className="text-[11px] text-gray-400">{L.rule(plan.keepRecent)}</p>
          <p className="text-xs text-gray-200" data-backups-summary>
            {L.summary(plan.count, formatBytes(plan.bytes), plan.kept.length, formatBytes(plan.keptBytes), plan.targets.length, formatBytes(plan.targetBytes))}
          </p>
          {plan.targets.length === 0 ? (
            <p className="text-xs text-gray-500">{L.nothing}</p>
          ) : (
            <div className={`${card} max-h-72 overflow-auto`}>
              <table className="w-full text-left text-xs" data-backup-targets>
                <caption className="px-3 pt-2 text-left text-[11px] text-gray-400">{L.targetsTitle}</caption>
                <thead className="text-gray-500">
                  <tr>
                    {[L.colLabel, L.colSize, L.colAt].map((h) => (
                      <th key={h} className="whitespace-nowrap px-3 py-1.5 font-normal">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.targets.map((x) => (
                    <tr key={x.label} className="border-t border-gray-700/60 text-gray-200" data-target={x.label}>
                      <td className="px-3 py-1 font-mono">{x.label}</td>
                      <td className="whitespace-nowrap px-3 py-1">{formatBytes(x.bytes)}</td>
                      <td className="whitespace-nowrap px-3 py-1">{localShort(x.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details className="text-xs">
            <summary className="cursor-pointer text-gray-400">{L.keptTitle(plan.kept.length)}</summary>
            <ul className="mt-1 flex flex-col gap-0.5" data-backup-kept>
              {plan.kept.map((x) => (
                <li key={x.label} className="flex flex-wrap gap-x-3 text-gray-300" data-kept={x.label}>
                  <span className="font-mono">{x.label}</span>
                  <span className="text-gray-500">{keepWhyText(x.why)}</span>
                  <span>{formatBytes(x.bytes)}</span>
                  <span className="text-gray-500">{localShort(x.at)}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {b.result && <p className="text-xs text-green-300" data-backups-result>{pruneResultText(b.result)}</p>}
      {b.error && <p className="text-xs text-red-400">{b.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {plan && plan.targets.length > 0 && (
          <button className={btnDanger} onClick={onPrune} disabled={b.busy} data-prune>
            {b.busy ? L.pruning : L.prune(plan.targets.length, formatBytes(plan.targetBytes))}
          </button>
        )}
        <button className={btnSecondary} onClick={onClose} disabled={b.busy}>
          {L.close}
        </button>
      </div>
      {plan && plan.targets.length > 0 && <p className="text-[11px] text-gray-500">{L.pruneNote}</p>}
    </div>
  );
}

function SessionTable({ d, nowMs, onOpenTab }: { d: AdminData; nowMs: number; onOpenTab: (tab: Tab) => void }) {
  const L = t().admin.sessions;
  const { rows, hidden, open } = sessionRows(d.devices);
  const counts = authBadgeCounts(rows);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Pill>{L.openN(open)}</Pill>
        {counts.map((c) => (
          <Pill key={c.kind} tone={c.warn ? 'amber' : 'gray'}>
            {c.label} {c.n}
          </Pill>
        ))}
        {/* 3단계 F — 끊는 단추는 만들지 않는다 · 접속 기기 탭 MCP 로그인의 [끊기]로 가는 길만 */}
        <button type="button" className="ml-auto text-xs text-blue-300 hover:underline" title={L.disconnectTitle} data-disconnect-link onClick={() => onOpenTab('devices')}>
          {L.disconnectLink(tabName('devices'))}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-500">{L.none}</p>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-left text-xs" data-sessions>
            <thead className="text-gray-500">
              <tr>
                {[L.colAddr, L.colClient, L.colAgent, L.colAuth, L.colIdle, L.colStreams, L.colReqs].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-gray-700/60 text-gray-200">
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono">
                    {r.ip}
                    {r.hubPc && <span className="ml-1 text-[10px] text-gray-500">{L.hubPc}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">{clientLabel({ kind: r.kind, name: r.name, versions: [] })}</td>
                  <td className="px-3 py-1.5 font-mono">{r.agentId ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">
                    <Pill tone={r.auth === 'none' ? 'amber' : 'gray'}>{authBadge(r.auth)}</Pill>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">{idleText(r.lastReqAt, nowMs)}</td>
                  <td className="px-3 py-1.5">{r.openStreams}</td>
                  <td className="px-3 py-1.5">{r.reqCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hidden > 0 && <p className="text-[11px] text-gray-500">{L.hiddenN(hidden)}</p>}
    </div>
  );
}

const NO_FILTER: HubFilter = { kind: '', workspace: '' };

function HistorySection({
  data,
  nowMs,
  catalog,
  fail,
  onDate,
  onOpenTab,
}: {
  data: AdminData;
  nowMs: number;
  catalog: StatusCatalog | null;
  fail: boolean | undefined;
  onDate: (d: string | null) => void;
  onOpenTab: (tab: Tab) => void;
}) {
  const L = t().admin.history;
  const h = data.history;
  // 거르개 = 그날에만(Flow 히스토리와 같은 결 · 11-14 #2211 대시보드-2) — 날짜가 바뀌면 "전부"로
  const scope = scopeKey('hub', h?.date);
  const [filter, setFilter] = useState<Scoped<HubFilter>>(() => ({ scope, value: NO_FILTER }));
  const now = rescope(filter, scope, NO_FILTER);
  if (now !== filter) setFilter(now);
  const set = (patch: Partial<HubFilter>) => setFilter({ scope, value: { ...now.value, ...patch } });
  const lines = h ? filterHubLines(h.lines, now.value) : [];
  const wsOpts = h ? workspaceOptions(h.lines) : [];
  return (
    <Section title={L.title} note={L.note}>
      {!h ? (
        <Loading fail={fail} what={L.title} />
      ) : (
        <div className={`${card} flex min-w-0 flex-col`}>
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-700 px-3 py-2 text-xs">
            <button type="button" className={btnSecondary} onClick={() => onDate(h.prevDate)} aria-label={L.prevDay}>
              ◀
            </button>
            <span className="font-mono text-gray-200">
              {h.date}
              {h.today ? L.todayMark : ''}
            </span>
            <button type="button" className={btnSecondary} disabled={!h.nextDate} onClick={() => onDate(h.nextDate && !h.today ? h.nextDate : null)} aria-label={L.nextDay}>
              ▶
            </button>
            {!h.today && (
              <button type="button" className="text-blue-300 hover:underline" onClick={() => onDate(null)}>
                {L.today}
              </button>
            )}
            <select className="rounded border border-gray-700 bg-gray-800 px-1 py-0.5" value={now.value.workspace} onChange={(e) => set({ workspace: e.target.value })} aria-label={L.workspace}>
              <option value="">{L.wsAll}</option>
              {wsOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} {o.n}
                </option>
              ))}
            </select>
            <select className="rounded border border-gray-700 bg-gray-800 px-1 py-0.5" value={now.value.kind} onChange={(e) => set({ kind: e.target.value as HistoryKind | '' })} aria-label={L.kind}>
              <option value="">{L.kindAll}</option>
              {Object.keys(h.counts).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k as HistoryKind] ?? k} {h.counts[k]}
                </option>
              ))}
            </select>
            <span className="text-gray-500">{L.lineCount(lines.length)}</span>
          </div>
          {lines.length === 0 ? (
            <p className="px-3 py-2 text-xs text-gray-400">{L.empty}</p>
          ) : (
            <ol className="max-h-[32rem] overflow-y-auto" data-history>
              {lines.map((l, i) => {
                const target = lineTarget(l);
                const tab = target && target.kind === 'tab' ? target.tab : null;
                const body = (
                  <>
                    <span className="flex-shrink-0 font-mono text-[10px] text-gray-500">{clock(l.at)}</span>
                    <span className="flex-shrink-0 rounded bg-gray-700/60 px-1 font-mono text-[10px] text-gray-300">{l.workspace ?? L.wsHub}</span>
                    <span className="flex-shrink-0 rounded bg-gray-800 px-1 text-[9px] text-gray-400">{KIND_LABEL[l.kind]}</span>
                    <span className="min-w-0 break-words text-[11px] text-gray-200">{lineText(l, l.workspace, nowMs, catalog)}</span>
                  </>
                );
                return (
                  <li key={`${l.kind}:${l.at}:${i}`} data-line={l.kind}>
                    {tab ? (
                      <button type="button" onClick={() => onOpenTab(tab)} className="flex w-full items-baseline gap-2 border-b border-gray-800/40 px-3 py-1 text-left hover:bg-gray-800" title={t().admin.page.moreTo(tabName(tab))}>
                        {body}
                      </button>
                    ) : (
                      <div className="flex items-baseline gap-2 border-b border-gray-800/40 px-3 py-1">{body}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {(h.truncated || h.skipped.length > 0) && (
            <p className="px-3 py-1.5 text-[10px] text-gray-500">
              {h.truncated ? L.truncated : ''}
              {h.skipped.length > 0 ? L.skipped(h.skipped.join(', ')) : ''}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}
