// 메모리 상한 감시 — 허브가 스스로 rss 를 보고, 상한을 잇따라 넘으면 정상 종료한다 → pm2 autorestart 가 다시 띄운다
// (2026-10-28 · 소유자 "프로세스 매니저의 자동 재기동 400MB" 검토 → "허브 안 감시만" · C5 는 서랍 그대로).
//
// ── 왜 pm2 의 max_memory_restart 가 아닌가 ──────────────────────────────────────────────────────
// ① 이 PC 에선 안 걸린다 — pm2 6.0.14 → pidusage 3.0.2 가 Windows 메모리를 wmic 으로 재는데 wmic 이 없다
//    (pm2.log `spawn wmic ENOENT` · `pm2 jlist` 의 monit.memory 가 모든 프로세스 0 · pm2-logrotate 의 500MB 도 한 번도 안 걸렸다).
// ② 걸려도 pm2 의 재기동은 "죽이고 띄우기"다 — 10-06 옛 프로세스가 pm2 추적 밖에 남아 새 것이 4001 EADDRINUSE 로 되풀이한
//    길(그래서 `pm2 restart` 금지 · scripts/deploy-live.sh 머리)이 사람 없이 돈다.
// 여기서는 허브가 shutdown(세션 닫기 · WAL 체크포인트 · DB 닫기)으로 **스스로 끝나 포트를 비운 뒤** pm2 가 restart_delay(3초)
// 뒤 새로 띄운다 — 두 프로세스가 겹칠 틈이 없다. rss 는 process.memoryUsage 로 재므로 wmic 이 필요 없다.
//
// ── 규칙 ────────────────────────────────────────────────────────────────────────────────────────
// · 상한 = HUB_MEMORY_LIMIT_MB(기본 400 · 0 = 끔 · 숫자가 아니면 기본값 + 기동 줄에 알림) · 60초마다 표본(HUB_MEMORY_CHECK_MS)
// · 상한을 **넘은**(같으면 아님) 표본이 3번 잇따르면 내려간다 — GC 직전 한 순간의 값에 반응하지 않게 · 한 번이라도 밑이면 다시 센다
// · 기동 30분 안(HUB_MEMORY_GRACE_MS)이면 내려가지 않고 알리기만 — 상한 밑으로 못 내려오는 부하면 되풀이 재기동이 되어
//   pm2 max_restarts(10)를 다 써 버린다 · 내려가는 것은 한 번뿐(shutdown 이 끝날 때까지 다시 부르지 않는다)
// · 한 프로세스라 무중단은 아니다 — 부재 약 4 ~ 5초(restart_delay 3초 + 기동) · 세션은 16초 안이면 곧바로 다시 붙고
//   머신 잠금은 기동 유예 10분으로 이어진다(src/machines/CLAUDE.md D8).
// · 근거: 10-26 C1 뒤 rss 105 ~ 180MB(400 = 최대의 약 2.2배 — 평소엔 안 걸린다) · C1 전엔 1GB 까지 갔다(세션당 11MB ·
//   docs/PREVIEW-memory-reduction.md). 로그 읽는 법 = docs/claude/commands.md `[Mem]`.
import { fmtDuration } from '../mcp/session-log';
import { log, guardJob } from './log';
import { EV } from './log-events';

export const MEMORY_LIMIT_DEFAULT_MB = 400;
export const MEMORY_CHECK_DEFAULT_MS = 60_000;
export const MEMORY_GRACE_DEFAULT_MS = 30 * 60_000;
/** 잇따라 넘어야 하는 표본 수 */
export const MEMORY_NEED = 3;

export interface MemoryWatchdogConfig {
  limitMb: number;
  intervalMs: number;
  graceMs: number;
  need: number;
  /** env 값이 숫자가 아니어서 기본값을 썼다 — 기동 줄에 알린다 */
  ignored?: string;
}

