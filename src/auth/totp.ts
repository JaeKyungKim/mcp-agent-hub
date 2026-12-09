// TOTP — RFC 6238(HMAC-SHA1 · 30초 · 6자리) + base32(RFC 4648) · 사람 로그인 1단계(docs/DESIGN-hub-auth.md 5 절 · 의존성 0).
//
// ⛔ 같은 30초 칸의 숫자는 **두 번 받지 않는다**(RFC 6238 §5.2) — 받은 칸을 hub_users.totp_last_step 에 적고, 그 칸 이하는
//    거절한다(엿본 숫자를 같은 칸 안에 다시 내는 것을 막는다). 같은 칸에 두 PC 로 연달아 로그인하면 둘째는 다음 숫자를 기다린다
//    (docs/DESIGN-hub-auth.md 13 절).
// 시계 어긋남은 앞뒤 한 칸(±30초)까지 받는다 — 인증 앱 · 허브 PC 시계가 몇 초 어긋나는 흔한 경우.
// ⛔ 비밀(원문 · base32)은 로그 · 기록 · 응답에 싣지 않는다 — 등록 화면이 한 번 보여 주는 것만 예외(src/auth/setup.ts).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;
/** 받는 칸 — 앞뒤 한 칸 */
const SKEW_STEPS = 1;
/** 비밀 길이 — RFC 4226 권장 160비트 */
const SECRET_BYTES = 20;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** 공백 · 대시 · `=` 는 무시 · 소문자 허용 · 모르는 글자면 던진다 */
export function base32Decode(s: string): Buffer {
  const clean = s.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('base32 가 아닌 글자');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function newTotpSecret(): Buffer {
  return randomBytes(SECRET_BYTES);
}

/** RFC 4226 HOTP — counter 칸의 6자리 */
export function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', secret).update(msg).digest();
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export const totpStep = (nowMs: number): number => Math.floor(nowMs / 1000 / TOTP_PERIOD_S);

/**
 * 숫자를 확인한다 — 맞으면 **받은 칸**(hub_users.totp_last_step 에 적을 값) · 아니면 null.
 * lastStep 이하의 칸은 맞아도 거절한다(같은 칸 두 번 · 옛 칸).
 */
export function verifyTotp(secret: Buffer, code: unknown, nowMs: number, lastStep: number | null): number | null {
  if (typeof code !== 'string') return null;
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = totpStep(nowMs);
  for (let d = -SKEW_STEPS; d <= SKEW_STEPS; d++) {
    const step = now + d;
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(hotp(secret, step)), Buffer.from(c))) return step;
  }
  return null;
}

/** 인증 앱이 읽는 주소(QR 의 내용) — otpauth://totp/<발급자>:<ID>?secret=…&issuer=… */
export function otpauthUri(secret: Buffer, login: string, issuer = 'MCP Agent Hub'): string {
  const label = encodeURIComponent(`${issuer}:${login}`);
  const q = new URLSearchParams({
    secret: base32Encode(secret),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_S),
  });
  return `otpauth://totp/${label}?${q.toString()}`;
}
