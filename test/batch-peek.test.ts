// JSON-RPC 묶음 = 원소마다 엿보기(리포트 #2211 뼈대-9 · Q1 "원소마다 엿보기" · 묶음 L · 11-16) — 진짜 src/index.ts(자식 프로세스 · test/batch-peek-hub.ts).
//   ① 묶음 [read_messages(X)] 로 세션 첫 신원이 X 로 박힌다 → 남의 ID(Y)로 부른 파일 툴 = identity_mismatch · 결속 줄(Session bound … -> X)
//      옛 판 = 묶음을 `{}` 로 읽어 아무것도 안 박혔다 → Y 가 첫 신원이 되어 통과(남의 ID 를 묶음으로 숨길 수 있었다)
//   ② 대조 — 한 메시지로 보낸 것과 같은 결과 · ③ 둘째 원소의 호출자도 본다
//   ④ 순수 함수 — rpcMessages(묶음 = 원소들 · 빈 묶음 = 본문 하나 · 상한) · peekSuffix(첫 원소 + batch=N)
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { MAX_BATCH_PEEK, peekSuffix, rpcMessages } from '../src/mcp/call-peek';

interface Scene {
  sent: { status: number };
  errorAfter: string | null;
  bound: string[];
}
let R: { X: string; Y: string; batch: Scene; single: Scene; batch2: Scene };
let hubLog = '';

before(
  async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', join('test', 'batch-peek-hub.ts')], {
      cwd: process.cwd(),
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c: string) => (out += c));
    child.stderr.on('data', (c: string) => (hubLog += c));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    const line = out.split(/\r?\n/).find((l) => l.startsWith('RESULT '));
    if (code !== 0 || !line) throw new Error(`하네스 실패(exit=${code}):\n${hubLog.slice(-4000)}`);
    R = JSON.parse(line.slice('RESULT '.length));
  },
  { timeout: 120_000 },
);

test('⭐ ① 묶음으로 보낸 호출자도 세션 첫 신원이 된다 — 남의 ID = identity_mismatch · 결속 줄', () => {
  assert.equal(R.batch.errorAfter, 'identity_mismatch', hubLog.slice(-2000));
  assert.match(R.batch.bound[0] ?? '', new RegExp(`-> ${R.X} `), '첫 결속 = 묶음의 호출자(뒤 줄은 남의 ID 로 다시 결속 — 진단 줄)');
});

test('② 한 메시지로 보낸 것과 같다', () => {
  assert.equal(R.single.errorAfter, 'identity_mismatch');
  assert.match(R.single.bound[0] ?? '', new RegExp(`-> ${R.X} `));
  assert.deepEqual(R.batch.bound.map((l) => l.replace(/Session bound: \S+/, '')), R.single.bound.map((l) => l.replace(/Session bound: \S+/, '')));
});

test('③ 둘째 원소의 호출자도 본다(첫 원소엔 호출자 없음)', () => {
  assert.equal(R.batch2.errorAfter, 'identity_mismatch');
  assert.match(R.batch2.bound[0] ?? '', new RegExp(`-> ${R.X} `));
});

test('④ rpcMessages · peekSuffix — 원소마다 · 빈 묶음 = 하나 · 상한 · 첫 원소 + batch=N', () => {
  const m = (a: string) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 't', arguments: { from_agent_id: a } } });
  assert.deepEqual(rpcMessages([m('a'), m('b')]), [m('a'), m('b')]);
  assert.deepEqual(rpcMessages(m('a')), [m('a')]);
  assert.deepEqual(rpcMessages([]), [[]], '빈 묶음 = 본문 하나(세션 요청 신호는 한 번 그대로)');
  assert.equal(rpcMessages(Array.from({ length: MAX_BATCH_PEEK + 5 }, () => m('z'))).length, MAX_BATCH_PEEK);
  assert.equal(peekSuffix([m('a'), m('b')]), ', method=tools/call, tool=t, agent=a, batch=2');
  assert.equal(peekSuffix(m('a')), ', method=tools/call, tool=t, agent=a', '묶음이 아니면 예전 그대로');
});
