// 재접속 시험대 — 격리 허브 + 장애 주입 중계기 + 모델 없는 클라이언트(1층)로
// **장면 × 시점 × 클라이언트** 표를 뽑는다. 패치는 이 표의 칸을 바꿀 때만 받는다(2026-10-08 소유자와 합의).
//
// 실행:  npx tsx test/reconnect/run.ts             전체(약 35분)
//        npx tsx test/reconnect/run.ts --quick     장면 묶음마다 하나(약 10분)
//        npx tsx test/reconnect/run.ts --only A6,E
// 옵션:  --out <폴더>  --repo <허브 소스 위치(기본: 여기)>  --deadline <초(기본 60)>
//        --drivers sdk-raw,sdk-ref,mcp-remote  --list(장면 목록만)  --timings idle,in-call,fresh,start
// 2층:   --drivers cc-2.1.293,cc-2.1.284   실제 Claude Code 헤드리스(판 = 복사해 둔 바이너리 · README) — **칸마다 모델
//        호출이 든다**(구독 사용량). 시작 때 인증 방식이 claude.ai 가 아니면 멈춘다. --cc-model <모델>  --cc-budget <달러/칸>
//        --cc-total-budget <달러(기본 8)> 실행 전체 상한 — 장면이 끝날 때마다 누적 추정을 보고 넘으면 남은 장면을 안 돈다.
//        열 cc-<판>-v1|v2 = MCP 런타임 고정(자식 환경 MCP_SDK_GENERATION).
// HTTPS: --tls off(기본 · 옛 기준표와 같은 http) · proxy(클라이언트 ↔ 중계기 HTTPS · 중계기가 TLS 를 끝내 요청을 계속 읽는다 —
//        모든 장면) · hub(허브가 TLS — 라이브 모양 · 중계기는 암호문만 넘겨 D · E · 호출 도중은 못 돈다). 인증서는 실행마다 임시
//        폴더에 새로 만든다(test/tls-helper.ts · 루프백 전용 · 라이브 CA 는 안 쓴다).
// 긴 장면: --long 이면 분 단위 부재(A120 · A300 · A900 · AH120 · AH300)와 끝까지 지켜보기(AW · AHW · 2층만 · --watch-cap <분>)도.
//        2층은 긴 장면에서 복구 시각에 재접속 중이면 재접속 줄(다시 붙음 · 끝 포기 · 종료)을 기다렸다 부른다 — 기한
//        --late-deadline <초>(기본 300) · 재접속 중이 아니면(침묵 부재) 복구 시각부터.
// mcp-remote: --mcp-remote <판>(기본 0.15.2 · npx 캐시) — 고른 열을 못 찾으면 멈춘다(10-20 quick 에서 그 열이 말없이 빠졌다).
// 결과:  <out>/table.md(표 + 칸마다 근거) · <out>/raw.json(전부) · <out>/hub-<장면>.log
// 라이브(4000/4001·hub.db)는 건드리지 않는다 — 포트 4100/4101·4110/4111 과 새 DB 만 쓴다(hub.ts isolationProblem 이 막는다).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import tls from 'node:tls';
import { makeTestTls } from '../tls-helper';
import {
  claudeCodeAuth,
  claudeCodeDir,
  claudeCodeEnv,
  ClaudeCodeDriver,
  errText,
  findClaudeCode,
  findMcpRemote,
  McpRemoteDriver,
  SdkDriver,
  observeLate,
  summarizeReconnect,
  type CallResult,
  type ClaudeCodeAuth,
  type ClaudeCodeInstall,
  type CcInit,
  type CcReconnectEntry,
  type CcTurn,
  type CcUsage,
  type Driver,
  type DriverEvent,
  type DriverKind,
  type LateWhy,
  type McpRemoteInstall,
  type ReconnectSettle,
} from './drivers';
import { FaultProxy, type Exchange } from './fault-proxy';
import { HubInstance, isolatedHubEnv, makeFreshDb, type HubLine } from './hub';
import {
  SCENARIOS,
  selectScenarios,
  type FaultCtx,
  type PerClientFault,
  type Scenario,
  type Timing,
} from './scenarios';
import { judge, shortReason, tally, type CellOutcome } from './verdict';

/** 데스크톱 앱이 지금 허브에 붙는 판(10-26 허브 로그 `via mcp-remote 0.15.2`) — 4778b26 기준표는 0.14.3 */
const MCP_REMOTE_VERSION = '0.15.2';
const PORTS = { main: { mcp: 4100, api: 4101 }, spare: { mcp: 4110, api: 4111 } };
type TlsMode = 'off' | 'proxy' | 'hub';
const TLS_MODES: TlsMode[] = ['off', 'proxy', 'hub'];
/** 복구 뒤 첫 호출 시각 · 실패하면 다시 부르는 간격 · 호출 하나의 시간 한도 */
const ATTEMPT_FIRST_MS = 2000;
const ATTEMPT_EVERY_MS = 5000;
const ATTEMPT_TIMEOUT_MS = 10_000;
/** 진행 중 호출(시점 in-call)의 한도 — 호스트들이 쓰는 SDK 기본값 */
const INFLIGHT_TIMEOUT_MS = 60_000;
/** 연결·기본 호출 뒤 GET 스트림이 열릴 시간 */
const SETTLE_MS = 2500;

/** 기본 열 — 모델 호출이 없는 1층. 2층(`cc-<판>`)은 비용이 들어 이름으로 고를 때만 돈다. */
const ALL_DRIVERS: DriverKind[] = ['sdk-raw', 'sdk-ref', 'mcp-remote'];
/** `cc-<판>` 또는 `cc-<판>-v1|v2`(MCP 런타임 고정 — 없으면 원격 기능 플래그가 정한다) */
const CC_KIND = /^cc-(\d+\.\d+\.\d+)(?:-(v1|v2))?$/;
const ccVersion = (k: string) => CC_KIND.exec(k)?.[1];
const ccArm = (k: string) => CC_KIND.exec(k)?.[2] as 'v1' | 'v2' | undefined;
const ALL_TIMINGS: Timing[] = ['idle', 'in-call', 'fresh', 'start'];
const TIMING_KO: Record<string, string> = {
  idle: '쉬는 중',
  'in-call': '호출 도중',
  fresh: '막 연결',
  start: '시작',
};

