// 새 브라우저 승인 요청 · 경고판 알림 — 머리 띠 · 탭 배지(①) · 브라우저 알림(②)(2a-1 ⑤ · 2a-2 ⑥ · docs/DESIGN-auth-2a-1.md 8 절 · I9 · I15 "아무도 못 봄").
// 어느 탭에 있든 보이게 App 머리에 건다. 갱신 = changed `auth` + 60초 안전망(이 띠는 늘 떠 있으니 15초 폴링은 접속 기기 탭에만).
// 브라우저 알림은 권한을 한 번 받은 뒤(접속 기기 탭의 단추) · 대시보드가 열려 있을 때 · 수가 늘 때만(처음 읽은 값은 알리지 않는다).
// 경고판 알림 = 열린 high 알림 수(openNoticeCount — 에이전트에게 싣는 것과 같은 기준 · 서버 src/auth/notices.ts).
// 수 둘은 서버가 센다 — `GET /auth/attention`(11-14 #2211 인증-6 · overview 와 같은 셈) · 옛 판은 수 둘을 위해 `/auth/overview` 전체를 받아 셌다.
// ⚠️ 구독 effect 는 로그인 상태에만 기댄다(의존성을 바꾸면 EventSource 가 다시 열린다 · live-policy).
import { useEffect, useState } from 'react'
import axios from 'axios'
import { API } from './authClient'
import { useAuth } from './useAuth'
import { subscribeChanges } from '../live/changes'
import { AUTH_CHANGE_LABEL, shouldNotify } from '../components/devices/authView'
import { SAFETY_NET_MS } from '../pollPolicy'
import { t } from '../i18n'

/** 접속 기기 탭에서 사람이 볼 것 — 기다리는 요청 · 열린 경고판 알림 */
export interface AuthAttention {
  waiting: number
  notices: number
}

export const NO_ATTENTION: AuthAttention = { waiting: 0, notices: 0 }

function notifyBrowser(title: string, body: string, tag: string): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    new Notification(title, { body, tag })
  } catch {
    // 알림을 못 내도 띠 · 배지는 그대로
  }
}

/** 기다리는 새 브라우저 요청 수 · 열린 경고판 알림 수 — 로그인 안 했으면 둘 다 0 */
export function useAuthWaiting(): AuthAttention {
  const s = useAuth()
  const [att, setAtt] = useState<AuthAttention>(NO_ATTENTION)
  useEffect(() => {
    if (!s.authenticated) return
    let alive = true
    let prev: AuthAttention | null = null
    const load = () =>
      axios
        .get<AuthAttention>(`${API}/auth/attention`)
        .then((r) => {
          if (!alive) return
          const next: AuthAttention = { waiting: r.data.waiting, notices: r.data.notices }
          const L = t().auth.waiting
          if (shouldNotify(prev?.waiting ?? null, next.waiting))
            notifyBrowser(L.title, L.body(next.waiting), 'hub-auth-waiting')
          if (shouldNotify(prev?.notices ?? null, next.notices))
            notifyBrowser(L.noticesTitle, L.noticesBody(next.notices), 'hub-auth-notices')
          prev = next
          setAtt(next)
        })
        .catch(() => {
          // 띠는 조용히 — 접속 기기 탭이 오류를 보인다
        })
    void load()
    // 인증 바뀜(`auth` 표) — 워크스페이스 화면이 아니라 라벨 없이(null · 연결은 페이지에 하나 · live/changes.ts)
    const unsubscribe = subscribeChanges(null, [AUTH_CHANGE_LABEL], () => void load())
    const timer = setInterval(() => void load(), SAFETY_NET_MS)
    return () => {
      alive = false
      unsubscribe()
      clearInterval(timer)
    }
  }, [s.authenticated])
  return s.authenticated ? att : NO_ATTENTION
}
