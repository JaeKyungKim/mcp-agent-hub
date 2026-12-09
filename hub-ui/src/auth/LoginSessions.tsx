// 대시보드 로그인 목록(이 계정) — 접속 기기 탭의 로그인 · 자격 칸(11-03 · 옛 자리 = 머리줄 계정 메뉴의 펼침 · docs/DESIGN-devices-page.md 정할 것 ③).
// 회수는 TOTP 다시 5분(C2) — 403 step_up_required 는 authClient 의 axios 처리가 대화창을 띄우고 그 요청을 한 번 다시 보낸다.
// 11-09 개편(Claude Design 2차 시안): 줄마다 흐르는 남은 시간 = min(쉬는 끝, 절대 끝) − 시계 차 — 숫자는 허브가 준 값만
//   (GET /auth/sessions 줄의 idleEndsAt · expiresAt · 본문 now · 규칙 = sessionClock.ts — 머리줄 시계와 같다) · 1시간 · 24시간을 화면에 다시 적지 않는다.
import { useEffect, useState } from 'react'
import axios from 'axios'
import { API } from './authClient'
import { Countdown } from './SessionCountdown'
import { endKind, sessionEndsOf } from './sessionClock'
import { useAuth } from './useAuth'
import { t } from '../i18n'
import { localShort } from '../components/machines/machinesView'
import { browserName, loginEndNote } from '../components/devices/authView'
import { CardHead, KV, Pill, btnDanger, card } from '../components/devices/ui'

export interface SessionRow {
  ref: string
  createdAt: string
  lastUsedAt: string
  /** 쉬는 끝 = 마지막 사용 + 1시간(허브가 계산 · 옛 허브면 없다 → 숫자 없음) */
  idleEndsAt?: string
  expiresAt: string
  ip: string | null
  ua: string | null
  current: boolean
}

export interface SessionList {
  sessions: SessionRow[]
  /** 허브 시각(시계 차 · 옛 허브면 없다 → 차 0) */
  now?: string
  /** 받은 때(이 브라우저 시각) */
  receivedAt: number
}

export function LoginSessions({ tick }: { tick: number }) {
  const s = useAuth()
  const [list, setList] = useState<SessionList | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [again, setAgain] = useState(0) // 회수 뒤 다시 읽기

  // 상태는 응답 뒤에만 고친다 — 효과 몸통에서 setState 를 동기로 부르지 않는다(react-hooks/set-state-in-effect · 11-04 린트 ·
  // DevicesPage 와 같은 꼴 · 늦게 온 옛 응답은 버린다). 옛 판은 부르자마자 오류 문구를 지웠다 → 이제 성공한 응답이 지운다.
  useEffect(() => {
    if (!s.authenticated) return
    let alive = true
    axios
      .get<{ sessions: SessionRow[]; now?: string }>(`${API}/auth/sessions`)
      .then((r) => {
        if (!alive) return
        setList({ sessions: r.data.sessions, now: r.data.now, receivedAt: Date.now() })
        setErr(null)
      })
      .catch(() => {
        if (alive) setErr(t().auth.sessions.loadFail)
      })
    return () => {
      alive = false
    }
  }, [s.authenticated, tick, again])

  async function revoke(ref: string) {
    try {
      await axios.delete(`${API}/auth/sessions/${ref}`)
      setAgain((n) => n + 1)
    } catch {
      setErr(t().auth.sessions.revokeFail)
    }
  }

  // 로그인이 꺼진 허브(루프백 전용) · 계정 0개면 로그인 세션이 없다
  if (!s.authenticated) return null
  return <LoginSessionList list={list} err={err} onRevoke={(ref) => void revoke(ref)} />
}

export function LoginSessionList({ list, err, onRevoke }: { list: SessionList | null; err: string | null; onRevoke: (ref: string) => void }) {
  const rows = list?.sessions ?? null
  const L = t().auth.sessions
  return (
    <section className={card} aria-label={L.title}>
      <CardHead title={L.title} count={rows ? rows.length : undefined} sub={L.sub} />
      {err && <p className="px-4 py-2 text-xs text-red-300">{err}</p>}
      {rows?.map((r) => {
        const ends = list ? sessionEndsOf({ expiresAt: r.expiresAt, idleEndsAt: r.idleEndsAt, now: list.now }, list.receivedAt) : null
        const first = ends ? (endKind(ends) === 'idle' ? r.idleEndsAt : r.expiresAt) : null
        return (
          <div key={r.ref} data-row className="flex flex-col gap-2 border-t border-gray-700/70 px-4 py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm text-white" title={r.ua ?? undefined}>
                  {browserName(r.ua) ?? L.unknownBrowser}
                </div>
                <div className="font-mono text-xs text-gray-400">{r.ip ?? '?'}</div>
              </div>
              {r.current && <Pill tone="green">{L.thisBrowser}</Pill>}
            </div>
            {ends && first && (
              <div className="flex items-center gap-3 rounded border border-gray-600 bg-gray-900/60 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-gray-300">{L.timeLeft}</div>
                  <div className="text-[11px] text-gray-500">{loginEndNote(endKind(ends), localShort(first))}</div>
                </div>
                <Countdown until={new Date(ends.endsAt).toISOString()} skewMs={ends.skewMs} className="font-mono text-xl tabular-nums text-white" />
              </div>
            )}
            <KV k={L.kSignedIn}>{localShort(r.createdAt)}</KV>
            <KV k={L.kLast}>{localShort(r.lastUsedAt)}</KV>
            {r.idleEndsAt && <KV k={L.kIdleEnd}>{localShort(r.idleEndsAt)}</KV>}
            <KV k={L.kCap}>{localShort(r.expiresAt)}</KV>
            <div className="truncate font-mono text-[11px] text-gray-500" title={r.ua ?? undefined}>
              {r.ua ?? ''}
            </div>
            <div className="flex justify-end">
              <button className={btnDanger} onClick={() => onRevoke(r.ref)}>
                {L.revoke}
              </button>
            </div>
          </div>
        )
      })}
      {rows && rows.length === 0 && <p className="px-4 py-3 text-xs text-gray-500">{L.none}</p>}
    </section>
  )
}
