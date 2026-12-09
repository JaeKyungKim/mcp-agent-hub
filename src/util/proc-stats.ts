// 프로세스 자원 한 줄 — `[Proc] …` (5분 요약 · 2026-10-07 · 소유자 요청 "리소스가 안정적인지").
//
// ── 왜 ───────────────────────────────────────────────────────────────────────────
// 2026-10-06 에 "자원이 안정적인가"를 물었을 때 답할 이력이 없었다 — pm2 monit 은 이 기계(Windows 11)에
// wmic 이 없어 메모리를 0b 로 보이고(pm2.log `spawn wmic ENOENT`), 허브 로그엔 자원 줄이 없었다. 몇 분짜리
// 표본으로는 천천히 새는지 못 본다(실측: private 404→447MB 가 27초 만에 오르내린다 — GC 톱니).
// 그래서 5분마다 한 줄을 남겨 **며칠 단위 추세**를 로그로 본다.
// ⭐ 읽는 법: 한 줄의 높은 값은 GC 직전일 뿐이다 — **바닥(같은 시간대의 최저값)이 날마다 오르면** 샌다.
//
// ── 무엇을 싣나 ─────────────────────────────────────────────────────────────────────
// rss · heap(used/total) · ext(external, 괄호 안은 그중 arrayBuffers) — Node 가 보는 메모리(MB).
//   ⚠️ 작업 관리자의 "개인 바이트(private)" 와는 다르다 — rss ≈ working set.
// cpu  — 직전 줄 이후 이 프로세스가 쓴 CPU ÷ 흐른 시간(한 코어 = 100%).
// loop — 이벤트 루프가 **예정보다 늦게 깬 시간**의 p99·max(직전 줄 이후). REST 와 MCP 가 한 프로세스라
//   여기가 막히면 둘 다 느려진다. ⚠️ Windows 타이머 해상도(약 15.6ms) 때문에 한가할 때도 p99 가 10~15ms 로
//   보인다(실측) — 이상 신호는 max 가 수백 ms 일 때다(실측: 루프를 200ms 막으면 max 가 그만큼 뛴다).
// res  — 살아 있는 libuv 자원 수(`process.getActiveResourcesInfo()`) · tcp = 그중 TCP 소켓. 소켓·타이머가
//   새면 여기가 쌓인다.
// up   — 프로세스 가동 시간(줄만 보고 재기동을 알아챈다).
// ⛔ 세션이 0 이어도 찍는다 — 추세가 끊기면 못 읽는다(옛 5분 요약은 세션 0 이면 줄 자체를 안 찍었다).
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fmtDuration } from '../mcp/session-log';

export interface ProcStats {
  rssMB: number;
  heapUsedMB: number;
  heapTotalMB: number;
  externalMB: number;
  arrayBuffersMB: number;
  /** 직전 표본 이후 · 한 코어 = 100 */
  cpuPct: number;
  /** 직전 표본 이후 · 예정보다 늦게 깬 ms(측정 간격을 뺀 값). 표본이 없던 창이면 없다. */
  loopP99Ms?: number;
  loopMaxMs?: number;
  /** 살아 있는 libuv 자원 수 · 그중 TCP 소켓 수 */
  resources?: number;
  tcp?: number;
  uptimeMs: number;
}

/** 히스토그램 중 쓰는 부분 — 테스트가 가짜를 넣는다. 값은 ns(Node 그대로). */
export interface LoopHistogram {
  percentile(p: number): number;
  readonly max: number;
  readonly count: number;
  reset(): void;
}

export interface ProcSources {
  memoryUsage(): NodeJS.MemoryUsage;
  /** 누적 CPU(µs) */
  cpuUsage(): NodeJS.CpuUsage;
  /** 단조 증가 ms */
  now(): number;
  uptimeMs(): number;
  loop?: LoopHistogram;
  /** 히스토그램의 측정 간격(ms) — 기록값에 들어 있어서 뺀다(실측: 한가할 때 중앙값 25.7ms @20ms). */
  loopResolutionMs?: number;
  resources?(): string[];
}

