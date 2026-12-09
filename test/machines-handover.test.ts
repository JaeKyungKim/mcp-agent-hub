// 머신 잠금 생존 신호 — 재접속 직후 "툴을 부른 세션 ≠ 스트림을 쥔 세션"(리포트 #2211 M1 · 묶음 C · 11-07 19:49 · 10-26 실제로 일어남).
//
// 무엇이 일어났나: 허브가 다시 뜨면 Claude Code 는 1초 안에 세션을 여럿 연다. claim_machine 은 세션 X 로 갔고(X 의 호출자 칸 = 그 에이전트),
//   X 의 GET 스트림은 1초 안에 끊겼고, 창이 쥔 스트림은 같은 주소 · 같은 clientInfo 의 다른 세션 Y 였다. 신호는 세션 단위라
//   (src/machines/signals.ts — 그 세션이 툴 호출자 칸에 쓴 ID 만) Y 의 열린 스트림은 아무의 신호도 아니었다 → 창은 살아 있는데 MCP 잠금이
//   임대(10분) 끝에 풀렸다(release 가 claim_expired).
// 고침(리포트 01 절 M1 고칠 길 ⓐ): 결속 뒤 몇 초 안에 스트림이 끊긴 X 의 ID 목록을 같은 주소 · clientInfo 로 그 무렵 스트림을 연 Y 에 넘긴다.
//
// 이 파일은 **진짜 src/index.ts 배선**을 지난다 — 하네스(test/machines-handover-hub.ts)가 자식 프로세스 안에 허브를 띄우고 진짜 HTTP 로
//   세션 · 툴 호출 · GET 스트림을 만들고 머신 시계를 밀며 1분마다 쓴다. 판정 규칙의 경계(창 끝 · 열쇠 · 거둠)는 test/machines-handover-signals.test.ts.
import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

interface Outcome {
  status: string;
  endReason: string | null;
  extended: number;
  handoverLines: string[];
  revokeLines: string[];
}
let R: Record<string, Outcome> = {};
let hubLog = '';

