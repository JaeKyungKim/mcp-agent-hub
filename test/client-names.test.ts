// 작은 고침 ②(11-14 · 리포트 hub-auth-k6 #2276 04 절 R7) — 데스크톱 앱(mcp-remote 다리)이 대시보드 · 경고판에 "MCP CLI Proxy" 로만 보이던 것.
// 지키는 것: 표 한 곳(src/auth/oauth/client-names.ts · 글자 그대로 맞추기) · 경고판 글(clientLabel = 알아볼 이름 + 주소 끝자리 + 자기신고 이름) ·
//   모르는 이름 · 이름 없음은 예전 글 그대로 · REST /auth/overview families[].clientNameMatch(알려진 이름만 · clientName 은 등록한 그대로) ·
//   저장 값(oauth_clients.client_name) 무변경. 대시보드 쪽(사전 · 그리기)은 hub-ui/test/auth-view.test.ts · auth-panels.test.tsx.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const KEYS = mkdtempSync(path.join(tmpdir(), 'mcphub-client-names-keys-'));
process.env.HUB_KEYS_DIR = KEYS;

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { createOrResetOwner, newUserId } from '../src/auth/users';
import { createSession, SESSION_COOKIE } from '../src/auth/web-session';
import { KNOWN_CLIENT_NAMES, knownClientName } from '../src/auth/oauth/client-names';
import { clientLabel, openNotices } from '../src/auth/notices';
import { resetNoticeSweepForTest, sweepNotices } from '../src/auth/notice-sweep';
import { saveClient, startFamily } from '../src/auth/oauth/store';

const T0 = new Date('2026-11-07T03:00:00.000Z');
const H = 60 * 60 * 1000;
const D = 24 * H;
const LAN = '192.168.1.110';
const BRIDGE = 'MCP CLI Proxy';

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
  sqlite.exec('DELETE FROM hub_notices; DELETE FROM oauth_tokens; DELETE FROM oauth_families;');
  resetNoticeSweepForTest(T0.getTime() - 30 * D);
});

let seq = 0;
function client(name: string | null): string {
  const c = saveClient(
    {
      clientId: `cli_names_${++seq}_${'x'.repeat(16)}`,
      clientName: name,
      redirectUris: ['http://127.0.0.1:51771/callback'],
    },
    T0,
  );
  assert.ok(c, '셋업: 클라이언트');
  return c.clientId;
}
const family = (clientId: string, at: Date, ip: string) =>
  startFamily({ userId: ownerId, clientId, ip }, at).family;

describe('표 한 곳 — 글자 그대로 맞춘다(자기신고 이름이라 확인이 아니다)', () => {
  test('⭐ "MCP CLI Proxy" = mcp-remote(알아볼 이름 끝 "등") · 대소문자 · 빈칸이 다르면 · 모르는 이름 · 빈 이름 = null', () => {
    assert.deepEqual(knownClientName(BRIDGE), {
      name: BRIDGE,
      key: 'mcp-remote',
      ko: 'mcp-remote 다리(데스크톱 앱 등)',
      en: 'mcp-remote bridge (desktop app etc.)',
    });
    for (const n of [
      'mcp cli proxy',
      `${BRIDGE} `,
      'MCP CLI Proxy 2',
      'claude-code (mcp-agent-hub)',
      '',
      null,
      undefined,
    ])
      assert.equal(knownClientName(n), null, String(n));
    assert.equal(
      new Set(KNOWN_CLIENT_NAMES.map((k) => k.name)).size,
      KNOWN_CLIENT_NAMES.length,
      '같은 이름 두 줄 없음',
    );
    for (const k of KNOWN_CLIENT_NAMES) {
      assert.match(k.ko, / 등\)$/, '확인한 것처럼 읽히지 않게(끝에 "등")');
      assert.match(k.en, / etc\.\)$/, '영어도(끝에 "etc.")');
    }
  });
});

