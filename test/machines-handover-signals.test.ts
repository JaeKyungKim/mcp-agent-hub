// 머신 잠금 생존 신호 넘김(신호 자리 1c · 리포트 #2211 M1 · 묶음 C)의 **판정 경계** — src/machines/signals.ts 를 직접 부른다.
// 진짜 index.ts 배선 · 잠금이 사는지 죽는지는 test/machines-handover.test.ts(자식 프로세스 허브). 여기는 그 시험이 초 단위로만 밟는 것을
// ms 경계로: 창(±HANDOVER_WINDOW_MS) · X 의 꼴(HANDOVER_FRESH_MS — 결속 뒤 · 스트림 나이) · 열쇠(HANDOVER_KEY) · 맡김의 확정과 거둠 ·
// 여러 X 에서 맡음 · 같은 Y 에 두 번 · 끝난 세션.
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { setClockForTest } from '../src/machines/clock';
import {
  HANDOVER_FRESH_MS,
  HANDOVER_KEY,
  HANDOVER_WINDOW_MS,
  forgetSessionSignals,
  handoverKeyOf,
  loginKeyOf,
  noteOpenStreams,
  noteSessionRequest,
  noteStreamClosed,
  noteStreamOpened,
  resetSignalsForTest,
  setOpenStreamSessions,
  signalAt,
  streamPeerOf,
  type StreamPeer,
} from '../src/machines/signals';
import { setLogSinksForTest } from '../src/util/log';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let T = Date.parse('2026-11-12T01:00:00.000Z');
const tick = (ms: number) => (T += ms);
const P: StreamPeer = { ip: '10.0.0.1', name: 'claude-code', version: '2.1.317' };
let lines: string[] = [];
let restoreLog: () => void = () => {};
const handovers = () => lines.filter((l) => l.includes('신호 넘김:'));
const revokes = () => lines.filter((l) => l.includes('신호 넘김 거둠:'));

beforeEach(() => {
  resetSignalsForTest();
  setClockForTest({ now: () => T });
  lines = [];
  restoreLog = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
});
afterEach(() => {
  restoreLog();
  setClockForTest(null);
});

/** X: 스트림을 열고 → (streamAgeMs 뒤) 결속 → (boundAgoMs 뒤) 끊긴다. 끊긴 때 = 돌려줄 때의 T. */
function xDrops(
  x: string,
  ids: string[],
  o: { streamAgeMs?: number; boundAgoMs?: number; peer?: StreamPeer } = {},
): void {
  const peer = o.peer ?? P;
  const opened = noteStreamOpened(x, peer);
  tick((o.streamAgeMs ?? 0) - (o.boundAgoMs ?? 0));
  for (const id of ids) noteSessionRequest(x, id);
  tick(o.boundAgoMs ?? 0);
  noteStreamClosed(x, peer, opened);
}
/** Y 의 열린 스트림이 1분 쓸기에 신호를 냈나 — 그 ID 의 마지막 신호가 지금(T)인가 */
function signalsNowFrom(y: string, id: string): boolean {
  setOpenStreamSessions(() => [y]);
  tick(60_000);
  noteOpenStreams();
  setOpenStreamSessions(() => []);
  return signalAt(id) === T;
}

describe('열쇠 — 같은 클라이언트로 볼 근거', () => {
  test('⭐ 열쇠 = 접속 주소 · clientInfo 이름 · 판 · 로그인 신원(소유자 확인 거리 · ⓑ 11-20) — 하나만 달라도 다른 클라이언트', () => {
    assert.deepEqual([...HANDOVER_KEY], ['ip', 'name', 'version', 'login']);
    const k = handoverKeyOf(P);
    assert.ok(k);
    assert.equal(handoverKeyOf({ ...P }), k, '같은 칸이면 같다');
    assert.equal(handoverKeyOf({ ...P, login: '' }), k, '로그인 없음(빈 글) = 칸이 없는 것과 같다(로그인 꺼진 허브 · 옛 열쇠)');
    for (const diff of [{ ip: '10.0.0.2' }, { name: 'claude-code-x' }, { version: '2.1.318' }, { login: 'oauth:fam-a' }])
      assert.notEqual(handoverKeyOf({ ...P, ...diff }), k, JSON.stringify(diff));
  });
  test('clientInfo 이름이 없으면 열쇠가 없다(이름 없는 스크립트끼리 섞이지 않게) · 칸 경계가 섞이지 않는다', () => {
    assert.equal(handoverKeyOf({ ip: '10.0.0.1' }), null);
    assert.equal(handoverKeyOf({ ip: '10.0.0.1', name: '', version: '1' }), null);
    assert.equal(handoverKeyOf(null), null);
    assert.notEqual(
      handoverKeyOf({ ip: '10.0.0.1', name: 'a b', version: 'c' }),
      handoverKeyOf({ ip: '10.0.0.1', name: 'a', version: 'b c' }),
    );
  });
});

