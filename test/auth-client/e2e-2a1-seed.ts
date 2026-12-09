// 2a-1 실행 시험 씨앗(test/auth-client/e2e-2a1.ts 가 표를 만든 뒤 부른다) — 계정 하나(무작위 비밀번호 · TOTP 비밀).
// 값은 <WORK>/cred.json 에만 둔다(찍지 않는다). 부모가 DB_PATH · HUB_KEYS_DIR 를 임시 자리로 준다 — 라이브 자리면 멈춘다
// (src/db 는 이 파일을 싣는 순간 DB_PATH 를 연다 — 그래서 확인은 부모가 먼저 하고, 여기선 한 번 더 본다).
//   node --import tsx test/auth-client/e2e-2a1-seed.ts <WORK>
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createOrResetOwner, newUserId } from '../../src/auth/users';
import { hashPassword } from '../../src/auth/password';
import { seal, totpAad } from '../../src/auth/secret-box';
import { base32Encode, newTotpSecret } from '../../src/auth/totp';

const REPO = resolve(__dirname, '..', '..');
const WORK = process.argv[2];
const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
if (!WORK || !process.env.DB_PATH || !process.env.HUB_KEYS_DIR) throw new Error('WORK · DB_PATH · HUB_KEYS_DIR 를 주라');
if (same(process.env.DB_PATH, join(REPO, 'hub.db'))) throw new Error('DB_PATH 가 라이브 DB 다');
if (same(process.env.HUB_KEYS_DIR, join(REPO, '..', 'mcphub-keys'))) throw new Error('HUB_KEYS_DIR 가 라이브 키 폴더다');

(async () => {
  const login = 'e2eowner';
  const password = `e2e-${randomBytes(15).toString('base64url')}`;
  const secret = newTotpSecret();
  const id = newUserId();
  createOrResetOwner({ id, login, passwordHash: await hashPassword(password), totpBox: seal(secret, totpAad(id)), totpStep: 0 });
  writeFileSync(join(WORK, 'cred.json'), JSON.stringify({ login, password, secret: base32Encode(secret) }), { mode: 0o600 });
  console.log('seed ok — 계정 1(값은 cred.json · 찍지 않는다)');
})();
