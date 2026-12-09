// 2a-2 저장소(drizzle/0040 · src/auth/oauth/script-tokens.ts · store.ts 셸 쓰기 수 · src/auth/agent-devices.ts · src/mcp/session-auth.ts)
// — 표 · 함수가 규칙(Q2 가족과 함께 끝 · 한 가족에 산 토큰 하나 · Q5 다른 기기 24시간 · 분에 한 번)대로인지만 본다(docs/DESIGN-auth-2a-2.md 4 · 5 · 6-1 · 8 절).
// 툴 · 받는 주소 · /mcp 문 · 셸 경로 · 경고는 다음 커밋들.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { newSecret, PREFIX, secretHash } from '../src/auth/oauth/secret';
import { countShellAuth, endFamily, saveClient, shellDaily, startFamily } from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import { createScriptToken, revokeScriptToken, scriptTokensOfFamily, verifyScriptToken } from '../src/auth/oauth/script-tokens';
import { forgetAgentDeviceMemo, noteAgentDevice, S1_WINDOW_MS } from '../src/auth/agent-devices';
import { deviceKeyOf, forgetSessionAuth, sessionAuthFrom, sessionAuthOf, setSessionAuth } from '../src/mcp/session-auth';
import { resolvePrincipal } from '../src/auth/principal';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const T0 = new Date('2026-11-06T09:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;

before(() => {
  sqlite
    .prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES ('u_owner', 'owner', 'x', 'y', ?, ?)")
    .run(T0.toISOString(), T0.toISOString());
});

let seq = 0;
function login(now = T0) {
  const c = saveClient({ clientId: `cli2_${++seq}`, clientName: 'claude-code (mcp-agent-hub)', redirectUris: ['http://localhost:51771/callback'] }, now);
  assert.ok(c, '셋업: 클라이언트가 저장돼야 한다');
  return startFamily({ userId: 'u_owner', clientId: c.clientId, ip: '10.0.0.5' }, now).family;
}

function issued(familyId: string, now = T0, extra: { note?: string; agent?: string; ip?: string } = {}) {
  const r = createScriptToken({ familyId, ...extra }, now);
  assert.ok(r.ok, `셋업: 토큰이 만들어져야 한다(${r.ok ? '' : r.reason})`);
  return r;
}

describe('스크립트 토큰(script_tokens · Q2 가족과 함께 끝)', () => {
  test('⭐ 받아 갈 때 만든다 → 통과 · 그 가족 · 꼴 hubst_ · 마지막 사용은 분에 한 번', () => {
    const fam = login();
    const { token, row } = issued(fam.id, T0, { note: 'hub_mcp', agent: 'ws-proj-a', ip: '10.0.0.5' });
    assert.ok(token.startsWith(PREFIX.script) && token.length === PREFIX.script.length + 43);
    assert.match(row.id, /^st_[0-9a-f]{16}$/);
    const v = verifyScriptToken(token, '10.0.0.5', at(10 * S));
    assert.ok(v.ok, '통과해야 한다');
    assert.equal(v.family.id, fam.id);
    const used = () => sqlite.prepare('SELECT last_used_at u, last_ip ip FROM script_tokens WHERE id = ?').get(row.id) as { u: string; ip: string };
    assert.equal(used().u, at(10 * S).toISOString());
    verifyScriptToken(token, '10.0.0.6', at(40 * S));
    assert.equal(used().u, at(10 * S).toISOString(), '1분 안에는 다시 안 쓴다');
    verifyScriptToken(token, '10.0.0.6', at(80 * S));
    assert.deepEqual(used(), { u: at(80 * S).toISOString(), ip: '10.0.0.6' }, '1분 뒤엔 다시 쓴다(주소도)');
  });

  test('⭐ 새로 받으면 옛것은 replaced → 옛것은 끝 · 새것만 통과', () => {
    const fam = login();
    const first = issued(fam.id);
    const second = issued(fam.id, at(5 * MIN));
    assert.deepEqual(second.replaced, [first.row.id]);
    const old = verifyScriptToken(first.token, null, at(6 * MIN));
    assert.equal(old.ok, false);
    assert.equal(!old.ok && old.reason, 'ended');
    assert.equal(!old.ok && old.row?.endReason, 'replaced');
    assert.ok(verifyScriptToken(second.token, null, at(6 * MIN)).ok, '새것은 통과');
    assert.equal(scriptTokensOfFamily(fam.id).length, 2, '옛것은 지우지 않는다(끝 표시만)');
  });

  test('⭐ 가족이 끝나면 토큰도 끝(따로 안 써도) — 24시간 끝 · 회수 · 끝난 가족에서는 못 받는다', () => {
    const fam = login();
    const { token, row } = issued(fam.id);
    const natural = verifyScriptToken(token, null, at(24 * H));
    assert.equal(!natural.ok && natural.reason, 'family_ended', '24시간 끝 = 가족 끝(규칙 A)');
    assert.ok(verifyScriptToken(token, null, at(24 * H - S)).ok, '끝 1초 전은 산다');
    assert.equal(sqlite.prepare('SELECT ended_at e FROM script_tokens WHERE id = ?').pluck().get(row.id), null, '가족 끝은 토큰 줄에 안 쓴다');
    const fam2 = login();
    const t2 = issued(fam2.id);
    assert.ok(endFamily(fam2.id, 'revoked', at(H)));
    const revoked = verifyScriptToken(t2.token, null, at(H + S));
    assert.equal(!revoked.ok && revoked.reason, 'family_ended');
    const again = createScriptToken({ familyId: fam2.id }, at(H + 2 * S));
    assert.equal(!again.ok && again.reason, 'family_ended', '끝난 가족에서는 못 받는다');
    const unknown = createScriptToken({ familyId: 'fam_nope' }, T0);
    assert.equal(!unknown.ok && unknown.reason, 'family_unknown');
  });

  test('회수 → 끝 · 두 번째 회수는 false · 다른 토큰은 그대로', () => {
    const fam = login();
    const { token, row } = issued(fam.id);
    assert.equal(revokeScriptToken(row.id, 'revoked', at(MIN)), true);
    assert.equal(revokeScriptToken(row.id, 'revoked', at(2 * MIN)), false);
    const v = verifyScriptToken(token, null, at(3 * MIN));
    assert.equal(!v.ok && v.reason, 'ended');
    assert.equal(!v.ok && v.row?.endReason, 'revoked');
  });

  test('모름 · 꼴 아님 · 다른 갈래의 꼴 = unknown(표를 안 본다)', () => {
    for (const t of [undefined, '', 'Bearer x', newSecret(PREFIX.access), newSecret(PREFIX.device), newSecret(PREFIX.script)]) {
      const v = verifyScriptToken(t, null, T0);
      assert.equal(!v.ok && v.reason, 'unknown', String(t).slice(0, 10));
    }
  });

  test('note 60자 · 받은 에이전트 · 주소 정규화(IPv4-mapped)', () => {
    const fam = login();
    const { row } = issued(fam.id, T0, { note: 'n'.repeat(80), agent: 'ws-p-a', ip: '::ffff:10.0.0.7' });
    assert.equal(row.note?.length, 60);
    assert.equal(row.issuedAgent, 'ws-p-a');
    assert.equal(row.issuedIp, '10.0.0.7');
  });
});

describe('셸 쓰기 수(shell_auth_daily)', () => {
  test('같은 날 · 경로 · 갈래 · 주소는 더하고 다르면 따로 · 현지 날짜', () => {
    countShellAuth({ route: 'claims', kind: 'none', ip: '10.0.0.15' }, T0);
    countShellAuth({ route: 'claims', kind: 'none', ip: '10.0.0.15' }, at(MIN));
    countShellAuth({ route: 'claims', kind: 'script', ip: '10.0.0.15' }, at(MIN));
    countShellAuth({ route: 'images', kind: 'none', ip: '10.0.0.15' }, at(MIN));
    countShellAuth({ route: 'claims', kind: 'none', ip: '10.0.0.16' }, at(MIN));
    const rows = shellDaily(localDate(T0)).filter((r) => r.day === localDate(T0));
    const n = (route: string, kind: string, ip: string) => rows.find((r) => r.route === route && r.kind === kind && r.ip === ip)?.requests;
    assert.equal(n('claims', 'none', '10.0.0.15'), 2);
    assert.equal(n('claims', 'script', '10.0.0.15'), 1);
    assert.equal(n('images', 'none', '10.0.0.15'), 1);
    assert.equal(n('claims', 'none', '10.0.0.16'), 1);
    assert.equal(localDate(new Date(2026, 10, 7, 0, 30)), '2026-11-07', '현지 날짜(로그 줄 머리와 같은 시계)');
  });
});

describe('에이전트 ID ↔ 기기(S1 · agent_auth_seen · Q5)', () => {
  const client = (ref: string) => ({ kind: 'client' as const, ref });

  test('⭐ 처음 보는 짝 = 깨어남 · 다른 기기가 없으면 경고 거리 없음', () => {
    forgetAgentDeviceMemo();
    const r = noteAgentDevice({ agentId: 's1-a', key: client('c1'), familyId: 'fam_1', ip: '10.0.0.5' }, T0);
    assert.deepEqual(r, { woke: true, others: [] });
  });

  test('⭐ 같은 클라이언트의 새 가족(다시 로그인)은 같은 짝 → 경고 0 — 11-06 17:03 → 18:37 교대', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-b', key: client('5d4bd112'), familyId: 'fam_old' }, T0);
    const r = noteAgentDevice({ agentId: 's1-b', key: client('5d4bd112'), familyId: 'fam_new' }, at(H + 34 * MIN));
    assert.deepEqual(r, { woke: false, others: [] });
    assert.equal(sqlite.prepare("SELECT last_family_id f FROM agent_auth_seen WHERE agent_id = 's1-b'").pluck().get(), 'fam_new');
  });

  test('⭐ 다른 기기가 24시간 안에 쓰면 깨어남 + 그 기기 · 같은 짝이 계속 보이는 동안은 다시 안 낸다', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-c', key: client('c1'), ip: '10.0.0.5' }, T0);
    const r = noteAgentDevice({ agentId: 's1-c', key: client('c2'), ip: '10.0.0.15' }, at(2 * H));
    assert.equal(r.woke, true);
    assert.deepEqual(r.others.map((o) => [o.kind, o.ref, o.lastSeenAt, o.lastIp]), [['client', 'c1', T0.toISOString(), '10.0.0.5']]);
    assert.deepEqual(noteAgentDevice({ agentId: 's1-c', key: client('c2') }, at(3 * H)), { woke: false, others: [] });
    assert.deepEqual(noteAgentDevice({ agentId: 's1-c', key: client('c1') }, at(4 * H)), { woke: false, others: [] }, '먼저 쓰던 기기도 깨어남 아님');
  });

  test('⭐ 24시간 넘게 안 보인 다른 기기는 경고 거리가 아니다', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-d', key: client('c1') }, T0);
    const r = noteAgentDevice({ agentId: 's1-d', key: client('c2') }, at(S1_WINDOW_MS + MIN));
    assert.deepEqual(r, { woke: true, others: [] });
  });

  test('24시간 넘게 쉬었다 다시 깨어난 짝은 다시 본다(겹침이 또 생기면 또 낸다)', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-e', key: client('c1') }, T0);
    assert.equal(noteAgentDevice({ agentId: 's1-e', key: client('c2') }, at(H)).others.length, 1);
    noteAgentDevice({ agentId: 's1-e', key: client('c1') }, at(20 * H));
    const back = noteAgentDevice({ agentId: 's1-e', key: client('c2') }, at(30 * H));
    assert.equal(back.woke, true, 'c2 는 29시간 쉬었다');
    assert.deepEqual(back.others.map((o) => o.ref), ['c1'], 'c1 은 10시간 전에 보였다');
  });

  test('⭐ 짝마다 분에 한 번만 쓴다 — 거름이 다른 기기의 깨어남을 가리지 않는다', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-f', key: client('c1') }, T0);
    noteAgentDevice({ agentId: 's1-f', key: client('c1') }, at(30 * S));
    assert.equal(sqlite.prepare("SELECT last_seen_at FROM agent_auth_seen WHERE agent_id = 's1-f'").pluck().get(), T0.toISOString(), '1분 안에는 다시 안 쓴다');
    const r = noteAgentDevice({ agentId: 's1-f', key: client('c2') }, at(40 * S));
    assert.equal(r.woke, true);
    assert.deepEqual(r.others.map((o) => o.ref), ['c1']);
  });

  test('기기 토큰 키도 같은 규칙 · 클라이언트와 기기 토큰은 다른 기기', () => {
    forgetAgentDeviceMemo();
    noteAgentDevice({ agentId: 's1-g', key: { kind: 'device', ref: 'dvt_1' } }, T0);
    const r = noteAgentDevice({ agentId: 's1-g', key: client('dvt_1') }, at(MIN));
    assert.deepEqual(r.others.map((o) => [o.kind, o.ref]), [['device', 'dvt_1']], '같은 글자라도 갈래가 다르면 다른 기기');
  });

  test('빈 ID · 너무 긴 ID · 빈 키는 세지 않는다', () => {
    forgetAgentDeviceMemo();
    for (const agentId of ['', '   ', 'x'.repeat(201)]) assert.deepEqual(noteAgentDevice({ agentId, key: client('c1') }, T0), { woke: false, others: [] });
    assert.deepEqual(noteAgentDevice({ agentId: 's1-h', key: client('') }, T0), { woke: false, others: [] });
    assert.equal(sqlite.prepare("SELECT count(*) FROM agent_auth_seen WHERE agent_id IN ('', 's1-h')").pluck().get(), 0);
  });
});

