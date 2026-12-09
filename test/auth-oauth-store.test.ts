// 2a-1 저장소(drizzle/0039 · src/auth/oauth/{secret,store,devices}.ts) — 표 · 끝 계산 · 회전 · 재사용 · 기기 토큰(docs/DESIGN-auth-2a-1.md 3 · 4 · 7 절).
// 경로 · 문은 다음 커밋들 — 여기는 표를 읽고 쓰는 함수가 규칙(F2 A · P5 · P6 · P7 · 2-7)대로인지만 본다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { sqlite } from '../src/db';
import { hashRef, hasShape, newSecret, PREFIX, secretHash } from '../src/auth/oauth/secret';
import {
  ACCESS_MS,
  authDaily,
  clientKindOf,
  countAuthSession,
  endFamily,
  extendFamily,
  FAMILY_IDLE_MS,
  familyAbsoluteAt,
  familyAtCap,
  familyEndsAt,
  familyIdleFrom,
  familyLive,
  getClient,
  getFamily,
  noteFamilyCall,
  redirectKind,
  rotateRefresh,
  saveClient,
  startFamily,
  verifyAccess,
  type FamilyClock,
} from '../src/auth/oauth/store';
import { localDate } from '../src/util/local-time';
import {
  approveDevice,
  approvedDeviceCount,
  createDeviceToken,
  DEVICE_TOKEN_MS,
  deviceCookie,
  deviceTokenEndingSoon,
  extendDeviceToken,
  liveDevice,
  revokeDevice,
  revokeDeviceToken,
  verifyDeviceToken,
} from '../src/auth/oauth/devices';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const T0 = new Date('2026-11-05T01:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60 * 1000;
const H = 60 * MIN;
const DAY = 24 * H;
/** 옛 규칙 A(11-07 배포 전 로그인) — absolute_at = 로그인 + 24시간 */
const LEGACY_MS = 24 * H;

before(() => {
  const ins = sqlite.prepare(
    "INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES (?, ?, 'x', 'y', ?, ?)",
  );
  ins.run('u_owner', 'owner', T0.toISOString(), T0.toISOString());
  ins.run('u_other', 'other', T0.toISOString(), T0.toISOString());
});

let seq = 0;
function client(uris: string[] = ['http://localhost:51771/callback']) {
  const c = saveClient({ clientId: `cli_${++seq}`, clientName: 'claude-code (mcp-agent-hub)', redirectUris: uris, ip: '10.0.0.5' }, T0);
  assert.ok(c, '셋업: 클라이언트가 저장돼야 한다');
  return c;
}

describe('비밀 도우미', () => {
  test('접두사 + 43자 base64url · 꼴 검사 · 해시 앞 8자', () => {
    const t = newSecret(PREFIX.access);
    assert.ok(hasShape(t, PREFIX.access));
    assert.equal(hasShape(t, PREFIX.refresh), false, '다른 접두사');
    assert.equal(hasShape(t + 'x', PREFIX.access), false, '길이');
    assert.equal(hasShape(t.slice(0, -1) + '!', PREFIX.access), false, '글자');
    assert.equal(hashRef(secretHash(t)).length, 8);
  });
});

describe('클라이언트(DCR) — redirect_uri 꼴 · 지우기 금지', () => {
  test('⭐ 받는 꼴: claude:// = app · 루프백 http = cli · 그 밖은 null', () => {
    assert.equal(redirectKind('claude://claude.ai/mcp-auth-callback/sdk'), 'app');
    assert.equal(redirectKind('http://localhost:63159/callback'), 'cli');
    assert.equal(redirectKind('http://127.0.0.1:3334/oauth/callback'), 'cli');
    assert.equal(redirectKind('http://[::1]:8080/callback'), 'cli');
    for (const bad of ['https://evil.example/cb', 'http://192.168.0.9:5000/cb', 'http://localhost.evil.example/cb', 'javascript:alert(1)', 'http://user:pw@localhost/cb', 'http://localhost/cb#x', 42, ''])
      assert.equal(redirectKind(bad), null, String(bad));
  });

  test('묶음 종류: 하나라도 못 받으면 null · 섞이면 other · 빈 목록 null', () => {
    assert.equal(clientKindOf(['claude://claude.ai/x']), 'app');
    assert.equal(clientKindOf(['claude://claude.ai/x', 'http://localhost:1/cb']), 'other');
    assert.equal(clientKindOf(['http://localhost:1/cb', 'https://evil.example/cb']), null);
    assert.equal(clientKindOf([]), null);
    assert.equal(clientKindOf('http://localhost:1/cb'), null);
  });

  test('못 받는 꼴이면 쓰지 않는다 · 받으면 다시 읽힌다', () => {
    assert.equal(saveClient({ clientId: 'cli_bad', redirectUris: ['https://evil.example/cb'] }, T0), null);
    assert.equal(getClient('cli_bad'), undefined);
    const c = client(['claude://claude.ai/mcp-auth-callback/sdk']);
    assert.equal(getClient(c.clientId)?.kind, 'app');
  });

  test('⭐ 클라이언트 등록은 지울 수 없다(트리거 · I14)', () => {
    const c = client();
    assert.throws(() => sqlite.prepare('DELETE FROM oauth_clients WHERE client_id = ?').run(c.clientId), /oauth_client_delete_forbidden/);
    assert.ok(getClient(c.clientId));
  });
});

describe('가족 · 끝 계산(11-07 다시 정함 — 쉬면 24시간 · 상한 13일 뒤 첫 04:00 · 리포트 #2208 00 절)', () => {
  /** 허브 현지 시각(시험이 도는 PC 의 시계) — 상한은 현지 04:00 이라 기대값도 현지로 만든다 */
  const local = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);
  const clockOf = (o: Partial<FamilyClock> & { startedAt: string }): FamilyClock => ({
    absoluteAt: familyAbsoluteAt(new Date(o.startedAt)),
    lastCallAt: null,
    extendedAt: null,
    endedAt: null,
    ...o,
  });

  test('⭐ 상한 = 로그인 + 13일 뒤 처음 오는 04:00(현지) — 경계 넷 · 달 넘김 · 길이 13 ~ 14일', () => {
    assert.equal(familyAbsoluteAt(local(2026, 11, 5, 10)), local(2026, 11, 19, 4).toISOString(), '10시 로그인 → 13일 뒤 10시 → 다음 날 04:00');
    assert.equal(familyAbsoluteAt(local(2026, 11, 5, 3)), local(2026, 11, 18, 4).toISOString(), '03시 로그인 → 13일 뒤 03시 → 그날 04:00');
    assert.equal(familyAbsoluteAt(local(2026, 11, 5, 4)), local(2026, 11, 18, 4).toISOString(), '04:00 딱 → 그때');
    assert.equal(familyAbsoluteAt(local(2026, 11, 5, 4, 0, 0, 1)), local(2026, 11, 19, 4).toISOString(), '04:00 지나 1ms → 다음 날 04:00');
    assert.equal(familyAbsoluteAt(local(2026, 10, 25, 23, 59)), local(2026, 11, 8, 4).toISOString(), '달 넘김');
    for (const h of [0, 3, 4, 5, 12, 23]) {
      const s = local(2026, 11, 5, h, 30);
      const len = Date.parse(familyAbsoluteAt(s)) - s.getTime();
      assert.ok(len >= 13 * DAY && len < 14 * DAY, `${h}:30 로그인 → 상한까지 ${len / H}시간`);
    }
  });

  test('⭐ 로그인 = 가족 + 첫 쌍 · 상한 칸 · 첫 끝 = +24시간 · access = +1시간 · refresh 줄 = 상한', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId, ip: '10.0.0.5' }, T0);
    assert.equal(family.absoluteAt, familyAbsoluteAt(T0));
    assert.equal(family.extendedAt, null);
    assert.equal(familyEndsAt(family), at(FAMILY_IDLE_MS).toISOString(), '툴 호출 0 = 로그인 + 24시간');
    assert.equal(Date.parse(pair.accessExpiresAt) - T0.getTime(), ACCESS_MS);
    assert.equal(pair.refreshExpiresAt, family.absoluteAt);
    assert.ok(hasShape(pair.access, PREFIX.access) && hasShape(pair.refresh, PREFIX.refresh));
    const v = verifyAccess(pair.access, at(1000));
    assert.ok(v.ok && v.family.id === family.id);
  });

  test('끝 경계: 끝 1ms 전은 살아 있고 끝 시각에는 아니다 · 끝낸 가족은 끝낸 때 · 망가진 칸 = 끝난 쪽', () => {
    const f = clockOf({ startedAt: T0.toISOString() });
    assert.equal(familyLive(f, at(FAMILY_IDLE_MS - 1)), true);
    assert.equal(familyLive(f, at(FAMILY_IDLE_MS)), false);
    assert.equal(familyEndsAt({ ...f, endedAt: at(H).toISOString() }), at(H).toISOString());
    assert.equal(familyLive({ ...f, endedAt: at(H).toISOString() }, at(1)), false);
    assert.equal(familyLive({ ...f, startedAt: 'x' }, T0), false, '읽을 수 없는 시각');
    assert.equal(familyIdleFrom({ startedAt: T0.toISOString(), lastCallAt: at(5 * H).toISOString(), extendedAt: at(3 * H).toISOString() }), at(5 * H).getTime());
  });

  test('⭐ 쉬면 끝 — 마지막 툴 호출 + 24시간(23시간 59분 쉼 = 통과 · 24시간 = 거절) · access 확인 · 갱신이 같은 끝을 따른다', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    assert.ok(noteFamilyCall(family.id, at(10 * H)));
    const f = getFamily(family.id)!;
    assert.equal(familyEndsAt(f), at(34 * H).toISOString());
    assert.equal(familyLive(f, at(10 * H + 23 * H + 59 * MIN)), true, '23시간 59분 쉼 = 살아 있다');
    assert.equal(familyLive(f, at(34 * H)), false, '24시간 쉼 = 끝');
    const r = rotateRefresh(pair.refresh, c.clientId, null, at(33 * H + 30 * MIN));
    assert.equal(r.kind, 'ok');
    if (r.kind !== 'ok') return;
    assert.equal(r.pair.accessExpiresAt, at(34 * H).toISOString(), 'access 도 쉬는 끝까지만');
    assert.equal(verifyAccess(r.pair.access, at(34 * H - 1)).ok, true);
    assert.deepEqual(verifyAccess(r.pair.access, at(34 * H)), { ok: false, reason: 'family_ended' });
    assert.equal(rotateRefresh(r.pair.refresh, c.clientId, null, at(34 * H)).kind, 'ended', '쉬어서 끝난 뒤의 갱신 = 거절');
  });

  test('⭐ 갱신만으로는 쉬는 시계가 안 밀린다(원칙 ② — tools/call 만 센다)', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    let refresh = pair.refresh;
    for (let i = 1; i <= 23; i++) {
      const r = rotateRefresh(refresh, c.clientId, null, at(i * H));
      assert.equal(r.kind, 'ok', `${i}시간째 갱신`);
      if (r.kind === 'ok') refresh = r.pair.refresh;
    }
    assert.equal(familyEndsAt(getFamily(family.id)!), at(24 * H).toISOString(), '매시간 갱신해도 로그인 + 24시간');
    assert.equal(rotateRefresh(refresh, c.clientId, null, at(24 * H)).kind, 'ended');
  });

  test('⭐ 일하는 중엔 refresh 가 옛 쉬는 끝에 먼저 끝나지 않는다(refresh 줄의 끝 = 상한 · 살아 있나는 familyLive)', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const r1 = rotateRefresh(pair.refresh, c.clientId, null, at(23 * H + 30 * MIN));
    assert.equal(r1.kind, 'ok');
    if (r1.kind !== 'ok') return;
    assert.equal(r1.pair.accessExpiresAt, at(24 * H).toISOString(), '쉬는 끝 30분 전 갱신 = access 30분');
    assert.equal(r1.pair.refreshExpiresAt, family.absoluteAt);
    assert.ok(noteFamilyCall(family.id, at(23 * H + 40 * MIN)), '그 사이 툴 호출 — 쉬는 끝이 밀린다');
    assert.deepEqual(verifyAccess(r1.pair.access, at(24 * H + 10 * MIN)), { ok: false, reason: 'expired' }, 'access 는 받을 때의 끝에 만료');
    assert.equal(rotateRefresh(r1.pair.refresh, c.clientId, null, at(24 * H + 10 * MIN)).kind, 'ok', '가족은 살아 있다 — 다시 로그인하지 않는다');
  });

  test('⭐ 상한 — 하루도 안 쉬어도 상한에 끝(상한 1ms 전 통과 · 상한 = 거절)', () => {
    const c = client();
    const { family } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const cap = Date.parse(family.absoluteAt);
    for (let t = T0.getTime() + 20 * H; t < cap - H; t += 20 * H) assert.ok(noteFamilyCall(family.id, new Date(t)));
    assert.ok(noteFamilyCall(family.id, new Date(cap - H)), '상한 1시간 전에도 호출');
    const f = getFamily(family.id)!;
    assert.equal(familyEndsAt(f), family.absoluteAt);
    assert.equal(familyAtCap(f), true);
    assert.equal(familyLive(f, new Date(cap - 1)), true);
    assert.equal(familyLive(f, new Date(cap)), false);
  });

  test('⭐ 옛 로그인(배포 전 · absolute_at = 로그인 + 24시간)은 옛 상한대로 — 호출이 있어도 · [연장]도 at_cap', () => {
    const c = client();
    const { family } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    sqlite.prepare('UPDATE oauth_families SET absolute_at = ? WHERE id = ?').run(at(LEGACY_MS).toISOString(), family.id);
    assert.ok(noteFamilyCall(family.id, at(23 * H)));
    const f = getFamily(family.id)!;
    assert.equal(familyEndsAt(f), at(LEGACY_MS).toISOString(), '마지막 호출 + 24시간이 아니라 옛 끝');
    assert.equal(familyAtCap(f), true);
    assert.equal(familyLive(f, at(LEGACY_MS)), false);
    const r = extendFamily(family.id, at(23 * H + 30 * MIN));
    assert.equal(r.ok ? 'ok' : r.reason, 'at_cap');
    assert.equal(getFamily(family.id)?.extendedAt, null, 'at_cap 은 쓰지 않는다');
  });

  test('⭐ [연장] — 쉬는 시계를 지금으로 · 툴 호출 칸은 그대로 · 상한은 못 넘는다 · 끝난 로그인 · 없는 로그인', () => {
    const c = client();
    const { family } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const r1 = extendFamily(family.id, at(20 * H));
    assert.ok(r1.ok);
    if (!r1.ok) return;
    assert.equal(r1.endsAt, at(44 * H).toISOString());
    assert.equal(r1.atCap, false);
    const f1 = getFamily(family.id)!;
    assert.equal(f1.extendedAt, at(20 * H).toISOString());
    assert.equal(f1.lastCallAt, null, '연장은 툴 호출이 아니다(기동 뒤 돌아옴 · 마지막 툴 호출이 읽는 칸)');
    assert.equal(familyEndsAt(f1), r1.endsAt, '끝 계산 함수와 같은 값');
    const cap = Date.parse(family.absoluteAt);
    for (let t = T0.getTime() + 40 * H; t <= cap - 25 * H; t += 20 * H) assert.ok(extendFamily(family.id, new Date(t)).ok);
    assert.ok(extendFamily(family.id, new Date(cap - 25 * H)).ok, '끝 = 상한 1시간 전(아직 상한 아님)');
    const r2 = extendFamily(family.id, new Date(cap - 2 * H));
    assert.ok(r2.ok && r2.atCap && r2.endsAt === family.absoluteAt, '상한까지만 늘어난다');
    const r3 = extendFamily(family.id, new Date(cap - H));
    assert.equal(r3.ok ? 'ok' : r3.reason, 'at_cap');
    const r4 = extendFamily(family.id, new Date(cap));
    assert.equal(r4.ok ? 'ok' : r4.reason, 'ended');
    const gone = extendFamily('fam_0000000000000000', T0);
    assert.equal(gone.ok ? 'ok' : gone.reason, 'not_found');
    const { family: f2 } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    assert.ok(endFamily(f2.id, 'revoked', at(H)));
    const r5 = extendFamily(f2.id, at(2 * H));
    assert.equal(r5.ok ? 'ok' : r5.reason, 'ended', '회수된 로그인');
  });

  test('⭐ 끝 가까이 회전하면 access 는 가족 끝까지만(min(1시간, 끝))', () => {
    const c = client();
    const { pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const r = rotateRefresh(pair.refresh, c.clientId, '10.0.0.5', at(FAMILY_IDLE_MS - 10 * 60 * 1000));
    assert.equal(r.kind, 'ok');
    if (r.kind !== 'ok') return;
    assert.equal(r.pair.accessExpiresAt, at(FAMILY_IDLE_MS).toISOString(), '10분 남았으면 access 도 10분');
    assert.equal(verifyAccess(r.pair.access, at(FAMILY_IDLE_MS)).ok, false);
  });

  test('access 검증 — 모름 · 꼴 아님 · 만료 · 가족 끝', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    assert.deepEqual(verifyAccess(newSecret(PREFIX.access), T0), { ok: false, reason: 'unknown' });
    assert.deepEqual(verifyAccess(pair.refresh, T0), { ok: false, reason: 'unknown' }, 'refresh 로는 못 들어온다');
    assert.deepEqual(verifyAccess('Bearer ' + pair.access, T0), { ok: false, reason: 'unknown' });
    assert.deepEqual(verifyAccess(pair.access, at(ACCESS_MS)), { ok: false, reason: 'expired' });
    assert.ok(endFamily(family.id, 'revoked', at(1000)));
    assert.equal(endFamily(family.id, 'revoked', at(2000)), false, '두 번째는 그대로');
    assert.deepEqual(verifyAccess(pair.access, at(3000)), { ok: false, reason: 'family_ended' });
    assert.equal(getFamily(family.id)?.endReason, 'revoked');
  });

  test('실제 호출 표시는 분에 한 번만 쓴다(원칙 ②) · 끝낸 가족엔 안 쓴다', () => {
    const c = client();
    const { family } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    assert.equal(noteFamilyCall(family.id, at(1000)), true);
    assert.equal(noteFamilyCall(family.id, at(30_000)), false);
    assert.equal(noteFamilyCall(family.id, at(61_001)), true);
    assert.equal(getFamily(family.id)?.lastCallAt, at(61_001).toISOString());
    assert.ok(endFamily(family.id, 'revoked', at(70_000)));
    assert.equal(noteFamilyCall(family.id, at(200_000)), false, '끝낸 가족');
    assert.equal(getFamily(family.id)?.lastCallAt, at(61_001).toISOString());
  });
});