before(
  async () => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', join('test', 'machines-handover-hub.ts')],
      {
        cwd: process.cwd(),
        env: { ...process.env, NODE_TEST_CONTEXT: undefined },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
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
  { timeout: 180_000 },
);

const tail = () =>
  hubLog
    .split(/\r?\n/)
    .filter((l) => /신호 넘김|GET stream|Session (initialized|bound)|쓸기/.test(l))
    .slice(-40)
    .join('\n');
function expectHeld(name: string, why: string): void {
  const o = R[name];
  assert.ok(o, `장면 ${name} 결과가 없다`);
  assert.equal(
    o.status,
    'held',
    `${why} — 15분 뒤 ${o.status}(${o.endReason}) · 자동 연장 ${o.extended}\n${tail()}`,
  );
  assert.ok(o.extended > 0, '허브가 스스로 늘렸다(신호가 들어왔다)');
}
/** 임대 끝에 풀렸다 · 넘김 줄은 handovers 개(기본 0 — 넘기지 않았다) */
function expectExpired(name: string, why: string, handovers = 0): void {
  const o = R[name];
  assert.ok(o, `장면 ${name} 결과가 없다`);
  assert.equal(o.status, 'expired', `${why} — 15분 뒤 ${o.status}\n${tail()}`);
  assert.equal(o.endReason, 'expired', '임대 끝(신호 없음)');
  assert.equal(
    o.handoverLines.length,
    handovers,
    `넘김 줄 ${handovers}:\n${o.handoverLines.join('\n')}`,
  );
}

describe('⭐ M1 — 툴을 부른 세션 ≠ 스트림을 쥔 세션(진짜 index.ts 배선)', () => {
  test('⭐ M1 재현 — X 가 잡고 스트림이 곧 끊긴 뒤 같은 주소 · clientInfo 의 Y 가 스트림을 쥐면(툴 호출 없이) 15분 내내 held', () => {
    expectHeld('m1', '창(Y 의 스트림)은 살아 있다');
    assert.equal(R.m1.handoverLines.length, 1, `넘김 줄 하나:\n${tail()}`);
  });
  test('⭐ M1 재현 — 기동 유예(10분) 안에 잡아도(기동 6초 뒤 · 유예 끝이 임대 끝보다 먼저라 유예가 못 덮는다) held', () => {
    expectHeld('m1-grace', '기동 6초 뒤 잡은 잠금');
  });
  test('대조군 — 같은 세션의 두 번째 GET 이 거절돼 곧 닫혀도(SDK 409) X 가 제 스트림을 쥐고 있으면 넘기지 않는다 · held', () => {
    expectHeld('x-still-streaming', 'X 의 남은 스트림');
    assert.equal(
      R['x-still-streaming'].handoverLines.length,
      0,
      `남은 스트림이 있으면 끊긴 세션이 아니다:\n${R['x-still-streaming'].handoverLines.join('\n')}`,
    );
  });
  test('대조군 — 같은 세션이 스트림을 쥐고 있으면 held(넘김 없음)', () => {
    expectHeld('same-session', '호출 = 스트림 세션');
    assert.equal(R['same-session'].handoverLines.length, 0);
  });
  test('⭐ Y 가 X 보다 먼저 열었어도(X 가 2초 뒤 끊김 · 창 안) 넘긴다', () => {
    expectHeld('y-before', 'Y 가 먼저 연 스트림');
  });
  test('⭐ Y 가 X 닫힘 2초 뒤에 열어도(창 안) 넘긴다', () => {
    expectHeld('y-after-2s', 'Y 가 나중에 연 스트림');
  });
});

describe('넘기지 않는 꼴 — 같은 클라이언트라는 근거가 없으면 잠금은 임대 끝에 풀린다', () => {
  test('다른 주소', () => expectExpired('other-ip', '주소가 다른 세션은 다른 기계'));
  test('다른 clientInfo 판', () => expectExpired('other-version', '판이 다른 클라이언트'));
  test('다른 clientInfo 이름', () => expectExpired('other-name', '이름이 다른 클라이언트'));
  test('clientInfo 이름이 없다(가를 열쇠가 없다)', () =>
    expectExpired('no-client-name', '이름 없는 세션끼리'));
  test('창 밖 — X 닫힘 6초 뒤에 Y 가 열었다', () => expectExpired('late-6s', '6초 늦은 스트림'));
  test('창 밖 — Y 가 X 닫힘 6초 전에 열었다', () => expectExpired('early-6s', '6초 이른 스트림'));
  test('오래 산 스트림이 끊김 — 1분 산 X 의 스트림(정상 끊김 · 창을 닫음)', () =>
    expectExpired('old-stream', '1분 산 스트림'));
  test('결속이 오래전 — 1분 전에 결속한 X 의 새 스트림이 곧 끊김', () =>
    expectExpired('old-bind', '1분 전 결속'));
  test('Y 가 이미 남(B)으로 일한다 — 같은 기계의 다른 창', () =>
    expectExpired('y-is-other', '남으로 일하는 세션'));
});

describe('거절될 호출의 남의 ID(리포트 #2211 머신-3)', () => {
  test('⭐ 다른 세션이 남(A)의 ID 로 부른 호출은 identity_mismatch 로 거절되고 · 그 세션의 스트림은 A 의 잠금을 살리지 않는다 → 임대 끝에 풀린다', () =>
    expectExpired('refused-other-id', '거절된 호출의 남의 ID 는 신호가 아니다'));
});

describe('넘겨받은 세션이 신원을 밝히면', () => {
  test('⭐ 처음 밝힌 신원이 넘겨받은 목록 밖(B)이면 거둔다 — 다른 창이었다 → A 의 잠금은 임대 끝에 풀린다', () => {
    expectExpired('y-reveals-other', '거둔 뒤 A 의 신호가 없다', 1);
    assert.equal(R['y-reveals-other'].revokeLines.length, 1, `거둠 줄:\n${tail()}`);
    assert.match(
      R['y-reveals-other'].revokeLines[0],
      /^\[Machines\] 신호 넘김 거둠: [0-9a-f-]{36} \(넘겨받은 ID hov-p-s15a 대신 hov-p-s15b 로 일한다 — 다른 창이었다\)$/,
    );
  });
  test('처음 밝힌 신원이 넘겨받은 것(A)이면 그대로 — held · 거둠 없음', () => {
    expectHeld('y-confirms', '같은 창이었다');
    assert.equal(R['y-confirms'].revokeLines.length, 0);
  });
});

describe('넘김 줄', () => {
  test('⭐ [Machines] 신호 넘김: X → Y · ID · 주소 · clientInfo · 로그인 · 결속 뒤 · 스트림 나이 · 시차(정보 줄 · code 없음)', () => {
    const [l] = R.m1.handoverLines;
    assert.ok(l, `넘김 줄이 없다:\n${tail()}`);
    // 시험 허브는 로그인 꺼짐 — 로그인 = 없음(같은 로그인의 갈래는 test/machines-handover-signals.test.ts)
    assert.match(
      l,
      /^\[Machines\] 신호 넘김: [0-9a-f-]{36} → [0-9a-f-]{36} \(ID hov-p-s1a · 주소 10\.0\.1\.1 · claude-code 2\.1\.317 · 로그인 없음 · 결속 뒤 0\.0초 · 스트림 0\.0초에 끊김 · 시차 \+0\.0초\)$/,
    );
    assert.ok(!l.includes('code='), '정보 줄이다(경고 아님)');
    // Y 가 먼저 열었으면 시차가 음수(Y 열림 − X 끊김)
    assert.match(
      R['y-before'].handoverLines[0] ?? '',
      / · 결속 뒤 2\.0초 · 스트림 2\.0초에 끊김 · 시차 -2\.0초\)$/,
    );
    assert.match(R['y-after-2s'].handoverLines[0] ?? '', / · 시차 \+2\.0초\)$/);
  });
});