describe('세션 → 로그인(src/mcp/session-auth.ts · 6-1)', () => {
  test('문 판정 → 세션 로그인 · 기기 키(OAuth = 클라이언트 · 기기 토큰 = 그 토큰 · 인증 없음 · 운영 = 없음)', () => {
    const oauth = sessionAuthFrom({ kind: 'oauth', familyId: 'fam_1', userId: 'u_owner', clientId: 'c1', expiresAt: 0 }, '10.0.0.5');
    assert.deepEqual(oauth, { kind: 'oauth', userId: 'u_owner', familyId: 'fam_1', clientId: 'c1', ip: '10.0.0.5' });
    assert.deepEqual(deviceKeyOf(oauth), { kind: 'client', ref: 'c1' });
    const device = sessionAuthFrom({ kind: 'device', tokenId: 'dvt_1', userId: 'u_owner', name: 'srv' }, '10.0.0.15');
    assert.deepEqual(device, { kind: 'device', userId: 'u_owner', deviceTokenId: 'dvt_1', ip: '10.0.0.15' });
    assert.deepEqual(deviceKeyOf(device), { kind: 'device', ref: 'dvt_1' });
    for (const kind of ['none', 'ops'] as const) {
      const a = sessionAuthFrom({ kind }, '127.0.0.1');
      assert.deepEqual(a, { kind, ip: '127.0.0.1' });
      assert.equal(deviceKeyOf(a), null);
    }
    assert.equal(deviceKeyOf(undefined), null);
  });

  test('⭐ 해석기가 그 세션의 로그인을 준다 · 모르는 세션 · 세션 없음 = 없음 · 지우면 없음', () => {
    setSessionAuth('sid-2a2', sessionAuthFrom({ kind: 'oauth', familyId: 'fam_9', userId: 'u_owner', clientId: 'c9', expiresAt: 0 }, '10.0.0.5'));
    assert.equal(resolvePrincipal({ sessionId: 'sid-2a2' }).login?.familyId, 'fam_9');
    assert.equal(resolvePrincipal({ sessionId: 'sid-other' }).login, undefined);
    assert.equal('login' in resolvePrincipal({}), false, '세션 없음 = 칸 없음(옛 판정과 같은 꼴)');
    forgetSessionAuth('sid-2a2');
    assert.equal(sessionAuthOf('sid-2a2'), undefined);
    assert.equal(resolvePrincipal({ sessionId: 'sid-2a2' }).login, undefined);
  });
});