interface Args {
  only?: string[];
  quick: boolean;
  out?: string;
  repo: string;
  deadlineS: number;
  drivers: DriverKind[];
  timings?: Timing[];
  ccModel: string;
  ccBudgetUsd: number;
  /** 2층 실행 전체 상한(달러 · API 가격 환산) — 넘으면 남은 장면을 안 돌고 실패로 끝난다 */
  ccTotalBudgetUsd: number;
  list: boolean;
  tls: TlsMode;
  /** 긴 장면(Scenario.long)까지 — 기본 실행엔 안 넣는다 */
  long: boolean;
  /** 끝까지 지켜보기 장면의 상한(분) — 없으면 장면의 값 */
  watchCapMin?: number;
  mcpRemoteVersion: string;
  /** 2층 긴 장면의 관찰 기한(초) — 복구 뒤 재접속 줄을 기다렸다 부른다(isLate) */
  lateDeadlineS: number;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    quick: false,
    repo: process.cwd(),
    deadlineS: 60,
    drivers: ALL_DRIVERS,
    // 별칭(haiku)은 가리키는 모델이 바뀔 수 있다 — 표끼리 비교하려고 못박는다
    ccModel: 'claude-haiku-4-5',
    ccBudgetUsd: 0.5,
    ccTotalBudgetUsd: 8,
    list: false,
    tls: 'off',
    long: false,
    mcpRemoteVersion: MCP_REMOTE_VERSION,
    // 10-27 AW 탐침의 배경 시도 간격이 최대 206초 — 다음 시도 하나와 호출 하나가 들어가게
    lateDeadlineS: 300,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${k} 뒤에 값이 없다`);
      return x;
    };
    if (k === '--only')
      a.only = v()
        .split(',')
        .map((s) => s.trim());
    else if (k === '--quick') a.quick = true;
    else if (k === '--out') a.out = resolve(v());
    else if (k === '--repo') a.repo = resolve(v());
    else if (k === '--deadline') a.deadlineS = Number(v());
    else if (k === '--drivers')
      a.drivers = v()
        .split(',')
        .map((s) => s.trim()) as DriverKind[];
    else if (k === '--timings')
      a.timings = v()
        .split(',')
        .map((s) => s.trim()) as Timing[];
    else if (k === '--cc-model') a.ccModel = v();
    else if (k === '--cc-budget') a.ccBudgetUsd = Number(v());
    else if (k === '--cc-total-budget') a.ccTotalBudgetUsd = Number(v());
    else if (k === '--list') a.list = true;
    else if (k === '--tls') a.tls = v() as TlsMode;
    else if (k === '--long') a.long = true;
    else if (k === '--watch-cap') a.watchCapMin = Number(v());
    else if (k === '--mcp-remote') a.mcpRemoteVersion = v();
    else if (k === '--late-deadline') a.lateDeadlineS = Number(v());
    else throw new Error(`모르는 옵션: ${k}`);
  }
  if (!(a.lateDeadlineS > 0)) throw new Error('--late-deadline 은 0 보다 큰 초여야 한다');
  if (!TLS_MODES.includes(a.tls))
    throw new Error(`모르는 --tls: ${a.tls} (${TLS_MODES.join('·')})`);
  if (a.watchCapMin !== undefined && !(a.watchCapMin > 0))
    throw new Error('--watch-cap 은 0 보다 큰 분이어야 한다');
  if (a.tls === 'hub' && a.timings?.includes('in-call'))
    throw new Error(
      '--tls hub 은 호출 도중(in-call)을 못 돈다 — 중계기가 암호문이라 응답을 못 붙잡는다',
    );
  for (const d of a.drivers)
    if (!ALL_DRIVERS.includes(d) && !CC_KIND.test(d))
      throw new Error(`모르는 드라이버: ${d} (1층 ${ALL_DRIVERS.join('·')} · 2층 cc-<판>)`);
  for (const t of a.timings ?? [])
    if (!ALL_TIMINGS.includes(t)) throw new Error(`모르는 시점: ${t} (${ALL_TIMINGS.join('·')})`);
  if (!(a.ccBudgetUsd > 0)) throw new Error('--cc-budget 은 0 보다 커야 한다');
  if (!(a.ccTotalBudgetUsd > 0)) throw new Error('--cc-total-budget 은 0 보다 커야 한다');
  return a;
}

interface Slot {
  kind: DriverKind | 'extra';
  timing: Timing | 'extra';
  label: string;
  name: string;
  proxy: FaultProxy;
  driver: Driver;
  prepared: boolean;
  prepNote?: string;
  connect?: CallResult;
  connecting?: Promise<boolean>;
  baseline?: CallResult;
  inflight?: Promise<CallResult>;
  inflightResult?: CallResult;
  streamAtFault?: number;
  /** 관찰이 끝났을 때 열려 있는 GET 스트림 — 툴 호출은 되는데 서버→클라이언트 통로를 잃은 칸을 가린다 */
  streamAtEnd?: number;
  fault: PerClientFault;
  attempts: CallResult[];
  /** 2층 긴 장면 — 복구 뒤 재접속 줄을 기다린 끝(무엇 · 언제 · 그 칸의 기한) */
  late?: LateWait;
}

interface LateWait {
  why: LateWhy;
  at: number;
}

/** 늦은 복구 관찰을 하나 — 2층(모델이 끼는 클라이언트)의 긴 장면만. 1층은 늘 바로 붙거나 아예 안 붙는다. */
function isLate(sc: Scenario, s: Slot): boolean {
  return !!sc.long && s.driver instanceof ClaudeCodeDriver;
}

/** 그 칸의 관찰 기한(복구 기준 ms) — 늦은 복구 관찰이면 --late-deadline, 아니면 --deadline */
function deadlineOf(sc: Scenario, s: Slot, env: Env): number {
  return isLate(sc, s) ? env.lateDeadlineMs : env.deadlineMs;
}

interface Cell {
  kind: DriverKind;
  timing: Timing;
  name: string;
  outcome: CellOutcome;
  evidence: string[];
  raw: {
    connect?: CallResult;
    baseline?: CallResult;
    inflight?: CallResult;
    attempts: CallResult[];
    fault: PerClientFault;
    streamAtFault?: number;
    streamAtEnd?: number;
    /** 중계기가 요청을 읽었나 — 허브 TLS(--tls hub)면 false(exchanges · 스트림 수가 비어 있다 · 스트림✗ 를 안 붙인다) */
    proxyInspects: boolean;
    /** 2층 긴 장면 — 복구 뒤 재접속 줄을 기다린 끝 */
    late?: LateWait;
    events: DriverEvent[];
    exchanges: Exchange[];
    proxyEvents: { at: number; what: string }[];
    /** 2층만 — 턴마다 무엇을 불렀고 무엇을 받았나 · 사용량 · MCP 런타임 · 재접속 줄 */
    cc?: {
      version: string;
      runtimeArm?: string;
      init?: CcInit;
      turns: CcTurn[];
      usage: CcUsage & { calls: number };
      costUsd?: number;
      debugFile: string;
      reconnect: CcReconnectEntry[];
    };
  };
}

interface ScenarioResult {
  id: string;
  title: string;
  models: string;
  error?: string;
  faultAt?: number;
  restoreAt?: number;
  timeline: { at: number; what: string }[];
  cells: Cell[];
  extras?: { total: number; ok: number; retry: number; fail: number; na: number };
  hubLog: string;
}

interface Env {
  repo: string;
  work: string;
  out: string;
  deadlineMs: number;
  drivers: DriverKind[];
  timings?: Timing[];
  mcpRemote: McpRemoteInstall | null;
  /** 2층 — 판 → 사본 */
  cc: Map<string, ClaudeCodeInstall>;
  ccModel: string;
  ccBudgetUsd: number;
  /** 모든 Claude Code 칸이 같이 쓰는 빈 작업 폴더 */
  ccCwd: string;
  tls: TlsMode;
  /** 시험 인증서(tls !== 'off') — 중계기(proxy)나 허브(hub)가 쓰는 서버 쪽 · 클라이언트가 믿을 CA 파일 */
  tlsCert?: { key: Buffer; cert: Buffer; dir: string; caFile: string };
  /** 끝까지 지켜보기 상한(ms) — 장면 값을 덮는다 */
  watchCapMs?: number;
  /** 2층 긴 장면의 관찰 기한(ms) */
  lateDeadlineMs: number;
}

const fmt = (ms: number) => `+${(ms / 1000).toFixed(1)}s`;
const log = (s: string) => process.stdout.write(`${s}\n`);

async function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => {
      s.destroy();
      resolve(false);
    });
    s.once('error', () => resolve(true));
  });
}

/** 그 장면에서 돌 시점 — `--timings` 로 좁힐 수 있다(2층은 칸마다 모델 비용이라 시범은 한 시점만). */
function timingsOf(sc: Scenario, timings?: Timing[]): Timing[] {
  return sc.timings.filter((t) => !timings || timings.includes(t));
}

async function runScenario(sc: Scenario, env: Env): Promise<ScenarioResult> {
  const t0 = performance.now();
  const now = () => performance.now() - t0;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
  const waitFor = async (cond: () => boolean, ms: number) => {
    const until = now() + ms;
    while (!cond() && now() < until) await sleep(50);
  };
  const timeline: { at: number; what: string }[] = [];
  const mark = (what: string) => {
    timeline.push({ at: now(), what });
    log(`  [${fmt(now())}] ${what}`);
  };
  const hubLines: HubLine[] = [];
  const dbPath = join(env.work, `${sc.id}.db`);
  makeFreshDb(dbPath, join(env.repo, 'drizzle'));
  const mkHub = (tag: string, ports: { mcp: number; api: number }) =>
    new HubInstance({
      tag,
      repoDir: env.repo,
      dbPath,
      filesDir: join(env.work, `${sc.id}-files`),
      mcpPort: ports.mcp,
      apiPort: ports.api,
      // 허브 TLS — 시험 인증서로(HUB_TLS_DIR 없이 켜면 라이브 인증서를 읽는다 → hub.ts 가 거절)
      ...(env.tls === 'hub' && env.tlsCert
        ? { env: { HUB_TLS: '', HUB_TLS_DIR: env.tlsCert.dir } }
        : {}),
      now,
      sink: hubLines,
    });
  let current = mkHub('hub#1', PORTS.main);
  let spare: HubInstance | undefined = sc.spareHub ? mkHub('hub#2', PORTS.spare) : undefined;
  const hubs = [current, ...(spare ? [spare] : [])];
  const slots: Slot[] = [];
  const result: ScenarioResult = {
    id: sc.id,
    title: sc.title,
    models: sc.models,
    timeline,
    cells: [],
    hubLog: join(env.out, `hub-${sc.id}.log`),
  };

  const makeSlot = async (kind: DriverKind | 'extra', timing: Timing | 'extra', i = 0) => {
    const tag = kind === 'extra' ? `extra${i}` : `${kind}-${timing}`;
    const name = `rc-${sc.id}-${tag}`;
    const proxy = new FaultProxy({
      label: tag,
      upstreamPort: current.mcpPort,
      now,
      ...(env.tls === 'proxy' && env.tlsCert
        ? { tls: { key: env.tlsCert.key, cert: env.tlsCert.cert } }
        : {}),
      ...(env.tls === 'hub' ? { upstreamTls: true } : {}),
    });
    await proxy.listen();
    let driver: Driver;
    const ver = ccVersion(kind);
    const caFile = env.tlsCert?.caFile;
    if (kind === 'mcp-remote') {
      const dir = join(env.work, 'mcp-remote', name);
      mkdirSync(dir, { recursive: true });
      driver = new McpRemoteDriver(name, proxy.url, env.mcpRemote!, dir, now, { caFile });
    } else if (ver && kind !== 'extra')
      // debug 로그는 결과 폴더에 남긴다(근거) — 결과 폴더는 커밋하지 않는다
      driver = new ClaudeCodeDriver(
        kind,
        name,
        proxy.url,
        env.cc.get(ver)!,
        join(env.out, 'cc', name),
        env.ccCwd,
        now,
        { model: env.ccModel, budgetUsd: env.ccBudgetUsd, arm: ccArm(kind), caFile },
      );
    else
      driver = new SdkDriver(
        kind === 'extra' ? 'sdk-ref' : (kind as 'sdk-raw' | 'sdk-ref'),
        name,
        proxy.url,
        now,
      );
    const slot: Slot = {
      kind,
      timing,
      label: tag,
      name,
      proxy,
      driver,
      prepared: true,
      fault: { applied: true, note: '' },
      attempts: [],
    };
    slots.push(slot);
    return slot;
  };
  const connectSlot = async (s: Slot): Promise<boolean> => {
    const startAt = now();
    try {
      await s.driver.connect();
      s.connect = { ok: true, startAt, endAt: now() };
      return true;
    } catch (e) {
      s.connect = { ok: false, startAt, endAt: now(), error: errText(e) };
      return false;
    }
  };

  try {
    await Promise.all(hubs.map((h) => h.start()));
    mark(`허브 기동: ${hubs.map((h) => `${h.tag}(:${h.mcpPort} · pid ${h.pid})`).join(' · ')}`);
    for (const kind of env.drivers)
      for (const timing of timingsOf(sc, env.timings)) await makeSlot(kind, timing);
    for (let i = 0; i < (sc.extras ?? 0); i++) await makeSlot('extra', 'extra', i);

    if (!sc.startsUnreachable) {
      // 쉬는 중·호출 도중·덤: 연결 + 기본 호출 1회(이게 안 되면 그 칸은 시험이 성립하지 않는다)
      await Promise.all(
        slots
          .filter((s) => s.timing !== 'fresh')
          .map(async (s) => {
            if (!(await connectSlot(s))) {
              s.prepared = false;
              s.prepNote = `연결 실패: ${s.connect?.error}`;
              return;
            }
            s.baseline = await s.driver.call(s.driver.pace?.baselineMs ?? 15_000);
            if (!s.baseline.ok) {
              s.prepared = false;
              s.prepNote = `기본 호출 실패: ${s.baseline.error}`;
            }
          }),
      );
      await sleep(SETTLE_MS);
      // 막 연결: initialize 가 끝나자마자 장애
      await Promise.all(
        slots
          .filter((s) => s.timing === 'fresh')
          .map(async (s) => {
            if (!(await connectSlot(s))) {
              s.prepared = false;
              s.prepNote = `연결 실패: ${s.connect?.error}`;
            }
          }),
      );
      if (sc.needsStream)
        await waitFor(() => slots.every((s) => !s.prepared || s.proxy.liveStreams() > 0), 3000);
      // 2층의 막 연결 = 세션이 막 열려 GET 스트림까지 선 순간(툴은 아직 한 번도 안 부름 · 10-07 .115 = 시작 4초째).
      // Claude Code 는 '연결됨' 줄을 찍은 뒤에 GET 을 연다 — 그 사이에 걸면 스트림이 있었는지가 경주가 된다.
      const freshCc = slots.filter((s) => s.timing === 'fresh' && s.prepared && s.driver.pace);
      if (freshCc.length)
        await waitFor(() => freshCc.every((s) => s.proxy.liveStreams() > 0), 3000);
      // 호출 도중: 응답을 쥐고 툴을 부른다 — 응답이 실제로 붙잡힌 것을 보고 장애를 건다
      const incall = slots.filter((s) => s.timing === 'in-call' && s.prepared);
      for (const s of incall) {
        s.proxy.setStall(true);
        s.inflight = s.driver.call(INFLIGHT_TIMEOUT_MS).then((r) => (s.inflightResult = r));
      }
      // 모델이 끼면 툴 호출이 선에 실리기까지 수 초가 더 걸린다(pace.leadMs)
      const lead = Math.max(0, ...incall.map((s) => s.driver.pace?.leadMs ?? 0));
      await waitFor(() => incall.every((s) => s.proxy.heldBytes() > 0), 3000 + lead);
      for (const s of incall)
        if (s.proxy.heldBytes() === 0) {
          s.prepared = false;
          s.prepNote = '진행 중 호출을 못 만들었다(응답을 못 붙잡음)';
        }
    }
    for (const s of slots) s.streamAtFault = s.proxy.liveStreams();

    const ctx: FaultCtx = {
      now,
      sleep,
      mark,
      proxies: slots.map((s) => s.proxy),
      current: () => current,
      killCurrent: async () => {
        const pid = current.pid;
        await current.stop();
        mark(`${current.tag} 종료(pid ${pid} · 포트 ${current.mcpPort} 거절 확인)`);
      },
      promoteSpare: () => {
        if (!spare) throw new Error('미리 띄운 새 허브가 없다');
        current = spare;
        spare = undefined;
        mark(`${current.tag}(:${current.mcpPort}) 로 넘김`);
        return current;
      },
    };
    mark(`장애: ${sc.title}`);
    const faultAt = now();
    result.faultAt = faultAt;
    const per = await sc.fault(ctx);
    if (per) for (const s of slots) s.fault = per.get(s.proxy) ?? s.fault;
    for (const s of slots) if (s.timing === 'in-call') s.proxy.setStall(false, sc.releaseHeld);
    if (sc.startsUnreachable) for (const s of slots) s.connecting = connectSlot(s);
    if (sc.watchCapMs) {
      // 끝까지 지켜보기 — 모든 2층 칸이 재접속을 끝낼 때까지(끝 포기 줄 · 프로세스 종료) · 상한까지
      const cap = env.watchCapMs ?? sc.watchCapMs;
      const watched = slots.filter((s) => s.prepared && s.driver instanceof ClaudeCodeDriver);
      const done = () => watched.every((s) => (s.driver as ClaudeCodeDriver).reconnectFinal());
      while (!done() && now() - faultAt < cap) await sleep(1000);
      mark(
        done()
          ? `모든 칸이 재접속을 끝냄(끝 포기 줄 · 프로세스 종료) — 부재 ${fmt(now() - faultAt)}`
          : `상한 ${(cap / 60_000).toFixed(0)}분 — 재접속을 아직 안 끝낸 칸이 있다`,
      );
    } else await sleep(sc.outageMs - (now() - faultAt));
    await sc.restore(ctx);
    const restoreAt = now();
    result.restoreAt = restoreAt;
    mark('복구 — 허브가 다시 닿는다');
    if (sc.startsUnreachable)
      await Promise.race([Promise.all(slots.map((s) => s.connecting)), sleep(15_000)]);

    // 관찰: 복구 +2초에 첫 호출, 실패하면 5초마다 다시 — 기한까지
    await Promise.all(
      slots
        .filter((s) => s.prepared)
        .map(async (s) => {
          const deadline = restoreAt + deadlineOf(sc, s, env);
          const pace = s.driver.pace;
          if (pace) {
            // 모델이 끼는 클라이언트: 정해 둔 시각들에만 부른다(호출 하나가 수 초 · 칸마다 모델 비용)
            let base = restoreAt;
            if (isLate(sc, s)) {
              // 2층 긴 장면 — 사다리를 다 쓴 클라이언트는 다음 배경 시도 때에야 붙는다(10-27 AW 탐침: 간격 29 ~ 206초).
              // 재접속 중이면 그 줄(다시 붙음 · 끝 포기 · 종료)을 기다렸다가 거기서부터 같은 박자로 부른다 — 호출 하나가
              // 들어갈 자리는 남긴다. 재접속 중이 아니면(침묵 부재 — 부재를 모른다) 기다리지 않고 복구 시각부터
              s.late = await observeLate(
                s.driver as ClaudeCodeDriver,
                faultAt,
                restoreAt,
                deadline - pace.attemptMs,
                now,
                sleep,
              );
              if (s.late.why !== 'quiet') base = s.late.at;
            }
            for (const off of pace.schedule) {
              await sleep(base + off - now()); // 앞 호출이 그 시각을 넘겼으면 바로
              if (now() > deadline || !s.driver.alive()) break;
              const r = await s.driver.call(pace.attemptMs);
              s.attempts.push(r);
              if (r.ok) break;
            }
            return;
          }
          let next = restoreAt + ATTEMPT_FIRST_MS;
          for (;;) {
            await sleep(next - now());
            if (now() > deadline || !s.driver.alive()) break;
            const r = await s.driver.call(ATTEMPT_TIMEOUT_MS);
            s.attempts.push(r);
            if (r.ok) break;
            // 적어도 한 칸은 넘긴다 — 타이머가 1ms 일찍 깨고 호출이 즉시 실패하면 같은 칸을 두 번 불렀다(C2 에서 당함).
            next += ATTEMPT_EVERY_MS;
            while (next <= now()) next += ATTEMPT_EVERY_MS;
          }
        }),
    );
    await sleep(1500); // 꼬리 이벤트(늦게 오는 클라이언트 로그)
    for (const s of slots) s.streamAtEnd = s.proxy.liveStreams();
    const pending = slots.filter((s) => s.inflight && !s.inflightResult).map((s) => s.inflight);
    if (pending.length) await Promise.race([Promise.all(pending), sleep(2000)]);
    mark('관찰 끝');
  } catch (e) {
    result.error = e instanceof Error ? (e.stack ?? e.message) : String(e);
    mark(`⚠️ 장면 중단: ${errText(e)}`);
  } finally {
    await Promise.all(slots.map((s) => s.driver.close().catch(() => {})));
    await Promise.all(slots.map((s) => s.proxy.close().catch(() => {})));
    for (const h of hubs) await h.stop().catch(() => {});
    writeFileSync(
      result.hubLog,
      hubLines.map((l) => `[${fmt(l.at).padStart(8)}] ${l.hub} | ${l.text}`).join('\n') + '\n',
    );
  }

  const faultAt = result.faultAt ?? 0;
  const restoreAt = result.restoreAt ?? 0;
  for (const s of slots) {
    if (s.kind === 'extra') continue;
    const exitedAt = s.driver.events.find((e) => e.what.startsWith('stdio 닫힘'))?.at;
    const outcome = result.error
      ? ({
          mark: '—',
          short: '장면 중단',
          text: `장면이 중단됐다: ${errText(result.error)}`,
        } as CellOutcome)
      : judge({
          prepared: s.prepared,
          prepNote: s.prepNote,
          faultApplied: s.fault.applied,
          faultNote: s.fault.note,
          restoreAt,
          deadlineMs: deadlineOf(sc, s, env),
          attempts: s.attempts,
          exitedAt,
        });
    result.cells.push({
      kind: s.kind,
      timing: s.timing as Timing,
      name: s.name,
      outcome,
      evidence: evidenceOf(s, faultAt, restoreAt, hubLines),
      raw: {
        connect: s.connect,
        baseline: s.baseline,
        inflight: s.inflightResult,
        attempts: s.attempts,
        fault: s.fault,
        streamAtFault: s.streamAtFault,
        streamAtEnd: s.streamAtEnd,
        proxyInspects: s.proxy.inspects,
        late: s.late,
        events: s.driver.events,
        exchanges: s.proxy.exchanges,
        proxyEvents: s.proxy.events,
        cc:
          s.driver instanceof ClaudeCodeDriver
            ? {
                version: ccVersion(s.kind) ?? '?',
                runtimeArm: s.driver.runtimeArm,
                init: s.driver.init,
                turns: s.driver.turns,
                usage: s.driver.usage,
                costUsd: s.driver.costUsd,
                debugFile: s.driver.debugFile,
                reconnect: s.driver.reconnect,
              }
            : undefined,
      },
    });
  }
  const extras = slots.filter((s) => s.kind === 'extra');
  if (extras.length) {
    const marks = extras.map(
      (s) =>
        judge({
          prepared: s.prepared,
          prepNote: s.prepNote,
          faultApplied: s.fault.applied,
          restoreAt,
          deadlineMs: env.deadlineMs,
          attempts: s.attempts,
        }).mark,
    );
    result.extras = {
      total: extras.length,
      ok: marks.filter((m) => m === '✅').length,
      retry: marks.filter((m) => m === '🟡').length,
      fail: marks.filter((m) => m === '❌').length,
      na: marks.filter((m) => m === '—').length,
    };
  }
  return result;
}

/** 클라이언트가 남긴 줄 중 판단에 쓰이는 것 — mcp-remote 는 줄이 많아 이름난 것만 남긴다. */
const NOTABLE =
  /Re-established|session expired|Maximum reconnection|Error from remote server|Fatal error|Connection error|stream reconnected|Recursively reconnecting|Already attempted|Giving up|timed out|did not answer|stdio 닫힘/i;

function normalize(what: string): string {
  return what
    .replace(/^stderr: (\[\d+\] )?/, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<sid>')
    .replace(/sid=[0-9a-f]{8}/g, 'sid=…')
    .slice(0, 140);
}

function evidenceOf(s: Slot, faultAt: number, restoreAt: number, hubLines: HubLine[]): string[] {
  const ev: string[] = [];
  if (s.timing === 'start') {
    const c = s.connect;
    ev.push(
      `시작: ${c ? (c.ok ? `연결 성공 ${fmt(c.endAt - faultAt)}` : `연결 실패 ${fmt(c.endAt - faultAt)} — ${shortReason(c.error)}`) : '연결 시도 없음'}`,
    );
  } else {
    const parts = [
      s.connect
        ? s.connect.ok
          ? '연결 ✓'
          : `연결 ✗ ${shortReason(s.connect.error)}`
        : '연결 없음',
    ];
    if (s.baseline) parts.push(s.baseline.ok ? '기본 호출 ✓' : `기본 호출 ✗`);
    parts.push(`장애 순간 GET 스트림 ${s.streamAtFault ?? 0}개`);
    ev.push(`준비: ${parts.join(' · ')}`);
  }
  if (s.fault.note) ev.push(`장애: ${s.fault.note}`);
  if (s.timing === 'in-call') {
    const r = s.inflightResult;
    ev.push(
      `진행 중 호출: ${r ? (r.ok ? `성공 ${fmt(r.endAt - faultAt)}(장애 기준)` : `실패 ${fmt(r.endAt - faultAt)}(장애 기준) — ${shortReason(r.error)}`) : '끝나지 않음'}`,
    );
  }
  if (s.attempts.length)
    ev.push(
      `복구 뒤 호출 ${s.attempts.length}번: ${tally(s.attempts.map((a) => (a.ok ? `✓${fmt(a.endAt - restoreAt)}` : `✗${shortReason(a.error)}`)))}`,
    );
  const evs = s.driver.events
    .filter((e) => e.at >= faultAt - 100)
    .filter((e) => s.kind !== 'mcp-remote' || NOTABLE.test(e.what))
    .map((e) => normalize(e.what));
  if (evs.length) ev.push(`클라이언트: ${tally(evs)}`);
  const xs = s.proxy.exchanges
    .filter((x) => x.at >= faultAt - 100)
    .map(
      (x) =>
        `${x.method}${x.path ? ` ${x.path}` : ''}${x.rpc ? ` ${x.rpc}` : ''}→${x.status ?? '응답 없음'}`,
    );
  if (xs.length) ev.push(`허브와 주고받음(중계기): ${tally(xs)}`);
  if (!s.proxy.inspects)
    ev.push(
      '중계기: 허브가 TLS 라 암호문만 넘김 — 요청 · 세션 · GET 스트림을 못 셈(아래 스트림 수 0 은 "모름")',
    );
  // Claude Code 는 clientInfo 이름을 못 정한다(전부 claude-code) — 칸마다 중계기가 하나라 중계기가 본 initialize 로 센다
  const inits =
    s.driver instanceof ClaudeCodeDriver
      ? s.proxy.exchanges.filter(
          (x) => x.at >= faultAt && x.rpc === 'initialize' && x.status === 200,
        ).length
      : hubLines.filter(
          (l) =>
            l.at >= faultAt &&
            l.text.includes('Session initialized') &&
            l.text.includes(`client=${s.name}`),
        ).length;
  ev.push(`허브: 장애 뒤 새 세션 ${inits}개 · 끝났을 때 열린 GET 스트림 ${s.streamAtEnd ?? 0}개`);
  if (s.driver instanceof ClaudeCodeDriver) {
    const d = s.driver;
    const u = d.usage;
    const i = d.init;
    ev.push(
      `Claude Code: MCP 런타임 ${d.runtimeArm ?? '(debug 에 줄 없음)'} · 턴마다 허브 상태 ${d.turns.map((t) => `${t.n} ${t.hubStatus ?? '?'}${t.hubTools === 0 ? '(툴 0)' : ''}`).join(' · ') || '—'} · 마지막 init ${i ? `허브 툴 ${i.hubTools}/${i.tools}${i.toolSearch ? ' · ToolSearch' : ''} · apiKeySource=${i.apiKeySource}` : '없음'}`,
    );
    ev.push(
      `사용량: 턴 ${d.turns.length} · 모델 호출 ${u.calls} · 입력 새 ${u.input.toLocaleString()} · 캐시 쓰기 ${u.cacheWrite.toLocaleString()} · 캐시 읽기 ${u.cacheRead.toLocaleString()} · 출력 ${u.output.toLocaleString()} · Claude Code 추정 $${d.costUsd?.toFixed(4) ?? '?'}(API 가격 환산 — 구독 사용량이라 청구액 아님)`,
    );
    const rc = summarizeReconnect(
      d.reconnect.filter((e) => e.at >= faultAt - 100),
      faultAt,
    );
    if (rc) ev.push(`재접속 줄(장애 기준): ${rc}`);
  }
  if (s.late)
    ev.push(
      s.late.why === 'quiet'
        ? '늦은 복구 관찰(긴 장면): 재접속 중이 아님(장애 뒤 사다리 · 배경 줄 없음 — 부재를 모른다) → 기다리지 않고 복구 시각부터 같은 박자로 부름'
        : `늦은 복구 관찰(긴 장면): 복구 뒤 재접속 줄을 기다림 → ${LATE_KO[s.late.why]} ${fmt(s.late.at - restoreAt)} — 그때부터 같은 박자로 부름`,
    );
  return ev;
}

const LATE_KO: Record<ReconnectSettle, string> = {
  reconnected: '다시 붙음(연결 · Reconnected 줄)',
  'gave-up': '끝 포기 줄(부르기 전에 이미 포기)',
  exited: '프로세스 종료',
  timeout: '기한 안에 줄 없음',
};

/**
 * 표 칸 — 호출은 되는데 GET 스트림(서버→클라이언트 통로)을 잃었으면 덧붙인다(✅ 뒤에 숨기지 않는다 · 중계기가 못 읽는 허브 TLS 판은
 * 모르므로 안 붙인다). 2층은 배경 재시도 · 끝 포기 줄이 있었으면 짧게 덧붙인다(자세한 것은 근거 줄).
 */
function cellText(c: Cell): string {
  const lost =
    c.raw.proxyInspects &&
    (c.outcome.mark === '✅' || c.outcome.mark === '🟡') &&
    (c.raw.streamAtEnd ?? 0) === 0;
  const rc = c.raw.cc?.reconnect ?? [];
  const bg = rc.filter((e) => e.step.kind === 'bg-attempt').length;
  const gaveUp = rc.some((e) => e.step.kind === 'gave-up' && e.step.final);
  return `${c.outcome.mark} ${c.outcome.short}${lost ? ' · 스트림✗' : ''}${bg ? ` · 배경 ${bg}` : ''}${gaveUp ? ' · 포기줄' : ''}`;
}

function renderTable(results: ScenarioResult[], meta: Record<string, string>, env: Env): string {
  const out: string[] = [];
  const col = (k: DriverKind) =>
    k === 'mcp-remote'
      ? `mcp-remote ${env.mcpRemote?.version ?? '(없음)'}`
      : ccVersion(k)
        ? `Claude Code ${ccVersion(k)}${ccArm(k) ? ` · MCP ${ccArm(k)} 고정` : ''}`
        : k;
  out.push('# 재접속 시험대 — 표');
  out.push('');
  for (const [k, v] of Object.entries(meta)) out.push(`- **${k}**: ${v}`);
  out.push('');
  out.push(
    `판정 = 허브가 다시 닿은 순간(복구) 뒤 +${ATTEMPT_FIRST_MS / 1000}초에 첫 툴 호출, 실패하면 ${ATTEMPT_EVERY_MS / 1000}초마다 다시, ${env.deadlineMs / 1000}초까지 — ` +
      '✅ 첫 호출 성공 · 🟡 다시 불러 성공(오류를 한 번 이상 봤다) · ❌ 기한 안에 성공 없음 · — 시험 불성립(준비 실패·장애가 안 걸림). ' +
      '`스트림✗` = 호출은 되지만 관찰이 끝났을 때 GET 스트림(서버→클라이언트 통로)이 없다.',
  );
  if (env.drivers.some((k) => ccVersion(k)))
    out.push(
      '',
      `Claude Code 열(2층)은 호출마다 모델이 들어 박자가 다르다 — 복구 뒤 +2·+20·+45초에만 지시를 보낸다(지시 하나 = 모델이 \`list_agents\` 를 한 번 부르는 턴 하나 · 한도 45초). 판정은 같은 규칙이고, 성공 시각은 툴 결과가 온 시각이다.` +
        ` 긴 장면(--long)은 복구 시각에 재접속 중이면 재접속 줄(다시 붙음 · 끝 포기 · 종료)을 기다렸다 그 시각부터 같은 박자로 부르고, 기한은 ${env.lateDeadlineMs / 1000}초다(--late-deadline · 사다리를 다 쓴 클라이언트는 다음 배경 시도 때에야 붙는다). 재접속 중이 아니면(침묵 부재 — 요청을 보내기 전까지 부재를 모른다) 복구 시각부터 부른다.`,
    );
  out.push('');
  out.push(`| 장면 | 시점 | ${env.drivers.map(col).join(' | ')} |`);
  out.push(`|---|---|${env.drivers.map(() => '---').join('|')}|`);
  for (const r of results) {
    if (r.error && r.cells.length === 0) {
      out.push(`| **${r.id}** ${r.title} | — | ${env.drivers.map(() => '⚠️ 중단').join(' | ')} |`);
      continue;
    }
    const timings = [...new Set(r.cells.map((c) => c.timing))];
    for (const t of timings) {
      const cells = env.drivers.map((k) => {
        const c = r.cells.find((x) => x.kind === k && x.timing === t);
        return c ? cellText(c) : '·';
      });
      out.push(`| **${r.id}** ${r.title} | ${TIMING_KO[t] ?? t} | ${cells.join(' | ')} |`);
    }
    if (r.extras)
      out.push(
        `| ↳ 덤 sdk-ref ${r.extras.total} | — | ✅ ${r.extras.ok} · 🟡 ${r.extras.retry} · ❌ ${r.extras.fail} · — ${r.extras.na} |${env.drivers
          .slice(1)
          .map(() => ' |')
          .join('')}`,
      );
  }
  out.push('');
  out.push('## 칸마다 근거');
  for (const r of results) {
    out.push('');
    out.push(`### ${r.id} — ${r.title}`);
    out.push(`흉내: ${r.models}`);
    out.push('');
    out.push(`타임라인: ${r.timeline.map((t) => `${fmt(t.at)} ${t.what}`).join(' → ')}`);
    if (r.error) out.push(`\n⚠️ 장면 중단:\n\`\`\`\n${r.error}\n\`\`\``);
    for (const c of r.cells) {
      out.push('');
      out.push(
        `- **${c.kind} · ${TIMING_KO[c.timing] ?? c.timing}** — ${c.outcome.mark} ${c.outcome.text}`,
      );
      for (const e of c.evidence) out.push(`  - ${e}`);
    }
  }
  return out.join('\n') + '\n';
}

