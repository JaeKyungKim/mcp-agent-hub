// 2a-2 ④ register_agent 속도 제한(docs/DESIGN-auth-2a-2.md 9 절 · Q6 · src/auth/register-limit.ts · src/tools/register-agent.ts)
// — 기기 키(인증) › 세션 주소(인증 없음)마다 1시간에 새 ID 10 · 다시 등록 30 · 넘으면 툴 오류 register_rate_limited(retry_after_s ·
// ⛔ 401 아님) · 아무것도 안 쓴다 · 허브 PC 직접은 세기만 · 세션 없는 부름은 대상 아님 · 지운 ID 는 세지 않는다.
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';

import { db, sqlite } from '../src/db';
import { agents, projects, workspaces } from '../src/db/schema';
import { makeToolHarness, type ToolResult } from './helpers';
import { registerRegisterAgent } from '../src/tools/register-agent';
import {
  REGISTER_AGAIN_PER_HOUR,
  REGISTER_NEW_PER_HOUR,
  REGISTER_WINDOW_MS,
  registerKeyOf,
  resetRegisterLimits,
  takeRegister,
} from '../src/auth/register-limit';
import { sessionAuthFrom, setSessionAuth, type SessionAuth } from '../src/mcp/session-auth';
import type { McpAuth } from '../src/auth/mcp-gate';
import { resetLogWindowForTest, setLogSinksForTest } from '../src/util/log';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});
beforeEach(() => {
  resetRegisterLimits();
  resetLogWindowForTest();
});

const { handlers } = makeToolHarness([registerRegisterAgent]);
const register = async (sid: string | undefined, args: Record<string, unknown>) =>
  JSON.parse(
    (await (handlers.register_agent as unknown as (a: unknown, e: unknown) => Promise<ToolResult>)(args, sid ? { sessionId: sid } : undefined)).content[0]
      .text,
  );

let seq = 0;
function session(auth: McpAuth, ip: string, hubPc = false): string {
  const sid = `s-rl-${++seq}`;
  setSessionAuth(sid, sessionAuthFrom(auth, ip, hubPc));
  return sid;
}
const oauth = (clientId: string): McpAuth => ({ kind: 'oauth', familyId: `fam_${clientId}`, userId: 'u', clientId, expiresAt: Date.now() + 3600_000 });
const NONE: McpAuth = { kind: 'none' };

function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const restore = setLogSinksForTest({ out: (l) => void lines.push(l), err: (l) => void lines.push(l) });
  return { lines, restore };
}

/** 새 ID n 개를 등록한다(모두 성공해야 한다) — 워크스페이스는 부르는 쪽 것 */
async function registerNew(sid: string | undefined, ws: string, n: number, from = 0) {
  for (let i = from; i < from + n; i++) {
    const r = await register(sid, { workspace: ws, project: `${ws}-p`, laptop: `l${i}` });
    assert.equal(r.error, undefined, `${i}번째 새 ID 는 통과해야 한다: ${JSON.stringify(r)}`);
  }
}

