import axios from 'axios';
import { subscribeChanges } from '../live/changes';

// 자원 하나를 신선하게 유지하는 바탕 — `usePolledResource` 의 effect 몸통을 React 밖으로 뺀 것.
//
// ── 왜 뺐나 (2026-10-23 · 검토 지적) ─────────────────────────────────────────
// 화면들이 "사용자 동작 뒤 곧바로 다시 읽기"(★ · 상태 바꾸기 · 택소노미 CRUD · 파일 삭제 · 새로고침)를
// **URL 에 키를 실어**(`_k=${refreshKey}`) 또는 effect 의존성에 수를 넣어 했다. 그러면 effect 가 다시 돌며
// 구독을 풀었다 다시 걸고, 그 라벨의 유일한 EventSource 가 닫혔다 다시 열린다 → 서버 모니터가 0 이 되어
// 감시가 멈췄다 다시 선다. 그때 서버는 기준선을 첫 눈금(약 1초 뒤)에 잡았고 화면은 `open` 에 즉시 다시
// 가져와서, 그 사이의 쓰기를 놓친 채 60초 안전망까지 낡았다(서버 쪽도 고쳤다 — `src/sse/change-watch.ts`).
// 그래서 다시 읽기는 **구독을 건드리지 않는** `reload()` 로만 한다.
//
// React 밖에 둔 이유: hub-ui 시험은 SSR 이라 effect 를 안 돌린다. 여기 있으면 가짜 EventSource 로
// "reload 가 다시 열지 않는다"를 직접 본다(`test/live-policy.test.ts`).

export interface LiveResourceOptions<T> {
  url: string;
  /** 안전망(또는 polled 모드의) 주기. */
  intervalMs: number;
  /** 주면 그 표들이 바뀔 때 다시 가져온다. `workspace` 는 서버 로그 라벨. */
  live: { workspace: string | null; tables: readonly string[] } | null;
  onData: (data: T) => void;
  onError: () => void;
  /** 시험용 — 기본은 `axios.get(url)` 의 본문. */
  fetch?: (url: string) => Promise<T>;
}

export interface LiveResource {
  /** 지금 다시 가져온다 — 구독(EventSource)과 안전망 타이머는 그대로 둔다. 실패는 기본으로 알린다. */
  reload(silent?: boolean): void;
  /** 구독 · 타이머를 풀고, 이미 나간 요청의 답은 버린다. */
  stop(): void;
}

/**
 * 시작하자마자 한 번 가져오고(실패를 알린다), 그 뒤엔 변경 이벤트 · 안전망 타이머에 조용히 다시 가져온다
 * (배경 실패가 마지막으로 받은 값을 지우지 않게).
 */
export function startLiveResource<T>(o: LiveResourceOptions<T>): LiveResource {
  let alive = true;
  const get = o.fetch ?? ((u: string) => axios.get<T>(u).then((r) => r.data));
  const load = (silent: boolean) => {
    if (!alive) return;
    get(o.url)
      .then((d) => {
        if (alive) o.onData(d);
      })
      .catch(() => {
        if (alive && !silent) o.onError();
      });
  };
  load(false);
  const timer = setInterval(() => load(true), o.intervalMs);
  const unsubscribe = o.live ? subscribeChanges(o.live.workspace, o.live.tables, () => load(true)) : null;
  return {
    reload: (silent = false) => load(silent),
    stop: () => {
      alive = false;
      clearInterval(timer);
      unsubscribe?.();
    },
  };
}
