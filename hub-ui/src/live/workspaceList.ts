import axios, { AxiosError } from 'axios';
import { subscribeChanges, LIVE_DEPS } from './changes';
import { SAFETY_NET_MS } from '../pollPolicy';

// Flow 탭 머리의 워크스페이스 목록 — `App.tsx` 의 effect 몸통을 React 밖으로 뺀 것(liveResource.ts 와 같은 까닭: 시험이 SSR 이라
// effect 를 안 돌린다 → 여기 두고 가짜 시계 · 가짜 fetch 로 밟는다 · test/workspace-list.test.ts).
//
// ── 왜 (11-03 소유자 "초기 데이터 없을때 'REST API에 연결할 수 없습니다 (port 4001)' 가 나온다") ──
// 옛 코드는 마운트 때 `/workspaces` 를 **한 번만** 물었다. 그래서
//   ① 허브가 아직 안 떴거나 재기동 중(배포 약 9초)에 대시보드를 열면 문구가 뜨고, 허브가 살아나도 새로고침 전까지 그대로였다
//   ② 빈 허브에 첫 에이전트가 등록돼도 목록이 "— 없음 —" 으로 남았다
//   ③ 문구의 "port 4001" 은 고정 글자였다(PORT_API 를 바꾼 허브 · 격리 허브에선 틀린 말).
// 지금: 실패하면 늦춰 가며 다시(2 · 4 · 8 · 16 · 30초) · 다시 닿으면 알린다 · workspaces 표가 바뀌면 다시 · 60초 안전망.

/** n 번째 연속 실패 뒤 다시 묻기까지 */
export const retryDelay = (fails: number): number => Math.min(30_000, 1000 * 2 ** fails);

export interface WorkspaceListOptions {
  /** 변경 구독 라벨(서버 로그용 · null = 전체) */
  label: string | null;
  onList: (ids: string[]) => void;
  /** 허브에 못 닿기 시작했다(연속 실패의 첫 번째에만) */
  onDown: () => void;
  /** 못 닿다가 다시 닿았다(그때 한 번만) */
  onBack: () => void;
  /** 시험용 — 기본은 GET /api/workspaces 의 id 들 */
  fetch?: () => Promise<string[]>;
}

export function startWorkspaceList(o: WorkspaceListOptions): () => void {
  let alive = true;
  let fails = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  const get = o.fetch ?? (() => axios.get<{ id: string }[]>('/api/workspaces').then((r) => r.data.map((w) => w.id)));
  const load = () => {
    if (!alive) return;
    if (retry) clearTimeout(retry);
    retry = null;
    get()
      .then((ids) => {
        if (!alive) return;
        if (fails > 0) o.onBack();
        fails = 0;
        o.onList(ids);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        // 401 = 로그인이 걸렸다 — 로그인 화면이 맡는다(authClient 인터셉터) · 다시 묻지 않는다
        if (e instanceof AxiosError && e.response?.status === 401) return;
        fails += 1;
        if (fails === 1) o.onDown();
        retry = setTimeout(load, retryDelay(fails));
      });
  };
  load();
  const timer = setInterval(load, SAFETY_NET_MS);
  const unsubscribe = subscribeChanges(o.label, LIVE_DEPS.workspaces, load);
  return () => {
    alive = false;
    clearInterval(timer);
    if (retry) clearTimeout(retry);
    unsubscribe();
  };
}
