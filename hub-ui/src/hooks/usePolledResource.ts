import { useCallback, useEffect, useRef, useState } from 'react';
import { type WatchedTable } from '../live/changes';
import { startLiveResource, type LiveResource } from './liveResource';
import { SAFETY_NET_MS } from '../pollPolicy';
import { t } from '../i18n';

// Fetch a REST resource and keep it fresh — **live** 하나(Explorer · Reports · Tech · Files): 마운트에 한 번, 그 뒤엔 서버의
// `changed` 이벤트(그 자원이 의존하는 표가 바뀔 때)와 연결 `open` 에 다시 가져온다. 폴링은 **60초 백스톱**
// 뿐이다 — SSE 가 죽었을 때를 위한 안전망이지 주 경로가 아니다.
// (옛 polled 모드 = `opts.live` 없이 5초 폴링 — Reports · Tech 가 마지막이었고 2026-10-23 live 로 옮겨 쓰는 화면이 없어 11-13 걷었다 ·
//  리포트 #2211 하 4.9. 감시 표가 없는 자원은 startLiveResource 에 live: null 로 — Flow 탭의 머신 15초 · mainData.ts)
//
// 왜 마운트 fetch 를 live 에서도 남기나: SSE 가 영영 안 붙는 환경(옛 서버·프록시 문제)에서
// `open` 만 기다리면 60초 동안 빈 화면이다. 첫 연결 땐 두 번 가져오지만 두 번째는 304(약 2ms).
//
// ⭐ 사용자 동작 뒤 곧바로 다시 읽기는 돌려받은 **`reload()`** 로 한다. ⛔ URL 에 키를 싣거나(`_k=${n}`)
// effect 의존성에 수를 넣지 마라 — 그러면 구독이 풀렸다 다시 걸려 EventSource 가 닫혔다 다시 열리고,
// 그 틈의 변경을 놓칠 수 있다(2026-10-23 · `liveResource.ts` 머리 · `test/live-policy.test.ts` 가 지킨다).
//
// The FIRST load (and `reload()`) surfaces errors; background refreshes are SILENT (a transient failure
// never wipes the last-good data). Returns { data, error, reload } — data is null until the first success.
// Callers that need to reshape/sort the body do so on the returned `data` (e.g. via useMemo).
export function usePolledResource<T>(
  /** null = not now — nothing is asked for, and what came last stays */
  url: string | null,
  opts: {
    /** 안전망 주기(기본 = pollPolicy.ts 의 SAFETY_NET_MS · 60초) */
    intervalMs?: number;
    errorMessage?: string;
    /** 그 자원이 의존하는 표 — 바뀔 때 다시 가져온다. `workspace` 는 서버 로그 라벨. */
    live: { workspace: string | null; tables: readonly WatchedTable[] };
  },
): { data: T | null; error: string | null; reload: () => void } {
  const live = opts.live;
  const intervalMs = opts.intervalMs ?? SAFETY_NET_MS;
  const errorMessage = opts.errorMessage ?? t().app.fetchFail;
  const liveWorkspace = live.workspace ?? null;
  // 배열 참조가 렌더마다 바뀌어도 effect 가 헛돌지 않게 문자열 키로 비교한다.
  const liveTablesKey = live.tables.join(',');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handle = useRef<LiveResource | null>(null);

  useEffect(() => {
    if (url === null) return;
    const h = startLiveResource<T>({
      url,
      intervalMs,
      live: liveTablesKey ? { workspace: liveWorkspace, tables: liveTablesKey.split(',') } : null,
      onData: (d) => {
        setData(d);
        setError(null);
      },
      onError: () => setError(errorMessage),
    });
    handle.current = h;
    return () => {
      h.stop();
      if (handle.current === h) handle.current = null;
    };
  }, [url, intervalMs, errorMessage, liveWorkspace, liveTablesKey]);

  const reload = useCallback(() => handle.current?.reload(), []);
  return { data, error, reload };
}