describe('ⓑ 로그인 신원(11-20 · 2a-3 뒤 MCP 세션은 모두 로그인을 단다)', () => {
  // 세션 칸(index.ts 와 같은 길 · streamPeerOf) — 가족만 다른 두 세션
  const viaRow = (ref: string): StreamPeer =>
    streamPeerOf({ clientIp: P.ip, client: { name: P.name, version: P.version }, auth: { kind: 'oauth', ref } })!;
  const A: StreamPeer = viaRow('fam-a');
  test('⭐ 같은 주소 · 같은 clientInfo 라도 로그인이 다르면 맡기지 않는다(한 주소 뒤 다른 기기 · .115 WireGuard)', () => {
    xDrops('x1', ['a1'], { peer: A });
    noteStreamOpened('y1', viaRow('fam-b')); // 다른 가족(다른 기기 · 다른 사람)
    noteStreamOpened('y2', { ...P, login: 'device:dev-1' }); // 짝지은 다른 기기
    noteStreamOpened('y3', { ...P }); // 로그인 없는 세션(섞인 허브)
    assert.equal(handovers().length, 0, handovers().join('\n'));
    assert.equal(signalsNowFrom('y1', 'a1'), false, '다른 로그인의 스트림은 a1 의 신호가 아니다');
  });
  test('⭐ 같은 로그인이면 맡긴다 · 줄의 로그인 = 갈래만(가족 · 토큰 참조는 싣지 않는다)', () => {
    xDrops('x1', ['a1'], { peer: A });
    noteStreamOpened('y1', { ...A });
    assert.equal(handovers().length, 1, handovers().join('\n'));
    assert.match(handovers()[0], / · claude-code 2\.1\.317 · 로그인 oauth · 결속 뒤 /);
    assert.ok(!handovers()[0].includes('fam-a'), `참조가 실렸다: ${handovers()[0]}`);
    assert.equal(signalsNowFrom('y1', 'a1'), true);
  });
  test('로그인 꺼진 허브(빈 글끼리)는 옛 열쇠 그대로 맡긴다 · 줄 = 로그인 없음', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', { ...P, login: '' });
    assert.equal(handovers().length, 1);
    assert.match(handovers()[0], / · 로그인 없음 · /);
  });
  test('⭐ loginKeyOf · streamPeerOf — 갈래:참조 · none = 빈 글 · 세션 칸이 없으면 null', () => {
    assert.equal(loginKeyOf({ kind: 'oauth', ref: 'fam-a' }), 'oauth:fam-a');
    assert.equal(loginKeyOf({ kind: 'device', ref: 'dev-1' }), 'device:dev-1');
    assert.equal(loginKeyOf({ kind: 'script', ref: 'tok-1' }), 'script:tok-1');
    assert.equal(loginKeyOf({ kind: 'ops', ref: null }), 'ops:');
    assert.equal(loginKeyOf({ kind: 'none', ref: null }), '');
    assert.equal(loginKeyOf(undefined), '');
    assert.notEqual(loginKeyOf({ kind: 'oauth', ref: 'fam-a' }), loginKeyOf({ kind: 'oauth', ref: 'fam-b' }), '가족마다 다르다');
    assert.deepEqual(
      streamPeerOf({ clientIp: '10.0.0.1', client: { name: 'claude-code', version: '2.1.317' }, auth: { kind: 'oauth', ref: 'fam-a' } }),
      { ip: '10.0.0.1', name: 'claude-code', version: '2.1.317', login: 'oauth:fam-a' },
    );
    assert.deepEqual(streamPeerOf({ clientIp: '10.0.0.1', auth: { kind: 'none', ref: null } }), {
      ip: '10.0.0.1',
      name: undefined,
      version: undefined,
      login: '',
    });
    assert.equal(streamPeerOf(undefined), null);
  });
  test('⭐ 배선 — index.ts 의 넘김 쪽은 streamPeerOf(meta) 하나(열림 · 끊김이 같은 쪽 · 세션이 묶인 auth 가 실린다)', () => {
    // 시험 허브(machines-handover)는 로그인 꺼짐이라 모든 세션이 none — 로그인 칸의 배선은 e2e 가 못 본다 → 소스로 본다
    const src = readFileSync(join(process.cwd(), 'src', 'index.ts'), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(src.split('const peer = streamPeerOf(meta);').length - 1, 1, '넘김 쪽을 streamPeerOf 로 만든다');
    assert.ok(src.includes('noteStreamOpened(sessionId, peer)'), '열림에 그 쪽');
    assert.ok(src.includes('noteStreamClosed(sessionId, peer, signalOpenedAt)'), '끊김에 같은 쪽');
    assert.ok(!/\{ ip: meta\.clientIp, name: meta\.client\?\.name/.test(src), '옛 꼴(로그인 없는 쪽)이 남았다');
  });
});

describe('창 — X 끊김 ± HANDOVER_WINDOW_MS(앞뒤 같은 폭 · 끝 포함)', () => {
  test('⭐ Y 가 끊김 뒤 정확히 창 끝에 열면 맡는다 · 1ms 늦으면 안 맡는다', () => {
    xDrops('x1', ['a1']);
    tick(HANDOVER_WINDOW_MS);
    noteStreamOpened('y1', P);
    const Q = { ...P, ip: '10.0.0.2' }; // 같은 창 안 · 다른 클라이언트(앞 장면과 섞이지 않게)
    xDrops('x2', ['a2'], { peer: Q });
    tick(HANDOVER_WINDOW_MS + 1);
    noteStreamOpened('y2', Q);
    assert.equal(handovers().length, 1, handovers().join('\n'));
    assert.match(handovers()[0], /x1 → y1 \(ID a1 · .* · 시차 \+5\.0초\)$/);
    assert.ok(signalsNowFrom('y1', 'a1'), 'y1 의 열린 스트림이 a1 의 신호');
    assert.ok(!signalsNowFrom('y2', 'a2'), 'y2 는 a2 를 안 맡았다');
  });
  test('⭐ Y 가 끊김 전에 정확히 창 끝만큼 먼저 열었으면 맡는다 · 1ms 더 이르면 안 맡는다', () => {
    noteStreamOpened('y1', P);
    tick(HANDOVER_WINDOW_MS);
    xDrops('x1', ['a1']);
    tick(60_000);
    noteStreamOpened('y2', P);
    tick(HANDOVER_WINDOW_MS + 1);
    xDrops('x2', ['a2']);
    assert.equal(handovers().length, 1, handovers().join('\n'));
    assert.match(handovers()[0], /x1 → y1 \(ID a1 · .* · 시차 -5\.0초\)$/);
  });
});

describe('X 의 꼴 — 결속 뒤 · 스트림이 열린 뒤 HANDOVER_FRESH_MS 안에 끊김(끝 포함)', () => {
  test('⭐ 스트림 나이가 정확히 문턱이면 맡긴다 · 1ms 넘으면(오래 산 스트림 — 정상 끊김) 안 맡긴다', () => {
    xDrops('x1', ['a1'], { streamAgeMs: HANDOVER_FRESH_MS });
    noteStreamOpened('y1', P);
    tick(60_000);
    xDrops('x2', ['a2'], { streamAgeMs: HANDOVER_FRESH_MS + 1 });
    noteStreamOpened('y2', P);
    assert.deepEqual(
      handovers().map((l) => /: (\S+) → (\S+) /.exec(l)?.slice(1).join('>')),
      ['x1>y1'],
    );
  });
  test('⭐ 결속 뒤 정확히 문턱이면 맡긴다 · 1ms 넘으면(오래전 결속) 안 맡긴다', () => {
    xDrops('x1', ['a1'], { streamAgeMs: HANDOVER_FRESH_MS, boundAgoMs: HANDOVER_FRESH_MS });
    noteStreamOpened('y1', P);
    tick(60_000);
    // 결속은 문턱 + 1ms 전 · 스트림은 그 뒤에 열렸다(나이 0)
    noteSessionRequest('x2', 'a2');
    tick(HANDOVER_FRESH_MS + 1);
    const opened = noteStreamOpened('x2', P);
    noteStreamClosed('x2', P, opened);
    noteStreamOpened('y2', P);
    assert.equal(handovers().length, 1, handovers().join('\n'));
    assert.match(handovers()[0], /x1 → y1 .* · 결속 뒤 5\.0초 · 스트림 5\.0초에 끊김 · /);
  });
  test('결속 전(ID 없는) 세션의 끊김은 맡길 것이 없다 · X 자신이 다시 열어도 넘김이 아니다', () => {
    const o = noteStreamOpened('x0', P);
    noteStreamClosed('x0', P, o);
    noteStreamOpened('y0', P);
    tick(60_000); // 창이 지났다 — 아래 x1 이 x0 · y0 에 맡기지 않게
    xDrops('x1', ['a1']);
    noteStreamOpened('x1', P); // X 가 제 스트림을 다시 열었다
    assert.equal(handovers().length, 0, handovers().join('\n'));
    assert.ok(signalsNowFrom('x1', 'a1'), 'X 는 제 ID 를 그대로 쥔다');
  });
});

describe('맡김 — 짐작이라 Y 가 스스로 밝힌 신원으로 가린다', () => {
  test('⭐ 맡은 묶음은 Y 의 열린 스트림 신호 · Y 가 처음 밝힌 ID 가 묶음 안이면 확정(묶음 전부가 Y 의 ID)', () => {
    xDrops('x1', ['a1', 'a1-sub']);
    noteStreamOpened('y1', P);
    assert.ok(signalsNowFrom('y1', 'a1-sub'), '확정 전에도 신호');
    noteSessionRequest('y1', 'a1');
    assert.ok(signalsNowFrom('y1', 'a1-sub'), '확정 뒤에도(Y 가 a1 로만 불렀어도) 묶음 전부');
    assert.equal(revokes().length, 0);
  });
  test('⭐ Y 가 처음 밝힌 ID 가 묶음 밖이면 거둔다(다른 창) — 그 뒤 Y 의 스트림은 그 ID 의 신호가 아니다 · 거둠 줄', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', P);
    noteSessionRequest('y1', 'b1');
    assert.ok(!signalsNowFrom('y1', 'a1'));
    assert.ok(signalsNowFrom('y1', 'b1'));
    assert.deepEqual(revokes(), [
      '[Machines] 신호 넘김 거둠: y1 (넘겨받은 ID a1 대신 b1 로 일한다 — 다른 창이었다)',
    ]);
  });
  test('⭐ 두 X 에서 맡았으면 Y 의 첫 신원이 든 묶음만 확정 · 나머지는 거둔다', () => {
    // 같은 클라이언트의 두 창이 같은 초에 다시 붙음 — x1(a1) · x2(c1) 둘 다 결속 뒤 곧 끊기고 y1 이 그 뒤 연다
    const o1 = noteStreamOpened('x1', P);
    const o2 = noteStreamOpened('x2', P);
    noteSessionRequest('x1', 'a1');
    noteSessionRequest('x2', 'c1');
    noteStreamClosed('x1', P, o1); // x2 는 이미 c1 로 일한다 — 맡기지 않는다
    noteStreamClosed('x2', P, o2); // x1 도 a1 로 — 맡기지 않는다
    assert.equal(handovers().length, 0, handovers().join('\n'));
    noteStreamOpened('y1', P);
    assert.equal(handovers().length, 2);
    noteSessionRequest('y1', 'a1');
    setOpenStreamSessions(() => ['y1']);
    tick(60_000);
    noteOpenStreams();
    assert.equal(signalAt('a1'), T);
    assert.notEqual(signalAt('c1'), T, 'c1 은 거뒀다');
    assert.equal(revokes().length, 1);
    assert.match(revokes()[0], /ID c1 대신 a1 /);
  });
  test('호출자 칸이 없는 요청(신원을 밝히지 않음)은 맡김을 가리지 않는다', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', P);
    noteSessionRequest('y1', undefined);
    assert.ok(signalsNowFrom('y1', 'a1'));
    assert.equal(revokes().length, 0);
  });
  test('⭐ 이미 X 의 ID 로 일하는 Y 에는 바로 확정 · 이미 남으로 일하는 Y 에는 맡기지 않는다', () => {
    noteStreamOpened('y1', P);
    noteSessionRequest('y1', 'a1');
    noteStreamOpened('y2', P);
    noteSessionRequest('y2', 'b1');
    xDrops('x1', ['a1', 'a1-sub']);
    assert.deepEqual(
      handovers().map((l) => /: (\S+) → (\S+) /.exec(l)?.slice(1).join('>')),
      ['x1>y1'],
    );
    assert.ok(signalsNowFrom('y1', 'a1-sub'), 'y1 은 a1-sub 까지');
    assert.ok(!signalsNowFrom('y2', 'a1'), 'y2(b1) 는 안 맡았다');
  });
  test('같은 Y 에 두 번 맡기지 않는다(창 안에 스트림을 두 번 열어도 줄 하나)', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', P);
    tick(1000);
    noteStreamOpened('y1', P);
    assert.equal(handovers().length, 1);
  });
  test('⭐ 끝난 세션 — 맡은 것도 지운다 · 끝난 세션은 맡지 않는다', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', P);
    forgetSessionSignals('y1');
    tick(60_000);
    noteSessionRequest('y1', undefined);
    assert.notEqual(signalAt('a1'), T, '끝난 y1 의 맡김이 남지 않는다');
    tick(60_000);
    noteStreamOpened('y2', P);
    forgetSessionSignals('y2');
    xDrops('x2', ['a2']);
    assert.equal(handovers().filter((l) => l.includes('→ y2')).length, 0, '끝난 y2 는 맡지 않는다');
  });
  test('넘김은 X 의 목록을 바꾸지 않는다 — X 가 다시 쓰이면 X 도 그대로 신호', () => {
    xDrops('x1', ['a1']);
    noteStreamOpened('y1', P);
    assert.ok(signalsNowFrom('x1', 'a1'));
  });
});
