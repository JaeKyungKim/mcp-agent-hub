// GET /auth/attention — 머리 띠 · 탭 배지의 수 둘만(리포트 #2211 인증-6 · 묶음 K · 2026-11-14 · src/auth/CLAUDE.md).
//   옛 판: 어느 탭에 있든 떠 있는 띠(hub-ui/src/auth/useAuthWaiting.ts)가 수 둘(기다리는 요청 · 열린 high 알림)을 위해 `GET /auth/overview`
//   전체(MCP 로그인 · 기기 토큰 · 승인된 브라우저 · 하루 세션 수 · 경고판 50 · 셸 쓰기)를 changed auth 마다 · 60초마다 받아 셌다.
//   ① 수 = overview 로 센 것과 같다(waiting.length · 열린 high 알림 = 화면 openNoticeCount) — 요청 · 짝짓기 · 알림(열림 · 풀림 · 확인 · high 아님)
//   ② 세션 · 모드 규칙은 overview 와 같다(세션 없으면 401 · 로그인 꺼짐 404 · https 필요 403) · 접근 표 = 세션(TOTP 다시 없음)
//   ③ 응답 = 수 둘뿐(주소 · 이름 · 번호 없음)
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-attn-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { REST_ACCESS } from '../src/auth/access';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { browserRequestFor, clearBrowserRequestsForTest } from '../src/auth/oauth/new-browser';
import { clearPairingsForTest, createPairing } from '../src/auth/oauth/pairing';
import { ackNotice, raiseNotice, resolveNotices } from '../src/auth/notices';

let app: FastifyInstance;
let ownerId = '';
const LAN = '192.168.1.120';
let sess: ReturnType<typeof createSession>;

before(async () => {
  app = await buildApiApp({ loginMode: 'session', hostPolicy: null });
  await app.ready();
  ownerId = newUserId();
  createOrResetOwner({ id: ownerId, login: 'owner', passwordHash: 'x', totpBox: 'y', totpStep: 0 });
  sess = createSession(ownerId, LAN, 'ua');
});
after(async () => {
  clearBrowserRequestsForTest();
  clearPairingsForTest();
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    rmSync(KEYS, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const get = (a: FastifyInstance, url: string, cookie = true) =>
  a.inject({ method: 'GET', url, remoteAddress: LAN, headers: cookie ? { cookie: `${SESSION_COOKIE}=${sess.token}` } : {} });

/** overview 로 센 띠 · 배지의 수 — 옛 화면이 하던 셈 그대로(waiting.length · 열린 high 알림) */
async function fromOverview(): Promise<{ waiting: number; notices: number }> {
  const r = await get(app, '/auth/overview');
  assert.equal(r.statusCode, 200, r.body);
  const o = r.json() as { waiting: unknown[]; notices: Array<{ open: boolean; severity: string }> };
  return { waiting: o.waiting.length, notices: o.notices.filter((n) => n.open && n.severity === 'high').length };
}
async function attention(): Promise<{ waiting: number; notices: number }> {
  const r = await get(app, '/auth/attention');
  assert.equal(r.statusCode, 200, r.body);
  return r.json() as { waiting: number; notices: number };
}

describe('GET /auth/attention — 띠 · 배지의 수 둘', () => {
  test('① 수 = overview 로 센 것 — 요청 · 짝짓기 · 알림(열림 · 풀림 · 확인 · high 아님)이 오가는 동안 내내', async () => {
    const steps: Array<[string, () => void]> = [
      ['처음(0 · 0)', () => {}],
      ['새 브라우저 요청 둘(알림 하나가 같이 열린다)', () => {
        for (const p of ['p1', 'p2']) assert.ok(browserRequestFor({ pendingId: p, sessionId: `s_${p}`, userId: ownerId, ip: LAN, ua: 'ua' }));
      }],
      ['짝짓기 하나', () => assert.ok(createPairing({ name: '머신', owner: '나', ip: LAN, ua: 'ua' }).ok)],
      ['high 알림 둘 더', () => {
        assert.ok(raiseNotice({ kind: 'reuse', target: { kind: 'client', ref: 'c1' }, text: '열림 1' }));
        assert.ok(raiseNotice({ kind: 'other_ip', target: { kind: 'client', ref: 'c2' }, text: '열림 2' }));
      }],
      ['하나 풀림 · 하나 확인', () => {
        resolveNotices(['reuse'], { kind: 'client', ref: 'c1' });
        const open = sqlite.prepare("SELECT id FROM hub_notices WHERE kind = 'other_ip' AND resolved_at IS NULL AND acked_at IS NULL").get() as { id: string };
        assert.equal(ackNotice(open.id, 'tester').ok, true);
      }],
      ['high 아닌 열린 알림(info) 하나 — 세지 않는다', () => {
        sqlite
          .prepare("INSERT INTO hub_notices (id, kind, target_kind, target_ref, severity, text, created_at) VALUES ('ntc_info1', 'not_returned', 'agent', 'x', 'info', 'info', ?)")
          .run(new Date().toISOString());
      }],
    ];
    const seen: string[] = [];
    for (const [label, act] of steps) {
      act();
      const want = await fromOverview();
      assert.deepEqual(await attention(), want, label);
      seen.push(`${want.waiting}/${want.notices}`);
    }
    assert.deepEqual(seen, ['0/0', '2/1', '3/1', '3/3', '3/1', '3/1'], '단계마다 수가 실제로 움직였다(대조가 공허하지 않게)');
  });

  test('② 세션 · 모드 규칙 = overview 와 같다 · 접근 표 = 세션(TOTP 다시 없음)', async () => {
    const no = await get(app, '/auth/attention', false);
    assert.equal(no.statusCode, (await get(app, '/auth/overview', false)).statusCode);
    assert.equal(no.statusCode, 401);
    for (const mode of ['off', 'https_required'] as const) {
      const other = await buildApiApp({ loginMode: mode, hostPolicy: null });
      await other.ready();
      try {
        const a = await get(other, '/auth/attention');
        const o = await get(other, '/auth/overview');
        assert.equal(a.statusCode, o.statusCode, mode);
        assert.equal(a.json().error, o.json().error, mode);
      } finally {
        await other.close();
      }
    }
    const line = REST_ACCESS['GET /auth/attention'];
    assert.ok(line, '접근 표에 줄이 없다');
    assert.deepEqual(line.today, ['session']);
    assert.equal(line.grade, REST_ACCESS['GET /auth/overview'].grade);
  });

  test('③ 응답 = 수 둘뿐 — 주소 · 이름 · 번호 · 글 없음', async () => {
    const r = await get(app, '/auth/attention');
    const body = r.json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ['notices', 'waiting']);
    for (const v of Object.values(body)) assert.equal(typeof v, 'number');
    assert.ok(!r.body.includes(LAN) && !r.body.includes('머신'), r.body);
  });
});
