// 2a-2 ⑤ 경고판 · 에이전트를 거치는 알림(docs/DESIGN-auth-2a-2.md 10 절 · Q7 · 2a 9-2 "사람에게 알리기") —
//   표 hub_notices(src/auth/notices.ts) · 싣기 층(src/tools/notice-layer.ts) · 쓸기(src/auth/notice-sweep.ts) · 생기는 자리 · 경고판 REST.
// 지키는 것: 같은 종류 · 대상은 열린 것 하나 · 풀림 · 확인(누가 · 언제) · 글은 정보만(제어 문자 · 300자 · 주소 끝자리) · 던지지 않는다 /
//   싣기 = 성공 응답의 **둘째 글 덩어리**(첫 덩어리 그대로) · 인증된 세션(OAuth · 기기 토큰)만 · 세션당 한 번 · 더해도 한도 안일 때만 ·
//   종류마다 싣는 대상(11-24 표 · DELIVER_RULE — 끝 임박 = 그 로그인만 · 끝남 · 안 돌아옴 · 막힌 연결 = 아무도 · 보안 셋 · 새 기기 = 모두) ·
//   풀리거나 확인한 것 · info 는 안 싣는다 · 라이브 길(registerAllTools) / 쓸기 = 끝 1시간 안 · 끝 시각으로 끝남(24시간 안 · 회수 · 재사용 제외) ·
//   기기 토큰 7일 · 기한 · 새 기기 요청(새 브라우저는 바로 · 짝짓기는 쓸기) · 기동 10분 뒤 한 번(기동 전 1시간 안에 부른 로그인) ·
//   풀림 · 사람이 확인한 같은 사건은 다시 안 연다(11-14 · 끝 시각 · 기다리는 요청 · 기동) / 생기는 자리 = 스크립트 토큰 · 짝짓기 · 받는 표 · 기기 토큰 다른 주소 · 재사용 · S1 / REST = 개요 notices · 확인(세션 + CSRF · TOTP 다시 없음).
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-notice-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { db, sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, csrfFor, markStepUp, SESSION_COOKIE } from '../src/auth/web-session';
import { setAuthSessionCloser } from '../src/auth/mcp-gate';
import { createScriptToken } from '../src/auth/oauth/script-tokens';
import {
  ackNotice,
  ALL,
  boardNotices,
  deliveredSessionCount,
  forgetSessionNotices,
  ipTail,
  NOTICE_HEAD,
  NOTICE_TEXT_MAX,
  noticeBlock,
  noticesToDeliver,
  openNotices,
  raiseNotice,
  resolveNotices,
  type NoticeKind,
  type NoticeTarget,
} from '../src/auth/notices';
import { attachNotices } from '../src/tools/notice-layer';
import { registerAllTools } from '../src/tools/registry';
import { err, ok } from '../src/tools/_response';
import { sessionAuthFrom, setSessionAuth, type SessionAuth } from '../src/mcp/session-auth';
import type { McpAuth } from '../src/auth/mcp-gate';
import { countShellAuth, endFamily, extendFamily, noteFamilyCall, saveClient, startFamily } from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import { createDeviceToken, extendDeviceToken, revokeDeviceToken } from '../src/auth/oauth/devices';
import { resetNoticeSweepForTest, sweepNotices } from '../src/auth/notice-sweep';
import { clearPairingsForTest, createPairing } from '../src/auth/oauth/pairing';
import { browserRequestFor, clearBrowserRequestsForTest } from '../src/auth/oauth/new-browser';
import { forgetScriptOtherIp, noteScriptOtherIp } from '../src/auth/script-warn';
import { noteShellAuth } from '../src/auth/shell-auth';
import { noteAgentCaller } from '../src/auth/agent-two-devices';
import { forgetAgentDeviceMemo } from '../src/auth/agent-devices';
import { pairPollRequest } from '../src/auth/oauth/pair-api';
import { forgetPickups, issuePickup } from '../src/auth/oauth/script-pickup';
import { scriptPickupRequest } from '../src/auth/oauth/script-pickup-api';
import { resetLogWindowForTest, setLogSinksForTest } from '../src/util/log';

const SRC = join(__dirname, '..', 'src');
const T0 = new Date('2026-11-07T03:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60 * 1000;
const H = 60 * MIN;
const D = 24 * H;
const LAN = '192.168.1.110';
const OTHER = '192.168.1.200';

let app: FastifyInstance;
let ownerId = '';
let sess: ReturnType<typeof createSession>;

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  sess = createSession(ownerId, LAN, 'ua');
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});
beforeEach(() => {
  sqlite.prepare('DELETE FROM hub_notices').run();
  resetLogWindowForTest();
});

let seq = 0;
function client(name = 'claude-code (mcp-agent-hub)') {
  const c = saveClient({ clientId: `cli_ntc_${++seq}_${'x'.repeat(16)}`, clientName: name, redirectUris: ['http://localhost:51771/callback'] }, T0);
  assert.ok(c, '셋업: 클라이언트');
  return c.clientId;
}
function family(clientId: string, now = T0, ip = '192.168.1.115') {
  return startFamily({ userId: ownerId, clientId, ip }, now).family;
}
function session(auth: McpAuth, ip = LAN): string {
  const sid = `ntc-${++seq}-0123456789ab`;
  setSessionAuth(sid, sessionAuthFrom(auth, ip));
  return sid;
}
const oauthAuth = (clientId: string, familyId: string): McpAuth => ({ kind: 'oauth', familyId, userId: ownerId, clientId, expiresAt: T0.getTime() + D });
const texts = (r: unknown): string[] => ((r as { content: Array<{ text: string }> }).content ?? []).map((c) => c.text);
const openRows = () => openNotices().map((n) => [n.kind, n.targetKind, n.targetRef]);
const sorted = <T>(a: T[]) => [...a].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
const row = (id: string) =>
  sqlite.prepare('SELECT resolved_at, acked_at, acked_by FROM hub_notices WHERE id = ?').get(id) as { resolved_at: string | null; acked_at: string | null; acked_by: string | null };
const total = () => (sqlite.prepare('SELECT COUNT(*) n FROM hub_notices').get() as { n: number }).n;
function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => void lines.push(l), err: (l) => void lines.push(l) });
  return { lines, restore };
}

