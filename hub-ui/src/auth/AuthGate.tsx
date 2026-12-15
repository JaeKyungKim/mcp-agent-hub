// 로그인 화면 · TOTP 다시 대화창 · 계정 메뉴(로그아웃 · 로그인 목록 · 회수는 접속 기기 탭 — LoginSessions.tsx · 11-03) — 1단계 ⑨(docs/DESIGN-hub-auth.md 0-3)
// 로그인이 필요한데(계정이 있고 LAN HTTPS) 세션이 없으면 대시보드 대신 로그인 화면. 로그인이 꺼진 허브(루프백 전용) · 계정 0개면 지금처럼.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { setLiveErrorHook } from '../live/changes'
import { t } from '../i18n'
import { rich } from '../i18n/rich'
import { login, logout, refreshAuth, setStepUpAsker, stepUp, tlsCmdOf, type AuthState } from './authClient'
import { SessionWarning } from './SessionCountdown'
import { LangToggle } from '../nav/LangToggle'
import { CONTROL } from '../frame/frameStyle'
import { NewBuildBand } from '../frame/NewBuildBand'
import { useAuth } from './useAuth'

const input = 'w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-blue-500'

function LoginPage({ s }: { s: AuthState }) {
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const L = t().auth.gate

  if (s.mode === 'https_required')
    return (
      <Center>
        <h1 className="text-lg font-bold mb-2">{L.httpsTitle}</h1>
        <p className="text-sm text-gray-300">{rich(L.httpsBody, { cmd: <code>{tlsCmdOf(s)}</code> })}</p>
      </Center>
    )

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setBusy(true)
    setMsg(null)
    const r = await login(id.trim(), pw, code.replace(/\s/g, ''))
    setBusy(false)
    if (!r.ok) {
      setMsg(r.message ?? L.loginFailed)
      setCode('')
    } else {
      setPw('')
      setCode('')
    }
  }

  return (
    <Center>
      <h1 className="text-lg font-bold mb-1">{L.title}</h1>
      <p className="text-xs text-gray-400 mb-4">{L.hint}</p>
      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={L.signIn}>
        <input className={input} placeholder="ID" autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} required aria-label="ID" />
        <input className={input} type="password" placeholder={L.password} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required aria-label={L.password} />
        <input className={input} placeholder={L.code} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required aria-label={L.code} />
        {msg && <p className="text-xs text-red-300 bg-red-900/40 rounded px-2 py-1" role="alert">{msg}</p>}
        <button className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded py-2 text-sm font-semibold" disabled={busy}>
          {busy ? L.checking : L.signIn}
        </button>
      </form>
      {/* 11-07 — 휴대폰(인증 앱)이 바뀌거나 없으면 6자리를 못 낸다 → 허브 안내 8 절(/api 프록시 → 4001 /help/login · 로그인 없이 열리는 줄) */}
      <p className="text-xs text-gray-500 mt-4">
        {rich(L.phoneHelp, {
          link: (
            <a className="underline hover:text-gray-300" href="/api/help/login#phone" target="_blank" rel="noreferrer">
              {L.phoneHelpLink}
            </a>
          ),
        })}
      </p>
    </Center>
  )
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex items-center justify-center h-screen bg-gray-900 text-gray-100">
      {/* 화면 언어(다국어 1단계) — 로그인 전에도 바꿀 수 있게(위 막대는 로그인 뒤에 보인다) */}
      <div className="absolute top-3 right-3">
        <LangToggle />
      </div>
      <div className="w-80 bg-gray-950 border border-gray-700 rounded-lg p-6 shadow-xl">{children}</div>
      {/* 대시보드 새 판 — 로그인 화면에서도(언어를 바꾸면 영어 사전 조각을 받는다 · frame/newBuild.ts) */}
      <div className="absolute inset-x-0 bottom-0">
        <NewBuildBand />
      </div>
    </div>
  )
}