/** env → 설정. 꺼짐(HUB_MEMORY_LIMIT_MB=0)이면 null. */
export function memoryWatchdogConfig(
  env: NodeJS.ProcessEnv = process.env,
): MemoryWatchdogConfig | null {
  const raw = env.HUB_MEMORY_LIMIT_MB;
  const n = raw === undefined || raw.trim() === '' ? MEMORY_LIMIT_DEFAULT_MB : Number(raw);
  if (n === 0) return null;
  const valid = Number.isFinite(n) && n > 0;
  const ms = (v: string | undefined, d: number) => {
    const x = Number(v);
    return v !== undefined && Number.isFinite(x) && x >= 0 ? x : d;
  };
  return {
    limitMb: valid ? n : MEMORY_LIMIT_DEFAULT_MB,
    intervalMs: ms(env.HUB_MEMORY_CHECK_MS, MEMORY_CHECK_DEFAULT_MS) || MEMORY_CHECK_DEFAULT_MS,
    graceMs: ms(env.HUB_MEMORY_GRACE_MS, MEMORY_GRACE_DEFAULT_MS),
    need: MEMORY_NEED,
    ...(valid ? {} : { ignored: String(raw) }),
  };
}

export interface MemoryWatchdogDeps {
  rssBytes(): number;
  uptimeMs(): number;
  /** 수준 — 없으면 info · 넘김 = warn · 스스로 내려감 = critical(src/util/log.ts) */
  log(line: string, level?: 'warn' | 'critical'): void;
  /** 내려갈 때 — 한 번만 부른다 */
  onLimit(): void;
}

/** 표본 하나를 보고 판단한다(타이머 없이 시험할 수 있게). */
export function createMemoryWatchdog(
  cfg: MemoryWatchdogConfig,
  deps: MemoryWatchdogDeps,
): () => void {
  let over = 0;
  let graceWarned = false;
  let fired = false;
  return () => {
    if (fired) return;
    const rssMb = Math.round(deps.rssBytes() / (1024 * 1024));
    if (rssMb <= cfg.limitMb) {
      if (over > 0)
        deps.log(
          `[Mem] rss ${rssMb}MB — 상한 ${cfg.limitMb}MB 밑으로 돌아왔다(넘김 ${over}번에서 멈춤)`,
        );
      over = 0;
      graceWarned = false;
      return;
    }
    over++;
    if (over < cfg.need) {
      deps.log(`[Mem] rss ${rssMb}MB > 상한 ${cfg.limitMb}MB (${over}/${cfg.need})`, 'warn');
      return;
    }
    const up = deps.uptimeMs();
    if (up < cfg.graceMs) {
      if (!graceWarned) {
        graceWarned = true;
        deps.log(
          `[Mem] rss ${rssMb}MB — 상한 ${cfg.limitMb}MB 를 ${over}번 잇따라 넘었지만 기동 ${fmtDuration(up)} 째라 내려가지 않는다` +
            `(기동 ${fmtDuration(cfg.graceMs)} 안 · 되풀이 재기동 막기)`,
          'warn',
        );
      }
      return;
    }
    fired = true;
    deps.log(
      `[Mem] rss ${rssMb}MB 가 상한 ${cfg.limitMb}MB 를 ${over}번 잇따라 넘었다 — 스스로 내려간다(pm2 가 다시 띄운다)`,
      'critical',
    );
    deps.onLimit();
  };
}

/** 라이브 배선 — index.ts 가 기동 때 한 번. 꺼짐이면 null. 타이머는 프로세스를 붙잡지 않는다. */
export function startMemoryWatchdog(
  onLimit: () => void,
  env: NodeJS.ProcessEnv = process.env,
): (() => void) | null {
  const cfg = memoryWatchdogConfig(env);
  if (!cfg) {
    log(EV.mem.line, { line: '[Mem] 메모리 상한 감시 꺼짐(HUB_MEMORY_LIMIT_MB=0)' });
    return null;
  }
  log(EV.mem.line, {
    line:
    `[Mem] 메모리 상한 감시: rss > ${cfg.limitMb}MB 가 ${cfg.need}번 잇따르면(${fmtDuration(cfg.intervalMs)}마다) 스스로 내려간다` +
      ` · 기동 ${fmtDuration(cfg.graceMs)} 안엔 알리기만` +
      (cfg.ignored !== undefined
        ? ` · HUB_MEMORY_LIMIT_MB="${cfg.ignored}" 는 숫자가 아니라 기본값`
        : ''),
  });
  const tick = createMemoryWatchdog(cfg, {
    rssBytes: () => process.memoryUsage().rss,
    uptimeMs: () => Math.round(process.uptime() * 1000),
    log: (line, level) => log(level === 'critical' ? EV.mem.limit : level === 'warn' ? EV.mem.over : EV.mem.line, { line }),
    onLimit,
  });
  setInterval(guardJob('memory-watchdog', tick, EV.job.failed), cfg.intervalMs).unref?.();
  return tick;
}
