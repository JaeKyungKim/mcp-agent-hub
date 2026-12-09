// 사람 로그인 2a-3 ③ — 셸 쓰기 강제(src/auth/shell-auth.ts gateShellWrite · principal.ts shellAuthOf · login-guide.ts · 리포트 #2484 · Q2).
// 지키는 것: 로그인 모드 session + 계정 ≥ 1 이면 다섯 경로(잡기 · 기다림 · 늘이기 · 풀기 · 이미지)가
//   스크립트 · 기기 토큰(묶인 주소) · 운영 토큰(허브 PC 직접 — 머리 x-hub-ops-token 또는 Bearer)만 받는다(맞는 큐레이터 키는 3단계 ② B 에서 걷음) ·
//   머리 없음 · 허브 꼴 아닌 Bearer = 401 login_required · 맞지 않는 허브 토큰 = 401 invalid_token(무인증으로 안 내린다) · 판정 실패 = 503 + Retry-After ·
//   거절도 shell_auth_daily 에 센다 · 본문 = 할 일 + helpUrl(ko · Accept-Language en 이면 한글 0) · 계정 0개 · off 모드 = 지금과 같다(기록만) ·
//   운영 토큰은 허브 PC 밖(LAN · 프록시 경유)이면 아니다.
// ⛔ 시험도 토큰 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-2a3shell-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { shellAuthOf } from '../src/auth/principal';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { newSecret, PREFIX } from '../src/auth/oauth/secret';
import { saveClient, startFamily } from '../src/auth/oauth/store';
import { OPS_HEADER, OPS_TOKEN_FILE, rotateOpsToken } from '../src/auth/ops-token';
import { localDate } from '../src/util/local-time';
import { createOrResetOwner, newUserId } from '../src/auth/users';

const LAN = '192.168.0.31';
const DEVICE_IP = '192.168.0.40';
const HANGUL = /[ㄱ-ㆎ가-힣]/;
/** 다섯 경로 — 문 뒤의 일(없는 머신 · 잠금 · 빈 본문)은 401 이 아닌 다른 답이다 */
const ROUTES: Array<{ route: string; method: 'GET' | 'POST' | 'DELETE'; url: string }> = [
  { route: 'wait', method: 'GET', url: '/machines/nobox/wait?claim=c1' },
  { route: 'claims', method: 'POST', url: '/machines/nobox/claims' },
  { route: 'extend', method: 'POST', url: '/machines/nobox/claims/c1/extend' },
  { route: 'release', method: 'DELETE', url: '/machines/nobox/claims/c1' },
  { route: 'images', method: 'POST', url: '/images' },
];

let sess: FastifyInstance;
let off: FastifyInstance;
let script = '';
let device = '';
let ops = '';
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const hit = (app: FastifyInstance, r: (typeof ROUTES)[number], headers: Record<string, string> = {}, ip = LAN) =>
  app.inject({ method: r.method, url: r.url, remoteAddress: ip, headers: { 'content-type': 'application/json', ...headers }, payload: r.method === 'GET' ? undefined : '{}' });
const countOf = (route: string, kind: string, ip = LAN): number =>
  (sqlite.prepare('SELECT requests FROM shell_auth_daily WHERE day = ? AND route = ? AND kind = ? AND ip = ?').pluck().get(localDate(new Date()), route, kind, ip) as number | undefined) ?? 0;

before(async () => {
  rotateOpsToken();
  ops = readFileSync(path.join(KEYS, OPS_TOKEN_FILE), 'utf8').trim();
  sess = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  off = await buildApiApp({ loginMode: 'off', hostPolicy: null });
  await sess.ready();
  await off.ready();
});