describe('새 ID — 1시간에 10', () => {
  test('⭐ 인증 없는 세션(주소마다) — 10개 통과 · 11번째는 register_rate_limited(retry_after_s) · 아무것도 안 쓴다', async () => {
    const sid = session(NONE, '10.0.0.21');
    await registerNew(sid, 'rl-a', REGISTER_NEW_PER_HOUR);
    const cap = captureLogs();
    let r;
    try {
      r = await register(sid, { workspace: 'rl-a-fresh', project: 'rl-a-fresh-p', laptop: 'z' });
    } finally {
      cap.restore();
    }
    assert.equal(r.error, 'register_rate_limited', JSON.stringify(r));
    assert.equal(r.limit, REGISTER_NEW_PER_HOUR);
    assert.equal(r.limit_kind, 'new_id');
    assert.equal(r.window_s, 3600);
    assert.ok(Number.isInteger(r.retry_after_s) && r.retry_after_s > 0 && r.retry_after_s <= 3600, `retry_after_s=${r.retry_after_s}`);
    assert.match(r.message, /1시간에 새 에이전트 ID 10개까지/);
    assert.equal(db.select().from(workspaces).where(eq(workspaces.id, 'rl-a-fresh')).get(), undefined, '워크스페이스도 안 만든다');
    assert.equal(db.select().from(projects).where(eq(projects.id, 'rl-a-fresh-p')).get(), undefined, '프로젝트도');
    assert.equal(db.select().from(agents).where(eq(agents.id, 'rl-a-fresh-rl-a-fresh-p-z')).get(), undefined, '에이전트도');
    const warn = cap.lines.filter((l) => l.includes('속도 제한 — 새 ID 1시간 10번 넘음'));
    assert.equal(warn.length, 1, cap.lines.join(' | '));
    assert.ok(warn[0].includes('key=ip:10.0.0.21') && warn[0].includes('code=agents.register_limited'), warn[0]);
  });

  test('⭐ 이미 받은 ID 는 상한에 걸려도 다시 등록(그 창은 따로 · 30)', async () => {
    const sid = session(NONE, '10.0.0.22');
    await registerNew(sid, 'rl-b', REGISTER_NEW_PER_HOUR);
    const again = await register(sid, { workspace: 'rl-b', project: 'rl-b-p', laptop: 'l0' });
    assert.equal(again.error, undefined, JSON.stringify(again));
    assert.equal(again.agent_id, 'rl-b-rl-b-p-l0');
  });

  test('⭐ 기기 키가 먼저 — 같은 주소라도 클라이언트가 다르면 따로 · 다른 주소라도 같은 클라이언트면 같이', async () => {
    const a1 = session(oauth('cli-rl-a'), '10.0.0.30');
    const b1 = session(oauth('cli-rl-b'), '10.0.0.30');
    const a2 = session(oauth('cli-rl-a'), '10.0.0.31');
    await registerNew(a1, 'rl-c', 6);
    await registerNew(a2, 'rl-c', 4, 6);
    const over = await register(a2, { workspace: 'rl-c', project: 'rl-c-p', laptop: 'over' });
    assert.equal(over.error, 'register_rate_limited', '같은 클라이언트 = 두 주소를 합쳐 10');
    const other = await register(b1, { workspace: 'rl-c', project: 'rl-c-p', laptop: 'b-first' });
    assert.equal(other.error, undefined, '같은 주소의 다른 클라이언트는 따로');
  });

  test('허브 PC 직접은 세기만 — 넘어도 통과(정보 줄 하나)', async () => {
    const sid = session(NONE, '127.0.0.1', true);
    await registerNew(sid, 'rl-d', REGISTER_NEW_PER_HOUR);
    const cap = captureLogs();
    try {
      await registerNew(sid, 'rl-d', 2, REGISTER_NEW_PER_HOUR);
    } finally {
      cap.restore();
    }
    const info = cap.lines.filter((l) => l.includes('허브 PC 직접이라 막지 않는다'));
    assert.equal(info.length, 1, `같은 키는 한 창에 한 줄(${cap.lines.join(' | ')})`);
    assert.ok(!info[0].includes('code='), '정보 줄이다(경고 아님)');
  });

  test('세션 없는 부름(시험이 핸들러를 바로) · 모르는 세션은 대상 아님', async () => {
    await registerNew(undefined, 'rl-e', REGISTER_NEW_PER_HOUR + 2);
    await registerNew('s-not-initialized', 'rl-e2', REGISTER_NEW_PER_HOUR + 2);
  });

  test('지운 ID 는 세지 않는다 — agent_deleted 는 몇 번이든 · 새 ID 창은 그대로', async () => {
    const sid = session(NONE, '10.0.0.23');
    await registerNew(sid, 'rl-f', 1);
    db.update(agents).set({ status: 'deleted' }).where(eq(agents.id, 'rl-f-rl-f-p-l0')).run();
    for (let i = 0; i < REGISTER_AGAIN_PER_HOUR + 5; i++) {
      const r = await register(sid, { workspace: 'rl-f', project: 'rl-f-p', laptop: 'l0' });
      assert.equal(r.error, 'agent_deleted');
    }
    await registerNew(sid, 'rl-f', REGISTER_NEW_PER_HOUR - 1, 1);
  });
});