describe('refresh 회전 · 재사용', () => {
  test('⭐ 회전: 새 쌍이 통하고 옛 refresh 는 쓰임 · 마지막 갱신 · 주소', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId, ip: '10.0.0.5' }, T0);
    const r = rotateRefresh(pair.refresh, c.clientId, '10.0.0.6', at(55 * 60 * 1000));
    assert.equal(r.kind, 'ok');
    if (r.kind !== 'ok') return;
    assert.ok(verifyAccess(r.pair.access, at(56 * 60 * 1000)).ok);
    const f = getFamily(family.id)!;
    assert.equal(f.lastRefreshAt, at(55 * 60 * 1000).toISOString());
    assert.equal(f.lastIp, '10.0.0.6');
    const used = sqlite.prepare('SELECT used_at FROM oauth_tokens WHERE hash = ?').get(secretHash(pair.refresh)) as { used_at: string };
    assert.equal(used.used_at, at(55 * 60 * 1000).toISOString());
  });

  test('⭐ 쓰인 refresh 가 다시 오면 = 재사용 → 가족 끝(reuse) → 새 쌍도 막힌다', () => {
    const c = client();
    const { family, pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const first = rotateRefresh(pair.refresh, c.clientId, null, at(1000));
    assert.equal(first.kind, 'ok');
    const again = rotateRefresh(pair.refresh, c.clientId, null, at(60_000));
    assert.equal(again.kind, 'reused');
    assert.equal(getFamily(family.id)?.endReason, 'reuse');
    if (first.kind === 'ok') {
      assert.deepEqual(verifyAccess(first.pair.access, at(61_000)), { ok: false, reason: 'family_ended' });
      assert.equal(rotateRefresh(first.pair.refresh, c.clientId, null, at(62_000)).kind, 'ended', '끝난 가족의 새 refresh 도');
    }
  });

  test('다른 클라이언트의 refresh · 모르는 · 꼴 아님 = invalid(쓰지 않는다)', () => {
    const a = client();
    const b = client();
    const { pair } = startFamily({ userId: 'u_owner', clientId: a.clientId }, T0);
    assert.equal(rotateRefresh(pair.refresh, b.clientId, null, at(1000)).kind, 'invalid');
    assert.equal(rotateRefresh(newSecret(PREFIX.refresh), a.clientId, null, at(1000)).kind, 'invalid');
    assert.equal(rotateRefresh(pair.access, a.clientId, null, at(1000)).kind, 'invalid');
    assert.equal(rotateRefresh(pair.refresh, a.clientId, null, at(2000)).kind, 'ok', '거절은 쓰임 표시를 안 남겼다');
  });

  test('가족 끝 뒤 refresh = ended', () => {
    const c = client();
    const { pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    assert.equal(rotateRefresh(pair.refresh, c.clientId, null, at(FAMILY_IDLE_MS)).kind, 'ended');
  });
});