describe('표 · 칸(drizzle/0040)', () => {
  test('⭐ 알림은 같은 종류 · 대상의 열린 것이 하나(부분 UNIQUE) · 풀리거나 확인하면 새로 연다', () => {
    const ins = sqlite.prepare(
      "INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at) VALUES (?, 'login_ended', 'client', ?, 'high', 't', ?)",
    );
    ins.run('ntc_1', 'c1', T0.toISOString());
    assert.throws(() => ins.run('ntc_2', 'c1', T0.toISOString()), /UNIQUE/);
    ins.run('ntc_3', 'c2', T0.toISOString());
    sqlite.prepare("UPDATE hub_notices SET resolved_at = ? WHERE id = 'ntc_1'").run(at(H).toISOString());
    ins.run('ntc_4', 'c1', at(H).toISOString());
    sqlite.prepare("UPDATE hub_notices SET acked_at = ?, acked_by = 'sess_1234567' WHERE id = 'ntc_4'").run(at(2 * H).toISOString());
    ins.run('ntc_5', 'c1', at(2 * H).toISOString());
    const all = sqlite.prepare("INSERT INTO hub_notices (id, kind, target_kind, severity, text, created_at) VALUES (?, 'new_device', 'all', 'high', 't', ?)");
    all.run('ntc_6', T0.toISOString());
    assert.throws(() => all.run('ntc_7', T0.toISOString()), /UNIQUE/, "대상 '' 도 하나(NULL 이 아니라서)");
  });

  test('파일 주소에 로그인 칸 둘 — 비어도 된다(인증 없는 세션 = 지금과 같다)', () => {
    const cols = sqlite.prepare('PRAGMA table_info(hub_file_tokens)').all() as Array<{ name: string; notnull: number }>;
    for (const name of ['family_id', 'device_token_id']) {
      const c = cols.find((x) => x.name === name);
      assert.ok(c, `${name} 칸이 있어야 한다`);
      assert.equal(c.notnull, 0, `${name} 는 비어도 된다`);
    }
  });
});

describe('비밀 위생 — 원문은 표에 없다(I13)', () => {
  test('⭐ 스크립트 토큰 원문은 어느 새 표의 어느 칸에도 없다 · 해시는 있다', () => {
    const fam = login();
    const { token } = issued(fam.id);
    verifyScriptToken(token, '10.0.0.5', at(2 * MIN));
    const dump = ['script_tokens', 'agent_auth_seen', 'shell_auth_daily', 'hub_notices', 'oauth_families']
      .map((t) => JSON.stringify(sqlite.prepare(`SELECT * FROM ${t}`).all()))
      .join('\n');
    assert.equal(dump.includes(token), false, '원문이 표에 있다');
    assert.ok(dump.includes(secretHash(token)), '해시는 있다(시험이 빈손이 아님)');
  });

  test('새 저장소 파일은 로그를 찍지 않는다(찍는 일은 툴 · 경로 · 문 쪽 — 지문 8자만)', () => {
    for (const f of ['src/auth/oauth/script-tokens.ts', 'src/auth/agent-devices.ts', 'src/mcp/session-auth.ts']) {
      const src = readFileSync(join(...f.split('/')), 'utf8');
      assert.doesNotMatch(src, /\blog\(|console\./, f);
    }
  });
});
