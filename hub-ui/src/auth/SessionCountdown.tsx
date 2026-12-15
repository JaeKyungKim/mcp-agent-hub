// 대시보드 로그인의 흐르는 남은 시간(머리줄) · 끝 5분 전 창 · 흐르는 숫자 하나(접속 기기 탭) — 11-07 F2(리포트 #2208 00 절).
// 규칙 = sessionClock.ts(순수) · 숫자의 근거 = 허브의 /auth/me(authClient.ts refreshAuth) · 판정은 허브가 한다(0 이면 다시 묻는다).
// SessionWarning 은 한 번만 건다(AuthGate) — 1분마다 · 보이게 될 때 · 다른 탭이 알릴 때 다시 묻고, 창에 들어설 때 · 0 에 닿을 때도 묻는다.
import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { expireLocally, extendSession, logout, onSessionChange, refreshAuth } from './authClient'
import { clockPhase, clockTitle, countdownText, endKind, POLL_MS, RECHECK_MS, remainingMs, warnText } from './sessionClock'
import { useAuth } from './useAuth'
import { useNow } from './useNow'

/** 흐르는 숫자 하나 — 허브 시각 끝(until)을 이 브라우저 시계 + 시계 차로 줄인다 */
export function Countdown({ until, skewMs = 0, className, title }: { until: string; skewMs?: number; className?: string; title?: string }) {
  const now = useNow(1000)
  return (
    <span className={className} title={title}>
      {countdownText(Date.parse(until) - (now + skewMs))}
    </span>
  )
}

/** 머리줄 — 대시보드 로그인 남은 시간(로그인이 꺼진 허브 · 옛 허브면 없다) */
export function SessionClock() {
  const s = useAuth()
  const ends = s.authenticated ? s.ends : null
  const now = useNow(1000, !!ends)
  if (!ends) return null
  const left = remainingMs(ends, now)
  const warn = clockPhase(left) !== 'ok'
  const L = t().auth.countdown
  // 위 막대 컨트롤 줄(26px · 13px · 11-14 기획) · 숫자 폭 고정(tabular-nums) · 끝 5분 전은 주황(사람이 할 일)
  return (
    <span
      className={`inline-flex items-center h-6.5 text-[13px] leading-[18px] tabular-nums whitespace-nowrap rounded-sm px-1.5 ${warn ? 'text-amber-200 bg-amber-900/50' : 'text-frame-secondary'}`}
      title={clockTitle(ends)}
      aria-label={L.clockAria(countdownText(left))}
    >
      {L.clock(countdownText(left))}
    </span>
  )
}

/** 끝 5분 전 창 "곧 로그아웃됩니다 [연장] [지금 로그아웃]" · 0 이면 허브에 다시 묻고 끝났으면 로그인 화면 · 다시 묻기 */
export function SessionWarning() {
  const s = useAuth()
  const ends = s.authenticated ? s.ends : null
  const now = useNow(1000, !!ends)
  const left = ends ? remainingMs(ends, now) : Number.POSITIVE_INFINITY
  const phase = ends ? clockPhase(left) : 'ok'
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const asked = useRef<{ end: number; at: number } | null>(null)

  // 1분마다 · 보이게 될 때 · 다른 탭이 알릴 때 다시 묻는다(배경 머리는 요청 처리가 정한다 — 사람이 없으면 안 늘린다)
  useEffect(() => {
    if (!s.authenticated) return
    const t = setInterval(() => void refreshAuth(), POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshAuth()
    }
    document.addEventListener('visibilitychange', onVisible)
    const off = onSessionChange(() => void refreshAuth())
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
      off()
    }
  }, [s.authenticated])

  // 창에 들어설 때 · 0 에 닿을 때 다시 묻는다(다른 탭에서 일했을 수 있다) — 같은 끝에는 RECHECK_MS 에 한 번 ·
  // 0 인데 허브에 닿지 못하면 이 탭만 로그인 화면으로
  useEffect(() => {
    if (!ends || phase === 'ok') return
    const a = asked.current
    if (a && a.end === ends.endsAt && now - a.at < RECHECK_MS) return
    asked.current = { end: ends.endsAt, at: now }
    const ended = phase === 'ended'
    void refreshAuth().then((r) => {
      if (ended && r.authenticated && r.error) expireLocally()
    })
  }, [ends, phase, now])

  if (!ends || phase === 'ok' || dismissed === ends.endsAt) return null
  const idle = endKind(ends) === 'idle'
  const L = t().auth.countdown

  async function extend() {
    setBusy(true)
    setMsg(null)
    const r = await extendSession()
    setBusy(false)
    if (r.error) setMsg(r.error)
  }

  async function signOut() {
    setMsg(null)
    const r = await logout()
    if (!r.ok) setMsg(r.message ?? null)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" role="dialog" aria-label={L.dialog}>
      <div className="w-80 bg-gray-950 text-gray-100 border border-amber-700 rounded-lg p-5 flex flex-col gap-3">
        <h2 className="font-bold text-sm">{phase === 'ended' ? L.ended : L.soon}</h2>
        <p className="text-3xl font-mono tabular-nums text-center text-amber-200" aria-live="polite">
          {countdownText(left)}
        </p>
        <p className="text-xs text-gray-400">{phase === 'ended' ? L.endedBody : warnText(ends)}</p>
        {msg && (
          <p className="text-xs text-red-300" role="alert">
            {msg}
          </p>
        )}
        {phase !== 'ended' && (
          <div className="flex gap-2 justify-end">
            <button type="button" className="text-xs px-3 py-1 rounded bg-gray-700 hover:bg-gray-600" onClick={() => void signOut()}>
              {L.signOutNow}
            </button>
            {idle ? (
              <button type="button" className="text-xs px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50" disabled={busy} onClick={() => void extend()} autoFocus>
                {busy ? L.extending : L.extend}
              </button>
            ) : (
              <button type="button" className="text-xs px-3 py-1 rounded bg-blue-600 hover:bg-blue-500" onClick={() => setDismissed(ends.endsAt)} autoFocus>
                {L.close}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
