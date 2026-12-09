// 워크스페이스 기본 선택(11-07 소유자 "항상 test-workspace 가 처음으로 나온다 — 마지막 선택을 기억하거나 최근에 사용된 데이터 기준으로").
//
// 그 전엔 App.tsx 가 목록 첫 번째(GET /workspaces 의 DB 순서)를 골라, 대시보드를 열 때마다 쓰지 않는 워크스페이스가 먼저 떴다. 이제:
//   ① 이 브라우저에서 마지막으로 고른 것(localStorage · 키 하나) — 목록에 아직 있으면
//   ② 없으면 가장 최근 활동한 워크스페이스 — 이미 있는 GET /workspaces/summary 의 lastMessageAt(없으면 lastSeen) · 서버는 그대로
//   ③ 그것도 없으면 예전처럼 목록 첫 번째
// 저장은 **사용자가 드롭다운에서 고를 때만**(자동으로 고른 것은 쓰지 않는다 — 기억이 "내가 고른 것"으로 남게). 값 = 워크스페이스 id 뿐
// (비밀이 아니다 — authClient.ts 의 "저장소에 비밀 금지"와 무관). 읽기 · 쓰기 모두 try/catch — 사생활 모드 · 막힌 저장소에서도 화면이 돈다.
// 드롭다운의 순서는 바꾸지 않는다(고르는 기본값만).
import axios from 'axios';

export const LAST_WS_KEY = 'mcphub.dashboard.lastWorkspace';
/** id 로 볼 수 없는 긴 값은 버린다(손으로 넣은 값 · 다른 쓰임) */
const MAX_ID = 200;

export interface WorkspaceActivity {
  id: string;
  lastMessageAt: string | null;
  lastSeen: string | null;
}

/** 순수 — ① 기억 ② 최근 활동(같은 시각이면 목록 앞쪽) ③ 첫 번째 · 목록이 비면 null */
export function pickWorkspace(ids: readonly string[], o: { remembered?: string | null; summary?: readonly WorkspaceActivity[] } = {}): string | null {
  if (ids.length === 0) return null;
  if (o.remembered && ids.includes(o.remembered)) return o.remembered;
  let best: { id: string; t: number; at: number } | null = null;
  for (const s of o.summary ?? []) {
    const at = ids.indexOf(s.id);
    if (at < 0) continue;
    const t = Date.parse(s.lastMessageAt ?? s.lastSeen ?? '');
    if (!Number.isFinite(t)) continue;
    if (!best || t > best.t || (t === best.t && at < best.at)) best = { id: s.id, t, at };
  }
  return best?.id ?? ids[0];
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** 이 브라우저의 저장소 — 없거나 막혔으면(접근만으로 던지는 브라우저가 있다) null */
function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 마지막으로 고른 워크스페이스 — 없거나 못 읽으면 null */
export function loadLastWorkspace(store: Store | null = browserStore()): string | null {
  try {
    const v = store?.getItem(LAST_WS_KEY) ?? null;
    return v && v.length <= MAX_ID ? v : null;
  } catch {
    return null;
  }
}

/** 사용자가 고른 워크스페이스를 기억한다 — 못 쓰면 조용히(기억 없이 돈다) */
export function saveLastWorkspace(id: string, store: Store | null = browserStore()): void {
  if (!id || id.length > MAX_ID) return;
  try {
    store?.setItem(LAST_WS_KEY, id);
  } catch {
    /* 사생활 모드 · 저장소 가득 · 막힘 — 다음엔 ② 로 고른다 */
  }
}

/** 최근 활동 — 고를 때만 한 번(GET /workspaces/summary · 변경 토큰이 걸린 읽기) */
export function fetchWorkspaceActivity(): Promise<WorkspaceActivity[]> {
  return axios.get<WorkspaceActivity[]>('/api/workspaces/summary').then((r) => r.data);
}

/** 처음 고르기 — ① 이면 요약을 안 받는다 · 요약을 못 받으면 ③ */
export async function chooseInitialWorkspace(
  ids: readonly string[],
  deps: { remembered: string | null; summary: () => Promise<readonly WorkspaceActivity[]> },
): Promise<string | null> {
  if (ids.length === 0) return null;
  if (deps.remembered && ids.includes(deps.remembered)) return deps.remembered;
  let rows: readonly WorkspaceActivity[] = [];
  try {
    rows = await deps.summary();
  } catch {
    /* 요약을 못 받으면 목록 첫 번째 */
  }
  return pickWorkspace(ids, { summary: Array.isArray(rows) ? rows : [] });
}
