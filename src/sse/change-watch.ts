import { readAvailableGenerations, WATCHED_TABLES } from '../api/change-token';
import { monitorBroadcast, monitorCount } from './monitor';
import { guardJob } from '../util/log';
import { EV } from '../util/log-events';

// 변경 감시 — `write_gen` 을 보고 대시보드에 `changed` 를 보낸다.
//
// ── 왜 쓰기 훅이 아니라 표를 보나 ──────────────────────────────────────────
// 4단계는 호출부 10곳에서 이름 있는 이벤트를 쐈다. 그 방식은 **쓰기 경로마다 훅을 손으로
// 달아야** 하고, 실제로 빠진 곳이 있었다 — `read_messages` 의 pending→read 전이(대화창의
// 읽음 표시·Flow 의 엣지 상태), entries 의 create/ack. 그 화면들은 60초 백스톱 전엔 안 바뀌었다.
// `write_gen` 은 **트리거**가 센다(drizzle/0025) — 앱·sqlite3 셸·백필 어느 경로로 쓰든 오른다.
// 그러니 그 표를 보면 빠뜨릴 훅이 없다. `search_fts` 를 앱 훅에서 트리거로 옮긴 것과 같은 결.
//
// ── 비용 ──────────────────────────────────────────────────────────────────
// 1초마다 `write_gen` 의 감시 표 행을 SELECT 하나로 읽는다(기본키 IN 조회). **모니터가 0이면 타이머를 세우지 않는다** —
// 아무도 안 보는데 도는 것이 4단계 이전 폴링의 병이었다. 지연 상한 = 주기(기본 1초).
//
// ── 무엇을 보내나 ─────────────────────────────────────────────────────────
// `changed` `{ tables: ['messages', ...] }` — **어느 표가** 바뀌었는지만. 행·값·워크스페이스는
// 없다(`write_gen` 이 표 단위다). 대시보드는 자기가 보는 자원이 그 표에 의존하면 REST 로
// 다시 가져오고, 안 바뀐 응답은 5단계 덕에 304·약 2ms 다.
//
// ⚠️ 기준선은 **감시를 세우는 순간** 잡고(startChangeWatch 안에서 한 번 읽는다) 보내지 않는다 — 연결 직후
// "전부 바뀜"을 쏘면 대시보드가 헛되이 전부 다시 가져온다(대시보드는 연결 `open` 에 스스로 한 번 가져온다).
// 첫 눈금(약 1초 뒤)에 잡던 때는 그 1초 안의 쓰기가 기준선에 삼켜져 이벤트가 안 나갔다(아래 startChangeWatch).
// ⚠️ `write_gen` 이 없으면(0025 미적용) `readAvailableGenerations` 가 null 이라 아무것도 안 보낸다 —
// 대시보드는 60초 백스톱으로 산다(성능만 잃는다 · 경고는 change-token.ts 가 한 번 남긴다).
// 표는 있는데 **행 몇 개만** 없으면(0035 미적용) 있는 표만 본다 — 옛 8표의 이벤트까지 멎지 않게(2026-10-23).

/** 기본 주기. 격리 인스턴스에서 `MONITOR_WATCH_MS` 로 ms 단위까지 낮춰 끝까지 밟는다. */
const DEFAULT_INTERVAL_MS = 1000;

let timer: ReturnType<typeof setInterval> | null = null;
let last: Map<string, number> | null = null;

/**
 * 한 눈금 — 세대를 읽어 직전과 다른 표 이름을 돌려준다. **순수하지 않다**(DB 읽기·`last` 갱신)
 * 지만 타이머와 떼어 두어 테스트가 시계 없이 한 눈금씩 밟을 수 있다(session-sweeper 선례).
 *
 * 돌려주는 값: 바뀐 표 이름(정렬). 기준선 잡는 첫 호출과 fail-open(null)은 빈 배열.
 */
export function pollChanges(): string[] {
  const gens = readAvailableGenerations(WATCHED_TABLES);
  if (gens === null) return []; // 근거 없음 — 아무 말도 하지 않는다(백스톱이 산다)
  const now = new Map(gens);
  if (last === null) {
    last = now;
    return [];
  }
  const changed: string[] = [];
  for (const [table, gen] of now) {
    if (last.get(table) !== gen) changed.push(table);
  }
  last = now;
  return changed.sort();
}

/** 한 눈금 돌리고 바뀐 것이 있으면 모든 모니터에 `changed` 를 보낸다. 보낸 수를 돌려준다. */
export function tickChangeWatch(): number {
  if (monitorCount() === 0) {
    // 마지막 구독자가 브로드캐스트 실패 정리로 사라진 경우 — 라우트의 close 핸들러가 못 봤다.
    stopChangeWatch();
    return 0;
  }
  const tables = pollChanges();
  if (tables.length === 0) return 0;
  return monitorBroadcast('changed', { tables });
}

/** 감시 시작(멱등). 첫 구독자가 붙을 때 라우트가 부른다. */
export function startChangeWatch(intervalMs?: number): void {
  if (timer) return;
  // ⚠️ `Number(undefined)` 는 NaN 이라 `??` 로는 기본값에 못 간다 — 저장소 관례대로 `||`.
  const ms = intervalMs ?? (Number(process.env.MONITOR_WATCH_MS) || DEFAULT_INTERVAL_MS);
  // 기준선을 **지금** 새로 잡는다 — 멈춰 있던 동안의 변화를 "지금 바뀜"으로 오보하지 않게.
  // ⚠️ 첫 눈금(약 1초 뒤)으로 미루지 마라(2026-10-23 · 검토 지적). 대시보드는 연결 `open` 에 **즉시** 다시 가져오는데,
  //    기준선이 1초 뒤에 잡히면 그 사이의 쓰기는 기준선에 삼켜져 이벤트가 안 나가고 화면은 60초 안전망까지 낡는다.
  //    모니터가 0 → 1 이 될 때마다(EventSource 를 다시 열 때마다) 그 창이 열렸다. 라우트는 동기로 여기까지 온 뒤에야
  //    다음 요청(대시보드의 재조회 · 에이전트의 쓰기)을 받으므로, 여기서 잡은 기준선 뒤의 쓰기는 재조회에 보이거나
  //    다음 눈금에 보고된다. `write_gen` 을 못 읽으면(null) last 가 비어 첫 눈금이 기준선이 된다(예전과 같다).
  last = null;
  pollChanges();
  timer = setInterval(guardJob('change-watch', tickChangeWatch, EV.job.failed), ms > 0 ? ms : DEFAULT_INTERVAL_MS);
  // 프로세스 종료를 붙들지 않는다(테스트·격리 인스턴스가 타이머 때문에 안 끝나는 것을 막는다).
  timer.unref?.();
}

/** 감시 중지(멱등). 마지막 구독자가 떠날 때 라우트가 부른다. */
export function stopChangeWatch(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  last = null;
}

/** 진단·테스트용 — 지금 감시 타이머가 도는가. */
export function changeWatchActive(): boolean {
  return timer !== null;
}