describe('승인된 브라우저(hub_devices)', () => {
  test('승인 → 살아 있음 · 다른 사람 · 회수 · 수', () => {
    assert.equal(approvedDeviceCount('u_owner'), 0, '처음엔 0 — 첫 기기는 일회용 코드(P3)');
    const { token, device } = approveDevice({ userId: 'u_owner', via: 'code', ip: '10.0.0.5', ua: 'Chrome' }, T0);
    assert.equal(device.id, secretHash(token));
    assert.ok(liveDevice(token, 'u_owner', at(1000)));
    assert.equal(liveDevice(token, 'u_other', at(1000)), null, '다른 사람의 기기로는 안 된다');
    assert.equal(liveDevice(newSecret(), 'u_owner', at(1000)), null);
    assert.equal(approvedDeviceCount('u_owner'), 1);
    assert.ok(revokeDevice(device.id, 'revoked', at(2000)));
    assert.equal(liveDevice(token, 'u_owner', at(3000)), null);
    assert.equal(approvedDeviceCount('u_owner'), 0);
  });

  test('쿠키 = __Host- · Secure · HttpOnly · SameSite=Lax · Path=/ · 1년', () => {
    const c = deviceCookie('abc');
    assert.match(c, /^__Host-hub_device=abc; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000$/);
    assert.doesNotMatch(c, /Domain=/);
  });
});

