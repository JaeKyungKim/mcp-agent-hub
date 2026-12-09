// 비밀번호 해시 — Node 내장 scrypt(사람 로그인 1단계 · docs/DESIGN-hub-auth.md 5 절 · 의존성 0).
//
// 저장 꼴: `scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>` — 인자를 함께 적어 두어 나중에 N 을 올려도 옛 해시를 읽는다.
// N = 2^15 · r = 8 · p = 1 · 키 32바이트 · 소금 16바이트(OWASP 권장 하한 N=2^17 은 이 PC 에서 한 번에 약 0.3초 — 로그인이 하루
// 몇 번인 허브에 2^15 로 약 0.08초). 비교는 상수 시간(timingSafeEqual). 비동기 scrypt 라 이벤트 루프를 막지 않는다.
// ⛔ 비밀번호 원문은 어디에도(로그 · 기록 · 응답) 남기지 않는다 — 이 파일은 받은 글자를 해시로만 바꾼다.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PageLang } from '../util/accept-language';

const N = 1 << 15;
const R = 8;
const P = 1;
const KEY_LEN = 32;
const SALT_LEN = 16;
/** 비밀번호 길이 — 하한은 NIST SP 800-63B 의 8 보다 조금 위 · 상한은 해시 비용 남용을 막는다 */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

function derive(password: string, salt: Buffer, n: number, r: number, p: number, len: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem = 128·N·r 의 두 배 — 기본 32MB 는 N=2^15·r=8 에 딱 걸린다
    scrypt(password, salt, len, { N: n, r, p, maxmem: 256 * n * r }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

// 최소 검사(11-03 소유자 "aaaaaaaaaaa 가 되는것 같던데 최소한의 밸리데이션") — NIST SP 800-63B 가 거절하라는 꼴만: 되풀이 · 이어진 글자 ·
// 흔한 낱말 · 맥락 낱말(ID · 허브 이름). 글자 종류 섞기(대문자 · 기호 필수)는 넣지 않는다(같은 지침이 권하지 않는다).
const MIN_DISTINCT = 4;
/** 키보드 줄 — 비밀번호(소문자)가 이 안의 한 토막(앞뒤 어느 쪽이든)이면 거절 */
const KEYBOARD_RUNS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'qwertyuiopasdfghjklzxcvbnm', '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p'];
/** 흔한 낱말 — 비밀번호에서 영문만 모은 것이 이것이면 거절(숫자 · 기호만 덧붙인 꼴 · 예: Password123!) */
const COMMON_WORDS = new Set(['password', 'passwd', 'pass', 'qwerty', 'admin', 'administrator', 'root', 'letmein', 'welcome', 'iloveyou', 'login', 'secret', 'test', 'user', 'owner', 'hub', 'mcp', 'mcphub', 'agenthub']);

/** 한 방향으로 한 칸씩 이어진 글자(abcd · 4321) */
function straightRun(chars: string[]): boolean {
  const d = chars[1].codePointAt(0)! - chars[0].codePointAt(0)!;
  if (d !== 1 && d !== -1) return false;
  return chars.every((c, i) => i === 0 || c.codePointAt(0)! - chars[i - 1].codePointAt(0)! === d);
}

/** 사유 글 — ko = 정본(첫 등록 화면 · 다시 정하기) · en = 첫 등록 화면을 영어로 열었을 때(Accept-Language) */
const PW_KO = {
  missing: '비밀번호가 없습니다',
  short: () => `비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다`,
  long: () => `비밀번호는 ${PASSWORD_MAX}자를 넘을 수 없습니다`,
  repeat: '같은 글자나 짧은 묶음을 되풀이한 비밀번호는 쓸 수 없습니다',
  run: '1234 · abcd · qwerty 처럼 이어진 글자로만 된 비밀번호는 쓸 수 없습니다',
  common: '흔한 낱말(password · admin · qwerty 등)에 숫자 · 기호만 붙인 비밀번호는 쓸 수 없습니다',
  hasId: 'ID 가 들어간 비밀번호는 쓸 수 없습니다',
};
const PW_TEXT: Record<PageLang, typeof PW_KO> = {
  ko: PW_KO,
  en: {
    missing: 'The password is missing',
    short: () => `The password must be at least ${PASSWORD_MIN} characters`,
    long: () => `The password cannot be longer than ${PASSWORD_MAX} characters`,
    repeat: 'A password that repeats the same character or a short pattern is not allowed',
    run: 'A password made only of sequential characters like 1234 · abcd · qwerty is not allowed',
    common: 'A common word (password · admin · qwerty, etc.) with only digits or symbols added is not allowed',
    hasId: 'A password that contains the ID is not allowed',
  },
};

/** 비밀번호 규칙 — 맞으면 null · 아니면 사유(lang = 사유 글의 언어 · 기본 한국어). login 을 주면 ID 가 든 것도 거절 */
export function passwordProblem(password: unknown, login?: string, lang: PageLang = 'ko'): string | null {
  const T = PW_TEXT[lang];
  if (typeof password !== 'string') return T.missing;
  const chars = [...password];
  if (chars.length < PASSWORD_MIN) return T.short();
  if (password.length > PASSWORD_MAX) return T.long();
  const lower = password.toLowerCase();
  if (new Set(chars).size < MIN_DISTINCT || /^(.+?)\1+$/su.test(password)) return T.repeat;
  if (straightRun([...lower]) || KEYBOARD_RUNS.some((r) => r.includes(lower) || [...r].reverse().join('').includes(lower)))
    return T.run;
  const letters = lower.replace(/[^a-z]/g, '');
  if (COMMON_WORDS.has(letters)) return T.common;
  const id = (login ?? '').trim().toLowerCase();
  const idLetters = id.replace(/[^a-z]/g, '');
  if ((id.length >= 3 && lower.includes(id)) || (idLetters.length >= 3 && letters === idLetters)) return T.hasId;
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await derive(password, salt, N, R, P, KEY_LEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** 맞으면 true · 틀리거나 저장 꼴이 이상하면 false(던지지 않는다) */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  if (![n, r, p].every((x) => Number.isInteger(x) && x > 0) || n > 1 << 20) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const want = Buffer.from(parts[5], 'base64');
  if (want.length === 0 || password.length > PASSWORD_MAX) return false;
  const got = await derive(password, salt, n, r, p, want.length);
  return timingSafeEqual(got, want);
}