function git(repo: string, args: string[]): string {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  } catch {
    return '?';
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.list) {
    for (const s of SCENARIOS)
      log(
        `${s.id.padEnd(6)} ${s.title}${s.long ? '  [긴 장면 — --long · --only]' : ''}${s.watchCapMs ? ' [2층만]' : ''}${s.needsPlaintext ? ' [--tls hub 에선 못 돔]' : ''}  — ${s.models}`,
      );
    return;
  }
  // 허브 TLS 는 응답을 못 붙잡는다 — 호출 도중 시점을 기본에서 뺀다(직접 고르면 parseArgs 가 멈춘다)
  if (args.tls === 'hub' && !args.timings)
    args.timings = ALL_TIMINGS.filter((t) => t !== 'in-call');
  const { chosen, droppedForTls, droppedForLayer1 } = selectScenarios({
    ...args,
    drivers: args.drivers,
  });
  const skipped = chosen.filter((s) => timingsOf(s, args.timings).length === 0);
  if (skipped.length === chosen.length)
    throw new Error(`--timings ${args.timings?.join(',')} 에 맞는 장면이 없다`);
  // 고른 열을 못 찾으면 멈춘다 — 예전엔 열을 말없이 빼서 10-20 quick 이 mcp-remote 없이 44칸으로 끝났다(그 판이 캐시에 없었다).
  // 포트 · 인증 확인보다 먼저 — 무엇이 빠졌는지가 첫 오류여야 한다(test/reconnect-harness.test.ts 가 이 순서를 본다)
  const wantsMcpRemote = args.drivers.includes('mcp-remote');
  const mcpRemote = wantsMcpRemote ? findMcpRemote(args.mcpRemoteVersion) : null;
  if (wantsMcpRemote && !mcpRemote)
    throw new Error(
      `mcp-remote ${args.mcpRemoteVersion} 을 npx 캐시에서 못 찾았다 — --mcp-remote <있는 판> · MCP_REMOTE_PROXY_JS=<proxy.js> · 또는 --drivers 에서 빼기`,
    );

  // 2층: 판은 복사해 둔 사본으로만 · 구독 로그인이 아니면 멈춘다(API 키 과금을 막는다)
  const cc = new Map<string, ClaudeCodeInstall>();
  const ccAuth = new Map<string, ClaudeCodeAuth>();
  for (const k of args.drivers) {
    const ver = ccVersion(k);
    if (!ver || cc.has(ver)) continue; // 같은 판의 런타임 열(v1·v2)은 사본·인증이 같다
    const inst = findClaudeCode(ver);
    if (!inst)
      throw new Error(
        `Claude Code ${ver} 사본이 없다: ${join(claudeCodeDir(), ver)} — 그 판의 claude.exe 를 복사해 두고 다시(README · 2층)`,
      );
    const auth = claudeCodeAuth(inst);
    if (!auth.loggedIn || auth.authMethod !== 'claude.ai')
      throw new Error(
        `Claude Code ${ver} 인증이 구독 로그인이 아니다(authMethod=${auth.authMethod}) — API 과금을 막으려고 멈춘다`,
      );
    cc.set(ver, inst);
    ccAuth.set(ver, auth);
  }
  for (const p of [PORTS.main.mcp, PORTS.main.api, PORTS.spare.mcp, PORTS.spare.api])
    if (!(await portFree(p)))
      throw new Error(`포트 ${p} 가 이미 쓰이고 있다 — 다른 실험이 돌고 있지 않은가`);

  const commit = git(args.repo, ['rev-parse', '--short', 'HEAD']);
  // "더러움"은 **허브가 도는 것**만 본다 — 시험대 자신(test/)을 고치는 중이어도 허브는 그 커밋 그대로다.
  const dirty =
    git(args.repo, [
      'status',
      '--porcelain',
      '--',
      'src',
      'drizzle',
      'package.json',
      'package-lock.json',
    ]) !== '';
  // 커밋이 달라도 src 트리가 같으면 같은 허브다 — 표끼리 비교할 때 이 값을 본다.
  const srcTree = git(args.repo, ['rev-parse', '--short', 'HEAD:src']);
  const kst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
  const stamp = kst.replace(/[-: ]/g, '').slice(0, 12);
  const out = args.out ?? join(__dirname, 'results', `${stamp}-${commit}${dirty ? '-dirty' : ''}`);
  const drivers = args.drivers;
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'reconnect-'));
  try {
    await runAll(
      args,
      { chosen, droppedForTls, droppedForLayer1, skipped },
      { out, work, mcpRemote, drivers, cc, ccAuth, commit, dirty, srcTree, kst },
    );
  } finally {
    // 중간에 멈춰도 임시 DB · 시험 인증서를 남기지 않는다
    rmSync(work, { recursive: true, force: true });
  }
}

