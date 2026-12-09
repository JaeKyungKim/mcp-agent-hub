// 2a-2 ② 스크립트 토큰 — 받는 표(src/auth/oauth/script-pickup.ts) · 툴 issue_script_token(src/tools/script-token.ts) · 받는 주소
// POST /script-token(src/auth/oauth/script-pickup-api.ts) · /mcp 문의 hubst_ 갈래 · 세션 묶기 · 닫기(src/auth/mcp-gate.ts) · 다른 주소 경고
// (src/auth/script-warn.ts) — docs/DESIGN-auth-2a-2.md 5 · 6-1 절 · 끝 기준 ① ③ ④.
// 지키는 것: 토큰 원문은 툴 응답에 없다(받는 명령만 · Q1) · 표는 한 번 · 10분 · 그 세션 주소에서만(다른 주소면 태운다) · 상한 ·
//   로그인한(OAuth) 세션만 받는다(기기 · 운영 · 인증 없음 = 안내 · 스크립트 세션 = 거절) · 받는 주소 = text/plain 한 번 · no-store ·
//   새로 받으면 옛 토큰 세션을 닫는다 · /mcp 는 끝난 토큰을 401(무인증으로 안 내린다) · 가족 끝에 그 가족의 스크립트 세션도 닫는다 ·
//   스트림 수명 = 가족 끝 · 받아 간 주소 밖은 기록 + 경고 한 번(막지 않음) · 토큰 · 표 원문은 출력에 0(I13).
// ⛔ 시험도 토큰 · 표 원문을 단언 메시지 · 출력에 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Request, Response } from 'express';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-script-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import {
  bindingMismatch,
  boundOf,
  gateMcp,
  mcpGateVerdict,
  sessionsMatching,
  setAuthSessionCloser,
  streamDeadlineMs,
  type AuthMatch,
  type McpAuth,
} from '../src/auth/mcp-gate';
import { claimPickup, forgetPickups, issuePickup, MAX_PICKUP_OPEN, MAX_PICKUP_PER_FAMILY, MAX_PICKUP_PER_IP_HOUR, PICKUP_MS } from '../src/auth/oauth/script-pickup';
import { createScriptToken, revokeScriptToken, verifyScriptToken } from '../src/auth/oauth/script-tokens';
import { newSecret, PREFIX } from '../src/auth/oauth/secret';
import { endFamily, familyEndsAt, saveClient, startFamily, type OAuthFamily } from '../src/auth/oauth/store';
import { forgetScriptOtherIp } from '../src/auth/script-warn';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { deviceKeyOf, sessionAuthFrom, setSessionAuth } from '../src/mcp/session-auth';
import { pickupCommand, registerIssueScriptToken } from '../src/tools/script-token';
import { caLabel, setHubTlsForTest, type HubTls } from '../src/util/hub-tls';
import { makeToolHarness, type ToolResult } from './helpers';

const LAN = '192.168.0.31';
const OTHER = '192.168.0.77';
const HOUR = 60 * 60 * 1000;
let ownerId = '';
let app: FastifyInstance;
let offApp: FastifyInstance;
const secrets: string[] = [];
const out: string[] = [];
const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

type FakeReq = Parameters<typeof mcpGateVerdict>[0];
const req = (headers: Record<string, string> = {}, ip = LAN): FakeReq => ({ headers, socket: { remoteAddress: ip } }) as unknown as FakeReq;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

let seq = 0;
function family(now = new Date(), ip = LAN): OAuthFamily {
  const c = saveClient({ clientId: `cl_st_${++seq}`, clientName: 'claude-code', redirectUris: ['http://localhost:5/cb'], ip }, now);
  assert.ok(c, '셋업: 클라이언트');
  return startFamily({ userId: ownerId, clientId: c.clientId, ip }, now).family;
}

function token(fam: OAuthFamily, now = new Date(), ip = LAN) {
  const r = createScriptToken({ familyId: fam.id, ip }, now);
  assert.ok(r.ok, '셋업: 스크립트 토큰');
  secrets.push(r.token);
  return r;
}

const eventsOf = (kind: string): string[] => sqlite.prepare('SELECT detail FROM auth_events WHERE kind = ? ORDER BY rowid').pluck().all(kind) as string[];