const MB = 1024 * 1024;
const mb = (bytes: number) => Math.round(bytes / MB);

/**
 * 부를 때마다 **직전 표본 이후**의 값을 준다(CPU·루프 지연은 창 단위, 메모리는 그 순간).
 * ⚠️ 루프 히스토그램은 매번 비운다 — 안 비우면 max 가 가동 이래 최댓값이 되어 "지금" 을 말하지 않는다.
 */
export function createProcSampler(src: ProcSources): () => ProcStats {
  let prevCpu = src.cpuUsage();
  let prevAt = src.now();
  return () => {
    const mem = src.memoryUsage();
    const cpu = src.cpuUsage();
    const at = src.now();
    const usedUs = cpu.user - prevCpu.user + (cpu.system - prevCpu.system);
    const elapsedMs = Math.max(1, at - prevAt);
    prevCpu = cpu;
    prevAt = at;
    const out: ProcStats = {
      rssMB: mb(mem.rss),
      heapUsedMB: mb(mem.heapUsed),
      heapTotalMB: mb(mem.heapTotal),
      externalMB: mb(mem.external),
      arrayBuffersMB: mb(mem.arrayBuffers),
      cpuPct: (usedUs / 1000 / elapsedMs) * 100,
      uptimeMs: src.uptimeMs(),
    };
    if (src.loop) {
      // 표본 0 인 히스토그램은 percentile 에 쓰레기 값을 준다(실측: 511) — 그 창은 싣지 않는다.
      if (src.loop.count > 0) {
        const base = src.loopResolutionMs ?? 0;
        out.loopP99Ms = Math.max(0, src.loop.percentile(99) / 1e6 - base);
        out.loopMaxMs = Math.max(0, src.loop.max / 1e6 - base);
      }
      src.loop.reset();
    }
    if (src.resources) {
      const r = src.resources();
      out.resources = r.length;
      out.tcp = r.filter((x) => x === 'TCPSocketWrap').length;
    }
    return out;
  };
}

export function formatProcStats(s: ProcStats): string {
  const parts = [
    `rss=${s.rssMB}MB`,
    `heap=${s.heapUsedMB}/${s.heapTotalMB}MB`,
    `ext=${s.externalMB}MB(ab=${s.arrayBuffersMB}MB)`,
    `cpu=${s.cpuPct.toFixed(1)}%`,
  ];
  if (s.loopP99Ms !== undefined && s.loopMaxMs !== undefined) {
    parts.push(`loop p99=${Math.round(s.loopP99Ms)}ms max=${Math.round(s.loopMaxMs)}ms`);
  }
  if (s.resources !== undefined) parts.push(`res=${s.resources}(tcp=${s.tcp})`);
  parts.push(`up=${fmtDuration(s.uptimeMs)}`);
  return parts.join(' · ');
}

/**
 * 실제 프로세스 값 — index.ts 가 기동 때 한 번 만든다. 히스토그램 타이머는 프로세스를 붙잡지 않는다
 * (실측 2026-10-07 · Node 24: enable 한 채 두어도 프로세스가 스스로 끝난다 — 테스트가 안 멈춘다).
 */
export function nodeProcSources(loopResolutionMs = 20): ProcSources {
  const loop = monitorEventLoopDelay({ resolution: loopResolutionMs });
  loop.enable();
  return {
    memoryUsage: () => process.memoryUsage(),
    cpuUsage: () => process.cpuUsage(),
    now: () => performance.now(),
    uptimeMs: () => Math.round(process.uptime() * 1000),
    loop,
    loopResolutionMs,
    resources:
      typeof process.getActiveResourcesInfo === 'function'
        ? () => process.getActiveResourcesInfo()
        : undefined,
  };
}
