// 머리줄의 흐르는 남은 시간 · 끝 5분 전 창 — 규칙만(순수 · 11-07 F2 · 리포트 hub-auth-f2-session-lifetime #2208 00 절)
//
// 숫자의 근거는 허브다: GET /auth/me 가 주는 절대 끝(expiresAt · 로그인 + 24시간) · 쉬는 끝(idleEndsAt · 마지막 사람 동작 + 1시간) ·
// 허브 시각(now). 화면은 그 끝 시각을 브라우저 타이머로 줄일 뿐이고(스케줄러 없음), 허브 시계와의 차(skewMs)를 빼서 다른 PC 의
// 시계가 틀려도 같은 숫자를 낸다. 판정(끝났나)은 늘 허브가 한다 — 0 이 되면 다시 묻고 허브가 아니라면 로그인 화면.
// 탭이 여럿이면: 저마다 1분마다 다시 묻고(배경 머리 — 사람이 없으면 세션을 안 늘린다) · 연장 · 로그아웃은 같은 브라우저의
// 다른 탭에 알린다(SESSION_CHANNEL — 받은 탭은 허브에 다시 묻는다 · 탭끼리 주고받은 숫자를 믿지 않는다).
// 글 = 사전(i18n/ko/auth.ts clock) — 부를 때마다 지금 언어.
import { t } from '../i18n';

/** 끝 이만큼 전부터 창 "곧 로그아웃됩니다 [연장] [지금 로그아웃]" */
export const WARN_MS = 5 * 60_000;
/** 다시 묻는 간격 — 다른 탭에서 일한 것(쉬는 끝이 밀림)이 이 안에 보인다 */
export const POLL_MS = 60_000;
/** 끝에 닿았는데 허브가 아직 살아 있다고 하면(시계 차 · 1분 적기) 다시 묻는 간격 */
export const RECHECK_MS = 10_000;
/** 같은 브라우저의 탭끼리 "로그인이 바뀌었다"를 알리는 길(BroadcastChannel 이름) */
export const SESSION_CHANNEL = 'mcphub-session';

export interface SessionEnds {
  /** 끝(허브 시각 ms) = min(절대 끝, 쉬는 끝) */
  endsAt: number;
  idleEndsAt: number;
  absoluteAt: number;
  /** 허브 시각 − 이 브라우저 시각(받은 때) */
  skewMs: number;
}

/** /auth/me 응답 → 끝 · 시계 차 — 칸이 없으면(옛 허브) null = 숫자를 안 띄운다 */
export function sessionEndsOf(me: { expiresAt?: unknown; idleEndsAt?: unknown; now?: unknown }, receivedAt: number): SessionEnds | null {
  const abs = typeof me.expiresAt === 'string' ? Date.parse(me.expiresAt) : NaN;
  const idle = typeof me.idleEndsAt === 'string' ? Date.parse(me.idleEndsAt) : NaN;
  if (!Number.isFinite(abs) || !Number.isFinite(idle)) return null;
  return { endsAt: Math.min(abs, idle), idleEndsAt: idle, absoluteAt: abs, skewMs: skewOf(me.now, receivedAt) };
}

/** 흐르는 남은 시간 글 — 하루 넘게 "N일 H시간" · 한 시간 넘게 "H시간 MM분" · 그 안 "MM:SS"(초가 흐른다) · 0 이하 "끝남"
 *  (머리줄 · 접속 기기 탭의 MCP 로그인 줄이 같이 쓴다) */
export function countdownText(ms: number): string {
  if (!(ms > 0)) return t().auth.clock.ended;
  const s = Math.floor(ms / 1000);
  const p2 = (n: number) => String(n).padStart(2, '0');
  // 한 시간까지는 분:초 — 60:00 도(대시보드는 쉬면 1시간이라 막 연장한 때가 60:00 · "1시간 00분"으로 튀지 않게)
  if (s <= 3600) return `${p2(Math.floor(s / 60))}:${p2(s % 60)}`;
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return t().auth.clock.days(d, h);
  return t().auth.clock.hours(h, p2(m));
}

/** 허브 시계와의 차(ms) — 응답의 허브 시각(now) − 받은 때 · 칸이 없으면 0 */
export function skewOf(serverNow: unknown, receivedAt: number): number {
  const t = typeof serverNow === 'string' ? Date.parse(serverNow) : NaN;
  return Number.isFinite(t) ? t - receivedAt : 0;
}

/** 남은 시간(ms) — 이 브라우저 시각에 시계 차를 더해 허브 시각으로 */
export function remainingMs(e: Pick<SessionEnds, 'endsAt' | 'skewMs'>, clientNow: number): number {
  return e.endsAt - (clientNow + e.skewMs);
}

export type ClockPhase = 'ok' | 'warn' | 'ended';

export function clockPhase(ms: number): ClockPhase {
  if (ms <= 0) return 'ended';
  return ms <= WARN_MS ? 'warn' : 'ok';
}

/** 끝이 쉬어서인가(사람 동작 1시간 없음 — 연장으로 늘어난다) · 절대 끝인가(로그인 + 24시간 — 다시 로그인) */
export function endKind(e: Pick<SessionEnds, 'idleEndsAt' | 'absoluteAt'>): 'idle' | 'absolute' {
  return e.idleEndsAt <= e.absoluteAt ? 'idle' : 'absolute';
}

/** 머리줄 숫자 옆 풀이(title) */
export function clockTitle(e: Pick<SessionEnds, 'idleEndsAt' | 'absoluteAt'>): string {
  const L = t().auth.clock;
  return endKind(e) === 'idle' ? L.titleIdle : L.titleAbsolute;
}

/** 끝 5분 전 창의 글 */
export function warnText(e: Pick<SessionEnds, 'idleEndsAt' | 'absoluteAt'>): string {
  const L = t().auth.clock;
  return endKind(e) === 'idle' ? L.warnIdle : L.warnAbsolute;
}