describe('알림 표 — 같은 종류 · 대상은 열린 것 하나 · 풀림 · 확인', () => {
  test('⭐ 열기 — 같은 종류 · 대상이 열려 있으면 null(행 하나 · 실패 줄 없음) · 대상이나 종류가 다르면 새 줄 · 전체 대상은 ref 빈칸', () => {
    const cap = captureLogs();
    try {
      const a = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cli_a' }, text: '하나' }, T0);
      assert.ok(a);
      assert.match(a.id, /^ntc_[0-9a-f]{12}$/);
      assert.equal(a.severity, 'high');
      assert.equal(raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cli_a' }, text: '둘' }, at(MIN)), null, '되풀이 0');
      assert.ok(raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cli_b' }, text: '셋' }, T0), '대상이 다르면');
      assert.ok(raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: 'cli_a' }, text: '넷' }, T0), '종류가 다르면');
      const all = raiseNotice({ kind: 'new_device', target: { kind: 'all', ref: 'ignored' }, text: '전체' }, T0);
      assert.equal(all?.targetRef, '');
      assert.equal(raiseNotice({ kind: 'new_device', target: ALL, text: '또' }, T0), null);
    } finally {
      cap.restore();
    }
    assert.equal(total(), 4);
    assert.equal(cap.lines.filter((l) => l.includes('auth.notice_failed')).length, 0, '되풀이는 실패가 아니다(충돌은 조용히 무시)');
    assert.equal(cap.lines.filter((l) => l.includes('허브 알림 생김')).length, 4);
  });

  test('글 — 제어 문자는 빈칸 · 300 코드포인트 · 서로게이트 쌍을 가르지 않는다', () => {
    const n = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'x' }, text: `a\nb\tc ${'😀'.repeat(400)}` }, T0);
    assert.ok(n);
    assert.ok(n.text.startsWith('a b c '), n.text.slice(0, 10));
    assert.equal(Array.from(n.text).length, NOTICE_TEXT_MAX);
    assert.ok(!/[\uD800-\uDBFF]$/.test(n.text));
  });

  test('⭐ 풀기 — 그 종류들 × 그 대상의 열린 것만 · 확인한 것은 그대로 · 푼 뒤 · 확인한 뒤엔 다시 열 수 있다', () => {
    const c1 = { kind: 'client' as const, ref: 'c1' };
    const c2 = { kind: 'client' as const, ref: 'c2' };
    raiseNotice({ kind: 'ending_soon', target: c1, text: 't' }, T0);
    raiseNotice({ kind: 'login_ended', target: c1, text: 't' }, T0);
    const other = raiseNotice({ kind: 'reuse', target: c1, text: 't' }, T0);
    const c = raiseNotice({ kind: 'ending_soon', target: c2, text: 't' }, T0);
    const c3 = raiseNotice({ kind: 'ending_soon', target: { kind: 'client', ref: 'c3' }, text: 't' }, T0);
    assert.ok(other && c && c3);
    assert.equal(ackNotice(c.id, 'abcdefghijklmnop').ok, true);
    assert.equal(resolveNotices(['ending_soon', 'login_ended'], c1, at(MIN)), 2);
    assert.equal(row(other.id).resolved_at, null, '다른 종류는 그대로');
    assert.equal(row(c3.id).resolved_at, null, '다른 대상은 그대로');
    assert.equal(resolveNotices(['ending_soon'], c2, at(MIN)), 0, '확인한 것은 풀지 않는다');
    assert.equal(row(c.id).resolved_at, null);
    assert.equal(resolveNotices([], c1, at(MIN)), 0);
    assert.ok(raiseNotice({ kind: 'ending_soon', target: c1, text: 't2' }, at(2 * MIN)), '풀린 뒤 = 새 줄');
    assert.ok(raiseNotice({ kind: 'ending_soon', target: c2, text: 't2' }, at(2 * MIN)), '확인한 뒤 = 새 줄');
  });

  test('⭐ 확인 — 열린 것만 · 누가(앞 12자) · 언제 · 두 번 = closed · 풀린 것 = closed · 없는 것 = not_found', () => {
    const a = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'k1' }, text: 't' }, T0);
    const b = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'k2' }, text: 't' }, T0);
    assert.ok(a && b);
    const r = ackNotice(a.id, 'abcdefghijklmnopqrstuvwxyz', at(MIN));
    assert.ok(r.ok);
    assert.deepEqual(row(a.id), { resolved_at: null, acked_at: at(MIN).toISOString(), acked_by: 'abcdefghijkl' });
    assert.deepEqual(ackNotice(a.id, 'x', at(2 * MIN)), { ok: false, reason: 'closed' });
    resolveNotices(['reuse'], { kind: 'client', ref: 'k2' }, at(MIN));
    assert.deepEqual(ackNotice(b.id, 'x'), { ok: false, reason: 'closed' });
    assert.deepEqual(ackNotice('ntc_000000000000', 'x'), { ok: false, reason: 'not_found' });
  });

  test('경고판 — 열린 것(새것부터) + 지난 하루에 닫힌 것 · 그보다 오래된 닫힌 것은 없다', () => {
    const now = new Date();
    const t = (ms: number) => new Date(now.getTime() + ms);
    const old = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'b1' }, text: 'old' }, t(-3 * D))!;
    resolveNotices(['reuse'], { kind: 'client', ref: 'b1' }, t(-2 * D));
    const closed = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'b2' }, text: 'closed' }, t(-3 * H))!;
    ackNotice(closed.id, 'x', t(-2 * H));
    const o1 = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'b3' }, text: 'o1' }, t(-5 * H))!;
    const o2 = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'b4' }, text: 'o2' }, t(-H))!;
    assert.deepEqual(
      boardNotices(now).map((n) => n.id),
      [o2.id, o1.id, closed.id],
    );
    assert.ok(!boardNotices(now).some((n) => n.id === old.id));
  });

  test('⛔ 던지지 않는다 — 쓰기가 실패하면 null · 0 + error 줄 하나', () => {
    const cap = captureLogs();
    const ins = db.insert;
    const upd = db.update;
    try {
      (db as unknown as { insert: unknown }).insert = () => {
        throw new Error('disk I/O error');
      };
      (db as unknown as { update: unknown }).update = () => {
        throw new Error('disk I/O error');
      };
      assert.equal(raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'z' }, text: 't' }, T0), null);
      assert.equal(resolveNotices(['reuse'], { kind: 'client', ref: 'z' }, T0), 0);
    } finally {
      (db as unknown as { insert: unknown }).insert = ins;
      (db as unknown as { update: unknown }).update = upd;
      cap.restore();
    }
    const bad = cap.lines.filter((l) => l.includes('code=auth.notice_failed'));
    assert.equal(bad.length, 2, cap.lines.join('\n'));
  });

  test('주소 끝자리 · 루프백 = 이 PC', () => {
    assert.equal(ipTail('192.168.1.115'), '.115');
    assert.equal(ipTail('::ffff:10.0.0.5'), '.5');
    assert.equal(ipTail('127.0.0.1'), '이 PC');
    assert.equal(ipTail('::1'), '이 PC');
    assert.equal(ipTail(null), '?');
    assert.equal(ipTail('fe80::1'), 'fe80::1');
  });
});

describe('싣기 — 둘째 글 덩어리 · 인증된 세션만 · 세션당 한 번 · 한도 안일 때만', () => {
  test('⭐ OAuth · 기기 토큰 세션 = 둘째 덩어리(첫 덩어리 바이트 그대로) · 같은 세션 두 번째 = 없음 · 다른 세션은 따로 한 번', () => {
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cx' }, text: '재사용 알림 글' }, T0);
    const c = client();
    const f = family(c);
    const s1 = session(oauthAuth(c, f.id));
    const s2 = session(oauthAuth(c, f.id));
    const d = createDeviceToken({ userId: ownerId, name: 'box', boundIp: LAN }, T0).row;
    const s3 = session({ kind: 'device', tokenId: d.id, userId: ownerId, name: 'box' });
    const base = ok({ hello: 'world' });
    const r1 = attachNotices(base, s1, 'list_agents');
    assert.notEqual(r1, base);
    assert.deepEqual(texts(r1), [texts(base)[0], `${NOTICE_HEAD}\n- 재사용 알림 글`]);
    const again = ok({ again: 1 });
    assert.equal(attachNotices(again, s1), again, '같은 세션 두 번째 = 그대로');
    assert.equal(texts(attachNotices(ok({}), s2)).length, 2, '다른 OAuth 세션');
    assert.equal(texts(attachNotices(ok({}), s3)).length, 2, '기기 토큰 세션');
  });

  test('⛔ 스크립트 · 인증 없음 · 운영 · 모르는 세션 · 세션 없음 = 그대로(같은 객체)', () => {
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cy' }, text: 't' }, T0);
    const c = client();
    const f = family(c);
    const sScript = session({ kind: 'script', tokenId: 'st_0123456789abcdef', familyId: f.id, userId: ownerId, clientId: c, endsAt: T0.getTime() + D, issuedIp: LAN });
    const sNone = session({ kind: 'none' });
    const sOps = session({ kind: 'ops' });
    for (const sid of [sScript, sNone, sOps, 'ntc-unknown-session', undefined]) {
      const r = ok({ x: 1 });
      assert.equal(attachNotices(r, sid), r, String(sid));
    }
  });

  test('⛔ 실패 응답에는 안 붙이고 실은 것으로 치지 않는다 — err() 봉투 · isError · 빈 content', () => {
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cz' }, text: 't' }, T0);
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    const e1 = err('not_found', '없다');
    const e2 = { content: [{ type: 'text', text: 'boom' }], isError: true };
    const e3 = { content: [] };
    // isError 없는 옛 꼴 봉투(11-07 전 err() 와 같은 바이트) — 본문 머리(toolErrorCode)로도 가른다
    const e4 = { content: [{ type: 'text', text: JSON.stringify({ error: 'legacy_code', message: 'm' }, null, 2) }] };
    for (const r of [e1, e2, e3, e4]) assert.equal(attachNotices(r, s), r);
    assert.equal(texts(attachNotices(ok({ fine: 1 }), s)).length, 2, '그 뒤 성공 응답에 실린다');
  });

  test('⭐ 한도 — 더해 넘으면 이번엔 안 싣고 다음 응답에 · 여럿이면 들어가는 만큼 오래된 것부터', () => {
    const n1 = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'l1' }, text: 'A 먼저' }, T0)!;
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'l2' }, text: 'B 나중' }, at(MIN));
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    const big = ok({ pad: 'x'.repeat(500) });
    const size = texts(big)[0].length;
    const limit = size + noticeBlock([n1]).length;
    const r1 = attachNotices(big, s, 't', limit);
    assert.deepEqual(texts(r1)[1], `${NOTICE_HEAD}\n- A 먼저`, '하나만 들어간다');
    assert.equal(attachNotices(big, s, 't', size + 5), big, '남은 하나도 안 들어가면 그대로');
    assert.deepEqual(texts(attachNotices(ok({}), s, 't', limit))[1], `${NOTICE_HEAD}\n- B 나중`, '다음 응답에');
  });

  test('풀리거나 확인한 알림 · info 는 안 싣는다', () => {
    // 둘 다 '모두' 종류(11-24 표) — 대상 규칙이 아니라 풀림 · 확인이 막는지를 본다
    const a = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'r1' }, text: 'a' }, T0)!;
    raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: 'r2' }, text: 'b' }, T0);
    ackNotice(a.id, 'x');
    resolveNotices(['other_ip'], { kind: 'client', ref: 'r2' });
    sqlite
      .prepare("INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at) VALUES ('ntc_aaaaaaaaaaaa', 'other_ip', 'all', '', 'info', 'info 글', ?)")
      .run(T0.toISOString());
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    const r = ok({});
    assert.equal(attachNotices(r, s), r);
  });

  test('세션이 끝나면 기억을 지운다(forgetSessionNotices) — 같은 sid 면 다시 한 번', () => {
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'f1' }, text: 't' }, T0);
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    assert.equal(texts(attachNotices(ok({}), s)).length, 2);
    const before = deliveredSessionCount();
    forgetSessionNotices(s);
    assert.equal(deliveredSessionCount(), before - 1);
    assert.equal(texts(attachNotices(ok({}), s)).length, 2);
  });

  test('⛔ 던지지 않는다 — 읽기가 실패하면 응답 그대로 + error 줄', () => {
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    const cap = captureLogs();
    const sel = db.select;
    const r = ok({});
    try {
      (db as unknown as { select: unknown }).select = () => {
        throw new Error('database is locked');
      };
      assert.equal(attachNotices(r, s), r);
    } finally {
      (db as unknown as { select: unknown }).select = sel;
      cap.restore();
    }
    assert.ok(cap.lines.some((l) => l.includes('허브 알림 deliver 실패') && l.includes('code=auth.notice_failed')), cap.lines.join('\n'));
  });

  test('⭐ 라이브 길 — registerAllTools 의 툴 응답에 실린다 · 모르는 인자 거절엔 안 실린다', async () => {
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'live' }, text: '라이브 길 알림' }, T0);
    const c = client();
    const s = session(oauthAuth(c, family(c).id));
    const server = new McpServer({ name: 'notice-test', version: '0.0.0' });
    registerAllTools(server);
    const tools = (server as unknown as { _registeredTools: Record<string, { handler: (...a: unknown[]) => Promise<unknown> }> })._registeredTools;
    const h = tools.list_agents.handler;
    const rejected = await h({ bogus: 1 }, { sessionId: s });
    assert.equal(texts(rejected).length, 1, '모르는 인자 거절 = 한 덩어리');
    assert.match(texts(rejected)[0], /"error": "unknown_arguments"/);
    const fine = await h({}, { sessionId: s });
    const t = texts(fine);
    assert.equal(t.length, 2);
    assert.equal(t[1], `${NOTICE_HEAD}\n- 라이브 길 알림`);
    assert.doesNotThrow(() => JSON.parse(t[0]), '첫 덩어리는 JSON 그대로');
  });
});

