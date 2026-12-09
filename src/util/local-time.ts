// 메시지 시각 — 정본은 ISO+Z(UTC) 그대로 두고, **읽는 사람용 칸**(허브 현지 시각 · 오프셋 포함)을 덧붙인다.
//
// 왜(2026-10-10 · team_a 에이전트 요청 ⑥): "메시지 시각이 UTC(…Z)라 KST 로 쓰는 우리 규약과 매번 머릿속으로
// 바꿔야 한다". `created_at` 을 바꾸면 그 값을 비교·정렬하던 스크립트가 조용히 틀어지므로 건드리지 않는다.
// 오프셋을 문자열에 싣기 때문에(`+09:00`) 다른 시간대에 허브를 두어도 뜻이 갈리지 않는다 — "KST" 를 소스에 얼리지 않는다.

// SQLite "YYYY-MM-DD HH:MM:SS" (UTC, Z 없음) → ISO 8601 + Z 정규화.
// 신규 메시지는 이미 ISO+Z로 저장되지만, 외부 유입/구 데이터 방어용.
// 정본 하나(리포트 #2211 §05 · 묶음 G3) — REST 전역 훅(src/api/helpers.ts normalizeTimestamps) · 엔트리 시각(src/entries/fold.ts
// entryTime) · MCP 메시지 시각이 같이 쓴다(셋이 같은 정규식을 손으로 베꼈다).
const SQLITE_TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
export function normalizeTs(value: string): string;
export function normalizeTs(value: string | null): string | null;
export function normalizeTs(value: string | null): string | null {
  if (!value) return value;
  return SQLITE_TS_RE.test(value) ? value.replace(' ', 'T') + 'Z' : value;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 허브 현지 날짜 `YYYY-MM-DD`(그 순간 허브 프로세스 시간대 · 로그 줄 머리와 같은 시계) — 정본 하나(리포트 #2211 §05 · 묶음 G3).
 * 엔트리 접기(달 서랍의 since) · Flow 하루 · 리포트 보류의 다시 볼 날 · 인증 갈래별 세션 수(mcp_auth_daily)가 같이 쓴다.
 */
export function localDate(at: number | Date = Date.now()): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `YYYY-MM-DD` 가 달력에 있는 날인가 — 정본 하나(리포트 #2211 머신-7 · 리포트-7 · 11-14). 꼴만 보고 Date 에 넣으면 2026-13-01 ·
 * 2026-02-30 이 조용히 다음 날로 굴러간다(머신 기간 이력은 2027-01-01 로 · 기술 검토일은 문자열 비교라 "2026/10/30" 이 영영 "지남"이
 * 안 됐다). 리포트 보류의 다시 볼 날 · 머신 기간 이력(+ 운영 집계 스크립트) · 기술 검토일이 같이 쓴다. 시간대와 무관하다(UTC 칸으로 본다).
 */
export function isDay(s: string): boolean {
  const m = DAY_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const t = new Date(Date.UTC(y, mo, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo && t.getUTCDate() === d;
}

/** `YYYY-MM-DD` → 허브 현지 그날 자정(ms) · 꼴이 틀리거나 달력에 없는 날이면 null(조용히 다른 날로 바꾸지 않는다). */
export function localDayStartMs(s: string): number | null {
  const m = DAY_RE.exec(s);
  if (!m || !isDay(s)) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

/** 그 순간 허브 프로세스 시간대의 UTC 오프셋 — `+09:00` 꼴. */
export function utcOffset(ms: number = Date.now()): string {
  const off = -new Date(ms).getTimezoneOffset(); // UTC 보다 동쪽이면 +
  const abs = Math.abs(off);
  return `${off >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** ISO(+Z) → 같은 순간의 허브 현지 시각 ISO(오프셋 포함). 못 읽으면 null(지어내지 않는다). */
export function localIso(iso: string | null): string | null {
  const s = normalizeTs(iso);
  if (!s) return null;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  const off = -new Date(ms).getTimezoneOffset();
  return new Date(ms + off * 60_000).toISOString().replace('Z', utcOffset(ms));
}