/** TOTP 다시 대화창 — authClient 의 403 step_up_required 처리가 부른다 */
function StepUpDialog() {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const resolver = useRef<((ok: boolean) => void) | null>(null)

  useEffect(() => {
    setStepUpAsker(
      () =>
        new Promise<boolean>((resolve) => {
          resolver.current = resolve
          setCode('')
          setMsg(null)
          setOpen(true)
        }),
    )
    return () => {
      setStepUpAsker(null)
      // Unmounted with the prompt open — nobody can answer it any more, so the waiting requests fail instead of hanging
      resolver.current?.(false)
      resolver.current = null
    }
  }, [])
  const L = t().auth.gate

  function close(ok: boolean) {
    setOpen(false)
    resolver.current?.(ok)
    resolver.current = null
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    const r = await stepUp(code.replace(/\s/g, ''))
    if (r.ok) close(true)
    else {
      setMsg(r.message ?? L.stepUpWrong)
      setCode('')
    }
  }

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" role="dialog" aria-label={L.stepUpLabel}>
      <form onSubmit={submit} className="w-80 bg-gray-950 text-gray-100 border border-gray-700 rounded-lg p-5 flex flex-col gap-3">
        <h2 className="font-bold text-sm">{L.stepUpTitle}</h2>
        <p className="text-xs text-gray-400">{L.stepUpBody}</p>
        <input className={input} autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} aria-label={L.code} />
        {msg && <p className="text-xs text-red-300" role="alert">{msg}</p>}
        <div className="flex gap-2 justify-end">
          <button type="button" className="text-xs px-3 py-1 rounded bg-gray-700 hover:bg-gray-600" onClick={() => close(false)}>
            {L.cancel}
          </button>
          <button className="text-xs px-3 py-1 rounded bg-blue-600 hover:bg-blue-500">{L.confirm}</button>
        </div>
      </form>
    </div>
  )
}

/** 머리줄 오른쪽 — 로그인한 ID(누르면 접속 기기 탭 = 로그인 목록 · 회수 · 11-03) · 로그아웃
 *  꼴(11-14 기획 · frame/frameStyle.ts) = 사용자 칩(채움 · 26px) + 채움 없는 글 단추(로그아웃) — 이 둘은 폰 더보기 안에서도 같다 */
export function AccountMenu({ onOpenDevices }: { onOpenDevices?: () => void }) {
  const s = useAuth()
  const [msg, setMsg] = useState<string | null>(null)
  if (!s.authenticated) return null
  const L = t().auth.gate

  async function signOut() {
    setMsg(null)
    const r = await logout()
    if (!r.ok) setMsg(r.message ?? null)
  }

  return (
    <div className="flex items-center gap-2">
      {msg && (
        <span className="text-xs text-red-300" role="alert">
          {msg}
        </span>
      )}
      <button
        className={`${CONTROL} px-3 rounded-sm bg-frame-raised border border-control-line text-frame-secondary hover:text-frame-strong`}
        onClick={() => onOpenDevices?.()}
        title={L.accountTitle}
        aria-label={L.account}
      >
        {s.login}
      </button>
      <button
        className={`${CONTROL} px-2 rounded-sm text-frame-secondary hover:text-frame-strong hover:underline underline-offset-3`}
        onClick={() => void signOut()}
      >
        {L.signOut}
      </button>
    </div>
  )
}

/** 대시보드 전체를 감싼다 — 로그인이 필요하면 로그인 화면 */
export function AuthGate({ children }: { children: ReactNode }) {
  const s = useAuth()
  useEffect(() => {
    void refreshAuth()
    // 실시간 연결이 끊기면(세션 끝 · 회수 · 다시 정하기) 로그인 상태를 다시 묻는다
    setLiveErrorHook(() => void refreshAuth())
    return () => setLiveErrorHook(null)
  }, [])
  if (s.loading) return <Center><p className="text-sm text-gray-400">{t().auth.gate.checkingHub}</p></Center>
  if (s.required && !s.authenticated) return <LoginPage s={s} />
  return (
    <>
      {children}
      <StepUpDialog />
      {/* 11-07 F2 — 끝 5분 전 창 · 1분마다 다시 묻기 · 탭끼리 맞추기(SessionCountdown.tsx) */}
      <SessionWarning />
    </>
  )
}
