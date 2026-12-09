// 비밀 상자 — TOTP 비밀을 키 파일로 암호화해 DB 에 둔다(10-30 R2 · docs/DESIGN-hub-auth.md 0-3 · 5 절).
//
// 왜: TOTP 비밀은 숫자를 맞춰 보려면 되돌려 읽어야 해서 해시로 못 둔다 → `hub.db` · 백업(`hub.db.pre-*`)에 평문으로 남는다.
// 키를 DB 밖(키 폴더 · src/auth/key-folder.ts)에 두면 DB · 백업만 새서는 못 읽는다. 허브 PC 를 통째로 가진 쪽은 못 막는다(설계의 전제).
// 꼴: `v1.<iv b64url>.<tag b64url>.<ct b64url>` — AES-256-GCM · iv 12바이트 · 덧붙인 자료(AAD) = 어느 칸의 비밀인지(`totp:<user id>`) —
// 다른 사람 행의 상자를 옮겨 붙이면 열리지 않는다.
// 키를 잃으면(파일 삭제 · 다른 PC 로 DB 만 옮김) 열 수 없다 → `box_key_missing` / `box_unreadable` → 다시 정하기 명령으로 TOTP 재등록
// (scripts/auth-reset.ts). ⛔ 열 때 키가 없다고 새 키를 만들지 않는다 — 옛 상자가 영영 안 열리는 것을 조용히 확정하게 된다.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readKeyFile, writeKeyFile } from './key-folder';
import { log } from '../util/log';
import { EV } from '../util/log-events';

export const BOX_KEY_FILE = 'totp-box.key';
const KEY_LEN = 32;

export class BoxError extends Error {
  constructor(readonly code: 'box_key_missing' | 'box_unreadable') {
    super(code === 'box_key_missing' ? 'TOTP 상자 키가 없습니다(키 폴더) — 다시 정하기로 TOTP 를 새로 등록하세요' : 'TOTP 상자를 열 수 없습니다(키가 다르거나 상자가 손상됨) — 다시 정하기로 TOTP 를 새로 등록하세요');
  }
}

function keyOrNull(env: NodeJS.ProcessEnv): Buffer | null {
  const raw = readKeyFile(BOX_KEY_FILE, env);
  if (!raw) return null;
  const k = Buffer.from(raw.toString('utf8').trim(), 'hex');
  if (k.length !== KEY_LEN) throw new BoxError('box_unreadable');
  return k;
}

/** 넣을 때만 키를 만든다(없으면) */
function keyForSeal(env: NodeJS.ProcessEnv): Buffer {
  const k = keyOrNull(env);
  if (k) return k;
  const fresh = randomBytes(KEY_LEN);
  writeKeyFile(BOX_KEY_FILE, fresh.toString('hex') + '\n', env);
  log(EV.auth.keyFileMade, { file: BOX_KEY_FILE });
  return fresh;
}

const b64u = (b: Buffer) => b.toString('base64url');

export function seal(plain: Buffer, aad: string, env: NodeJS.ProcessEnv = process.env): string {
  const key = keyForSeal(env);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return `v1.${b64u(iv)}.${b64u(c.getAuthTag())}.${b64u(ct)}`;
}

export function open(box: string, aad: string, env: NodeJS.ProcessEnv = process.env): Buffer {
  const key = keyOrNull(env);
  if (!key) throw new BoxError('box_key_missing');
  const parts = box.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new BoxError('box_unreadable');
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64url'));
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(Buffer.from(parts[2], 'base64url'));
    return Buffer.concat([d.update(Buffer.from(parts[3], 'base64url')), d.final()]);
  } catch {
    throw new BoxError('box_unreadable');
  }
}

/** TOTP 비밀의 덧붙인 자료 — 그 사람 행에만 맞는다 */
export const totpAad = (userId: string): string => `totp:${userId}`;