describe('싣는 대상 — 종류마다(11-24 소유자 "네, 표대로" · DELIVER_RULE)', () => {
  // 기기 A = OAuth 클라이언트 CA(같은 기기의 CLI · Code 탭 · VS Code 는 ~/.claude 를 같이 써 클라이언트가 하나 — a1 · a2) · 기기 B = CB ·
  //   짝지은 머신 X · Y = 기기 토큰 DX · DY · 스크립트 토큰 세션은 CA 가족의 것(클라이언트 칸이 CA 여도 DELIVER_TO 밖)
  const CA = 'cli_party_A_0123456789';
  const CB = 'cli_party_B_0123456789';
  const DX = 'dvt_party_x';
  const DY = 'dvt_party_y';
  const logins = (): Record<'a1' | 'a2' | 'b' | 'x' | 'y' | 'script' | 'none' | 'ops', SessionAuth> => ({
    a1: sessionAuthFrom(oauthAuth(CA, 'fam_party_a1'), LAN),
    a2: sessionAuthFrom(oauthAuth(CA, 'fam_party_a1'), LAN),
    b: sessionAuthFrom(oauthAuth(CB, 'fam_party_b'), OTHER),
    x: sessionAuthFrom({ kind: 'device', tokenId: DX, userId: ownerId, name: 'box-x' }, LAN),
    y: sessionAuthFrom({ kind: 'device', tokenId: DY, userId: ownerId, name: 'box-y' }, OTHER),
    script: sessionAuthFrom({ kind: 'script', tokenId: 'st_party0123456789', familyId: 'fam_party_a1', userId: ownerId, clientId: CA, endsAt: T0.getTime() + D, issuedIp: LAN }, LAN),
    none: sessionAuthFrom({ kind: 'none' }, LAN),
    ops: sessionAuthFrom({ kind: 'ops' }, '127.0.0.1'),
  });
  /** 그 로그인의 **새** 세션 하나(재기동 뒤 다시 붙은 세션과 같다)에 실릴 알림 — `종류 대상:ref` 정렬 */
  const got = (l: SessionAuth): string[] =>
    noticesToDeliver(`ntc-party-${++seq}-0123456789ab`, l)
      .map((n) => `${n.kind} ${n.targetKind}:${n.targetRef}`)
      .sort();
  const raise = (kind: NoticeKind, target: NoticeTarget, now = T0) => assert.ok(raiseNotice({ kind, target, text: `${kind} 글` }, now), `셋업 ${kind}`);

  test('⭐ 끝 임박 · 대상 client = 그 OAuth 클라이언트의 세션만(같은 기기의 다른 세션도) — 다른 OAuth · 기기 토큰 · 그 가족의 스크립트 세션은 안 받는다', () => {
    raise('ending_soon', { kind: 'client', ref: CA });
    const L = logins();
    const want = [`ending_soon client:${CA}`];
    assert.deepEqual(got(L.a1), want, '당사자(기기 A 의 CLI)');
    assert.deepEqual(got(L.a2), want, '같은 클라이언트의 다른 세션(기기 A 의 Code 탭)');
    assert.deepEqual(got(L.b), [], '다른 OAuth 클라이언트(기기 B)');
    assert.deepEqual(got(L.x), [], '기기 토큰 세션');
    assert.deepEqual(got(L.script), [], '그 클라이언트 가족의 스크립트 토큰 세션');
  });

  test('⭐ 끝 임박 · 대상 device = 그 기기 토큰의 세션만 — 다른 기기 토큰 · OAuth 세션은 안 받는다', () => {
    raise('ending_soon', { kind: 'device', ref: DX });
    const L = logins();
    assert.deepEqual(got(L.x), [`ending_soon device:${DX}`], '당사자(머신 X)');
    assert.deepEqual(got(L.y), [], '다른 기기 토큰(머신 Y)');
    assert.deepEqual(got(L.a1), [], 'OAuth 세션');
    assert.deepEqual(got(L.b), [], 'OAuth 세션(다른 주소)');
  });

  test('⭐ 로그인 끝 · 기동 뒤 안 돌아옴 · 막힌 연결 = 아무에게도 안 싣는다(당사자 클라이언트 · 기기 토큰의 세션도) — 경고판엔 그대로 열린 채', () => {
    raise('login_ended', { kind: 'client', ref: CA });
    raise('login_ended', { kind: 'device', ref: DX });
    raise('not_returned', { kind: 'client', ref: CA });
    raise('not_returned', { kind: 'device', ref: DX });
    raise('blocked_conn', { kind: 'conn', ref: `${LAN} script-a` });
    for (const [name, l] of Object.entries(logins())) assert.deepEqual(got(l), [], name);
    assert.equal(openNotices().length, 5, '열린 것 다섯 그대로(풀거나 확인하지 않는다)');
    assert.deepEqual(
      boardNotices()
        .filter((n) => !n.resolvedAt && !n.ackedAt)
        .map((n) => n.kind)
        .sort(),
      ['blocked_conn', 'login_ended', 'login_ended', 'not_returned', 'not_returned'],
      '경고판에는 모든 종류',
    );
  });

  test('⭐ 재사용 · 다른 주소 · S1 · 새 기기 요청 = 인증된 세션 모두(대상이 아닌 기기 · 기기 토큰도)', () => {
    raise('reuse', { kind: 'client', ref: CA });
    raise('other_ip', { kind: 'device', ref: DX });
    raise('agent_two_devices', { kind: 'agent', ref: 'agent-party' });
    raise('new_device', ALL);
    const want = ['agent_two_devices agent:agent-party', 'new_device all:', `other_ip device:${DX}`, `reuse client:${CA}`];
    const L = logins();
    for (const name of ['a1', 'a2', 'b', 'x', 'y'] as const) assert.deepEqual(got(L[name]), want, name);
  });

  test('⭐ a token used twice — agents hear of it until that device has signed in again; the board keeps it until a person acknowledges', () => {
    const c = client();
    endFamily(family(c, at(-2 * D)).id, 'reuse', T0);
    family(c, at(-D)); // the same client had a second login, from before
    raise('reuse', { kind: 'client', ref: c });
    const told = () => [logins().b, logins().x].map((l) => got(l).length);
    assert.deepEqual(told(), [1, 1], 'a login from before the notice is no answer to it');
    family(client(), at(MIN));
    assert.deepEqual(told(), [1, 1], 'nor is one of another device');

    const again = family(c, at(2 * MIN));
    assert.deepEqual(told(), [0, 0], 'signed in again');
    assert.deepEqual(openRows(), [['reuse', 'client', c]], 'open on the board as before');
    endFamily(again.id, 'revoked', at(3 * MIN));
    assert.deepEqual(told(), [0, 0], 'a login that ends in another way brings the old message back to nobody');

    endFamily(family(c, at(4 * MIN)).id, 'reuse', at(5 * MIN));
    assert.deepEqual(told(), [1, 1], 'the new token was used twice as well: nobody has pressed the button yet, and agents hear of it again');
  });

  test('⛔ 스크립트 · 인증 없음 · 운영 세션 = 어느 종류도 0(대상 클라이언트의 스크립트 세션도) · 대조군 = 당사자 OAuth 세션은 셋 다', () => {
    raise('ending_soon', { kind: 'client', ref: CA });
    raise('reuse', { kind: 'client', ref: CA });
    raise('new_device', ALL);
    const L = logins();
    for (const name of ['script', 'none', 'ops'] as const) assert.deepEqual(got(L[name]), [], name);
    assert.equal(got(L.a1).length, 3, '대조군');
  });

  test('표에 없는 종류(옛 줄 · 손으로 넣은 줄)는 high 여도 안 싣는다(닫힌 쪽) — 경고판엔 그대로', () => {
    sqlite
      .prepare("INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at) VALUES ('ntc_bbbbbbbbbbbb', 'future_kind', 'all', '', 'high', '모르는 종류', ?)")
      .run(T0.toISOString());
    const L = logins();
    for (const name of ['a1', 'b', 'x'] as const) assert.deepEqual(got(L[name]), [], name);
    assert.equal(openNotices().length, 1);
  });

  test('⭐ 라이브 층(attachNotices) — 둘째 덩어리엔 그 세션 몫만: 당사자 = 끝 임박 + 재사용 · 다른 기기 = 재사용만 · 로그인 끝은 아무도', () => {
    const c = client();
    const sParty = session(oauthAuth(c, family(c).id));
    const other = client();
    const sOther = session(oauthAuth(other, family(other).id));
    raiseNotice({ kind: 'ending_soon', target: { kind: 'client', ref: c }, text: '임박 글' }, T0);
    raiseNotice({ kind: 'login_ended', target: { kind: 'client', ref: other }, text: '끝 글' }, at(MIN));
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'cli_elsewhere' }, text: '재사용 글' }, at(2 * MIN));
    assert.equal(texts(attachNotices(ok({}), sParty))[1], `${NOTICE_HEAD}\n- 임박 글\n- 재사용 글`);
    assert.equal(texts(attachNotices(ok({}), sOther))[1], `${NOTICE_HEAD}\n- 재사용 글`, '끝난 로그인의 클라이언트로 다시 붙은 세션에도 "끝 글"은 없다');
    const again = ok({});
    assert.equal(attachNotices(again, sParty), again, '세션당 한 번 그대로');
  });
});

