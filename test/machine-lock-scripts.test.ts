// scripts/machine-lock-usage.ts · scripts/notice-hourly.ts — 운영 점검용 집계가 스키마 변경에 조용히 썩지 않게,
// 시험 DB(임시)에 잠금·허브 알림·통지 메시지를 만들어 두고 **별도 프로세스로** 돌려 본다(라이브와 같은 읽기 전용 열기).
import './setup-testdb';
import { TEST_DB_PATH, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { sqlite } from '../src/db';
import { FINGERPRINT_PREFIX } from '../src/machines/rules';
import {
  claimMachine,
  joinMachine,
  releaseClaim,
  setClockForTest,
  sweepMachines,
  type Refusal,
} from '../src/machines/store';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerSendMessage } from '../src/tools/send-message';
import { makeToolHarness } from './helpers';

const REPO = resolve(__dirname, '..');
const { call } = makeToolHarness([registerRegisterAgent, registerSendMessage]);
const MIN = 60_000;
let T = Date.parse('2026-10-13T03:00:00.000Z');
const A = 'mls-p-a';
const B = 'mls-p-b';

function okOf<T extends { ok: boolean }>(r: T | Refusal): Exclude<T, Refusal> {
  if (!r.ok) assert.fail(`거절됨: ${(r as Refusal).error} — ${(r as Refusal).message}`);
  return r as Exclude<T, Refusal>;
}
function run(script: string, args: string[]) {
  const r = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(REPO, 'scripts', script), ...args],
    {
      cwd: REPO,
      encoding: 'utf8',
      env: { ...process.env, DB_PATH: TEST_DB_PATH },
      timeout: 120_000,
    },
  );
  return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

before(async () => {
  setClockForTest({ now: () => T, bootAt: T - 24 * 60 * MIN });
  for (const l of ['a', 'b']) {
    const r = await call('register_agent', { workspace: 'mls', project: 'p', laptop: l });
    assert.ok(!r.error, JSON.stringify(r));
  }
  const fp = createHash('sha256').update(`${FINGERPRINT_PREFIX}mls-box`, 'utf8').digest('hex');
  okOf(joinMachine({ agentId: A, fingerprint: fp, name: 'mls-box' }));
  okOf(joinMachine({ agentId: B, fingerprint: fp }));
  const a = okOf(
    claimMachine({ agentId: A, machines: ['mls-box'], mode: 'shared', expectedMinutes: 5 }),
  );
  const b = okOf(
    claimMachine(
      { agentId: B, machines: ['mls-box'], mode: 'shared' },
      { ip: '192.168.0.9', ua: 'curl/8' },
    ),
  );
  T += 2 * MIN;
  okOf(releaseClaim({ agentId: A, claimId: a.claimId }));
  T += 11 * MIN;
  sweepMachines(); // B(스크립트 잠금 · 임대 10분)는 연장이 없어 만료 → 허브 알림 M2
  assert.equal(
    (
      sqlite.prepare('SELECT status FROM machine_claims WHERE id = ?').get(b.claimId) as {
        status: string;
      }
    ).status,
    'expired',
  );
  const s = await call('send_message', {
    from_agent_id: A,
    workspace: 'mls',
    targets: [B],
    content: '★규약 ① 착수 12:00 — 맥 혼자 사용',
    type: 'notify',
  });
  assert.ok(!s.error, JSON.stringify(s));
  await call('send_message', {
    from_agent_id: A,
    workspace: 'mls',
    targets: [B],
    content: '그냥 메시지',
    type: 'notify',
  });
});
after(() => {
  setClockForTest(null);
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('scripts/machine-lock-usage.ts', () => {
  test('잠금 수 · 잡은 길(mcp/rest) · 만료 · 허브 알림을 센다(읽기 전용 별도 프로세스)', () => {
    const r = run('machine-lock-usage.ts', ['--since', '2026-10-13T02:59:00Z']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /== 잠금 요청 2건/);
    assert.match(r.out, /잡은 길 (mcp=1 · rest=1|rest=1 · mcp=1)/);
    assert.match(r.out, /== 만료·강제 해제 1건/);
    assert.match(r.out, /== 허브 알림\(hub:…\) 1건/);
    assert.match(r.out, /mls-box mls-p-a/, '--since 면 잠금마다 한 줄');
  });
  test('못 읽는 --since 는 전체 기간으로 바꾸지 않고 멈춘다', () => {
    const r = run('machine-lock-usage.ts', ['--since', 'nonsense']);
    assert.equal(r.code, 1);
    assert.match(r.out, /읽지 못했다/);
  });
  test('⭐ 달력에 없는 --since(2026-13-01 · 2026-02-30T…)도 멈춘다 — 다음 날로 굴리지 않는다(허브 기간 이력과 같은 함수 · 리포트 #2211 머신-7)', () => {
    for (const bad of ['2026-13-01', '2026-02-30T00:00:00Z']) {
      const r = run('machine-lock-usage.ts', ['--since', bad]);
      assert.equal(r.code, 1, `${bad}: ${r.out}`);
      assert.match(r.out, /읽지 못했다/, bad);
    }
  });
});

describe('scripts/notice-hourly.ts', () => {
  test('보낸 쪽 워크스페이스의 통지 머리말을 시간대별로 센다', () => {
    const r = run('notice-hourly.ts', [
      '--workspace',
      'mls',
      '--since',
      '2026-01-01',
      '--mark',
      '2026-01-01T00:00:00Z',
    ]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /합계 전체 2 · 통지 1\(50%\)/);
    assert.match(r.out, /보낸 쪽: mls-p-a=1/);
  });
  test('⭐ 달력에 없는 --since 는 멈춘다(리포트 #2211 머신-7)', () => {
    const r = run('notice-hourly.ts', ['--workspace', 'mls', '--since', '2026-02-30']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /--since 2026-02-30 를 읽지 못했다/);
  });
  test('--workspace 가 없으면 멈춘다', () => {
    const r = run('notice-hourly.ts', []);
    assert.equal(r.code, 1);
    assert.match(r.out, /--workspace 가 필요하다/);
  });
});