describe('다시 등록 — 1시간에 30', () => {
  test('⭐ 같은 ID 30번 통과 · 31번째는 register_rate_limited(re_register)', async () => {
    const sid = session(NONE, '10.0.0.24');
    await registerNew(sid, 'rl-g', 1);
    for (let i = 0; i < REGISTER_AGAIN_PER_HOUR; i++) {
      const r = await register(sid, { workspace: 'rl-g', project: 'rl-g-p', laptop: 'l0' });
      assert.equal(r.error, undefined, `${i + 1}번째 다시 등록: ${JSON.stringify(r)}`);
    }
    const r = await register(sid, { workspace: 'rl-g', project: 'rl-g-p', laptop: 'l0' });
    assert.equal(r.error, 'register_rate_limited');
    assert.equal(r.limit, REGISTER_AGAIN_PER_HOUR);
    assert.equal(r.limit_kind, 're_register');
    assert.match(r.message, /다시 등록 30번까지/);
  });
});

describe('창 · 키(takeRegister 를 시계로)', () => {
  const none = (ip: string, hubPc = false): SessionAuth => sessionAuthFrom({ kind: 'none' }, ip, hubPc);

  test('정한 수(Q6) — 새 ID 10 · 다시 등록 30 · 창 1시간', () => {
    assert.equal(REGISTER_NEW_PER_HOUR, 10);
    assert.equal(REGISTER_AGAIN_PER_HOUR, 30);
    assert.equal(REGISTER_WINDOW_MS, 60 * 60 * 1000);
  });

  test('⭐ 1시간이 지나면 다시 · retry_after_s = 가장 이른 것이 창을 벗어날 때까지(올림)', () => {
    const t0 = 1_000_000;
    const login = none('10.0.0.40');
    for (let i = 0; i < REGISTER_NEW_PER_HOUR; i++) assert.ok(takeRegister(login, 'new', `a${i}`, t0 + i * 1000).ok);
    const over = takeRegister(login, 'new', 'x', t0 + 10 * 60_000 + 500);
    assert.equal(over.ok, false);
    assert.equal(!over.ok && over.retryAfterS, 3000, '2,999.5초 → 올려서 3,000');
    assert.ok(takeRegister(login, 'new', 'y', t0 + REGISTER_WINDOW_MS).ok, '첫 것이 창을 벗어났다');
    assert.equal(takeRegister(login, 'new', 'z', t0 + REGISTER_WINDOW_MS).ok, false, '하나만 빠졌다');
  });

  test('새 ID · 다시 등록은 창이 따로', () => {
    const login = none('10.0.0.41');
    for (let i = 0; i < REGISTER_NEW_PER_HOUR; i++) takeRegister(login, 'new', `a${i}`, 5000);
    assert.ok(takeRegister(login, 'again', 'a0', 5000).ok);
  });

  test('키 = 기기 키 › 세션 주소', () => {
    assert.equal(registerKeyOf(sessionAuthFrom(oauth('cli-k'), '10.0.0.5')), 'client:cli-k');
    assert.equal(
      registerKeyOf(sessionAuthFrom({ kind: 'script', tokenId: 'st', familyId: 'f', userId: 'u', clientId: 'cli-s', endsAt: 0, issuedIp: null }, '10.0.0.5')),
      'client:cli-s',
      '스크립트 토큰 = 그 가족의 클라이언트',
    );
    assert.equal(registerKeyOf(sessionAuthFrom({ kind: 'device', tokenId: 'dvt_1', userId: 'u', name: 'rig' }, '10.0.0.5')), 'device:dvt_1');
    assert.equal(registerKeyOf(sessionAuthFrom({ kind: 'none' }, '10.0.0.5')), 'ip:10.0.0.5');
    assert.equal(registerKeyOf(sessionAuthFrom({ kind: 'ops' }, '127.0.0.1', true)), 'ip:127.0.0.1');
  });

  test('sessionAuthFrom — 허브 PC 직접이면 hubPc · 아니면 칸이 없다(예전 꼴 그대로)', () => {
    assert.equal(sessionAuthFrom({ kind: 'none' }, '127.0.0.1', true).hubPc, true);
    assert.deepEqual(sessionAuthFrom({ kind: 'none' }, '10.0.0.5'), { kind: 'none', ip: '10.0.0.5' });
  });
});
