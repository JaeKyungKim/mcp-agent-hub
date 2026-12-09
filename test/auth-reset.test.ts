// 다시 정하기 — 기본 · --all(11-07 · 소유자 "권장대로 진행" — 휴대폰 바뀜 · 분실 질문 뒤 · src/auth/reset.ts · docs/DESIGN-hub-auth.md 0-2).
// 지키는 것: 기본 = 대시보드 세션만 끊는다(이미 된 MCP 로그인 · 스크립트 토큰 · 짝지은 기기 토큰 · 승인된 브라우저는 그대로 — 휴대폰이 바뀌어도
//   머신이 안 멈춘다) · --all = 그 사람의 산 MCP 로그인 · 그 가족의 스크립트 토큰 · 기기 토큰 · 승인된 브라우저를 끝(까닭 reset) → 그 토큰들이
//   확인에서 떨어진다 · 남의 것은 그대로 · 시간으로 이미 끝난 로그인은 기록을 안 바꾼다 · 끝낸 수가 기록(auth_events)에 남는다.
// ⛔ 시험도 비밀(토큰 · 코드)을 출력하지 않는다 — 단언 실패 메시지에 토큰을 싣지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-reset-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession } from '../src/auth/web-session';
import { resetAccount } from '../src/auth/reset';
import { approveDevice, createDeviceToken, verifyDeviceToken } from '../src/auth/oauth/devices';
import { createScriptToken, verifyScriptToken } from '../src/auth/oauth/script-tokens';
import { getFamily, saveClient, startFamily, verifyAccess } from '../src/auth/oauth/store';

const LAN = '192.168.1.110';
const OTHER = 'u_other_person';
let ownerId = '';

before(() => {
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  const t = new Date().toISOString();
  sqlite.prepare("INSERT INTO hub_users (id, login, password_hash, totp_box, created_at, updated_at) VALUES (?, 'other', 'x', 'y', ?, ?)").run(OTHER, t, t);
  saveClient({ clientId: 'cl_reset', clientName: 'claude-code (mcp-agent-hub)', redirectUris: ['claude://cb'], ip: LAN });
});

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    /* 지우기 실패는 시험 결과와 무관 */
  }
});

/** 한 사람의 로그인 한 벌 — MCP 로그인(가족) + 그 가족의 스크립트 토큰 + 짝지은 기기 토큰 + 승인된 브라우저 */
function kit(userId: string, now = new Date()) {
  const fam = startFamily({ userId, clientId: 'cl_reset', ip: LAN }, now);
  const st = createScriptToken({ familyId: fam.family.id, note: 'hub_mcp', ip: LAN }, now);
  // 합 타입(ok: true | false) — 방금 연 가족이라 늘 ok 지만, 아니면 여기서 멈춘다(그 뒤 token 을 쓴다)
  if (!st.ok) throw new Error(`스크립트 토큰을 못 만들었다: ${st.reason}`);
  const dt = createDeviceToken({ userId, name: 'ubuntu-box', boundIp: LAN }, now);
  const br = approveDevice({ userId, via: 'code', ip: LAN, ua: 'Mozilla/5.0 test' }, now);
  return { fam, st, dt, br };
}
/** 그 한 벌이 아직 쓰이나(토큰은 확인 함수로 · 브라우저는 회수 칸) */
function alive(k: ReturnType<typeof kit>) {
  const br = sqlite.prepare('SELECT revoked_at r FROM hub_devices WHERE id = ?').get(k.br.device.id) as { r: string | null };
  return {
    access: verifyAccess(k.fam.pair.access).ok,
    script: verifyScriptToken(k.st.token, LAN).ok,
    device: verifyDeviceToken(k.dt.token, LAN).ok,
    browser: br.r === null,
  };
}
const ALIVE = { access: true, script: true, device: true, browser: true };
const ENDED = { access: false, script: false, device: false, browser: false };

describe('다시 정하기 — 기본 · --all(11-07)', () => {
  test('기본 = 대시보드 세션만 — MCP 로그인 · 스크립트 토큰 · 기기 토큰 · 승인된 브라우저는 그대로(휴대폰 바뀜)', () => {
    const k = kit(ownerId);
    createSession(ownerId, LAN, 'ua');
    const r = resetAccount('owner');
    assert.ok(r.ok && r.revoked >= 1, '대시보드 세션은 끊는다');
    assert.ok(r.ok && r.all === undefined, '기본은 --all 수를 싣지 않는다');
    assert.deepEqual(alive(k), ALIVE);
  });

  test('--all = 그 사람의 산 MCP 로그인 · 그 가족의 스크립트 토큰 · 기기 토큰 · 승인된 브라우저를 끝 · 남의 것 · 시간으로 끝난 것은 그대로 · 기록에 수', () => {
    const mine = kit(ownerId);
    const theirs = kit(OTHER);
    const old = startFamily({ userId: ownerId, clientId: 'cl_reset', ip: LAN }, new Date(Date.now() - 25 * 60 * 60 * 1000)); // 시간으로 이미 끝
    const r = resetAccount('owner', new Date(), process.env, { all: true });
    assert.ok(r.ok);
    // 앞 칸(기본)이 남겨 둔 한 벌 + 이 칸의 한 벌 = 산 것 둘씩 · 시간으로 끝난 로그인은 세지 않는다
    assert.deepEqual(r.ok && r.all, { families: 2, scriptTokens: 2, deviceTokens: 2, browsers: 2 });
    assert.deepEqual(alive(mine), ENDED);
    assert.deepEqual(alive(theirs), ALIVE, '남의 것은 그대로');
    assert.equal(getFamily(mine.fam.family.id)?.endReason, 'reset');
    assert.equal(getFamily(old.family.id)?.endedAt, null, '시간으로 끝난 로그인은 기록을 안 바꾼다');
    const ev = sqlite.prepare("SELECT detail FROM auth_events WHERE kind = 'reset' ORDER BY rowid DESC LIMIT 1").get() as { detail: string };
    assert.match(ev.detail, /--all\): MCP 로그인 2 · 스크립트 토큰 2 · 기기 토큰 2 · 승인된 브라우저 2/);
  });
});