async function runAll(
  args: Args,
  sel: {
    chosen: Scenario[];
    droppedForTls: string[];
    droppedForLayer1: string[];
    skipped: Scenario[];
  },
  k: {
    out: string;
    work: string;
    mcpRemote: McpRemoteInstall | null;
    drivers: DriverKind[];
    cc: Map<string, ClaudeCodeInstall>;
    ccAuth: Map<string, ClaudeCodeAuth>;
    commit: string;
    dirty: boolean;
    srcTree: string;
    kst: string;
  },
): Promise<void> {
  const { out, work, mcpRemote, drivers, cc, ccAuth, commit, dirty, srcTree, kst } = k;
  const { droppedForTls, droppedForLayer1, skipped } = sel;
  const runnable = sel.chosen.filter((s) => !skipped.includes(s));
  let tlsCert: Env['tlsCert'];
  if (args.tls !== 'off') {
    // 시험 인증서 — 실행마다 임시 폴더에(루프백 전용 · 30일 · 폐기 목록 주소 = 격리 허브 REST 포트 · Windows curl 만 쓴다)
    const dir = join(work, 'tls');
    mkdirSync(dir, { recursive: true });
    const t = makeTestTls(dir, PORTS.main.api);
    tlsCert = { key: t.key, cert: t.cert, dir, caFile: join(dir, 'ca.pem') };
    // 시험대 안의 sdk 드라이버(내장 fetch)가 시험 CA 를 믿게 — 자식(mcp-remote · Claude Code)은 NODE_EXTRA_CA_CERTS(drivers.ts)
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), t.ca.toString('utf8')]);
  }
  const sdkPkg = JSON.parse(
    readFileSync(
      join(__dirname, '..', '..', 'node_modules', '@modelcontextprotocol', 'sdk', 'package.json'),
      'utf8',
    ),
  ) as { version: string };
  const env: Env = {
    repo: args.repo,
    work,
    out,
    deadlineMs: args.deadlineS * 1000,
    drivers,
    timings: args.timings,
    mcpRemote,
    cc,
    ccModel: args.ccModel,
    ccBudgetUsd: args.ccBudgetUsd,
    ccCwd: join(claudeCodeDir(), '..', 'cwd'),
    tls: args.tls,
    tlsCert,
    watchCapMs: args.watchCapMin === undefined ? undefined : args.watchCapMin * 60_000,
    lateDeadlineMs: args.lateDeadlineS * 1000,
  };
  // 표는 기준표로 저장소에 들어갈 수 있다 — 이 기계의 절대 경로(사용자 폴더)를 싣지 않는다.
  const tidy = (p: string) => p.split(homedir()).join('~');
  const repoLabel = args.repo === process.cwd() ? '이 저장소' : tidy(args.repo);
  const hubStripped = isolatedHubEnv(process.env, {}).stripped;
  const watched = runnable.filter((s) => s.watchCapMs);
  const meta: Record<string, string> = {
    '허브 커밋': `${commit} · src 트리 ${srcTree}${dirty ? ' · ⚠️ src·drizzle·package 에 커밋 밖의 변경이 있다' : ' · 깨끗'} · ${repoLabel}`,
    시각: `${kst} KST`,
    런타임: `Node ${process.version} · SDK ${sdkPkg.version}(클라이언트) · mcp-remote ${mcpRemote ? `${mcpRemote.version} (${tidy(mcpRemote.proxyJs)})` : '(열을 안 고름)'}`,
    TLS:
      args.tls === 'off'
        ? 'off — http(옛 기준표와 같은 길)'
        : args.tls === 'proxy'
          ? 'proxy — 클라이언트 ↔ 중계기 HTTPS(시험 CA · 루프백 전용 · 실행마다 새로) · 중계기 ↔ 허브 평문(중계기가 TLS 를 끝내 요청을 계속 읽는다)'
          : `hub — 허브가 TLS(라이브 모양 · 시험 인증서) · 중계기는 암호문만 넘김(요청 · 스트림을 못 셈)${droppedForTls.length ? ` · 건너뜀: ${droppedForTls.join(' · ')} · 호출 도중` : ' · 호출 도중 건너뜀'}`,
    장면: `${runnable.map((s) => s.id).join(' · ')}${skipped.length ? ` (시점이 안 맞아 건너뜀: ${skipped.map((s) => s.id).join(' · ')})` : ''}${droppedForLayer1.length ? ` (1층 열이 있어 뺀 끝까지 지켜보기: ${droppedForLayer1.join(' · ')})` : ''}`,
    ...(args.timings ? { 시점: args.timings.map((t) => TIMING_KO[t]).join(' · ') } : {}),
    포트: `허브 ${PORTS.main.mcp}/${PORTS.main.api} · 재기동용 새 허브 ${PORTS.spare.mcp}/${PORTS.spare.api} · 클라이언트마다 중계기 1개`,
    '격리 허브 환경': `부모가 물려준 허브 설정 변수 ${hubStripped.length}개를 지움(${hubStripped.join(', ') || '없음'}) · DB · 파일 · 인증서는 임시 폴더(라이브 자리면 띄우지 않는다)`,
    ...(watched.length
      ? {
          '끝까지 지켜보기': `${watched.map((s) => s.id).join(' · ')} — 모든 칸이 끝 포기 줄을 쓰거나 끝나면 복구 · 상한 ${((env.watchCapMs ?? watched[0].watchCapMs!) / 60_000).toFixed(0)}분`,
        }
      : {}),
  };
  if (cc.size) {
    const { stripped } = claudeCodeEnv();
    const auth = [
      ...new Set([...ccAuth.values()].map((a) => `${a.authMethod}·${a.subscriptionType}`)),
    ];
    meta['2층(Claude Code)'] =
      `${[...cc.keys()].join(' · ')} — 사본 ${tidy(claudeCodeDir())} · 모델 ${args.ccModel} · 칸당 상한 --max-budget-usd ${args.ccBudgetUsd} · 실행 전체 상한 $${args.ccTotalBudgetUsd} · 인증 ${auth.join(', ')}(구독 사용량 — API 키 아님) · 내장 툴은 ToolSearch 하나(허브 툴은 실제 세션처럼 지연 로딩) · 헤드리스 stream-json(UA \`claude-code/<판> (sdk-cli)\` — 데스크톱 앱이 띄운 세션은 \`(claude-desktop, …)\`)`;
    meta['2층 자식 환경'] =
      `시험대를 띄운 쪽이 물려준 변수 ${stripped.length}개를 지움(${stripped.join(', ') || '없음'}) · DISABLE_AUTOUPDATER=1 · 원격 기능 플래그는 그대로(칸마다 MCP 런타임을 근거에 남긴다)`;
  }
  log(
    `재접속 시험대 — ${commit}${dirty ? '(dirty)' : ''} · 장면 ${runnable.length}개 · 드라이버 ${drivers.join(', ')}${args.timings ? ` · 시점 ${args.timings.join(',')}` : ''} · TLS ${args.tls}`,
  );
  log(`결과: ${out}`);

  const results: ScenarioResult[] = [];
  let stoppedForBudget: string | undefined;
  for (const sc of runnable) {
    log(`\n▶ ${sc.id} ${sc.title}`);
    const r = await runScenario(sc, env);
    results.push(r);
    for (const c of r.cells)
      log(
        `   ${c.outcome.mark} ${c.kind.padEnd(10)} ${(TIMING_KO[c.timing] ?? c.timing).padEnd(5)} ${c.outcome.text}`,
      );
    if (r.extras)
      log(
        `   덤 ${r.extras.total}: ✅${r.extras.ok} 🟡${r.extras.retry} ❌${r.extras.fail} —${r.extras.na}`,
      );
    // 중간에 끊겨도 거기까지는 남는다
    writeFileSync(join(out, 'table.md'), renderTable(results, meta, env));
    writeFileSync(join(out, 'raw.json'), JSON.stringify({ meta, results }, null, 1));
    // 2층 사용량 — 칸마다 Claude Code 가 낸 세션 누적 추정(API 가격 환산)을 더해, 실행 전체 상한을 넘으면 남은 장면을 안 돈다.
    // 칸당 상한(--max-budget-usd)은 안전망일 뿐이라 무인으로 수백 칸을 돌릴 때 전체를 묶는 선이 따로 있어야 한다.
    if (cc.size) {
      const spent = results
        .flatMap((x) => x.cells)
        .reduce((n, c) => n + (c.raw.cc?.costUsd ?? 0), 0);
      log(`   2층 누적 추정 $${spent.toFixed(3)} / 상한 $${args.ccTotalBudgetUsd}`);
      if (spent > args.ccTotalBudgetUsd) {
        stoppedForBudget = `2층 누적 추정 $${spent.toFixed(3)} 이 상한 $${args.ccTotalBudgetUsd} 을 넘어 ${sc.id} 뒤에서 멈췄다`;
        break;
      }
    }
  }
  if (stoppedForBudget) throw new Error(stoppedForBudget);

  // 시험대가 돌았다는 증거 — 빈 결과·대조군 실패는 표가 아니라 시험대의 고장이다.
  const cells = results.flatMap((r) => r.cells);
  const broken = results.filter((r) => r.error).map((r) => r.id);
  const control = results.find((r) => r.id === 'N0');
  const controlBad = control?.cells.filter((c) => c.outcome.mark !== '✅') ?? [];
  log(`\n표: ${join(out, 'table.md')}`);
  log(
    `칸 ${cells.length}개 · ✅ ${cells.filter((c) => c.outcome.mark === '✅').length} · 🟡 ${cells.filter((c) => c.outcome.mark === '🟡').length} · ❌ ${cells.filter((c) => c.outcome.mark === '❌').length} · — ${cells.filter((c) => c.outcome.mark === '—').length}`,
  );
  if (cells.length === 0) throw new Error('칸이 하나도 안 나왔다 — 시험대가 돌지 않았다');
  if (broken.length) throw new Error(`중단된 장면: ${broken.join(', ')}`);
  if (controlBad.length)
    throw new Error(
      `대조군(N0)이 ✅ 가 아니다 — 시험대를 의심하라: ${controlBad.map((c) => `${c.kind}·${c.timing} ${c.outcome.text}`).join(' / ')}`,
    );
}

main().catch((e) => {
  process.stderr.write(`\n시험대 실패: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
