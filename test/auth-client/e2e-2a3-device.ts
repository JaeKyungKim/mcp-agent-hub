// 2a-3 실행 시험의 기기 토큰(test/auth-client/e2e-2a3.ts 가 부른다) — 짝짓기 화면을 밟지 않고 격리 DB 에 기기 토큰 하나(그 주소에 묶임).
// 값은 <파일>(가짜 HOME 의 ~/.claude/mcphub-device-token · 0600)에만 둔다(찍지 않는다). 부모가 DB_PATH · HUB_KEYS_DIR 를 임시 자리로 준다 — 라이브 자리면 멈춘다
// (src/db 는 이 파일을 싣는 순간 DB_PATH 를 연다 — 그래서 확인은 부모가 먼저 하고, 여기선 한 번 더 본다 · e2e-2a1-seed.ts 와 같은 결).
//   node --import tsx test/auth-client/e2e-2a3-device.ts <토큰 파일> <묶을 주소>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sqlite } from '../../src/db';
import { createDeviceToken } from '../../src/auth/oauth/devices';

const REPO = resolve(__dirname, '..', '..');
const FILE = process.argv[2];
const BOUND = process.argv[3];
const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
if (!FILE || !BOUND || !process.env.DB_PATH || !process.env.HUB_KEYS_DIR) throw new Error('<토큰 파일> <주소> · DB_PATH · HUB_KEYS_DIR 를 주라');
if (same(process.env.DB_PATH, join(REPO, 'hub.db'))) throw new Error('DB_PATH 가 라이브 DB 다');
if (same(process.env.HUB_KEYS_DIR, join(REPO, '..', 'mcphub-keys'))) throw new Error('HUB_KEYS_DIR 가 라이브 키 폴더다');

const owner = sqlite.prepare('SELECT id FROM hub_users LIMIT 1').pluck().get() as string | undefined;
if (!owner) throw new Error('계정이 없다 — 씨앗 먼저');
const d = createDeviceToken({ userId: owner, name: 'e2e-2a3-box', boundIp: BOUND });
mkdirSync(dirname(FILE), { recursive: true });
writeFileSync(FILE, d.token, { mode: 0o600 });
console.log(`device ok — ${d.row.id}(값은 파일 · 찍지 않는다)`);