after(async () => {
  await sess?.close();
  await off?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('⭐ 2a-3 셸 쓰기 문', () => {
  test('⭐ 계정 0개 허브는 지금과 같다(D3 · Q1 — 기록만)', async () => {
    for (const r of ROUTES) assert.notEqual((await hit(sess, r)).statusCode, 401, r.route);
  });

  test('⭐ 계정이 생기면 머리 없음 = 401 login_required · 본문 = 할 일 · 머리 Bearer · no-store — 다섯 경로 · 거절도 센다', async () => {
    const ownerId = newUserId();
    createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
    const c = saveClient({ clientId: 'cl_2a3_shell', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip: LAN }, new Date());
    assert.ok(c);
    const s = createScriptToken({ familyId: startFamily({ userId: ownerId, clientId: c.clientId, ip: LAN }, new Date()).family.id, ip: LAN });
    assert.ok(s.ok);
    script = s.token;
    device = createDeviceToken({ userId: ownerId, name: 'srv', boundIp: DEVICE_IP }).token;
    for (const r of ROUTES) {
      const before = countOf(r.route, 'none');
      const res = await hit(sess, r);
      assert.equal(res.statusCode, 401, r.route);
      assert.equal(res.headers['www-authenticate'], 'Bearer', r.route);
      assert.equal(res.headers['cache-control'], 'no-store', r.route);
      const b = res.json() as Record<string, string>;
      assert.equal(b.error, 'login_required', r.route);
      assert.equal(b.helpUrl, '/help/login', r.route);
      for (const must of ['issue_script_token', '~/.claude/hub-script-token', 'Authorization: Bearer', 'mcphub-device-token', '--oauth', '/mcp'])
        assert.ok(b.message.includes(must), `${r.route}: 본문에 ${must}`);
      assert.equal(countOf(r.route, 'none'), before + 1, `${r.route}: 거절도 shell_auth_daily 에 센다`);
    }
  });

  test('⭐ 받는 것 — 스크립트 토큰 · 기기 토큰(묶인 주소) · 운영 토큰(허브 PC 직접 · 머리 둘 다)', async () => {
    for (const r of ROUTES) {
      assert.notEqual((await hit(sess, r, bearer(script))).statusCode, 401, `${r.route}: 스크립트 토큰`);
      assert.notEqual((await hit(sess, r, bearer(device), DEVICE_IP)).statusCode, 401, `${r.route}: 기기 토큰`);
      assert.notEqual((await hit(sess, r, { [OPS_HEADER]: ops }, '127.0.0.1')).statusCode, 401, `${r.route}: 운영 토큰 머리`);
      assert.notEqual((await hit(sess, r, bearer(ops), '127.0.0.1')).statusCode, 401, `${r.route}: 운영 토큰 Bearer`);
    }
    assert.equal(countOf('claims', 'ops', '127.0.0.1'), 2, '운영 토큰은 ops 갈래로 센다');
  });

  test('⭐ 거절 — 허브 꼴 아닌 Bearer · 맞지 않는 허브 토큰(invalid_token) · 묶인 주소 밖 기기 토큰 · 허브 PC 밖의 운영 토큰', async () => {
    for (const r of ROUTES) {
      const other = await hit(sess, r, bearer('curator-key-value'));
      assert.equal(other.statusCode, 401, `${r.route}: other`);
      assert.equal(other.json().error, 'login_required');
      const unknown = await hit(sess, r, bearer(newSecret(PREFIX.script)));
      assert.equal(unknown.statusCode, 401, `${r.route}: 모르는 스크립트 토큰`);
      assert.equal(unknown.json().error, 'invalid_token');
      assert.ok((unknown.json() as Record<string, string>).message.includes('issue_script_token'));
      assert.equal((await hit(sess, r, bearer(device), LAN)).json().error, 'invalid_token', `${r.route}: 다른 주소의 기기 토큰`);
      assert.equal((await hit(sess, r, { [OPS_HEADER]: ops }, LAN)).statusCode, 401, `${r.route}: LAN 의 운영 토큰 머리`);
      assert.equal((await hit(sess, r, bearer(ops), LAN)).statusCode, 401, `${r.route}: LAN 의 운영 토큰 Bearer`);
      assert.equal((await hit(sess, r, { [OPS_HEADER]: ops, 'x-forwarded-for': LAN }, '127.0.0.1')).statusCode, 401, `${r.route}: 프록시 경유 운영 토큰`);
    }
    assert.deepEqual(shellAuthOf({ headers: { [OPS_HEADER]: ops }, socket: { remoteAddress: '127.0.0.1' } }), { kind: 'ops' });
    assert.deepEqual(shellAuthOf({ headers: { [OPS_HEADER]: ops }, socket: { remoteAddress: LAN } }), { kind: 'none' });
    assert.deepEqual(shellAuthOf({ headers: { [OPS_HEADER]: 'x'.repeat(43) }, socket: { remoteAddress: '127.0.0.1' } }), { kind: 'none' });
  });

  // 11-23 사람 로그인 3단계 ② B — 맞는 큐레이터 키(HUB_TOKEN)를 받던 길을 걷었다(계획 #2584 Q2 · 허브는 HUB_TOKEN 을 읽지 않는다)
  test('옛 큐레이터 키 — HUB_TOKEN 이 켜져 있고 그 키를 실어도 401(로그인한 기기의 토큰만)', async () => {
    process.env.HUB_TOKEN = 'acl-curator';
    try {
      for (const r of ROUTES) {
        const res = await hit(sess, r, bearer('acl-curator'));
        assert.equal(res.statusCode, 401, `${r.route}: 맞는 옛 큐레이터 키도 401`);
        assert.equal(res.json().error, 'login_required', r.route);
      }
    } finally {
      delete process.env.HUB_TOKEN;
    }
  });

  test('판정 실패(DB) = 503 + Retry-After — 401 이 아니다(늘이기 4xx 면 감싸기가 명령을 죽인다)', async () => {
    // 표가 없으면 verifyScriptToken 은 unknown(배포 창 — 설계) → 칸 이름을 바꿔 진짜 DB 예외를 낸다
    sqlite.exec('ALTER TABLE script_tokens RENAME COLUMN hash TO hash_gone');
    try {
      const res = await hit(sess, ROUTES[2], bearer(newSecret(PREFIX.script)));
      assert.equal(res.statusCode, 503);
      assert.equal(res.headers['retry-after'], '5');
      assert.equal(res.json().error, 'auth_unavailable');
    } finally {
      sqlite.exec('ALTER TABLE script_tokens RENAME COLUMN hash_gone TO hash');
    }
  });

  test('Accept-Language en — 본문에 한글 0', async () => {
    for (const [h, err] of [[{}, 'login_required'], [bearer(newSecret(PREFIX.script)), 'invalid_token']] as const) {
      const b = (await hit(sess, ROUTES[1], { ...h, 'accept-language': 'en' })).json() as Record<string, string>;
      assert.equal(b.error, err);
      assert.ok(!HANGUL.test(b.message), b.message);
      assert.ok(b.message.includes('issue_script_token'));
    }
  });

  test('로그인 모드 off 엔 문이 없다(기록만 — 루프백 · 시험 허브)', async () => {
    for (const r of ROUTES) assert.notEqual((await hit(off, r)).statusCode, 401, r.route);
  });
});