describe('쓸기 — 끝 임박 · 로그인 끝 · 기기 토큰 · 새 기기 요청 · 기동 뒤 안 돌아옴', () => {
  beforeEach(() => {
    sqlite.exec('DELETE FROM oauth_tokens; DELETE FROM oauth_families; DELETE FROM device_tokens; DELETE FROM hub_notices;');
    clearPairingsForTest();
    clearBrowserRequestsForTest();
    resetNoticeSweepForTest(T0.getTime() - 30 * D);
  });

  test('⭐ 끝 1시간 안 = ending_soon(클라이언트) 하나 · 되풀이 0 · 다시 로그인(더 늦은 끝) = 풀림', () => {
    const c = client('claude-code (hub-pc)');
    family(c, at(-23 * H - 30 * MIN), '192.168.1.210');
    assert.deepEqual(sweepNotices(T0), { raised: 1, resolved: 0 });
    const rows = openNotices();
    assert.deepEqual(openRows(), [['ending_soon', 'client', c]]);
    assert.match(rows[0].text, /^claude-code \(hub-pc\)\(\.210\) 의 허브 로그인이 /);
    assert.match(rows[0].text, /1시간 안/);
    assert.deepEqual(sweepNotices(at(MIN)), { raised: 0, resolved: 0 });
    family(c, at(2 * MIN));
    assert.deepEqual(sweepNotices(at(3 * MIN)), { raised: 0, resolved: 1 });
    assert.deepEqual(openRows(), []);
  });

  test('끝이 1시간보다 멀면 안 낸다', () => {
    const c = client();
    family(c, at(-22 * H));
    assert.deepEqual(sweepNotices(T0), { raised: 0, resolved: 0 });
  });

  test('⭐ 11-07 F2 — 끝 임박은 새 끝을 따른다: 마지막 툴 호출 + 23시간 = 연장 안내 글 · 툴 호출 = 풀림 · [연장] = 풀림 · 상한 = 연장 불가 글', () => {
    const c = client('claude-code (idle)');
    const f = family(c, at(-5 * D));
    assert.ok(noteFamilyCall(f.id, at(-23 * H - 30 * MIN)), '닷새째 쓰는 중 — 마지막 툴 호출은 23시간 30분 전');
    assert.deepEqual(sweepNotices(T0), { raised: 1, resolved: 0 });
    assert.deepEqual(openRows(), [['ending_soon', 'client', c]]);
    const text = openNotices()[0].text;
    assert.match(text, /1시간 안 · 툴 호출이 24시간 없음/);
    assert.match(text, /대시보드 접속 기기 탭에서 \[연장\]/);
    assert.ok(noteFamilyCall(f.id, at(MIN)), '그 기기가 다시 툴을 부른다');
    assert.deepEqual(sweepNotices(at(2 * MIN)), { raised: 0, resolved: 1 }, '쉬는 끝이 밀려 풀린다');

    const e = client('claude-code (extend)');
    const g = family(e, at(-23 * H - 30 * MIN));
    sweepNotices(at(3 * MIN));
    assert.deepEqual(openRows(), [['ending_soon', 'client', e]]);
    assert.ok(extendFamily(g.id, at(4 * MIN)).ok);
    assert.deepEqual(sweepNotices(at(5 * MIN)), { raised: 0, resolved: 1 }, '[연장]으로 풀린다');

    const k = client('claude-code (cap)');
    const h = family(k, at(-13 * D));
    sqlite.prepare('UPDATE oauth_families SET absolute_at = ? WHERE id = ?').run(at(36 * MIN).toISOString(), h.id);
    assert.ok(noteFamilyCall(h.id, at(5 * MIN)), '쓰는 중이어도');
    sweepNotices(at(6 * MIN));
    assert.deepEqual(openRows(), [['ending_soon', 'client', k]]);
    assert.match(openNotices()[0].text, /상한 = 로그인 14일째 새벽이라 연장할 수 없음/);
    assert.deepEqual(sweepNotices(at(37 * MIN)), { raised: 1, resolved: 1 }, '상한이 지나면 로그인 끝이 잇는다');
    assert.deepEqual(openRows(), [['login_ended', 'client', k]]);
  });

  test('⭐ 쉬어서 끝난 로그인도 login_ended — 상한이 한참 남아도(고르기 = 상한 · 끝 칸)', () => {
    const c = client('claude-code (rest)');
    const f = family(c, at(-3 * D));
    assert.ok(noteFamilyCall(f.id, at(-25 * H)), '마지막 툴 호출 25시간 전 = 1시간 전에 끝났다');
    sweepNotices(T0);
    assert.deepEqual(openRows(), [['login_ended', 'client', c]]);
    assert.match(openNotices()[0].text, /끝났습니다/);
  });

  test('⭐ 끝 시각으로 끝남 = login_ended(24시간 안) · 회수 · 재사용으로 끝남 = 안 냄 · 하루 넘게 지난 끝 = 안 냄 · 다시 로그인 = 풀림', () => {
    const a = client('claude-code (a)');
    family(a, at(-25 * H));
    const b = client('b');
    endFamily(family(b, at(-2 * H)).id, 'revoked', at(-H));
    const r = client('r');
    endFamily(family(r, at(-2 * H)).id, 'reuse', at(-H));
    const old = client('old');
    family(old, at(-50 * H));
    sweepNotices(T0);
    assert.deepEqual(openRows(), [['login_ended', 'client', a]]);
    assert.match(openNotices()[0].text, /끝났습니다\. 사람이 그 기기에서 \/mcp 로 다시 로그인/);
    family(a, at(MIN));
    assert.deepEqual(sweepNotices(at(2 * MIN)), { raised: 0, resolved: 1 });
    assert.deepEqual(openRows(), []);
  });

  test('끝 임박 뒤 끝나면 ending_soon 은 풀리고 login_ended 가 잇는다', () => {
    const c = client();
    family(c, at(-23 * H - 30 * MIN));
    sweepNotices(T0);
    assert.deepEqual(openRows(), [['ending_soon', 'client', c]]);
    assert.deepEqual(sweepNotices(at(31 * MIN)), { raised: 1, resolved: 1 });
    assert.deepEqual(openRows(), [['login_ended', 'client', c]]);
  });

  test('⭐ 기기 토큰 — 7일 안 = ending_soon · 기한 지남 = login_ended · 연장 · 회수 = 풀림', () => {
    const t1 = createDeviceToken({ userId: ownerId, name: 'ubuntu', boundIp: '192.168.1.115' }, at(-27 * D)).row;
    const t2 = createDeviceToken({ userId: ownerId, name: 'pi', boundIp: '192.168.1.120' }, at(-30 * D - H)).row;
    createDeviceToken({ userId: ownerId, name: 'fresh', boundIp: '192.168.1.121' }, T0);
    sweepNotices(T0);
    assert.deepEqual(sorted(openRows()), sorted([['ending_soon', 'device', t1.id], ['login_ended', 'device', t2.id]]));
    const soon = openNotices().find((n) => n.targetRef === t1.id)!;
    assert.match(soon.text, /ubuntu .*\(\.115\).*7일 안/);
    extendDeviceToken(t1.id, T0);
    revokeDeviceToken(t2.id, 'revoked', T0);
    assert.deepEqual(sweepNotices(at(MIN)), { raised: 0, resolved: 2 });
    assert.deepEqual(openRows(), []);
  });

  test('⭐ 새 기기 요청 — 새 브라우저 요청은 만드는 자리에서 바로 · 짝짓기는 쓸기가 · 하나도 없으면 풀림', () => {
    browserRequestFor({ pendingId: 'p1', sessionId: 's1', userId: ownerId, ip: LAN, ua: null }, T0.getTime());
    assert.deepEqual(openRows(), [['new_device', 'all', '']]);
    clearBrowserRequestsForTest();
    assert.deepEqual(sweepNotices(T0), { raised: 0, resolved: 1 });
    const p = createPairing({ name: 'ubuntu-box', owner: 'me', ip: LAN, ua: null }, T0.getTime());
    assert.ok(p.ok);
    assert.deepEqual(openRows(), [], '짝짓기는 만드는 자리에서 안 연다(로그인 없는 요청)');
    assert.deepEqual(sweepNotices(T0), { raised: 1, resolved: 0 });
    assert.deepEqual(sweepNotices(at(11 * MIN)), { raised: 0, resolved: 1 }, '10분이 지나 요청이 없어졌다');
  });

  test('⭐ 기동 10분 뒤 한 번 — 기동 전 1시간 안에 부른 로그인이 기동 뒤 안 불렀으면 not_returned · 부르면 풀림 · 오래 쉰 것 = 아님', () => {
    resetNoticeSweepForTest(T0.getTime());
    const c1 = client('recent');
    const f1 = family(c1, at(-3 * H));
    noteFamilyCall(f1.id, at(-20 * MIN));
    const c2 = client('back'); // 기동 전에 부른 가족 + 기동 뒤 다시 로그인한 가족이 부름 = 돌아옴
    noteFamilyCall(family(c2, at(-3 * H)).id, at(-20 * MIN));
    noteFamilyCall(family(c2, at(3 * MIN)).id, at(5 * MIN));
    const c3 = client('idle');
    noteFamilyCall(family(c3, at(-5 * H)).id, at(-2 * H));
    const d1 = createDeviceToken({ userId: ownerId, name: 'box', boundIp: '192.168.1.130' }, at(-D)).row;
    sqlite.prepare('UPDATE device_tokens SET last_used_at = ? WHERE id = ?').run(at(-10 * MIN).toISOString(), d1.id);
    assert.equal(sweepNotices(at(9 * MIN)).raised, 0, '10분 전엔 안 낸다');
    sweepNotices(at(10 * MIN));
    assert.deepEqual(sorted(openRows()), sorted([['not_returned', 'client', c1], ['not_returned', 'device', d1.id]]));
    assert.equal(sweepNotices(at(11 * MIN)).raised, 0, '한 번만');
    noteFamilyCall(f1.id, at(12 * MIN));
    assert.deepEqual(sweepNotices(at(13 * MIN)), { raised: 0, resolved: 1 });
    sqlite.prepare('UPDATE device_tokens SET last_used_at = ? WHERE id = ?').run(at(14 * MIN).toISOString(), d1.id);
    assert.deepEqual(sweepNotices(at(15 * MIN)), { raised: 0, resolved: 1 });
    assert.deepEqual(openRows(), []);
  });

  test('할 일이 없는 분엔 쓰기 0(열린 것이 없으면 풀기를 부르지 않는다)', () => {
    const c = client();
    family(c, at(-H));
    const cap = captureLogs();
    try {
      assert.deepEqual(sweepNotices(T0), { raised: 0, resolved: 0 });
    } finally {
      cap.restore();
    }
    assert.deepEqual(cap.lines, []);
  });

  // 11-14 작은 고침 ① — 사람이 [확인]한 알림이 다음 쓸기(1분)에 새 줄로 다시 열리던 것(라이브 11-11 login_ended 확인 26초 뒤 · 11-10 new_device 21초 뒤).
  // 사건 = login_ended · ending_soon 은 그 끝 시각 · new_device 는 기다리는 요청 · not_returned 는 그 기동(notice-sweep.ts 머리 "확인한 알림").
  const ackOpen = (when: Date) => {
    for (const n of openNotices()) assert.ok(ackNotice(n.id, 'owner-sess-0123456789', when).ok, `셋업: 확인 ${n.kind}`);
  };

  test('⭐ 확인 — login_ended(같은 끝)는 다음 쓸기에 다시 안 연다 · 다른 대상은 그대로 · 다시 로그인했다가 다시 끝나면 새 사건', () => {
    const a = client('claude-code (ack-a)');
    family(a, at(-25 * H)); // 1시간 전에 끝(시작 + 24시간)
    const b = client('claude-code (ack-b)');
    family(b, at(-25 * H));
    sweepNotices(T0);
    assert.deepEqual(sorted(openRows()), sorted([['login_ended', 'client', a], ['login_ended', 'client', b]]));
    const na = openNotices().find((n) => n.targetRef === a)!;
    assert.ok(ackNotice(na.id, 'owner-sess-0123456789', at(MIN)).ok);
    assert.deepEqual(sweepNotices(at(2 * MIN)), { raised: 0, resolved: 0 }, '확인한 같은 사건 = 다시 안 연다(옛 판 = 새 줄)');
    assert.deepEqual(sweepNotices(at(30 * MIN)), { raised: 0, resolved: 0 });
    assert.deepEqual(openRows(), [['login_ended', 'client', b]], '확인 안 한 다른 대상은 그대로 열림');
    family(a, at(40 * MIN)); // 다시 로그인 — 끝 = 40분 + 24시간
    assert.deepEqual(sweepNotices(at(41 * MIN)), { raised: 0, resolved: 0 });
    assert.deepEqual(sweepNotices(at(40 * MIN + D + MIN)), { raised: 1, resolved: 0 }, '그 로그인도 끝 = 새 사건(새 끝)');
    assert.deepEqual(sorted(openRows()), sorted([['login_ended', 'client', a], ['login_ended', 'client', b]]));
  });

  test('⭐ 확인 — 같은 사건은 종류 · 대상마다(다른 종류 · 다른 대상 · 다른 대상 갈래의 확인한 알림 · 풀린 알림은 덮지 않는다)', () => {
    const a = client('claude-code (ack-key)');
    family(a, at(-25 * H)); // 1시간 전에 끝 — 아래 알림들은 모두 그 끝 뒤에 생겼다(같은 사건 창 안)
    const acked = [
      raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: a }, text: '다른 종류' }, at(-30 * MIN)),
      raiseNotice({ kind: 'login_ended', target: { kind: 'client', ref: 'cli_someone_else' }, text: '다른 대상' }, at(-30 * MIN)),
      raiseNotice({ kind: 'login_ended', target: { kind: 'device', ref: a }, text: '다른 대상 갈래 · 같은 ref' }, at(-30 * MIN)),
    ];
    for (const n of acked) assert.ok(n && ackNotice(n.id, 'owner-sess-0123456789', at(-20 * MIN)).ok, '셋업: 확인');
    assert.ok(raiseNotice({ kind: 'login_ended', target: { kind: 'client', ref: a }, text: '풀린 것' }, at(-30 * MIN)), '셋업: 풀린 알림');
    assert.equal(resolveNotices(['login_ended'], { kind: 'client', ref: a }, at(-25 * MIN)), 1);
    assert.deepEqual(sweepNotices(T0), { raised: 1, resolved: 0 }, '같은 종류 · 같은 대상의 "확인한" 알림만 사건을 덮는다');
    assert.deepEqual(openRows(), [['login_ended', 'client', a]]);
  });

  test('⭐ 확인 — ending_soon(같은 끝)은 다시 안 연다 · 실제로 끝나면 login_ended 는 새 사건(11-11 T2 대조) · [연장]으로 끝이 바뀌면 새 사건', () => {
    const c = client('claude-code (ack-soon)');
    family(c, at(-23 * H - 30 * MIN)); // 30분 뒤 끝
    const e = client('claude-code (ack-extend)');
    const g = family(e, at(-23 * H - 30 * MIN));
    sweepNotices(T0);
    assert.deepEqual(sorted(openRows()), sorted([['ending_soon', 'client', c], ['ending_soon', 'client', e]]));
    ackOpen(at(MIN));
    assert.deepEqual(sweepNotices(at(2 * MIN)), { raised: 0, resolved: 0 }, '확인한 같은 끝 = 다시 안 연다');
    assert.ok(extendFamily(g.id, at(3 * MIN)).ok, '셋업: [연장] — 끝 = 3분 + 24시간');
    assert.deepEqual(sweepNotices(at(4 * MIN)), { raised: 0, resolved: 0 });
    assert.deepEqual(sweepNotices(at(31 * MIN)), { raised: 1, resolved: 0 }, 'c 가 실제로 끝 = login_ended 새 사건(확인한 ending_soon 은 이미 닫힘)');
    assert.deepEqual(openRows(), [['login_ended', 'client', c]]);
    assert.deepEqual(sweepNotices(at(3 * MIN + 23 * H + 30 * MIN)), { raised: 1, resolved: 0 }, 'e 의 새 끝이 1시간 안 = 새 사건');
    assert.deepEqual(sorted(openRows()), sorted([['login_ended', 'client', c], ['ending_soon', 'client', e]]));
  });

  test('⭐ 확인 — new_device: 확인할 때 기다리던 요청(새 브라우저 · 짝짓기)뿐이면 다시 안 연다 · 확인 뒤 새 짝짓기 = 쓸기가 · 새 브라우저 = 만드는 자리에서 바로', () => {
    browserRequestFor({ pendingId: 'pa', sessionId: 'sa', userId: ownerId, ip: LAN, ua: null }, T0.getTime());
    assert.deepEqual(openRows(), [['new_device', 'all', '']]);
    assert.ok(createPairing({ name: 'box-before-ack', owner: 'me', ip: LAN, ua: null }, at(MIN).getTime()).ok, '셋업: 알림이 열린 뒤 · 확인 전에 들어온 요청');
    ackOpen(at(2 * MIN));
    assert.deepEqual(sweepNotices(at(3 * MIN)), { raised: 0, resolved: 0 }, '확인할 때 이미 기다리던 요청뿐 = 같은 사건');
    browserRequestFor({ pendingId: 'pa', sessionId: 'sa', userId: ownerId, ip: LAN, ua: null }, at(4 * MIN).getTime());
    assert.deepEqual(openRows(), [], '같은 요청(화면 다시 그림) = 새 요청 아님');
    assert.ok(createPairing({ name: 'box-after-ack', owner: 'me', ip: LAN, ua: null }, at(5 * MIN).getTime()).ok);
    assert.deepEqual(sweepNotices(at(6 * MIN)), { raised: 1, resolved: 0 }, '확인 뒤 들어온 짝짓기 = 새 사건');
    ackOpen(at(7 * MIN));
    assert.deepEqual(sweepNotices(at(8 * MIN)), { raised: 0, resolved: 0 });
    browserRequestFor({ pendingId: 'pb', sessionId: 'sb', userId: ownerId, ip: LAN, ua: null }, at(9 * MIN).getTime());
    assert.deepEqual(openRows(), [['new_device', 'all', '']], '확인 뒤 새 브라우저 요청 = 만드는 자리에서 바로 새 줄');
  });

  test('⭐ 확인 — 기기 토큰: ending_soon(7일 창 · 같은 기한) · login_ended(같은 기한)는 다시 안 연다 · 연장 = 새 기한 = 새 사건', () => {
    const t1 = createDeviceToken({ userId: ownerId, name: 'ubuntu', boundIp: '192.168.1.115' }, at(-27 * D)).row; // 3일 뒤 기한
    const t2 = createDeviceToken({ userId: ownerId, name: 'pi', boundIp: '192.168.1.120' }, at(-30 * D - H)).row; // 1시간 전 기한
    sweepNotices(T0);
    assert.deepEqual(sorted(openRows()), sorted([['ending_soon', 'device', t1.id], ['login_ended', 'device', t2.id]]));
    ackOpen(at(MIN));
    assert.deepEqual(sweepNotices(at(2 * MIN)), { raised: 0, resolved: 0 }, '확인한 같은 기한 = 다시 안 연다');
    assert.deepEqual(sweepNotices(at(2 * D)), { raised: 0, resolved: 0 }, '이틀 뒤에도 같은 기한(7일 창 안)');
    assert.ok(extendDeviceToken(t1.id, at(2 * D + MIN)) && extendDeviceToken(t2.id, at(2 * D + MIN)), '셋업: 연장 — 기한 = 지금 + 30일');
    assert.deepEqual(sweepNotices(at(2 * D + 2 * MIN)), { raised: 0, resolved: 0 }, '기한이 멀어졌다(열린 것이 없어 풀 것도 없다)');
    assert.deepEqual(sweepNotices(at(26 * D)), { raised: 2, resolved: 0 }, '새 기한의 7일 창 = 새 사건');
    assert.deepEqual(sorted(openRows()), sorted([['ending_soon', 'device', t1.id], ['ending_soon', 'device', t2.id]]));
  });

  test('⭐ 확인 뒤 할 일이 없는 쓸기 = 쓰기 0(새 줄 · 로그 없음)', () => {
    const c = client('claude-code (ack-quiet)');
    family(c, at(-25 * H));
    sweepNotices(T0);
    ackOpen(at(MIN));
    const rows = total();
    const cap = captureLogs();
    try {
      for (let i = 2; i <= 6; i++) assert.deepEqual(sweepNotices(at(i * MIN)), { raised: 0, resolved: 0 });
    } finally {
      cap.restore();
    }
    assert.equal(total(), rows, '새 줄 0');
    assert.deepEqual(cap.lines, [], '로그 0(생김 · 풀림 · 실패 줄 없음)');
  });

  test('대조군 — not_returned 의 사건 = 그 기동: 확인 뒤 같은 기동엔 다시 0(기동마다 한 번 — 옛 판도 같다)', () => {
    resetNoticeSweepForTest(T0.getTime());
    const c = client('recent-ack');
    noteFamilyCall(family(c, at(-3 * H)).id, at(-20 * MIN));
    sweepNotices(at(10 * MIN));
    assert.deepEqual(openRows(), [['not_returned', 'client', c]]);
    ackOpen(at(11 * MIN));
    assert.deepEqual(sweepNotices(at(12 * MIN)), { raised: 0, resolved: 0 });
    assert.deepEqual(sweepNotices(at(40 * MIN)), { raised: 0, resolved: 0 });
  });
});

