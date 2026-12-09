// 사람 로그인 2a-3 ④ — 막힌 연결 알림(src/auth/blocked-notice.ts · notices.ts · mcp-gate.ts · shell-auth.ts · index.ts · 리포트 #2484 05b 빈칸 ② · Q3 · Q9 · 메인 ① ②).
// 지키는 것: 머리도 토큰도 없는 /mcp · 토큰 없는 셸 쓰기만 알림(X-Hub-Auth 401 · 틀린 토큰 401 은 아니다) · (주소 · 클라이언트) 하루 첫 번만 —
//   401 이 쏟아져도 raiseNotice(DB 쓰기) 한 번 · 클라이언트 = initialize clientInfo.name › User-Agent · 하루 상한(주소마다 5) · severity high ·
//   에이전트에게 안 싣는다(11-24 소유자 "네, 표대로" · notices.ts DELIVER_RULE none — 로그인한 세션에도) · 받을 세션이 없어도 경고판엔 열린 채 · 글 = 300자 · 주소 끝자리만 · en 한글 0 ·
//   묶은 글(noticeBlock)은 같은 주소 둘 이상이면 주소마다 한 줄(Q9) · 그 (주소 · 클라이언트)가 로그인한 갈래로 붙으면 풀린다(열린 줄이 있을 때만 쓴다) · 다음 날 다시 한 번.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { Request, Response } from 'express';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-blocked-keys-'));
process.env.HUB_KEYS_DIR = KEYS;
delete process.env.HUB_TOKEN;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { AUTH_START_HEADER, gateMcp } from '../src/auth/mcp-gate';
import { blockedRaiseCount, noteBlockedConnection, resetBlockedForTest, resolveBlockedConnection, BLOCKED_PER_IP_DAY } from '../src/auth/blocked-notice';
import { noticeBlock, noticesToDeliver, NOTICE_TEXT_MAX, openNotices, type HubNotice } from '../src/auth/notices';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import { saveClient, startFamily } from '../src/auth/oauth/store';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { setHubLangForTest } from '../src/i18n/lang';
import type { SessionAuth } from '../src/mcp/session-auth';

const LAN = '192.168.0.31';
const LAN2 = '192.168.0.77';
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const init = (name: string) => ({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name, version: '1' } } });

type FakeRes = { code: number; body: unknown; status(c: number): FakeRes; set(): FakeRes; json(b: unknown): FakeRes };
const fakeRes = (): FakeRes => {
  const r: FakeRes = {
    code: 0,
    body: null,
    status(c) {
      r.code = c;
      return r;
    },
    set() {
      return r;
    },
    json(b) {
      r.body = b;
      return r;
    },
  };
  return r;
};
/** /mcp 문 한 번 — 401 이면 그 상태 */
const gate = (o: { ip?: string; method?: string; body?: unknown; ua?: string; headers?: Record<string, string> }, now = new Date()): number => {
  const res = fakeRes();
  const req = {
    method: o.method ?? 'POST',
    body: o.body,
    socket: { remoteAddress: o.ip ?? LAN },
    headers: { ...(o.ua ? { 'user-agent': o.ua } : {}), ...(o.headers ?? {}) },
  } as unknown as Request;
  const auth = gateMcp(req, res as unknown as Response, 'session', 'https://hub.example:4000', now);
  return auth ? 200 : res.code;
};
const rows = (): HubNotice[] => sqlite.prepare("SELECT * FROM hub_notices WHERE kind = 'blocked_conn' ORDER BY created_at, id").all().map((r) => {
  const x = r as Record<string, string | null>;
  return { id: x.id, kind: x.kind, targetKind: x.target_kind, targetRef: x.target_ref, severity: x.severity, text: x.text, createdAt: x.created_at, resolvedAt: x.resolved_at, ackedAt: x.acked_at, ackedBy: x.acked_by } as HubNotice;
});
const session = (kind: SessionAuth['kind']): SessionAuth => ({ kind, ip: LAN2 });

let app: FastifyInstance;
let script = '';

