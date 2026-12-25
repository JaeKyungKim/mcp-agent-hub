// 사람 로그인 3단계 ② — 읽기 셋 강제(src/auth/read-auth.ts gateRead · login-guide.ts readLoginRequiredBody · 계획 리포트 #2584 03 절 ·
//   11-23 막는 날 · 다른 팀 알림 #10414 · #10415).
// 지키는 것: 로그인 모드 session + 계정 ≥ 1 이면 세 경로(inbox · GET /machines · GET /machines/:name)가
//   스크립트 · 기기 토큰(묶인 주소) · 운영 토큰(허브 PC 직접 — 머리 x-hub-ops-token 또는 Bearer) · 대시보드 세션만 받는다 ·
//   머신 읽기 둘은 + 허브 PC 직접(머리 없음 — 잠금 확인 · 배포 · 예행 기동의 운영 예외) · inbox 는 허브 PC 직접도 토큰이 있어야 ·
//   머리 없음 · 허브 꼴 아닌 Bearer = 401 login_required · 맞지 않는 허브 토큰 = 401 invalid_token(무인증으로 안 내린다) · 판정 실패 = 503 + Retry-After ·
//   거절도 센다(read_auth_daily — 막힌 쪽이 줄어드는지를 같은 표로 본다) · 본문 = 할 일 + helpUrl(ko · Accept-Language en 이면 한글 0) ·
//   머리 없는 401 = 막힌 연결 알림(같은 (주소 · 클라이언트) 하루 한 번 · 글 = 읽기 경로) · 로그인한 토큰으로 다시 오면 풀림 ·
//   계정 0개 · off 모드 = 지금과 같다(세기만).
// ⛔ 시험도 토큰 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-s3gate-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createDeviceToken } from '../src/auth/oauth/devices';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { newSecret, PREFIX } from '../src/auth/oauth/secret';
import { saveClient, startFamily, type ReadRoute } from '../src/auth/oauth/store';
import { processImage, storeImage } from '../src/api/routes/images';
import { createBoard, createCard } from '../src/kanban/store';
import { OPS_HEADER, OPS_TOKEN_FILE, rotateOpsToken } from '../src/auth/ops-token';
import { flushReadAuth, READ_ACCEPTS, resetReadAuthForTest } from '../src/auth/read-auth';
import { resetBlockedForTest } from '../src/auth/blocked-notice';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { localDate } from '../src/util/local-time';
import { joinMachine } from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { makeToolHarness } from './helpers';

const LAN = '192.168.0.71';
const DEVICE_IP = '192.168.0.72';
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const A = 's3g-p-a';
/** 있는 대상(문을 지나면 200) · card_image 의 주소는 before 가 카드를 만들고 채운다 */
const ROUTES: Array<{ route: ReadRoute; url: string }> = [
  { route: 'inbox', url: `/agents/${A}/inbox` },
  { route: 'machines', url: '/machines' },
  { route: 'machine', url: '/machines/gatebox' },
  { route: 'card_image', url: '' },
];

let sess: FastifyInstance;
let off: FastifyInstance;
let ownerId = '';
let script = '';
let device = '';
let ops = '';
let cookieToken = '';
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const hit = (app: FastifyInstance, r: (typeof ROUTES)[number], headers: Record<string, string> = {}, ip = LAN) =>
  app.inject({ method: 'GET', url: r.url, remoteAddress: ip, headers });
const countOf = (route: string, kind: string, ip = LAN): number => {
  flushReadAuth();
  return (sqlite.prepare('SELECT requests FROM read_auth_daily WHERE day = ? AND route = ? AND kind = ? AND ip = ?').pluck().get(localDate(new Date()), route, kind, ip) as number | undefined) ?? 0;
};
const blocked = () =>
  sqlite.prepare("SELECT target_ref ref, text, resolved_at resolvedAt FROM hub_notices WHERE kind = 'blocked_conn' ORDER BY created_at, id").all() as Array<{ ref: string; text: string; resolvedAt: string | null }>;

before(async () => {
  rotateOpsToken();
  ops = readFileSync(path.join(KEYS, OPS_TOKEN_FILE), 'utf8').trim();
  const { call } = makeToolHarness([registerRegisterAgent]);
  await call('register_agent', { workspace: 's3g', project: 'p', laptop: 'a' });
  assert.ok(joinMachine({ agentId: A, fingerprint: 'f'.repeat(64), name: 'gatebox' }).ok, '셋업: 머신 등록');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const p = await processImage(png);
  assert.ok(p.ok, '셋업: 이미지');
  storeImage(p.img, {});
  const board = createBoard({ ws: 's3g', actor: { kind: 'user', id: 'user' }, via: 'dashboard', name: 'gate' });
  assert.ok(board.ok, '셋업: 보드');
  const made = createCard({ ws: 's3g', board: board.board.id, actor: { kind: 'user', id: 'user' }, via: 'dashboard', title: 't', why: 'w', images: [{ image_id: p.img.id }] });
  assert.ok(made.ok, '셋업: 카드');
  ROUTES[3].url = made.card.images[0].path;
  sess = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  off = await buildApiApp({ loginMode: 'off', hostPolicy: null });
  await sess.ready();
  await off.ready();
});