describe('생기는 자리 — 다른 주소 넷 · 재사용 · S1', () => {
  beforeEach(() => {
    forgetScriptOtherIp();
    forgetAgentDeviceMemo();
    forgetPickups();
    clearPairingsForTest();
  });

  test('⭐ 스크립트 토큰 다른 주소 — 대상 = 그 가족의 클라이언트 · 주소는 끝자리만 · 같은 토큰 · 주소는 한 번', () => {
    const c = client('claude-code (mac)');
    family(c, T0, LAN);
    assert.equal(noteScriptOtherIp({ tokenId: 'st_1', issuedIp: LAN, clientId: c }, OTHER, null, T0), true);
    assert.deepEqual(openRows(), [['other_ip', 'client', c]]);
    const t = openNotices()[0].text;
    assert.match(t, /claude-code \(mac\)\(\.110\) 의 스크립트 토큰이 받아 간 주소\(\.110\) 밖\(\.200\)/);
    assert.ok(!t.includes('192.168.'), t);
    assert.equal(noteScriptOtherIp({ tokenId: 'st_1', issuedIp: LAN, clientId: c }, OTHER, null, T0), false);
    assert.equal(noteScriptOtherIp({ tokenId: 'st_2', issuedIp: LAN }, OTHER, null, T0), true, '클라이언트를 모르면 기록만');
    assert.equal(total(), 1);
  });

  // 리포트 #2211 중-8 — 기억(같은 토큰 · 주소 한 번)은 알림보다 먼저 채워진다. 옛 셸 길(shell-auth.ts)은 clientId 없이 불러 기록만 하고 기억을
  // 채웠다 → 감싸기 스크립트가 먼저 쓰는 보통 순서에서 그 토큰 · 주소의 알림이 재기동 전까지 영영 안 열렸다(/mcp 길도 기억에 걸림).
  const scriptToken = (name: string) => {
    const c = client(name);
    const s = createScriptToken({ familyId: family(c, T0, LAN).id, ip: LAN }, T0);
    assert.ok(s.ok, '셋업: 스크립트 토큰');
    return { c, id: s.row.id, req: { socket: { remoteAddress: OTHER }, headers: { authorization: `Bearer ${s.token}` } } };
  };
  test('⭐ 스크립트 토큰 다른 주소 — 셸 길(감싸기 스크립트)이 먼저 써도 그 가족의 클라이언트에 알림 · 그 뒤 /mcp 길 · 셸 두 번째는 다시 안 연다(리포트 #2211 중-8)', () => {
    const t = scriptToken('claude-code (shell-first)');
    noteShellAuth(t.req, 'claims', T0);
    assert.deepEqual(openRows(), [['other_ip', 'client', t.c]], '셸 길이 먼저여도 열린다');
    noteShellAuth(t.req, 'extend', T0);
    // /mcp 문이 넘기는 그대로(정적 시험이 문의 인자를 본다)
    assert.equal(noteScriptOtherIp({ tokenId: t.id, issuedIp: LAN, clientId: t.c }, OTHER, null, T0), false, '같은 토큰 · 주소는 한 번');
    assert.equal(total(), 1);
  });
  test('대조군 — /mcp 길이 먼저면(옛 판도) 열리고 · 같은 주소의 셸 길은 다시 안 연다', () => {
    const t = scriptToken('claude-code (mcp-first)');
    assert.equal(noteScriptOtherIp({ tokenId: t.id, issuedIp: LAN, clientId: t.c }, OTHER, null, T0), true);
    assert.deepEqual(openRows(), [['other_ip', 'client', t.c]]);
    noteShellAuth(t.req, 'claims', T0);
    assert.equal(total(), 1);
  });

  test('⭐ 짝짓기 다른 주소 — 비밀을 가진 쪽만 · 대상 = 그 요청(기기 칸)', () => {
    const p = createPairing({ name: 'ubuntu-box', owner: 'me', ip: LAN, ua: null }, T0.getTime());
    assert.ok(p.ok);
    const wrong = pairPollRequest({ socket: { remoteAddress: OTHER }, headers: { authorization: 'Bearer hubpr_wrong' } }, p.req.id, 'session', T0.getTime());
    assert.equal(wrong.status, 404);
    assert.equal(total(), 0, '비밀이 틀리면 안 생긴다');
    const r = pairPollRequest({ socket: { remoteAddress: OTHER }, headers: { authorization: `Bearer ${p.secret}` } }, p.req.id, 'session', T0.getTime());
    assert.equal(r.status, 403);
    assert.deepEqual(openRows(), [['other_ip', 'device', p.req.id]]);
    assert.match(openNotices()[0].text, /짝짓기 요청 ubuntu-box 을 요청한 주소\(\.110\) 밖\(\.200\)/);
  });

  test('⭐ 받는 표 다른 주소 — 대상 = 그 가족의 클라이언트', () => {
    const c = client('claude-code (ubuntu)');
    const f = family(c, T0, '192.168.1.115');
    const iss = issuePickup({ familyId: f.id, ip: '192.168.1.115' }, T0.getTime());
    assert.ok(iss.ok);
    const r = scriptPickupRequest({ socket: { remoteAddress: OTHER }, headers: { authorization: `Bearer ${iss.ticket}` } }, 'session', T0);
    assert.equal(r.status, 401);
    assert.deepEqual(openRows(), [['other_ip', 'client', c]]);
    assert.match(openNotices()[0].text, /받는 명령이 표를 받은 주소\(\.115\) 밖\(\.200\)/);
  });

  test('⭐ S1 — 대상 = 그 에이전트 ID · 두 기기 이름 · 주소는 끝자리만', () => {
    const ca = client('claude-code (machine-a)');
    const cb = client('claude-code (machine-b)');
    const sA = session(oauthAuth(ca, family(ca).id), '10.0.0.5');
    const sB = session(oauthAuth(cb, family(cb).id), '10.0.0.8');
    assert.equal(noteAgentCaller(sA, 'ws-proj-x', T0), false);
    assert.equal(noteAgentCaller(sB, 'ws-proj-x', at(MIN)), true);
    assert.deepEqual(openRows(), [['agent_two_devices', 'agent', 'ws-proj-x']]);
    const t = openNotices()[0].text;
    assert.match(t, /^에이전트 ID ws-proj-x 를 두 기기가 24시간 안에 같이 썼습니다/);
    assert.ok(t.includes('machine-a') && t.includes('machine-b') && t.includes('(.5)') && t.includes('(.8)'), t);
    assert.ok(!t.includes('10.0.0.'), t);
  });

  // 11-14 작은 고침 후속 ② — S1 글의 기기가 "client:<id 앞 12>(자기신고 이름)(.115)" 였다(기기 키 꼴 · 대시보드엔 그 id 가 없다 · 알려진 다리도 "MCP CLI Proxy")
  //   → 다른 알림과 같은 꼴(notices.ts clientText · deviceText = clientLabel · deviceLabel 과 같은 규칙) · 기록(auth_events) · 로그 줄은 그대로
  const s1Text = (agent: string) => openNotices().find((n) => n.kind === 'agent_two_devices' && n.targetRef === agent)?.text ?? '';
  test('⭐ S1 글의 기기(11-14 후속 ②) — 알려진 다리 = 알아볼 이름 + 주소 끝자리 + 자기신고 이름 · 모르는 이름 = 이름(주소 끝자리) · 기기 키 꼴 없음 · 기록은 그대로', () => {
    const bridge = client('MCP CLI Proxy');
    const cc = client('claude-code (ubuntu-box)');
    const sBridge = session(oauthAuth(bridge, family(bridge).id), '127.0.0.1');
    const sCc = session(oauthAuth(cc, family(cc).id), '192.168.1.115');
    assert.equal(noteAgentCaller(sBridge, 'ws-s1-names', T0), false);
    assert.equal(noteAgentCaller(sCc, 'ws-s1-names', at(MIN)), true);
    const t = s1Text('ws-s1-names');
    assert.ok(
      t.includes('(지금 claude-code (ubuntu-box)(.115) · 앞서 mcp-remote 다리(데스크톱 앱 등)(이 PC · 자기신고 이름 MCP CLI Proxy)) — 막지 않았습니다.'),
      t,
    );
    assert.ok(!t.includes('client:'), `기기 키 꼴이 없다 — ${t}`);
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'agent_two_devices' AND detail LIKE 'agent=ws-s1-names %'").get() as { detail: string };
    assert.ok(ev.detail.includes(`now=client:${cc.slice(0, 12)}(claude-code (ubuntu-box)) before=client:${bridge.slice(0, 12)}(MCP CLI Proxy) ip=127.0.0.1`), `기록 칸은 그대로 — ${ev.detail}`);
  });

  test('⭐ S1 글의 기기(11-14 후속 ②) — 기기 토큰 = 이름 + id(주소 끝자리) · 이름 없는 클라이언트 = client:<id 앞 12>(주소 끝자리)(clientLabel 과 같다)', () => {
    const anon = saveClient({ clientId: `cli_ntc_${++seq}_${'x'.repeat(16)}`, clientName: null, redirectUris: ['http://localhost:51771/callback'] }, T0)?.clientId ?? '';
    assert.ok(anon, '셋업: 이름 없는 클라이언트');
    const dt = createDeviceToken({ userId: ownerId, name: 'ubuntu-rig', boundIp: '192.168.1.120' }, T0);
    const sAnon = session(oauthAuth(anon, family(anon).id), '192.168.1.130');
    const sDev = session({ kind: 'device', tokenId: dt.row.id, userId: ownerId, name: 'ubuntu-rig' }, '192.168.1.120');
    assert.equal(noteAgentCaller(sAnon, 'ws-s1-dev', T0), false);
    assert.equal(noteAgentCaller(sDev, 'ws-s1-dev', at(MIN)), true);
    const t = s1Text('ws-s1-dev');
    assert.ok(t.includes(`(지금 ubuntu-rig ${dt.row.id}(.120) · 앞서 client:${anon.slice(0, 12)}(.130))`), t);
    assert.ok(!t.includes('device:'), `기기 키 꼴이 없다 — ${t}`);
  });

  test('⭐ S1 글의 기기(11-14 후속 ②) — 같은 이름 · 같은 주소 끝자리 둘(한 머신의 앱 · 터미널 등)은 등록 id 앞 8자(허용 화면의 "등록")로 가른다 · 다르면 안 붙인다', () => {
    const mk = (id: string) => saveClient({ clientId: id, clientName: 'claude-code (mcp-agent-hub)', redirectUris: ['http://localhost:51771/callback'] }, T0)?.clientId ?? '';
    const c1 = mk('a1b2c3d4-0000-4000-8000-000000000001');
    const c2 = mk('e5f6a7b8-0000-4000-8000-000000000002');
    const s1 = session(oauthAuth(c1, family(c1).id), '192.168.1.115');
    const s2 = session(oauthAuth(c2, family(c2).id), '192.168.1.115');
    assert.equal(noteAgentCaller(s1, 'ws-s1-same', T0), false);
    assert.equal(noteAgentCaller(s2, 'ws-s1-same', at(MIN)), true);
    const t = s1Text('ws-s1-same');
    assert.ok(t.includes('(지금 claude-code (mcp-agent-hub)(.115) 등록 e5f6a7b8 · 앞서 claude-code (mcp-agent-hub)(.115) 등록 a1b2c3d4)'), t);
    // 대조군 — 이름이 같아도 주소 끝자리가 다르면 안 붙인다
    const c3 = mk('c3c3c3c3-0000-4000-8000-000000000003');
    const c4 = mk('d4d4d4d4-0000-4000-8000-000000000004');
    const s3 = session(oauthAuth(c3, family(c3).id), '192.168.1.116');
    const s4 = session(oauthAuth(c4, family(c4).id), '192.168.1.117');
    assert.equal(noteAgentCaller(s3, 'ws-s1-diff', T0), false);
    assert.equal(noteAgentCaller(s4, 'ws-s1-diff', at(MIN)), true);
    const u = s1Text('ws-s1-diff');
    assert.ok(u.includes('(지금 claude-code (mcp-agent-hub)(.117) · 앞서 claude-code (mcp-agent-hub)(.116)) — 막지 않았습니다.'), u);
  });

  test('⭐ 정적 — 재사용(provider) · 기기 토큰 다른 주소(mcp-gate)는 그 갈래 안에서 연다', () => {
    const prov = readFileSync(join(SRC, 'auth', 'oauth', 'provider.ts'), 'utf8');
    const i = prov.indexOf("if (r.kind === 'reused') {");
    assert.ok(i > 0);
    const reused = prov.slice(i, prov.indexOf('throw new InvalidGrantError', i));
    assert.match(reused, /raiseNotice\(\{ kind: 'reuse', target: \{ kind: 'client', ref: client\.client_id \}/);
    const gate = readFileSync(join(SRC, 'auth', 'mcp-gate.ts'), 'utf8');
    const j = gate.indexOf('if (v.otherIp) {');
    assert.ok(j > 0);
    const other = gate.slice(j, gate.indexOf('\n  }\n', j));
    assert.match(other, /raiseNotice\(\{ kind: 'other_ip', target: \{ kind: 'device', ref: tok \}/);
    // 스크립트 토큰 다른 주소 — 문이 그 가족의 클라이언트를 넘겨야 알림 대상이 생긴다 · 셸 길도(리포트 #2211 중-8 — 옛 셸 길은 빠뜨렸다)
    assert.match(gate, /noteScriptOtherIp\(\{ tokenId: v\.auth\.tokenId, issuedIp: v\.auth\.issuedIp, clientId: v\.auth\.clientId \}/);
    const shell = readFileSync(join(SRC, 'auth', 'shell-auth.ts'), 'utf8');
    assert.match(shell, /noteScriptOtherIp\(\{ tokenId: a\.tokenId, issuedIp: a\.issuedIp, clientId: a\.clientId \}/);
    assert.equal([...shell.matchAll(/noteScriptOtherIp\(/g)].length, 1, '셸 길의 부름은 그 하나');
  });

  test('⭐ 정적 — index.ts 가 세션 정리에서 실은 기억을 지우고 쓸기를 시작한다 · registry 사슬(가드 · 모르는 인자 바깥 · 열람 층 안쪽)', () => {
    const idx = readFileSync(join(SRC, 'index.ts'), 'utf8');
    const k = idx.indexOf('function cleanupSession(');
    const cleanup = idx.slice(k, idx.indexOf('\n}\n', k));
    assert.match(cleanup, /\n {2}forgetSessionNotices\(sid\);/);
    assert.match(idx, /\n {2}startNoticeSweeper\(\);/);
    const reg = readFileSync(join(SRC, 'tools', 'registry.ts'), 'utf8');
    assert.match(reg, /const guarded = withResponseBudget\(withStrictArgs\(withHubNotices\(withAgentReads\(capture\)\)\)\);/);
  });
});

describe('경고판 REST — 개요의 notices · 확인(세션 + CSRF · TOTP 다시 없음)', () => {
  const cookie = () => `${SESSION_COOKIE}=${sess.token}`;
  const ack = (id: string, o: { csrf?: boolean; cookie?: boolean } = {}) =>
    app.inject({
      method: 'POST',
      url: `/auth/notices/${id}/ack`,
      remoteAddress: LAN,
      payload: {},
      headers: { ...(o.cookie === false ? {} : { cookie: cookie() }), ...(o.csrf === false ? {} : { 'x-csrf-token': csrfFor(sess.token) }) },
    });

  test('⭐ GET /auth/overview — 열린 것(open) + 지난 하루에 닫힌 것', async () => {
    const now = new Date();
    const a = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'o1' }, text: '열린 것' }, new Date(now.getTime() - 2 * MIN))!;
    const b = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'o2' }, text: '풀린 것' }, new Date(now.getTime() - 3 * MIN))!;
    resolveNotices(['reuse'], { kind: 'client', ref: 'o2' }, new Date(now.getTime() - MIN));
    const r = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: LAN, headers: { cookie: cookie() } });
    assert.equal(r.statusCode, 200);
    const notices = r.json().notices as Array<{ id: string; open: boolean; text: string; kind: string; targetKind: string }>;
    assert.deepEqual(
      notices.map((n) => [n.id, n.open]),
      [
        [a.id, true],
        [b.id, false],
      ],
    );
    assert.equal(notices[0].text, '열린 것');
    assert.equal(notices[0].targetKind, 'client');
  });

  test('⭐ the board says of each notice whether agents are to hear of it: not of a kind nobody carries, of a device that has signed in again, or of one that is over', async () => {
    const now = Date.now();
    const when = (min: number) => new Date(now - min * MIN);
    const [away, back] = [client(), client()];
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: away }, text: 'has not signed in again' }, when(9));
    raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: back }, text: 'has signed in again' }, when(8));
    family(back, when(7));
    raiseNotice({ kind: 'login_ended', target: { kind: 'client', ref: away }, text: 'a sign-in is over' }, when(6));
    raiseNotice({ kind: 'ending_soon', target: { kind: 'client', ref: away }, text: 'a sign-in ends soon' }, when(5));
    raiseNotice({ kind: 'new_device', target: ALL, text: 'a request that was answered' }, when(4));
    resolveNotices(['new_device'], ALL, when(3));
    const r = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: LAN, headers: { cookie: cookie() } });
    const said = Object.fromEntries((r.json().notices as Array<{ text: string; toAgents: boolean }>).map((n) => [n.text, n.toAgents]));
    assert.deepEqual(said, {
      'has not signed in again': true,
      'has signed in again': false,
      'a sign-in is over': false,
      'a sign-in ends soon': true,
      'a request that was answered': false,
    });
  });

  test('⭐ POST /auth/notices/:id/ack — CSRF 없으면 막힘(관문) · 있으면 200(TOTP 다시 없이) · 기록 · 두 번 = 409 · 없는 id = 404 · 세션 없으면 401', async () => {
    const n = raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'a1' }, text: 't' }, new Date())!;
    const noCsrf = await ack(n.id, { csrf: false });
    assert.equal(noCsrf.statusCode, 403);
    assert.equal(row(n.id).acked_at, null);
    const r = await ack(n.id);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().ok, true);
    assert.equal(row(n.id).acked_by, sess.id.slice(0, 12));
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'notice_acked' ORDER BY id DESC LIMIT 1").get() as { detail: string };
    assert.equal(ev.detail, `${n.id} kind=reuse`);
    assert.equal((await ack(n.id)).statusCode, 409);
    assert.equal((await ack('ntc_000000000000')).statusCode, 404);
    assert.equal((await ack('xyz')).statusCode, 404);
    assert.equal((await ack(n.id, { cookie: false })).statusCode, 401);
  });
});