before(async () => {
  const ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  const c = saveClient({ clientId: 'cl_blocked', clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip: LAN }, new Date());
  assert.ok(c);
  const s = createScriptToken({ familyId: startFamily({ userId: ownerId, clientId: c.clientId, ip: LAN }, new Date()).family.id, ip: LAN });
  assert.ok(s.ok);
  script = s.token;
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
});

beforeEach(() => {
  sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
  resetBlockedForTest();
});

after(async () => {
  await app?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('⭐ 막힌 연결 알림 — 언제 · 몇 번', () => {
  test('⭐ 머리 없는 /mcp 401 = 알림 하나(high · 대상 conn = 주소 + clientInfo 이름) — 같은 (주소 · 클라이언트) 401 ×50 이어도 DB 쓰기 한 번', () => {
    assert.equal(gate({ body: init('script-a') }), 401);
    for (let i = 0; i < 50; i++) assert.equal(gate({ body: init('script-a') }), 401);
    const r = rows();
    assert.equal(r.length, 1);
    assert.equal(r[0].severity, 'high', 'high 여야 머리 띠 · 탭 배지에 센다(/auth/attention · 에이전트에겐 종류 규칙으로 안 싣는다)');
    assert.equal(r[0].targetKind, 'conn');
    assert.equal(r[0].targetRef, `${LAN} script-a`);
    assert.equal(blockedRaiseCount(), 1, 'raiseNotice 는 하루 첫 번 한 번만(메모리에서 먼저 거른다)');
  });

  test('다른 클라이언트 = 따로 · GET(본문 없음)은 User-Agent · 둘 다 없으면 ?', () => {
    gate({ body: init('script-a') });
    gate({ body: init('script-b') });
    gate({ method: 'GET', ua: 'python-urllib/3.12' });
    gate({ method: 'DELETE' });
    assert.deepEqual(rows().map((r) => r.targetRef).sort(), [`${LAN} ?`, `${LAN} script-a`, `${LAN} python-urllib/3.12`, `${LAN} script-b`].sort());
  });

  test('⭐ X-Hub-Auth: oauth 401 · 틀린 토큰 401 은 알림이 아니다(로그인 중 · 다른 알림 몫)', () => {
    assert.equal(gate({ body: init('claude-code'), headers: { [AUTH_START_HEADER]: 'oauth' } }), 401);
    assert.equal(gate({ body: init('claude-code'), headers: { authorization: 'Bearer hubat_' + 'C'.repeat(43) } }), 401);
    assert.equal(rows().length, 0);
  });

  test('하루 상한 — 한 주소 클라이언트 5(다른 주소는 따로 · 전체 200) · 다음 날은 다시', () => {
    for (let i = 0; i < BLOCKED_PER_IP_DAY + 3; i++) gate({ body: init(`s${i}`) });
    assert.equal(rows().length, BLOCKED_PER_IP_DAY);
    gate({ body: init('other-ip'), ip: LAN2 });
    assert.equal(rows().length, BLOCKED_PER_IP_DAY + 1, '다른 주소는 따로 센다');
    sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
    gate({ body: init('s0') }, new Date(Date.now() + 26 * 3600_000));
    assert.equal(rows().length, 1, '다음 날 첫 번');
  });

  test('열린 채 다음 날 — 같은 (주소 · 클라이언트)는 줄이 늘지 않는다(부분 UNIQUE) · 사람이 확인했으면 새 줄', () => {
    gate({ body: init('script-a') });
    gate({ body: init('script-a') }, new Date(Date.now() + 26 * 3600_000));
    assert.equal(rows().length, 1);
    sqlite.exec("UPDATE hub_notices SET acked_at = '2026-01-01T00:00:00.000Z' WHERE kind = 'blocked_conn'");
    gate({ body: init('script-a') }, new Date(Date.now() + 52 * 3600_000));
    assert.equal(rows().length, 2);
  });
});

describe('⭐ 글 · 싣기', () => {
  test('⭐ 글 = 300자 안(가장 긴 꼴 — 이름 60 · .255 · 셸 release) · 주소 끝자리만 · 할 일(/mcp · issue_script_token) · en 한글 0', () => {
    for (const lang of ['ko', 'en'] as const) {
      const restore = setHubLangForTest(lang);
      try {
        resetBlockedForTest();
        sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
        noteBlockedConnection({ ip: '192.168.0.255', client: 'y'.repeat(80), shellRoute: 'release' });
        const [w] = rows();
        assert.ok(Array.from(w.text).length <= NOTICE_TEXT_MAX && w.text.endsWith('/help/login).'), `${lang} 가장 긴 꼴이 잘렸다: ${w.text}`);
      } finally {
        restore();
      }
    }
    resetBlockedForTest();
    sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
    const long = 'x'.repeat(80);
    gate({ body: init(long) });
    gate({ body: init('script-a') });
    for (const r of rows()) {
      assert.ok(Array.from(r.text).length <= NOTICE_TEXT_MAX, r.text);
      assert.ok(r.text.includes('.31') && !r.text.includes(LAN), '주소는 끝자리만');
      for (const must of ['/mcp → 인증', '[연결]', 'issue_script_token', '/help/login']) assert.ok(r.text.includes(must), `${must}: ${r.text}`);
      assert.ok(!r.text.includes('--oauth'), `설정 스크립트 단계가 없다(08): ${r.text}`);
      assert.ok(r.text.endsWith(').') || r.text.endsWith('.'), `잘리지 않았다: ${r.text}`);
    }
    const restore = setHubLangForTest('en');
    try {
      resetBlockedForTest();
      sqlite.exec("DELETE FROM hub_notices WHERE kind = 'blocked_conn'");
      gate({ body: init(long) });
      const [r] = rows();
      assert.ok(!HANGUL.test(r.text), r.text);
      assert.ok(Array.from(r.text).length <= NOTICE_TEXT_MAX && r.text.includes('issue_script_token') && r.text.endsWith('/help/login).'), r.text);
    } finally {
      restore();
    }
  });

  test('⭐ 싣는 곳 = 없음(11-24 소유자 "네, 표대로" · DELIVER_RULE none) — 로그인한 세션(oauth · device)에도 · none · script · ops 에도 안 실린다 · 경고판엔 열린 채', () => {
    gate({ body: init('script-a') });
    gate({ body: init('solo'), ip: LAN2 });
    assert.equal(openNotices().filter((n) => n.kind === 'blocked_conn').length, 2, '경고판(openNotices)엔 그대로');
    assert.equal(noticesToDeliver('s-oauth', { kind: 'oauth', clientId: 'cli_any', familyId: 'fam_any', ip: LAN2 }).filter((n) => n.kind === 'blocked_conn').length, 0, 'oauth');
    assert.equal(noticesToDeliver('s-dev', { kind: 'device', deviceTokenId: 'dvt_any', ip: LAN }).filter((n) => n.kind === 'blocked_conn').length, 0, 'device(막힌 주소와 같은 주소여도)');
    for (const k of ['none', 'script', 'ops'] as const) assert.equal(noticesToDeliver(`s-${k}`, session(k)).length, 0, k);
  });

  test('⭐ 받을 세션이 없어도 열린 채 경고판에 남는다 · 나중에 로그인 세션이 붙어도 안 실린다 · 로그인해 붙으면 풀려 경고판에서도 닫힌다', () => {
    gate({ body: init('script-a') }); // 그 순간 로그인 세션 0 — 경고판(openNotices)에만
    assert.equal(openNotices().filter((n) => n.kind === 'blocked_conn').length, 1);
    assert.equal(noticesToDeliver('s-late-1', session('oauth')).filter((n) => n.kind === 'blocked_conn').length, 0, '나중에 붙은 로그인 세션에도 안 실린다');
    assert.equal(openNotices().filter((n) => n.kind === 'blocked_conn').length, 1, '싣지 않아도 열린 채');
    assert.equal(resolveBlockedConnection(LAN, 'script-a'), 1);
    assert.equal(openNotices().filter((n) => n.kind === 'blocked_conn').length, 0, '풀리면 경고판의 열린 것에서 빠진다');
  });

  test('⭐ 싣는 글 묶음(Q9) — 같은 주소 둘 이상이면 주소마다 한 줄 · 하나면 그 글 그대로 · 다른 종류는 그대로', () => {
    gate({ body: init('script-a') });
    gate({ body: init('script-b') });
    gate({ body: init('solo'), ip: LAN2 });
    const block = noticeBlock(rows());
    const lines = block.split('\n').slice(1);
    assert.equal(lines.length, 2, block);
    assert.ok(lines.some((l) => l.includes('.31') && l.includes('script-a') && l.includes('script-b') && l.includes('2')), block);
    const solo = rows().find((r) => r.targetRef.endsWith(' solo'))!;
    assert.ok(lines.includes(`- ${solo.text}`), '하나뿐이면 그 줄 그대로');
    assert.equal(noticeBlock([{ text: 'x' }, { text: 'y', kind: 'reuse', targetRef: 'c' }]).split('\n').slice(1).join('|'), '- x|- y');
  });
});

describe('⭐ 풀림 · 셸 쓰기 · 배선', () => {
  test('풀림 — 열린 줄이 있을 때만 쓴다(없으면 0) · 풀린 날 같은 (주소 · 클라이언트)는 그날 다시 안 연다(메모리 거름)', () => {
    gate({ body: init('script-a') });
    assert.equal(resolveBlockedConnection(LAN, 'script-a'), 1);
    assert.equal(resolveBlockedConnection(LAN, 'script-a'), 0);
    assert.equal(resolveBlockedConnection(LAN, 'never-blocked'), 0);
    gate({ body: init('script-a') });
    assert.equal(rows().filter((r) => !r.resolvedAt).length, 0);
  });

  test('⭐ 셸 쓰기 — 토큰 없음 = 알림(셸 쓰기 <경로> · UA) · 같은 주소 · UA 로 스크립트 토큰이 오면 풀림 · 허브 꼴 아닌 Bearer 는 알림 아님', async () => {
    const hit = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/machines/nobox/claims', remoteAddress: LAN, headers: { 'content-type': 'application/json', 'user-agent': 'curl/8.5', ...headers }, payload: '{}' });
    assert.equal((await hit({})).statusCode, 401);
    assert.equal((await hit({})).statusCode, 401);
    assert.equal((await hit({ authorization: 'Bearer junk' })).statusCode, 401);
    const r = rows();
    assert.equal(r.length, 1);
    assert.equal(r[0].targetRef, `${LAN} curl/8.5`);
    assert.ok(r[0].text.includes('셸 쓰기 claims'), r[0].text);
    assert.notEqual((await hit({ authorization: `Bearer ${script}` })).statusCode, 401);
    assert.ok(rows()[0].resolvedAt, '스크립트 토큰으로 오면 풀린다');
  });

  test('직접 부름 — 셸 경로 글도 허브 언어(REST 요청 언어가 아니다)', () => {
    const restore = setHubLangForTest('en');
    try {
      noteBlockedConnection({ ip: LAN, client: 'curl/8.5', shellRoute: 'extend' });
    } finally {
      restore();
    }
    assert.ok(rows()[0].text.includes('shell write extend'), rows()[0].text);
  });

  test('⭐ 배선 — /mcp initialize 가 로그인한 갈래면 풀고(index.ts) · 문은 머리 없는 401 에만 알린다(mcp-gate.ts)', () => {
    const idx = readFileSync(path.join(__dirname, '..', 'src', 'index.ts'), 'utf8');
    assert.match(idx, /if \(auth\.kind !== 'none'\) resolveBlockedConnection\(ip, blockedClientOf\(req\.body, req\.headers\['user-agent'\]\)\);/);
    const g = readFileSync(path.join(__dirname, '..', 'src', 'auth', 'mcp-gate.ts'), 'utf8');
    assert.match(g, /if \(v\.headless\) noteBlockedConnection\(/);
  });
});
