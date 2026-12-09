// 접속 기기 탭의 MCP 로그인 자료(GET /auth/overview)와 바꾸는 동작 — 11-09 개편에서 AuthPanels.tsx 의 몸통을 옮겼다:
// 화면 순서가 할 일(이 자료) → 주소별 접속(/devices) → 로그인 · 자격 · 지표(이 자료)로 섞여 한 번 읽어 탭(DevicesPage)이 칸마다 나눠 준다.
// 갱신: `/sse/monitor` 의 changed `auth`(요청이 생기거나 풀릴 때 · 로그인 · 회수) + 이 탭이 열려 있을 때 15초 + 새로고침(tick).
// ⚠️ 구독 effect 는 로그인 상태에만 기댄다 — 사용자 동작 뒤 다시 읽기는 loadRef 로(의존성을 바꾸면 EventSource 가 다시 열린다 · live-policy ·
//   hub-ui/test/auth-view.test.ts ④ 가 이 파일을 본다).
// 바꾸는 동작(회수 · 연장 · 허용 · 끊기)은 TOTP 다시 5분(C2) — 403 step_up_required 는 authClient 의 axios 처리가 대화창을 띄우고 한 번 다시 보낸다.
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { API } from '../../auth/authClient';
import { skewOf } from '../../auth/sessionClock';
import { useAuth } from '../../auth/useAuth';
import { subscribeChanges } from '../../live/changes';
import { t } from '../../i18n';
import { localShort } from '../machines/machinesView';
import { AUTH_CHANGE_LABEL, decidePath, type AuthOverview, type WaitingView } from './authView';

const REFRESH_MS = 15_000;

function messageOf(e: unknown): string | null {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === 'string' ? m : null;
}

export interface AuthActions {
  onNumber: (id: string, v: string) => void;
  onDecide: (w: WaitingView, allow: boolean) => void;
  onRevokeFamily: (id: string) => void;
  onExtendFamily: (id: string) => void;
  onExtendToken: (id: string) => void;
  onRevokeToken: (id: string) => void;
  onRevokeBrowser: (ref: string) => void;
  onRevokeScript: (id: string) => void;
  onAckNotice: (id: string) => void;
}

export interface AuthModel {
  /** 로그인이 꺼진 허브(루프백 전용) · 계정 0개면 false — 탭에 MCP 로그인 칸이 없다 */
  authenticated: boolean;
  data: AuthOverview | null;
  err: string | null;
  /** 마지막 동작의 결과 글(허용 · 회수 · 연장 …) */
  msg: string | null;
  clearMsg: () => void;
  /** 허브 시각 − 이 브라우저 시각(흐르는 숫자가 허브 시계로 센다) */
  skewMs: number;
  numbers: Record<string, string>;
  actions: AuthActions;
}

export function useAuthOverview(tick: number): AuthModel {
  const s = useAuth();
  const [data, setData] = useState<AuthOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [skew, setSkew] = useState(0);
  const loadRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!s.authenticated) return;
    let alive = true;
    const load = () =>
      axios
        .get<AuthOverview>(`${API}/auth/overview`)
        .then((r) => {
          if (!alive) return;
          setData(r.data);
          setErr(null);
          setSkew(skewOf(r.data.now, Date.now()));
        })
        .catch(() => {
          if (alive) setErr(t().devices.actions.loadFail);
        });
    loadRef.current = () => void load();
    void load();
    // 인증 바뀜(`auth` 표) — 워크스페이스 화면이 아니라 라벨 없이(null · 연결은 페이지에 하나 · live/changes.ts)
    const unsubscribe = subscribeChanges(null, [AUTH_CHANGE_LABEL], () => void load());
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      unsubscribe();
      clearInterval(timer);
      loadRef.current = () => {};
    };
  }, [s.authenticated]);

  useEffect(() => {
    if (tick > 0) loadRef.current();
  }, [tick]);

  const L = t().devices.actions;

  async function act(path: string, body: object, done: string) {
    try {
      await axios.post(`${API}${path}`, body);
      setMsg(done);
    } catch (e) {
      setMsg(messageOf(e) ?? L.failed);
    }
    loadRef.current();
  }

  async function extendFamily(id: string) {
    try {
      const r = await axios.post<{ endsAt: string; atCap: boolean }>(`${API}/auth/families/${id}/extend`, {});
      setMsg(r.data.atCap ? L.extendedCap(localShort(r.data.endsAt)) : L.extendedTo(localShort(r.data.endsAt)));
    } catch (e) {
      setMsg(messageOf(e) ?? L.extendFail);
    }
    loadRef.current();
  }

  return {
    authenticated: s.authenticated,
    data,
    err,
    msg,
    clearMsg: () => setMsg(null),
    skewMs: skew,
    numbers,
    actions: {
      onNumber: (id, v) => setNumbers((n) => ({ ...n, [id]: v })),
      onDecide: (w, allow) =>
        void act(
          decidePath(w),
          { number: numbers[w.id] ?? '', decision: allow ? 'allow' : 'deny' },
          !allow ? L.denied : w.kind === 'pair' ? L.allowedPair : L.allowedBrowser,
        ),
      onRevokeFamily: (id) => void act(`/auth/families/${id}/revoke`, {}, L.famRevoked),
      onExtendFamily: (id) => void extendFamily(id),
      onExtendToken: (id) => void act(`/auth/device-tokens/${id}/extend`, {}, L.tokenExtended),
      onRevokeToken: (id) => void act(`/auth/device-tokens/${id}/revoke`, {}, L.tokenRevoked),
      onRevokeBrowser: (ref) => void act(`/auth/devices/${ref}/revoke`, {}, L.browserRevoked),
      onRevokeScript: (id) => void act(`/auth/script-tokens/${id}/revoke`, {}, L.scriptRevoked),
      onAckNotice: (id) => void act(`/auth/notices/${id}/ack`, {}, L.acked),
    },
  };
}