describe('기기 토큰(짝지은 머신 · 2-7)', () => {
  test('⭐ 만들기 → 묶인 IP 에서만 통과 · 다른 IP = other_ip · IPv4-mapped 는 같은 주소', () => {
    const { token, row } = createDeviceToken({ userId: 'u_owner', name: 'ubuntu-22', ownerLabel: 'dev@box', boundIp: '10.0.0.15' }, T0);
    assert.ok(hasShape(token, PREFIX.device));
    assert.equal(Date.parse(row.expiresAt) - T0.getTime(), DEVICE_TOKEN_MS);
    assert.equal(verifyDeviceToken(token, '10.0.0.15', at(1000)).ok, true);
    assert.equal(verifyDeviceToken(token, '::ffff:10.0.0.15', at(2000)).ok, true);
    const other = verifyDeviceToken(token, '10.0.0.16', at(3000));
    assert.ok(!other.ok && other.reason === 'other_ip');
    assert.deepEqual(verifyDeviceToken(newSecret(PREFIX.device), '10.0.0.15', T0), { ok: false, reason: 'unknown' });
    assert.deepEqual(verifyDeviceToken(newSecret(PREFIX.access), '10.0.0.15', T0), { ok: false, reason: 'unknown' }, 'OAuth access 꼴은 기기 토큰이 아니다');
  });

  test('⭐ 30일 끝 → expired · 연장 = 지금 + 30일(토큰 그대로) · 회수 뒤엔 연장 · 통과 모두 안 됨', () => {
    const { token, row } = createDeviceToken({ userId: 'u_owner', name: 'srv', boundIp: '10.0.0.20' }, T0);
    const end = verifyDeviceToken(token, '10.0.0.20', at(DEVICE_TOKEN_MS));
    assert.ok(!end.ok && end.reason === 'expired');
    const ext = extendDeviceToken(row.id, at(DEVICE_TOKEN_MS + H));
    assert.equal(ext?.expiresAt, at(DEVICE_TOKEN_MS + H + DEVICE_TOKEN_MS).toISOString());
    assert.equal(verifyDeviceToken(token, '10.0.0.20', at(DEVICE_TOKEN_MS + 2 * H)).ok, true, '같은 토큰이 다시 통한다(K8)');
    assert.ok(revokeDeviceToken(row.id, 'revoked', at(DEVICE_TOKEN_MS + 3 * H)));
    const rv = verifyDeviceToken(token, '10.0.0.20', at(DEVICE_TOKEN_MS + 4 * H));
    assert.ok(!rv.ok && rv.reason === 'revoked');
    assert.equal(extendDeviceToken(row.id, at(DEVICE_TOKEN_MS + 5 * H)), null, '회수된 것은 연장 못 한다');
  });

  test('끝 7일 안 = 알림 · 그 전 · 끝난 뒤 · 회수는 아님', () => {
    const r = { expiresAt: at(DEVICE_TOKEN_MS).toISOString(), revokedAt: null };
    assert.equal(deviceTokenEndingSoon(r, at(DEVICE_TOKEN_MS - 8 * 24 * H)), false);
    assert.equal(deviceTokenEndingSoon(r, at(DEVICE_TOKEN_MS - 7 * 24 * H)), true);
    assert.equal(deviceTokenEndingSoon(r, at(DEVICE_TOKEN_MS)), false);
    assert.equal(deviceTokenEndingSoon({ ...r, revokedAt: T0.toISOString() }, at(DEVICE_TOKEN_MS - H)), false);
  });

  test('마지막 사용은 분에 한 번만 쓴다', () => {
    const { token, row } = createDeviceToken({ userId: 'u_owner', name: 'srv2', boundIp: '10.0.0.21' }, T0);
    verifyDeviceToken(token, '10.0.0.21', at(1000));
    verifyDeviceToken(token, '10.0.0.21', at(30_000));
    const r1 = sqlite.prepare('SELECT last_used_at FROM device_tokens WHERE id = ?').get(row.id) as { last_used_at: string };
    assert.equal(r1.last_used_at, at(1000).toISOString());
  });
});

