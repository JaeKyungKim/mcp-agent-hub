// 대시보드 사람 로그인 — axios 전역 처리 하나(1단계 ⑨ · docs/DESIGN-hub-auth.md 0-3 · 허브 쪽 = src/auth/gate.ts · login.ts)
//
// 대시보드는 axios 기본 인스턴스를 곳곳에서 바로 부른다 — 화면마다 고치지 않고 여기서 한 번:
//   요청: 쓰기(POST · PUT · PATCH · DELETE)에 X-CSRF-Token(로그인 · /auth/me 가 준 글자 · 메모리에만 — 쿠키는 HttpOnly 라 스크립트가 못 읽는다)
//   요청: 사람이 최근(2분)에 손대지 않았으면 X-Hub-Background: 1 — 허브가 마지막 사용을 고치지 않는다(activity.ts · 11-03 H3)
//   요청: Accept-Language = 고른 화면 언어(다국어 2단계 — 허브가 REST 표시 글 · 오류 글 · Tools 탭 설명을 그 언어로 · src/api/req-lang.ts)
//   응답: 401(login_required · https_required — 관문 코드만 · isLoginWall) → 로그인 화면 · 403 step_up_required → TOTP 다시 대화창 → 맞으면 그 요청을 한 번 다시
//         그 밖의 401(관문 코드가 아닌 것 — 옛 HUB_TOKEN 쓰기의 'unauthorized…' 자리 · 3단계 ② B 뒤 거의 없다)은 부른 화면에 그대로 던진다(11-14 #2211 대시보드-7)
// /auth/login · /auth/me 자신의 401 은 여기서 가로채지 않는다(로그인 화면이 직접 처리).
// ⛔ CSRF · 비밀번호 · 숫자를 저장소(localStorage 등) · 콘솔에 남기지 않는다.
import axios, { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import { BACKGROUND_HEADER, noteInput, trackInput, userActive } from './activity'
import { SESSION_CHANNEL, sessionEndsOf, type SessionEnds } from './sessionClock'
import { t } from '../i18n'
import { lang } from '../i18n/state'

export const API = '/api'

export interface AuthState {
  /** 허브가 아직 대답 안 함 */
  loading: boolean
  /** off(루프백 전용) · https_required(LAN 평문) · session(LAN HTTPS) */
  mode: 'off' | 'https_required' | 'session' | null
  /** 로그인이 필요한가(모드가 켜졌고 계정이 있다) */
  required: boolean
  authenticated: boolean
  login: string | null
  /** 계정이 있나 — null = 모름(옛 허브 · 아직 안 물음) */
  accounts: boolean | null
  /** 계정이 없을 때 등록 주소 */
  setupUrl: string | null
  /** 인증서 만들기 명령(허브가 준다 — 꾸러미면 꾸러미 도구 · src/util/tls-command.ts) · null = 아직 모름 · 옛 허브 → tlsCmdOf */
  tlsCmd: string | null
  /** 연결 실패 등 */
  error: string | null
  /** 이 로그인의 끝 · 허브 시계와의 차(11-07 F2 — 머리줄의 흐르는 남은 시간 · 끝 5분 전 창) · 로그인 아님 · 옛 허브 = null */
  ends: SessionEnds | null
}

let state: AuthState = { loading: true, mode: null, required: false, authenticated: false, login: null, accounts: null, setupUrl: null, tlsCmd: null, error: null, ends: null }
let csrf: string | null = null
const listeners = new Set<(s: AuthState) => void>()

function set(next: Partial<AuthState>) {
  state = { ...state, ...next }
  for (const l of listeners) l(state)
}

export function getAuthState(): AuthState {
  return state
}

export function onAuthState(cb: (s: AuthState) => void): () => void {
  listeners.add(cb)
  cb(state)
  return () => {
    listeners.delete(cb)
  }
}

interface MeBody {
  mode: AuthState['mode']
  required: boolean
  authenticated: boolean
  login?: string
  csrf?: string
  accounts?: boolean
  setupUrl?: string
  /** 12-02 — 인증서 만들기 명령(src/auth/login.ts meRequest) */
  tlsCmd?: string
  /** 11-07 F2 — 절대 끝 · 쉬는 끝 · 허브 시각(src/auth/login.ts meRequest) */
  expiresAt?: string
  idleEndsAt?: string
  now?: string
}

/** GET /auth/me — 로그인 상태를 다시 읽는다(첫 화면 · 실시간 연결이 끊겼을 때 · 머리줄 시계가 1분마다 · 탭끼리 알림).
 *  배경 머리는 요청 처리(아래 installAuthInterceptors)가 정한다 — 사람이 최근에 손댔으면 이 요청이 세션을 늘린다(= 그 동작이 늘린다). */
export async function refreshAuth(): Promise<AuthState> {
  try {
    const r = await axios.get<MeBody>(`${API}/auth/me`)
    csrf = r.data.csrf ?? null
    set({
      loading: false,
      mode: r.data.mode,
      required: r.data.required,
      authenticated: r.data.authenticated,
      login: r.data.login ?? null,
      accounts: typeof r.data.accounts === 'boolean' ? r.data.accounts : null,
      setupUrl: r.data.setupUrl ?? null,
      tlsCmd: typeof r.data.tlsCmd === 'string' && r.data.tlsCmd ? r.data.tlsCmd : null,
      error: null,
      ends: r.data.authenticated ? sessionEndsOf(r.data, Date.now()) : null,
    })
  } catch (e) {
    // 옛 허브(/auth/me 없음 · 404)면 로그인이 없는 허브다 — 지금처럼 쓴다
    if (e instanceof AxiosError && e.response?.status === 404) set({ loading: false, mode: 'off', required: false, authenticated: false, accounts: null, error: null })
    else set({ loading: false, error: t().auth.client.unreachable })
  }
  return state
}

/** tlsCmd 를 안 주는 옛 허브 = 저장소에서 뜬 허브(꾸러미는 늘 대시보드와 같은 판) — 화면 글자의 한 곳(test/tls-command.test.ts) */
const OLD_HUB_TLS_CMD = 'npx tsx scripts/make-hub-tls.ts'

/** HTTPS 안내에 싣는 인증서 만들기 명령 — 허브가 준 것 · 없으면 옛 허브 글 */
export function tlsCmdOf(s: Pick<AuthState, 'tlsCmd'>): string {
  return s.tlsCmd ?? OLD_HUB_TLS_CMD
}

export type SetupNotice = { kind: 'setup'; url: string } | { kind: 'https'; cmd: string }

/** 계정 0개 안내(11-03 소유자 "안내 문구 · 셋업 페이지로 연결되는 링크 버튼") — 로그인이 걸릴 수 있는 허브인데 아직 계정이 없을 때만.
 *  off(루프백 전용)는 로그인 자체가 없어 띄우지 않는다 · 계정 유무를 모르면(옛 허브) 띄우지 않는다 · 등록 주소는 https 만 링크로. */
export function setupNotice(s: AuthState): SetupNotice | null {
  if (s.loading || s.error || s.accounts !== false) return null
  if (s.mode === 'https_required') return { kind: 'https', cmd: tlsCmdOf(s) }
  if (s.mode === 'session' && s.setupUrl && /^https:\/\//.test(s.setupUrl)) return { kind: 'setup', url: s.setupUrl }
  return null
}

export interface LoginResult {
  ok: boolean
  error?: string
  message?: string
  retryAfterS?: number
}

export async function login(id: string, password: string, code: string): Promise<LoginResult> {
  try {
    const r = await axios.post<{ login: string; csrf: string; expiresAt?: string; idleEndsAt?: string; now?: string }>(`${API}/auth/login`, { login: id, password, code })
    csrf = r.data.csrf
    // 머리줄 시계의 끝 = 로그인 응답의 칸(/auth/me 와 같은 꼴 · 옛 허브면 null — 다음 1분 묻기가 채운다)
    set({ authenticated: true, login: r.data.login, required: true, accounts: true, ends: sessionEndsOf(r.data, Date.now()) })
    announceSessionChange()
    return { ok: true }
  } catch (e) {
    const d = e instanceof AxiosError ? (e.response?.data as { error?: string; message?: string; retryAfterS?: number } | undefined) : undefined
    return { ok: false, error: d?.error ?? 'network', message: d?.message ?? t().auth.client.unreachable, retryAfterS: d?.retryAfterS }
  }
}

/** Signs out on the hub, then here. The session cookie is HttpOnly, so only the hub can end it: when the hub did not (no answer · 5xx),
 *  this tab stays signed in and says so — it used to show the login screen while the session was still alive (audit #3780 D-4).
 *  A 401 means the session is already gone — signed out. */
export async function logout(): Promise<LoginResult> {
  try {
    await axios.post(`${API}/auth/logout`)
  } catch (e) {
    const status = e instanceof AxiosError ? e.response?.status : undefined
    if (status !== 401) return { ok: false, error: status === undefined ? 'network' : `http_${status}`, message: t().auth.client.logoutFailed }
  }
  csrf = null
  set({ authenticated: false, login: null, ends: null })
  announceSessionChange()
  return { ok: true }
}

/** [연장](끝 5분 전 창) = 가벼운 요청 하나를 사람 동작으로(배경 머리 없이) — 허브가 마지막 사용을 지금으로 고친다(11-07 F2) */
export async function extendSession(): Promise<AuthState> {
  noteInput()
  const s = await refreshAuth()
  announceSessionChange()
  return s
}

/** 시계가 0 에 닿았는데 허브에 닿지 못할 때 — 이 탭만 로그인 화면으로(허브가 돌아오면 그 화면이 다시 묻는다) */
export function expireLocally(): void {
  csrf = null
  set({ authenticated: false, login: null, ends: null })
}

// ── 같은 브라우저의 탭끼리(BroadcastChannel) — 받은 탭은 허브에 다시 묻는다(숫자를 주고받지 않는다) ──
let channel: BroadcastChannel | null | undefined
function sessionChannel(): BroadcastChannel | null {
  if (channel === undefined) channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SESSION_CHANNEL)
  return channel
}

/** 로그인 · 연장 · 로그아웃을 다른 탭에 알린다 */
export function announceSessionChange(): void {
  try {
    sessionChannel()?.postMessage({ kind: 'changed' })
  } catch {
    // 탭 알림이 없어도 1분마다 다시 묻는다
  }
}

/** 다른 탭의 알림을 듣는다 — 풀기 함수 */
export function onSessionChange(cb: () => void): () => void {
  const ch = sessionChannel()
  if (!ch) return () => {}
  const h = () => cb()
  ch.addEventListener('message', h)
  return () => ch.removeEventListener('message', h)
}

/** 영향 큰 동작 전 TOTP 다시 — 화면(StepUpDialog)이 이것을 걸어 둔다 */
type StepUpAsk = () => Promise<boolean>
let askStepUp: StepUpAsk | null = null
/** The prompt on screen now — requests refused while it is open wait for the same answer */
let asking: Promise<boolean> | null = null
export function setStepUpAsker(fn: StepUpAsk | null) {
  askStepUp = fn
  asking = null
}

/** One prompt at a time: there is one dialog, and a second prompt replaced the first one's answer — that request never finished (audit #3780 D-9) */
function askOnce(ask: StepUpAsk): Promise<boolean> {
  if (asking) return asking
  const p: Promise<boolean> = ask().finally(() => {
    if (asking === p) asking = null
  })
  asking = p
  return p
}

export async function stepUp(code: string): Promise<LoginResult> {
  try {
    await axios.post(`${API}/auth/step-up`, { code })
    return { ok: true }
  } catch (e) {
    const d = e instanceof AxiosError ? (e.response?.data as { error?: string; message?: string } | undefined) : undefined
    return { ok: false, error: d?.error ?? 'network', message: d?.message ?? t().auth.client.unreachable }
  }
}

const UNSAFE = new Set(['post', 'put', 'patch', 'delete'])
const SELF = [`${API}/auth/login`, `${API}/auth/me`]
let installed = false

/** 로그인 관문의 401 코드 — 허브 src/auth/gate.ts(login_required · https_required) · login.ts · oauth/dashboard.ts(login_required) */
export const LOGIN_WALL_CODES: readonly string[] = ['login_required', 'https_required']

/** 이 거절이 로그인 관문인가 — 401 + 관문 코드만. 그 밖의 401(관문 코드가 아닌 것 — 옛 HUB_TOKEN 쓰기 · 쇼케이스 · 이미지의 'unauthorized…' 자리)은
 *  그 화면의 거절이라 그 화면이 보인다 — 옛 처리는 401 이면 무엇이든 대시보드 전체를 로그인 화면으로 보냈다(11-14 #2211 대시보드-7) */
export function isLoginWall(status: number, body: unknown): boolean {
  if (status !== 401) return false
  const code = (body as { error?: unknown } | null | undefined)?.error
  return typeof code === 'string' && LOGIN_WALL_CODES.includes(code)
}

/** 한 번만 건다(main.tsx) */
export function installAuthInterceptors(): void {
  if (installed) return
  installed = true
  trackInput()
  axios.interceptors.request.use((cfg: InternalAxiosRequestConfig) => {
    if (csrf && UNSAFE.has((cfg.method ?? 'get').toLowerCase())) cfg.headers.set('X-CSRF-Token', csrf)
    // 사람이 최근에 손대지 않았으면 배경 요청 — 허브가 로그인 세션의 마지막 사용을 고치지 않는다(activity.ts · 11-03 H3)
    if (!userActive()) cfg.headers.set(BACKGROUND_HEADER, '1')
    // 허브가 고르는 글의 언어 = 고른 화면 언어(브라우저 언어가 아니다 — 토글로 바꾸면 LangRoot 가 다시 그리며 다시 받는다)
    cfg.headers.set('Accept-Language', lang())
    return cfg
  })
  axios.interceptors.response.use(undefined, async (e: unknown) => {
    if (!(e instanceof AxiosError) || !e.response || !e.config) throw e
    const url = e.config.url ?? ''
    const code = (e.response.data as { error?: string } | undefined)?.error
    if (isLoginWall(e.response.status, e.response.data) && !SELF.some((s) => url.startsWith(s))) {
      // 401 = 관문이 켜졌다 = 계정이 생겼다(다른 PC 에서 막 등록한 경우 등) — 계정 0개 안내를 걷는다
      csrf = null
      set({ authenticated: false, login: null, ends: null, required: true, accounts: true, mode: code === 'https_required' ? 'https_required' : state.mode })
      throw e
    }
    const cfg = e.config as AxiosRequestConfig & { _stepUpRetried?: boolean }
    if (e.response.status === 403 && code === 'step_up_required' && askStepUp && !cfg._stepUpRetried) {
      const ok = await askOnce(askStepUp)
      if (!ok) throw e
      cfg._stepUpRetried = true
      return axios.request(cfg)
    }
    throw e
  })
}