before(async () => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'h', totpBox: 'b', totpStep: 0 });
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  offApp = await buildApiApp({ loginMode: 'off', hostPolicy: null });
  const tap = (real: typeof realOut) =>
    function (this: unknown, chunk: string | Uint8Array, ...rest: unknown[]): boolean {
      out.push(String(chunk));
      return (real as (...x: unknown[]) => boolean)(chunk, ...rest);
    } as typeof process.stdout.write;
  process.stdout.write = tap(realOut);
  process.stderr.write = tap(realErr);
});

after(async () => {
  process.stdout.write = realOut;
  process.stderr.write = realErr;
  setAuthSessionCloser(null);
  await app?.close();
  await offApp?.close();
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('받는 표(script-pickup.ts · Q1 — 한 번 · 10분 · 그 세션 주소)', () => {
  beforeEach(() => forgetPickups());
  const T = Date.parse('2026-11-06T12:00:00.000Z');

  test('⭐ 한 번 · 10분 안 · 표를 받은 주소에서만 — 두 번째는 없다', () => {
    const r = issuePickup({ familyId: 'fam_a', ip: LAN, agent: 'ws-p-a', note: 'hub_mcp' }, T);
    assert.ok(r.ok);
    secrets.push(r.ticket);
    assert.ok(r.ticket.startsWith(PREFIX.pickup) && r.ticket.length === PREFIX.pickup.length + 43);
    assert.equal(r.expiresAt, T + PICKUP_MS);
    assert.deepEqual(claimPickup(r.ticket, LAN, T + PICKUP_MS - 1), { ok: true, familyId: 'fam_a', agent: 'ws-p-a', note: 'hub_mcp', ip: LAN });
    assert.deepEqual(claimPickup(r.ticket, LAN, T + 2), { ok: false, reason: 'unknown' });
  });

  test('⭐ 10분이 지나면 끝(쓰면 지운다)', () => {
    const r = issuePickup({ familyId: 'fam_b', ip: LAN }, T);
    assert.ok(r.ok);
    secrets.push(r.ticket);
    assert.deepEqual(claimPickup(r.ticket, LAN, T + PICKUP_MS), { ok: false, reason: 'expired' });
    assert.deepEqual(claimPickup(r.ticket, LAN, T + PICKUP_MS + 1), { ok: false, reason: 'unknown' });
  });

  test('⭐ 다른 주소면 거절 · 그 표는 태운다(본래 머신도 다시 받아야)', () => {
    const r = issuePickup({ familyId: 'fam_c', ip: LAN }, T);
    assert.ok(r.ok);
    secrets.push(r.ticket);
    assert.deepEqual(claimPickup(r.ticket, OTHER, T + 1), { ok: false, reason: 'other_ip', boundIp: LAN, familyId: 'fam_c' });
    assert.deepEqual(claimPickup(r.ticket, LAN, T + 2), { ok: false, reason: 'unknown' });
  });

  test('IPv4-mapped 는 같은 주소 · 꼴이 아니면 모름', () => {
    const r = issuePickup({ familyId: 'fam_d', ip: `::ffff:${LAN}` }, T);
    assert.ok(r.ok);
    secrets.push(r.ticket);
    assert.equal(claimPickup(r.ticket, LAN, T + 1).ok, true);
    for (const t of [undefined, '', 'Bearer x', newSecret(PREFIX.script), newSecret(PREFIX.pickup)]) assert.deepEqual(claimPickup(t, LAN, T), { ok: false, reason: 'unknown' });
  });

  test('⭐ 상한 — 한 가족 열린 3 · 쓰면 자리가 난다', () => {
    const got = [1, 2, 3].map(() => issuePickup({ familyId: 'fam_cap', ip: LAN }, T));
    for (const g of got) assert.ok(g.ok);
    const over = issuePickup({ familyId: 'fam_cap', ip: LAN }, T + 1000);
    assert.equal(!over.ok && over.reason, 'limit_family');
    assert.equal(!over.ok && over.retryAfterMs, PICKUP_MS - 1000);
    assert.equal(MAX_PICKUP_PER_FAMILY, 3);
    const first = got[0];
    assert.ok(first.ok);
    assert.equal(claimPickup(first.ticket, LAN, T + 2000).ok, true);
    assert.equal(issuePickup({ familyId: 'fam_cap', ip: LAN }, T + 3000).ok, true);
  });

  test('⭐ 상한 — 한 주소 1시간 30(쓴 표도 센다) · 1시간 뒤 다시', () => {
    for (let i = 0; i < MAX_PICKUP_PER_IP_HOUR; i++) {
      const r = issuePickup({ familyId: `fam_ip_${i}`, ip: LAN }, T + i);
      assert.ok(r.ok, `셋업 ${i}`);
      assert.equal(claimPickup(r.ticket, LAN, T + i).ok, true);
    }
    const over = issuePickup({ familyId: 'fam_ip_x', ip: LAN }, T + 100);
    assert.equal(!over.ok && over.reason, 'limit_ip');
    assert.ok(!over.ok && over.retryAfterMs > 0 && over.retryAfterMs <= HOUR);
    assert.equal(issuePickup({ familyId: 'fam_ip_y', ip: OTHER }, T + 100).ok, true, '다른 주소는 따로 센다');
    assert.equal(issuePickup({ familyId: 'fam_ip_x', ip: LAN }, T + HOUR).ok, true, '1시간 뒤 다시');
  });

  test('상한 — 열린 표 100', () => {
    for (let i = 0; i < MAX_PICKUP_OPEN; i++) assert.ok(issuePickup({ familyId: `fam_open_${i}`, ip: `10.9.${Math.floor(i / 200)}.${i % 200}` }, T).ok, `셋업 ${i}`);
    const over = issuePickup({ familyId: 'fam_open_x', ip: '10.9.9.9' }, T);
    assert.equal(!over.ok && over.reason, 'limit_open');
  });
});

describe('툴 issue_script_token(Q1 · Q3)', () => {
  beforeEach(() => forgetPickups());
  const { handlers } = makeToolHarness([registerIssueScriptToken]);
  const URL_IN = new URL('http://192.168.0.210:4000/mcp');
  const callIn = async (sid: string, args: Record<string, unknown> = {}) =>
    JSON.parse(
      ((await (handlers.issue_script_token as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, { sessionId: sid, requestInfo: { url: URL_IN } })).content[0].text),
    );
  const oauthSession = (sid: string, fam: OAuthFamily) =>
    setSessionAuth(sid, sessionAuthFrom({ kind: 'oauth', familyId: fam.id, userId: ownerId, clientId: fam.clientId, expiresAt: 0 }, LAN));

  test('⭐ 로그인한 세션 → 받는 명령만(토큰 원문 없음) · 이 로그인의 끝 · 쓰는 법 · 401 이면', async () => {
    const fam = family();
    oauthSession('sid-oauth', fam);
    const r = await callIn('sid-oauth', { from_agent_id: 'ws-p-a', note: 'hub_mcp' });
    assert.equal(r.issued, true);
    const m = /'(hubsp_[A-Za-z0-9_-]{43})'/.exec(r.pickup.command);
    assert.ok(m, '받는 명령에 받는 표가 있다');
    secrets.push(m[1]);
    assert.match(r.pickup.command, /^\( umask 077; mkdir -p "\$HOME\/\.claude" && f="\$HOME\/\.claude\/hub-script-token" && printf 'Authorization: Bearer %s\\n' '/);
    assert.match(r.pickup.command, /\| curl -fsS(?: --cacert "\$\{NODE_EXTRA_CA_CERTS:-\$HOME\/\.claude\/mcphub-ca\.pem\}")? -X POST -H @- "https?:\/\/192\.168\.0\.210:4001\/script-token" -o "\$f\.new" && mv -f "\$f\.new" "\$f" && echo "saved ~\/\.claude\/hub-script-token" \)$/);
    assert.equal(r.pickup.command.includes('--cacert'), r.pickup.command.includes('"https://'), 'https 허브일 때만 CA 를 붙인다');
    assert.equal(r.pickup.once, true);
    assert.equal(r.pickup.valid_minutes, 10);
    assert.equal(r.token_file, '~/.claude/hub-script-token');
    assert.equal(r.token_ends_at, familyEndsAt(fam));
    assert.match(r.use, /Authorization: Bearer/);
    assert.match(r.on_401, /issue_script_token 을 다시/);
    assert.doesNotMatch(JSON.stringify(r), /hubst_[A-Za-z0-9_-]{43}/, '토큰 원문이 응답에 없다');
    const c = claimPickup(m[1], LAN);
    assert.ok(c.ok && c.familyId === fam.id && c.agent === 'ws-p-a' && c.note === 'hub_mcp');
  });

  test('⭐ 로그인 안 한 · 짝지은 · 운영 세션은 안내만(새 표 없음)', async () => {
    const none = await callIn('sid-unknown');
    assert.deepEqual([none.issued, none.reason, none.pickup], [false, 'not_logged_in', undefined]);
    setSessionAuth('sid-none', sessionAuthFrom({ kind: 'none' }, LAN));
    assert.equal((await callIn('sid-none')).reason, 'not_logged_in');
    setSessionAuth('sid-device', sessionAuthFrom({ kind: 'device', tokenId: 'dvt_1', userId: ownerId, name: 'srv' }, LAN));
    const dev = await callIn('sid-device');
    assert.deepEqual([dev.issued, dev.reason], [false, 'paired_machine']);
    assert.match(dev.use, /mcphub-device-token/);
    setSessionAuth('sid-ops', sessionAuthFrom({ kind: 'ops' }, '127.0.0.1'));
    const ops = await callIn('sid-ops');
    assert.deepEqual([ops.issued, ops.reason], [false, 'hub_pc_ops']);
  });

  test('⭐ 스크립트 토큰으로 연 세션은 받을 수 없다', async () => {
    const fam = family();
    setSessionAuth(
      'sid-script',
      sessionAuthFrom({ kind: 'script', tokenId: 'st_x', familyId: fam.id, userId: ownerId, clientId: fam.clientId, endsAt: 0, issuedIp: LAN }, LAN),
    );
    const r = await callIn('sid-script');
    assert.equal(r.error, 'script_session');
  });

  test('끝난 로그인 = login_ended · 상한을 넘으면 pickup_limited + retry_after_s', async () => {
    const ended = family();
    oauthSession('sid-ended', ended);
    endFamily(ended.id, 'revoked');
    assert.equal((await callIn('sid-ended')).error, 'login_ended');
    const fam = family();
    oauthSession('sid-cap', fam);
    for (let i = 0; i < MAX_PICKUP_PER_FAMILY; i++) {
      const ok = await callIn('sid-cap');
      assert.equal(ok.issued, true);
      secrets.push((/'(hubsp_[A-Za-z0-9_-]{43})'/.exec(ok.pickup.command) as RegExpExecArray)[1]);
    }
    const over = await callIn('sid-cap');
    assert.deepEqual([over.error, over.reason], ['pickup_limited', 'limit_family']);
    assert.ok(over.retry_after_s > 0);
  });

  test('받는 명령의 꼴 — https 허브면 CA · 받는 표는 printf 로(curl 명령 인자에 안 남는다)', () => {
    const cmd = pickupCommand('https://hub.example:4001', 'hubsp_TICKET');
    assert.ok(cmd.includes(`--cacert "\${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}"`));
    assert.ok(cmd.includes(`printf 'Authorization: Bearer %s\\n' 'hubsp_TICKET' | curl`));
    assert.doesNotMatch(cmd.split('| curl')[1], /hubsp_TICKET/, 'curl 쪽 인자에 받는 표가 없다');
    assert.equal(pickupCommand('http://127.0.0.1:4001', 'hubsp_T').includes('--cacert'), false);
  });

  test('⭐ 한 기기 · 허브 여럿(11-28) — 받는 명령이 허브별 표시를 보고 자리를 고른다 · 이름표 없으면 옛 명령 바이트 그대로 · 응답에 허브별 자리', async () => {
    const old = pickupCommand('https://hub.example:4001', 'hubsp_T', null);
    assert.equal(
      old,
      `( umask 077; mkdir -p "$HOME/.claude" && f="$HOME/.claude/hub-script-token" && printf 'Authorization: Bearer %s\\n' 'hubsp_T' | curl -fsS --cacert "\${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}" -X POST -H @- "https://hub.example:4001/script-token" -o "$f.new" && mv -f "$f.new" "$f" && echo "saved ~/.claude/hub-script-token" )`,
      '이름표가 없으면 옛 명령 그대로',
    );
    const cmd = pickupCommand('https://hub.example:4001', 'hubsp_T', '1a2b3c4d');
    assert.ok(cmd.includes('{ [ ! -f "$HOME/.claude/mcphub-ca.d/1a2b3c4d.own-tokens" ] || { f="$HOME/.claude/mcphub-ca.d/1a2b3c4d.script-token"; s="~/.claude/mcphub-ca.d/1a2b3c4d.script-token"; }; }'));
    assert.ok(cmd.endsWith('&& echo "saved $s" )'));
    assert.equal(caLabel('AB:CD:EF:01:23:45:67:89:FF'), 'abcdef01');
    assert.equal(caLabel(''), null);
    // HTTPS 허브면(지문이 있다) 응답에 허브별 자리 · 이 허브의 이름표로 만든 명령
    setHubTlsForTest({ fingerprint256: '9F:8E:7D:6C:5B:4A:39:28:00' } as HubTls);
    try {
      const fam = family();
      oauthSession('sid-split', fam);
      const r = await callIn('sid-split');
      assert.equal(r.issued, true);
      secrets.push((/'(hubsp_[A-Za-z0-9_-]{43})'/.exec(r.pickup.command) as RegExpExecArray)[1]);
      assert.equal(r.token_file, '~/.claude/hub-script-token');
      assert.equal(r.token_file_per_hub, '~/.claude/mcphub-ca.d/9f8e7d6c.script-token');
      assert.match(r.token_file_note, /9f8e7d6c\.own-tokens/);
      assert.ok(r.pickup.command.includes('mcphub-ca.d/9f8e7d6c.own-tokens'));
    } finally {
      setHubTlsForTest(null);
    }
  });
});

describe('받는 주소 POST /script-token(script-pickup-api.ts)', () => {
  beforeEach(() => forgetPickups());
  const post = (a: FastifyInstance, ticket: string | null, ip = LAN) =>
    a.inject({ method: 'POST', url: '/script-token', remoteAddress: ip, headers: ticket === null ? {} : bearer(ticket) });
  const ticketOf = (fam: OAuthFamily, ip = LAN, agent = 'ws-p-a') => {
    const p = issuePickup({ familyId: fam.id, ip, agent, note: 'hub_mcp' });
    assert.ok(p.ok, '셋업: 받는 표');
    secrets.push(p.ticket);
    return p.ticket;
  };

  test('⭐ 표 한 번 → 200 text/plain 토큰(줄바꿈 없음) · no-store · 그 토큰이 통한다 · 기록엔 id 만 · 두 번째 = 401', async () => {
    const fam = family();
    const t = ticketOf(fam);
    const r = await post(app, t);
    assert.equal(r.statusCode, 200);
    assert.match(String(r.headers['content-type']), /^text\/plain/);
    assert.equal(r.headers['cache-control'], 'no-store');
    const tok = r.body;
    secrets.push(tok);
    assert.ok(tok.startsWith(PREFIX.script) && tok.length === PREFIX.script.length + 43, '토큰 꼴(줄바꿈 없음)');
    const v = verifyScriptToken(tok, LAN);
    assert.ok(v.ok);
    assert.deepEqual([v.family.id, v.row.note, v.row.issuedAgent, v.row.issuedIp], [fam.id, 'hub_mcp', 'ws-p-a', LAN]);
    const ev = eventsOf('script_token_issued').pop() as string;
    assert.ok(ev.startsWith(v.row.id) && ev.includes(`fam=${fam.id}`) && !ev.includes(tok));
    const again = await post(app, t);
    assert.equal(again.statusCode, 401);
    assert.equal(again.json().error, 'pickup_invalid');
  });

  test('⭐ 다른 주소 → 401 · 표는 탄다 · 기록(bound=)', async () => {
    const t = ticketOf(family());
    const before = eventsOf('script_pickup_other_ip').length;
    const r = await post(app, t, OTHER);
    assert.equal(r.statusCode, 401);
    assert.equal(r.json().error, 'pickup_invalid');
    assert.deepEqual(eventsOf('script_pickup_other_ip').slice(before), [`bound=${LAN}`]);
    assert.equal((await post(app, t, LAN)).statusCode, 401, '태운 표는 본래 머신도 못 쓴다');
  });

  test('머리 없음 · 꼴 아님 · 다른 갈래 토큰 = 401 pickup_invalid', async () => {
    for (const t of [null, 'garbage', newSecret(PREFIX.script), newSecret(PREFIX.access)]) {
      const r = await post(app, t);
      assert.equal(r.statusCode, 401);
      assert.equal(r.json().error, 'pickup_invalid');
    }
  });

  test('⭐ 그 사이 로그인이 끝나면 401 login_ended(토큰을 만들지 않는다)', async () => {
    const fam = family();
    const t = ticketOf(fam);
    endFamily(fam.id, 'revoked');
    const r = await post(app, t);
    assert.equal(r.statusCode, 401);
    assert.equal(r.json().error, 'login_ended');
    assert.equal(sqlite.prepare('SELECT count(*) FROM script_tokens WHERE family_id = ?').pluck().get(fam.id), 0);
  });

  test('⭐ 새로 받으면 옛 토큰은 끝 + 그 토큰으로 묶인 세션을 닫는다(원칙 ①)', async () => {
    const closed: Array<[AuthMatch, string]> = [];
    setAuthSessionCloser((m, why) => {
      closed.push([m, why]);
      return 1;
    });
    try {
      const fam = family();
      const first = (await post(app, ticketOf(fam))).body;
      secrets.push(first);
      const firstId = (verifyScriptToken(first, LAN) as { ok: true; row: { id: string } }).row.id;
      assert.deepEqual(closed, [], '처음엔 닫을 것이 없다');
      const second = (await post(app, ticketOf(fam))).body;
      secrets.push(second);
      assert.deepEqual(closed, [[{ scriptTokenId: firstId }, 'replaced']]);
      assert.equal((verifyScriptToken(first, LAN) as { ok: false; reason: string }).reason, 'ended');
      assert.equal(verifyScriptToken(second, LAN).ok, true);
    } finally {
      setAuthSessionCloser(null);
    }
  });

  test('로그인 모드가 session 이 아니면 404 login_off(평문 · 루프백 허브에선 토큰을 안 준다)', async () => {
    const r = await post(offApp, ticketOf(family()));
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().error, 'login_off');
  });
});

describe('/mcp 문 — 스크립트 토큰 갈래(6-1)', () => {
  const NOW = () => new Date();

  test('⭐ 맞는 토큰 → script · 가족 · 클라이언트 · 끝(= 가족 끝) · 받아 간 주소', () => {
    const fam = family();
    const t = token(fam);
    const v = mcpGateVerdict(req(bearer(t.token)), 'session', NOW());
    assert.ok(v.ok);
    assert.deepEqual(v.auth, {
      kind: 'script',
      tokenId: t.row.id,
      familyId: fam.id,
      userId: ownerId,
      clientId: fam.clientId,
      endsAt: Date.parse(familyEndsAt(fam)),
      issuedIp: LAN,
    });
  });

  test('⭐ 새로 받아 옛것 · 회수 · 가족 끝 · 모르는 토큰 = 401(무인증으로 안 내린다)', () => {
    const fam = family();
    const old = token(fam);
    const cur = token(fam);
    const reason = (t: string) => {
      const v = mcpGateVerdict(req(bearer(t)), 'session', NOW());
      assert.equal(v.ok, false);
      return !v.ok && v.status === 401 && v.invalidToken ? v.reason : `?${JSON.stringify(v)}`;
    };
    assert.equal(reason(old.token), 'script_ended');
    assert.ok(revokeScriptToken(cur.row.id));
    assert.equal(reason(cur.token), 'script_ended');
    const fam2 = family();
    const t2 = token(fam2);
    endFamily(fam2.id, 'revoked');
    assert.equal(reason(t2.token), 'script_family_ended');
    assert.equal(reason(newSecret(PREFIX.script)), 'script_unknown');
  });

  test('로그인 모드가 session 이 아니면 문이 없다(머리가 있어도 지금과 같다)', () => {
    const t = token(family());
    assert.deepEqual(mcpGateVerdict(req(bearer(t.token)), 'off', NOW()), { ok: true, auth: { kind: 'none' } });
  });

  test('⭐ 받아 간 주소 밖에서 쓰면 통과 + 기록 · 경고 한 번(같은 토큰 · 주소) · 받아 간 주소는 기록 없음', () => {
    forgetScriptOtherIp();
    const t = token(family());
    const res = {} as Response;
    const before = eventsOf('script_token_other_ip').length;
    for (let i = 0; i < 2; i++) assert.equal(gateMcp(req(bearer(t.token), OTHER) as unknown as Request, res, 'session', null)?.kind, 'script');
    assert.equal(gateMcp(req(bearer(t.token), LAN) as unknown as Request, res, 'session', null)?.kind, 'script');
    assert.deepEqual(eventsOf('script_token_other_ip').slice(before), [`${t.row.id} issued=${LAN}`]);
  });

  test('⭐ 세션 묶기 — 같은 토큰 = 같은 세션 · 새로 받은 토큰 = 다른 신원(404 → 다시 initialize)', () => {
    const fam = family();
    const a = token(fam);
    const b = token(fam);
    const authOf = (t: string) => (mcpGateVerdict(req(bearer(t)), 'session', NOW()) as { ok: true; auth: McpAuth }).auth;
    const bound = boundOf(authOf(b.token));
    assert.deepEqual(bound, { kind: 'script', ref: b.row.id, family: fam.id });
    assert.equal(bindingMismatch(bound, authOf(b.token)), false);
    assert.equal(bindingMismatch({ kind: 'script', ref: a.row.id, family: fam.id }, authOf(b.token)), true);
  });

  test('⭐ 닫기 — 가족이 끝나면 그 가족의 OAuth · 스크립트 세션 모두 · 토큰 회수는 그 토큰 세션만 · 다른 가족은 그대로', () => {
    const metas = {
      s_oauth: { auth: { kind: 'oauth' as const, ref: 'fam_A' } },
      s_script: { auth: { kind: 'script' as const, ref: 'st_1', family: 'fam_A' } },
      s_script2: { auth: { kind: 'script' as const, ref: 'st_2', family: 'fam_A' } },
      s_other: { auth: { kind: 'script' as const, ref: 'st_9', family: 'fam_B' } },
      s_device: { auth: { kind: 'device' as const, ref: 'dvt_1' } },
      s_none: { auth: { kind: 'none' as const, ref: null } },
    };
    assert.deepEqual(sessionsMatching(metas, { familyId: 'fam_A' }), ['s_oauth', 's_script', 's_script2']);
    assert.deepEqual(sessionsMatching(metas, { scriptTokenId: 'st_1' }), ['s_script']);
    assert.deepEqual(sessionsMatching(metas, { deviceTokenId: 'dvt_1' }), ['s_device']);
    assert.deepEqual(sessionsMatching(metas, { scriptTokenId: 'fam_A' }), [], '토큰 id 자리에 가족 id 가 와도 엉뚱한 세션을 안 닫는다');
  });

  test('스트림 수명 = 가족 끝(access 가 없다 · 원칙 ①) · 세션 → 로그인 · 기기 키 = 그 가족의 클라이언트', () => {
    const fam = family();
    const t = token(fam);
    const v = mcpGateVerdict(req(bearer(t.token)), 'session', NOW());
    assert.ok(v.ok && v.auth.kind === 'script');
    const now = Date.now();
    assert.equal(streamDeadlineMs(v.auth, now), Date.parse(familyEndsAt(fam)) - now);
    assert.equal(streamDeadlineMs({ ...v.auth, endsAt: now - 5 }, now), 0);
    const login = sessionAuthFrom(v.auth, LAN);
    assert.deepEqual(login, { kind: 'script', userId: ownerId, familyId: fam.id, clientId: fam.clientId, scriptTokenId: t.row.id, ip: LAN });
    assert.deepEqual(deviceKeyOf(login), { kind: 'client', ref: fam.clientId });
  });
});

describe('로그 위생(I13)', () => {
  test('⭐ 토큰 · 받는 표 원문이 출력에 0 · 받아 감 · 다른 주소 줄은 나왔다', () => {
    const text = out.join('');
    assert.ok(secrets.length > 10, '시험이 비밀을 모았다(빈손 아님)');
    for (const s of secrets) assert.ok(!text.includes(s), '토큰 · 표 하나가 출력에 나왔다');
    assert.match(text, /스크립트 토큰 st_[0-9a-f]{16} 을 192\.168\.0\.31 에 줬다/);
    assert.match(text, /받아 간 주소\(192\.168\.0\.31\) 밖에서 썼다 ip=192\.168\.0\.77/);
  });
});
