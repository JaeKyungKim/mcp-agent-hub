// 로컬 git 을 **비동기**로 부른다 — 이벤트 루프를 막지 않는다(2026-10-20 · B8 · 백로그 #1219 §07).
//
// 왜: REST(:4001) · MCP(:4000) 가 한 프로세스라 `execFileSync` 가 도는 동안 허브 전체가 멈춘다. 기능 가이드 첫 조회
// (캐시 빔)는 git 을 26~39 번 띄우고(Windows 에서 번당 75~120ms) 허브 전체를 2.8~4.0 초 멈췄다(격리 허브 실측 —
// 그동안 /health 최악 4,019ms · 라이브 루프 멈춤 10-11 1.6초 · 10-15 2.2초 · 10-19 2.9초가 이것). 캐시(freshness-cache.ts)는
// 두 번째부터만 줄였고, 기동 직후 · 저장소에 새 커밋이 생긴 뒤에는 다시 멈췄다.
//
// 규칙:
//   · 동기 git 과 **같은 답**을 낸다 — 던지지 않고 { code, out, err }(out · err 는 trim) · 실패 = 0 이 아닌 code
//   · 시간 제한(gitLocalTimeoutMs · 기본 10초)도 그대로 — 넘으면 끝내고 code 124 + 로그 한 줄(명령 이름만 · 경로 · SHA 없음)
//   · **프로세스 전체에서 git 은 동시에 GIT_CONCURRENCY 개까지** — 여러 요청이 한꺼번에 와도 git 수십 개가 뜨지 않게.
//     31 번 실측: 동시 1 = 2.4초 · 2 = 1.2초 · 4 = 0.7초 · 8 = 0.7~0.8초 → 4.
// 네트워크 git(clone · fetch)은 repo-registry.ts 의 gitAsync(상한 · 시간 제한 없음 — 정당하게 오래 걸린다)가 따로 한다.
import { execFile } from 'node:child_process';
import { log } from '../util/log';
import { EV } from '../util/log-events';

// ─── 로컬 git 시간 제한 (2026-10-15 · 보안·운영 비교 #1117 ④ — freshness.ts 에서 옮겼다) ──────────────────────
// 로컬 명령은 ms 단위지만 멈추면(잠긴 저장소 · 끊긴 네트워크 드라이브 · 깨진 git) 상한이 없었다. 넘으면 끝내고 code
// GIT_TIMEOUT_CODE(124)로 답한다. ⚠️ 그 code 를 어떻게 읽나는 호출부 몫이다 — freshness(src/git/freshness.ts)는 시간 초과와
// 예상 밖 실패(diff · ls-tree 의 0 아님 · merge-base 의 0 · 1 밖)를 상태 unknown(판정 불가 · 캐시 안 함)으로 답한다(#2211 M4 ·
// 그 전엔 diff · merge-base 실패가 fresh · diverged 로 갔다) · 쓰기 관문 등 isGitRepo · commitExists 를 부르는 곳은 원래 실패
// 경로(no_repo · commit 없음)로 간다. 호출 시점에 env 를 읽는다(시험이 바꾼다).
export const GIT_LOCAL_TIMEOUT_DEFAULT_MS = 10_000;
/** 시간 초과로 끝낸 git 의 code — runGit 이 이 값으로 답한다(freshness 가 판정 불가의 까닭 timeout 으로 읽는다). */
export const GIT_TIMEOUT_CODE = 124;
export function gitLocalTimeoutMs(): number {
  const v = Number(process.env.GIT_LOCAL_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : GIT_LOCAL_TIMEOUT_DEFAULT_MS;
}

/**
 * 시간 초과로 끝났으면 로그 한 줄을 남기고 true. 인자는 명령 이름만 싣는다(경로 · SHA 는 안 싣는다).
 * 두 모양을 다 읽는다 — 동기(execFileSync)는 `code: 'ETIMEDOUT'`, 비동기(execFile)는 시간이 되면 자식을 죽여
 * `killed: true` 로 온다(code 는 null · signal 은 SIGTERM).
 */
export function noteGitTimeout(e: unknown, args: readonly string[], ms: number): boolean {
  const x = e as { code?: unknown; killed?: boolean } | null;
  if (x?.code !== 'ETIMEDOUT' && x?.killed !== true) return false;
  const sub = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-C') ?? '?';
  log(EV.git.timeout, { ms, sub });
  return true;
}

// ─── 동시 상한 ────────────────────────────────────────────────────────────
export const GIT_CONCURRENCY = 4;
let active = 0;
let maxActive = 0;
const waiting: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (active < GIT_CONCURRENCY) {
    active++;
    maxActive = Math.max(maxActive, active);
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
  // release() 가 자리를 넘겨줬다(active 는 그대로) — 여기서 다시 세지 않는다
}
function release(): void {
  const next = waiting.shift();
  if (next) next(); // 자리를 그대로 넘긴다
  else active--;
}

/** 진단 · 시험용 — 지금 도는 수 · 기다리는 수 · 지금까지 가장 많이 돈 수. */
export function gitRunStats(): { active: number; waiting: number; maxActive: number } {
  return { active, waiting: waiting.length, maxActive };
}
/** ⚠️ 시험 전용 — 최대 동시 수 기록만 지운다. */
export function resetGitRunStatsForTest(): void {
  maxActive = active;
}

export interface GitResult {
  code: number;
  out: string;
  err: string;
}

/**
 * git 을 비동기로 한 번 — `args` 그대로(저장소는 호출부가 `-C <경로>` 로 준다). 던지지 않는다.
 * 실패 code: 종료 코드 · 시간 초과 GIT_TIMEOUT_CODE(124) · 띄우지 못함(git 없음 등) 1.
 */
export async function runGit(args: readonly string[]): Promise<GitResult> {
  await acquire();
  const timeout = gitLocalTimeoutMs();
  try {
    return await new Promise<GitResult>((resolve) => {
      const child = execFile(
        'git',
        [...args],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout,
          maxBuffer: 64 * 1024 * 1024, // 트리 전체 ls-tree · 넓은 diff 가 기본 1MB 를 넘는다(ENOBUFS 잘림)
        },
        (e, stdout, stderr) => {
          const out = (stdout ?? '').trim();
          const err = (stderr ?? '').trim();
          if (!e) return resolve({ code: 0, out, err: '' });
          if (noteGitTimeout(e, args, timeout)) return resolve({ code: GIT_TIMEOUT_CODE, out: '', err: `timed out after ${timeout}ms` });
          const status = (e as { code?: unknown }).code;
          resolve({ code: typeof status === 'number' ? status : 1, out, err });
        },
      );
      child.stdin?.end(); // git 이 표준 입력을 기다리지 않게
    });
  } finally {
    release();
  }
}