after(async () => {
  resetReadAuthForTest();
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

/** 첫 계정과 로그인한 갈래들 — 한 번만. 시험 하나만 골라 돌려도(돌연변이 실행기) 계정이 있는 허브를 본다 */
function signIn(): void {
  if (ownerId) return;
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  const c = saveClient({ clientId: 'cl_s3_gate', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip: LAN }, new Date());
  assert.ok(c);
  const s = createScriptToken({ familyId: startFamily({ userId: ownerId, clientId: c.clientId, ip: LAN }, new Date()).family.id, ip: LAN });
  assert.ok(s.ok);
  script = s.token;
  device = createDeviceToken({ userId: ownerId, name: 'srv', boundIp: DEVICE_IP }).token;
  cookieToken = createSession(ownerId, LAN, 'ua').token;
}

describe('⭐ 3단계 ② 읽기 셋 문', () => {
  test('⭐ 계정 0개 허브는 지금과 같다(D3 — 세기만)', async () => {
    for (const r of ROUTES) assert.equal((await hit(sess, r)).statusCode, 200, r.route);
  });

  test('⭐ 계정이 생기면 머리 없음 = 401 login_required · 본문 = 할 일 · 머리 Bearer · no-store — 모든 경로 · 거절도 센다', async () => {
    signIn();
    for (const r of ROUTES) {
      const before = countOf(r.route, 'none');
      const res = await hit(sess, r);
      assert.equal(res.statusCode, 401, r.route);
      assert.equal(res.headers['www-authenticate'], 'Bearer', r.route);
      assert.equal(res.headers['cache-control'], 'no-store', r.route);
      const b = res.json() as Record<string, string>;
      assert.equal(b.error, 'login_required', r.route);
      assert.equal(b.helpUrl, '/help/login', r.route);
      for (const must of ['inbox', 'issue_script_token', '~/.claude/hub-script-token', 'Authorization: Bearer', 'mcphub-device-token', 'wait-inbox.sh', '--oauth', '/mcp'])
        assert.ok(b.message.includes(must), `${r.route}: 본문에 ${must}`);
      assert.equal(countOf(r.route, 'none'), before + 1, `${r.route}: 거절도 read_auth_daily 에 센다`);
    }
  });

  test('⭐ 받는 것 — 스크립트 토큰 · 기기 토큰(묶인 주소) · 운영 토큰(허브 PC 직접 · 머리 둘 다) · 대시보드 세션', async () => {
    signIn();
    for (const r of ROUTES) {
      assert.equal((await hit(sess, r, bearer(script))).statusCode, 200, `${r.route}: 스크립트 토큰`);
      assert.equal((await hit(sess, r, bearer(device), DEVICE_IP)).statusCode, 200, `${r.route}: 기기 토큰`);
      assert.equal((await hit(sess, r, { [OPS_HEADER]: ops }, '127.0.0.1')).statusCode, 200, `${r.route}: 운영 토큰 머리`);
      assert.equal((await hit(sess, r, bearer(ops), '127.0.0.1')).statusCode, 200, `${r.route}: 운영 토큰 Bearer`);
      assert.equal((await hit(sess, r, { cookie: `${SESSION_COOKIE}=${cookieToken}` })).statusCode, 200, `${r.route}: 대시보드 세션`);
    }
    const m = await hit(sess, ROUTES[1], bearer(script));
    assert.ok(Array.isArray((m.json() as { machines: unknown[] }).machines), '문을 지나면 본문은 그대로');
  });

  test('⭐ 허브 PC 직접(머리 없음) = 머신 읽기 둘만 운영 예외 · inbox 는 401 · 프록시 표시가 있으면 허브 PC 가 아니다', async () => {
    assert.deepEqual([...READ_ACCEPTS.inbox].sort(), ['device', 'ops', 'script', 'session'], 'inbox 가 받는 갈래');
    assert.equal((await hit(sess, ROUTES[0], {}, '127.0.0.1')).statusCode, 401, 'inbox: 허브 PC 직접도 토큰이 있어야');
    assert.equal((await hit(sess, ROUTES[3], {}, '127.0.0.1')).statusCode, 401, '카드 이미지: 허브 PC 직접도 토큰이 있어야');
    for (const r of ROUTES.filter((x) => x.route === 'machines' || x.route === 'machine')) {
      assert.equal((await hit(sess, r, {}, '127.0.0.1')).statusCode, 200, `${r.route}: 허브 PC 직접 = 잠금 확인 · 배포의 운영 예외`);
      assert.equal((await hit(sess, r, { 'x-forwarded-for': LAN }, '127.0.0.1')).statusCode, 401, `${r.route}: 프록시 경유(대시보드 5173 · 터널)는 허브 PC 직접이 아니다`);
    }
    assert.equal(countOf('machines', 'hub_pc', '127.0.0.1') >= 1, true, 'hub_pc 갈래로 센다');
  });

  test('⭐ 거절 — 허브 꼴 아닌 Bearer · 맞지 않는 허브 토큰(invalid_token) · 묶인 주소 밖 기기 토큰 · 허브 PC 밖의 운영 토큰 · 모르는 쿠키', async () => {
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
      assert.equal((await hit(sess, r, { cookie: `${SESSION_COOKIE}=${'x'.repeat(43)}` })).statusCode, 401, `${r.route}: 모르는 쿠키`);
    }
  });

  test('없는 대상은 문을 지난 뒤 404(문이 먼저) — 토큰 없으면 401', async () => {
    assert.equal((await sess.inject({ method: 'GET', url: '/agents/no-such-agent/inbox', remoteAddress: LAN, headers: bearer(script) })).statusCode, 404);
    assert.equal((await sess.inject({ method: 'GET', url: '/machines/no-such-box', remoteAddress: LAN, headers: bearer(script) })).statusCode, 404);
    assert.equal((await sess.inject({ method: 'GET', url: '/agents/no-such-agent/inbox', remoteAddress: LAN })).statusCode, 401, '없는 ID 인지 토큰 없이 알 수 없다');
  });

  test('⭐ 머리 없는 401 = 막힌 연결 알림(글 = 읽기 경로 · 같은 (주소 · 클라이언트) 하루 한 번) · 로그인한 토큰으로 오면 풀림', async () => {
    sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
    resetBlockedForTest();
    const ip = '192.168.0.81';
    const ua = { 'user-agent': 'curl/8.4.0' };
    for (let i = 0; i < 3; i++) assert.equal((await hit(sess, ROUTES[0], ua, ip)).statusCode, 401);
    let open = blocked();
    assert.equal(open.length, 1, '같은 (주소 · 클라이언트)는 하루 한 번');
    assert.ok(open[0].ref.startsWith(`${ip} `), '대상 = 주소 · 클라이언트');
    assert.ok(open[0].text.includes('읽기 inbox'), `글에 읽기 경로: ${open[0].text}`);
    assert.equal(open[0].resolvedAt, null);
    // 허브 꼴 아닌 Bearer · 틀린 토큰은 알림을 열지 않는다(로그인 중이거나 다른 길 — 셸 쓰기와 같다)
    await hit(sess, ROUTES[1], { ...ua, ...bearer('curator-key-value') }, '192.168.0.82');
    await hit(sess, ROUTES[1], { ...ua, ...bearer(newSecret(PREFIX.script)) }, '192.168.0.83');
    assert.equal(blocked().length, 1, 'none 만 알림');
    // 같은 주소 · 같은 클라이언트가 스크립트 토큰으로 오면 풀림(그 주소에서 받은 토큰)
    const c = saveClient({ clientId: 'cl_s3_gate_2', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip }, new Date());
    assert.ok(c);
    const s2 = createScriptToken({ familyId: startFamily({ userId: ownerId, clientId: c.clientId, ip }, new Date()).family.id, ip });
    assert.ok(s2.ok);
    assert.equal((await hit(sess, ROUTES[0], { ...ua, ...bearer(s2.token) }, ip)).statusCode, 200);
    open = blocked();
    assert.notEqual(open[0].resolvedAt, null, '로그인한 토큰으로 다시 오면 풀린다');
  });

  test('판정 실패(DB) = 503 + Retry-After — 401 이 아니다(대기 루프가 로그인 끝으로 읽지 않게)', async () => {
    sqlite.exec('ALTER TABLE script_tokens RENAME COLUMN hash TO hash_gone');
    const realErr = process.stderr.write.bind(process.stderr);
    process.stderr.write = (() => true) as typeof process.stderr.write; // 예상한 error 줄(auth.read_auth_failed)
    try {
      for (const r of ROUTES) {
        const res = await hit(sess, r, bearer(newSecret(PREFIX.script)));
        assert.equal(res.statusCode, 503, r.route);
        assert.equal(res.headers['retry-after'], '5', r.route);
        assert.equal(res.json().error, 'auth_unavailable', r.route);
      }
    } finally {
      process.stderr.write = realErr;
      sqlite.exec('ALTER TABLE script_tokens RENAME COLUMN hash_gone TO hash');
    }
  });

  test('Accept-Language en — 본문에 한글 0', async () => {
    for (const [h, err] of [[{}, 'login_required'], [bearer(newSecret(PREFIX.script)), 'invalid_token']] as const) {
      const b = (await hit(sess, ROUTES[0], { ...h, 'accept-language': 'en' })).json() as Record<string, string>;
      assert.equal(b.error, err);
      assert.ok(!HANGUL.test(b.message), b.message);
      assert.ok(b.message.includes('issue_script_token'));
    }
  });

  test('로그인 모드 off 엔 문이 없다(세기만 — 루프백 · 시험 허브)', async () => {
    signIn();
    for (const r of ROUTES) assert.equal((await hit(off, r)).statusCode, 200, r.route);
  });
});