describe('2a-2 ⑥ 대시보드 — 스크립트 토큰 줄 · 회수 · 셸 쓰기 칸 · 안내', () => {
  const cookie = () => `${SESSION_COOKIE}=${sess.token}`;
  const post = (url: string) =>
    app.inject({ method: 'POST', url, remoteAddress: LAN, payload: {}, headers: { cookie: cookie(), 'x-csrf-token': csrfFor(sess.token) } });
  const closed: Array<[unknown, string]> = [];
  before(() => setAuthSessionCloser((m, why) => (closed.push([m, why]), 2)));
  after(() => setAuthSessionCloser(null));

  function liveScriptToken(note: string) {
    const c = client('claude-code (script-box)');
    const f = startFamily({ userId: ownerId, clientId: c, ip: LAN }, new Date()).family;
    const r = createScriptToken({ familyId: f.id, note, agent: 'ws-proj-box', ip: LAN }, new Date());
    assert.ok(r.ok, '셋업: 스크립트 토큰');
    return { family: f, token: r.token, row: r.row };
  }

  test('⭐ 개요 — MCP 로그인 줄 아래 살아 있는 스크립트 토큰만(원문 없음 · 새로 받아 끝난 옛것은 빠짐) · 셸 쓰기 하루 셈(사흘 안만)', async () => {
    const old = liveScriptToken('first.sh');
    const r2 = createScriptToken({ familyId: old.family.id, note: 'nightly-build.sh', agent: 'ws-proj-box', ip: LAN }, new Date());
    assert.ok(r2.ok && r2.replaced.includes(old.row.id), '셋업: 새로 받으면 옛것 끝');
    const s = { family: old.family, token: r2.token, row: r2.row };
    countShellAuth({ route: 'images', kind: 'none', ip: '192.168.1.99' }, new Date(Date.now() - 5 * D));
    countShellAuth({ route: 'claims', kind: 'none', ip: '192.168.1.115' }, new Date());
    countShellAuth({ route: 'claims', kind: 'none', ip: '192.168.1.115' }, new Date());
    countShellAuth({ route: 'wait', kind: 'script', ip: LAN }, new Date());
    const r = await app.inject({ method: 'GET', url: '/auth/overview', remoteAddress: LAN, headers: { cookie: cookie() } });
    assert.equal(r.statusCode, 200);
    assert.ok(!r.body.includes(s.token), '토큰 원문이 개요에 없다');
    const body = r.json() as { days: string[]; families: Array<{ id: string; scriptTokens: Array<Record<string, unknown>> }>; shellDaily: Array<Record<string, unknown>> };
    assert.ok(!r.body.includes(old.token));
    assert.ok(body.shellDaily.length > 0 && body.shellDaily.every((x) => body.days.includes(String(x.day))), '사흘 밖 셸 쓰기는 안 싣는다');
    assert.ok(!body.shellDaily.some((x) => x.ip === '192.168.1.99'));
    const fam = body.families.find((f) => f.id === s.family.id);
    assert.ok(fam, '그 로그인 줄');
    assert.deepEqual(
      fam.scriptTokens.map((t) => [t.id, t.note, t.issuedAgent, t.issuedIp, t.openSessions]),
      [[s.row.id, 'nightly-build.sh', 'ws-proj-box', LAN, 0]],
    );
    const today = localDate(new Date());
    assert.deepEqual(
      body.shellDaily.filter((x) => x.day === today).map((x) => [x.route, x.kind, x.ip, x.requests]),
      [
        ['claims', 'none', '192.168.1.115', 2],
        ['wait', 'script', LAN, 1],
      ],
    );
  });

  test('⭐ POST /auth/script-tokens/:ref/revoke — TOTP 다시 없으면 막힘 · 있으면 회수 + 그 토큰의 세션 닫기 · 가족은 그대로 · 두 번 409 · 없는 것 404', async () => {
    const s = liveScriptToken('cron.sh');
    const noStep = await post(`/auth/script-tokens/${s.row.id}/revoke`);
    assert.equal(noStep.statusCode, 403, noStep.body);
    markStepUp(sess.id);
    closed.length = 0;
    const r = await post(`/auth/script-tokens/${s.row.id}/revoke`);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { ok: true, revoked: s.row.id, closedSessions: 2 });
    assert.deepEqual(closed, [[{ scriptTokenId: s.row.id }, 'revoked']]);
    const t = sqlite.prepare('SELECT ended_at, end_reason FROM script_tokens WHERE id = ?').get(s.row.id) as { ended_at: string | null; end_reason: string };
    assert.ok(t.ended_at);
    assert.equal(t.end_reason, 'revoked');
    assert.equal((sqlite.prepare('SELECT ended_at FROM oauth_families WHERE id = ?').get(s.family.id) as { ended_at: string | null }).ended_at, null, '가족은 그대로');
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'script_token_revoked' ORDER BY id DESC LIMIT 1").get() as { detail: string };
    assert.equal(ev.detail, `${s.row.id} sessions=2`);
    assert.equal((await post(`/auth/script-tokens/${s.row.id}/revoke`)).statusCode, 409);
    assert.equal((await post('/auth/script-tokens/st_0000000000000000/revoke')).statusCode, 404);
    assert.equal((await post('/auth/script-tokens/zzz/revoke')).statusCode, 404);
  });

  test('남의 로그인의 스크립트 토큰은 404', async () => {
    sqlite
      .prepare("INSERT OR IGNORE INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_other_ntc', 'other-ntc', 'x', 'y', ?, ?)")
      .run(T0.toISOString(), T0.toISOString());
    const c = client('claude-code (other)');
    const f = startFamily({ userId: 'u_other_ntc', clientId: c, ip: LAN }, new Date()).family;
    const r = createScriptToken({ familyId: f.id, note: 'x', ip: LAN }, new Date());
    assert.ok(r.ok);
    markStepUp(sess.id);
    assert.equal((await post(`/auth/script-tokens/${r.row.id}/revoke`)).statusCode, 404);
  });

  test('안내 — /help/login 7 절(스크립트) · claim_machine 대기 안내에 스크립트 토큰 머리', async () => {
    const h = await app.inject({ method: 'GET', url: '/help/login', remoteAddress: LAN });
    assert.equal(h.statusCode, 200);
    assert.match(h.body, /<h2>7\. 스크립트\(셸에서 허브를 부를 때\)<\/h2>/);
    assert.match(h.body, /issue_script_token/);
    assert.match(h.body, /~\/\.claude\/hub-script-token/);
    // 11-30 D17 후속 — 허브 여럿에 붙은 기기에 나중에 더한 허브의 자리(설정 스크립트 · 받는 명령과 같은 이름)
    assert.match(h.body, /~\/\.claude\/mcphub-ca\.d\/&lt;이름표&gt;\.script-token/);
    assert.ok(!/hubst_[A-Za-z0-9]/.test(h.body), '토큰 꼴 없음');
    const server = new McpServer({ name: 'notice-test-6', version: '0.0.0' });
    registerAllTools(server);
    const claim = (server as unknown as { _registeredTools: Record<string, { description?: string }> })._registeredTools.claim_machine;
    // 11-14(리포트 #2201 ②) — 지시("붙이세요") 대신 사실: 셸 호출이 받는 머리 · 받는 툴
    assert.match(
      claim.description ?? '',
      /머리 Authorization: Bearer 의 스크립트 토큰\(issue_script_token 으로 받는다\)을 받습니다/,
    );
    // 12-18 토큰 파일 자리는 401 본문 · /help/login 7 절이 말한다 — 툴 설명에 경로를 되풀이하지 않는다
    assert.doesNotMatch(claim.description ?? '', /~\/\.claude\//);
    assert.match(claim.description ?? '', /401 본문에 토큰 파일 자리가 있습니다/);
  });
});