describe('인증 갈래별 세션 수(mcp_auth_daily)', () => {
  test('같은 날 · 갈래 · 주소 · 클라이언트는 더하고 다르면 따로 · 현지 날짜', () => {
    const now = new Date(2026, 10, 5, 23, 59, 0);
    countAuthSession({ kind: 'none', ip: '10.0.0.5', client: 'claude-code 2.1.309' }, now);
    countAuthSession({ kind: 'none', ip: '10.0.0.5', client: 'claude-code 2.1.309' }, now);
    countAuthSession({ kind: 'oauth', ip: '10.0.0.5', client: 'claude-code 2.1.309' }, now);
    countAuthSession({ kind: 'none', ip: '10.0.0.5', client: null }, new Date(2026, 10, 6, 0, 1, 0));
    assert.equal(localDate(now), '2026-11-05');
    const rows = authDaily('2026-11-05');
    const none = rows.find((r) => r.day === '2026-11-05' && r.kind === 'none');
    assert.equal(none?.sessions, 2);
    assert.equal(rows.find((r) => r.kind === 'oauth')?.sessions, 1);
    assert.equal(rows.find((r) => r.day === '2026-11-06')?.client, '');
  });
});

describe('비밀 위생 — 원문은 표에 없다(I13)', () => {
  test('⭐ 만든 토큰 · 쿠키 원문이 어느 새 표의 어느 칸에도 없다', () => {
    const c = client();
    const { pair } = startFamily({ userId: 'u_owner', clientId: c.clientId }, T0);
    const { token: cookie } = approveDevice({ userId: 'u_owner', via: 'number' }, T0);
    const { token: dev } = createDeviceToken({ userId: 'u_owner', name: 'srv3', boundIp: '10.0.0.30' }, T0);
    const dump = ['oauth_clients', 'oauth_families', 'oauth_tokens', 'hub_devices', 'device_tokens', 'mcp_auth_daily']
      .map((t) => JSON.stringify(sqlite.prepare(`SELECT * FROM ${t}`).all()))
      .join('\n');
    for (const raw of [pair.access, pair.refresh, cookie, dev]) assert.equal(dump.includes(raw), false, '원문이 표에 있다');
    assert.ok(dump.includes(secretHash(pair.access)), '해시는 있다(시험이 빈손이 아님)');
  });

  test('새 저장소 파일은 로그를 찍지 않는다(찍는 일은 문 · 경로 쪽 — 지문 8자만)', () => {
    for (const f of ['secret.ts', 'store.ts', 'devices.ts']) {
      const src = readFileSync(join('src', 'auth', 'oauth', f), 'utf8');
      assert.doesNotMatch(src, /\blog\(|console\./, f);
    }
  });
});