describe('경고판 글 — 알려진 이름이면 알아볼 이름 + 주소 끝자리 + 자기신고 이름 · 아니면 예전 그대로', () => {
  test('⭐ clientLabel — 알려진 이름(주소 있음 · 루프백 · 로그인 없음) · 모르는 이름 · 이름 없음', () => {
    const lan = client(BRIDGE);
    family(lan, T0, '192.168.1.115');
    assert.equal(
      clientLabel(lan),
      'mcp-remote 다리(데스크톱 앱 등)(.115 · 자기신고 이름 MCP CLI Proxy)',
    );
    const pc = client(BRIDGE);
    family(pc, T0, '127.0.0.1');
    assert.equal(
      clientLabel(pc),
      'mcp-remote 다리(데스크톱 앱 등)(이 PC · 자기신고 이름 MCP CLI Proxy)',
    );
    assert.equal(
      clientLabel(client(BRIDGE)),
      'mcp-remote 다리(데스크톱 앱 등)(자기신고 이름 MCP CLI Proxy)',
      '로그인이 없으면 주소 칸 없이',
    );
    const other = client('claude-code (ubuntu-box)');
    family(other, T0, '192.168.1.115');
    assert.equal(
      clientLabel(other),
      'claude-code (ubuntu-box)(.115)',
      '모르는 이름 = 예전 글 그대로',
    );
    const anon = client(null);
    family(anon, T0, '192.168.1.115');
    assert.equal(
      clientLabel(anon),
      `client:${anon.slice(0, 12)}(.115)`,
      '이름 없음 = 예전 글 그대로',
    );
  });

  test('⭐ 쓸기가 여는 경고판 알림 글 — 알려진 이름 · 모르는 이름(예전 그대로)', () => {
    const bridge = client(BRIDGE);
    family(bridge, new Date(T0.getTime() - 25 * H), '127.0.0.1'); // 1시간 전에 끝
    const cc = client('claude-code (hub-pc)');
    family(cc, new Date(T0.getTime() - 25 * H), '192.168.1.210');
    sweepNotices(T0);
    const text = (ref: string) => openNotices().find((n) => n.targetRef === ref)?.text ?? '';
    assert.match(
      text(bridge),
      /^mcp-remote 다리\(데스크톱 앱 등\)\(이 PC · 자기신고 이름 MCP CLI Proxy\) 의 허브 로그인이 \d\d-\d\d \d\d:\d\d 에 끝났습니다\./,
    );
    assert.match(text(cc), /^claude-code \(hub-pc\)\(\.210\) 의 허브 로그인이 /);
  });
});

describe('REST GET /auth/overview — families[].clientNameMatch(알려진 이름만) · clientName · 저장 값은 그대로', () => {
  test('⭐ 알려진 이름 = "mcp-remote" · 모르는 이름 · 이름 없음 = 칸 없음(응답이 예전과 같다) · clientName 은 등록한 그대로 · DB 무변경', async () => {
    const bridge = client(BRIDGE);
    const fb = family(bridge, new Date(), '127.0.0.1');
    const cc = client('claude-code (mcp-agent-hub)');
    const fc = family(cc, new Date(), LAN);
    const anon = client(null);
    const fa = family(anon, new Date(), LAN);
    const r = await app.inject({
      method: 'GET',
      url: '/auth/overview',
      remoteAddress: LAN,
      headers: { cookie: `${SESSION_COOKIE}=${sess.token}` },
    });
    assert.equal(r.statusCode, 200, r.body);
    const fams = r.json().families as Array<Record<string, unknown> & { id: string }>;
    const of = (id: string) => {
      const f = fams.find((x) => x.id === id);
      assert.ok(f, `셋업: 로그인 줄 ${id}`);
      return f;
    };
    assert.deepEqual([of(fb.id).clientName, of(fb.id).clientNameMatch], [BRIDGE, 'mcp-remote']);
    // 모르는 이름 · 이름 없음 = 칸 없음(응답이 예전과 같다 — 칸 이름 · 차례까지)
    for (const [id, name] of [
      [fc.id, 'claude-code (mcp-agent-hub)'],
      [fa.id, null],
    ] as const) {
      assert.equal(of(id).clientName, name);
      assert.ok(!('clientNameMatch' in of(id)), `${String(name)} — clientNameMatch 칸이 없다`);
    }
    const known = Object.keys(of(fb.id));
    assert.deepEqual(
      known.filter((k) => k !== 'clientNameMatch'),
      Object.keys(of(fc.id)),
      '알려진 이름은 칸 하나만 더(나머지 칸 · 차례는 같다)',
    );
    assert.equal(
      known.indexOf('clientNameMatch'),
      known.indexOf('clientName') + 1,
      'clientName 바로 뒤',
    );
    const row = sqlite
      .prepare('SELECT client_name FROM oauth_clients WHERE client_id = ?')
      .get(bridge) as { client_name: string };
    assert.equal(row.client_name, BRIDGE, '저장 값은 그대로(자기신고 이름)');
  });
});
