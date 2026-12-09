// 대시보드 모니터 SSE — 2026-09-18 결정(4단계)에 따라 신설.
//
// 배경: `/sse` 는 구현돼 있었지만 **수신자가 0**이었다(보존 14일치 로그의 Connected 0건 ·
// sse_connections 0행 · EventSource 클라이언트 0개). 이유는 `agent_id`+`session_id` 를
// 필수로 요구해 대시보드가 붙을 수 없었던 것이고, 그래서 5초 폴링이 실제 경로였다
// (실제 이벤트 시간당 2건 vs 질문 2,160회 = 약 1,000:1).
//
// 이 테스트가 지키는 것:
//   ① **모든** 모니터에게 보낸다 — 2순위(2026-09-18)에서 프로토콜이 `changed { tables }` 하나로
//      바뀌면서 워크스페이스 필터가 **의도적으로** 사라졌다. `write_gen` 이 표 단위라 어느
//      워크스페이스의 행인지 모르고, 헛깨움의 대가는 5단계 덕에 304·약 2ms 다(monitor.ts 주석).
//      ⚠️ 옛 판의 "남의 워크스페이스 이벤트가 새면 격리가 깨진다"는 그때의 프로토콜 얘기다 —
//      지금 새는 것은 "어느 표에 쓰기가 있었다"뿐이고 대시보드는 인증 경계가 아니다.
//   ② 이벤트에 **본문을 안 싣는다** — 값은 정본(REST)에서 가져온다
//   ③ 죽은 구독자를 **정리한다** — `/sse` 가 겪은 좀비를 되풀이하지 않는다
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  monitorConnect,
  monitorDisconnect,
  monitorBroadcast,
  monitorCount,
  monitorResetAll,
} from '../src/sse/monitor';
import { writeEvent, type SseSink } from '../src/sse/frame';

/** 테스트용 수신자. 쓴 프레임을 모으고, `alive=false` 면 죽은 소켓을 흉내낸다. */
function fakeSink(): SseSink & { frames: string[]; alive: boolean } {
  return {
    frames: [] as string[],
    alive: true,
    write(chunk: string) {
      if (!this.alive) throw new Error('socket closed');
      this.frames.push(chunk);
      return true;
    },
  };
}

/** 모아진 프레임에서 `event:`/`data:` 쌍을 뽑는다. */
const parse = (frames: string[]): Array<{ event: string; data: unknown }> => {
  const out: Array<{ event: string; data: unknown }> = [];
  const text = frames.join('');
  for (const m of text.matchAll(/event: (.+)\ndata: (.+)\n\n/g)) {
    out.push({ event: m[1], data: JSON.parse(m[2]) });
  }
  return out;
};

beforeEach(() => monitorResetAll());

describe('SSE 프레임 — 한 곳에서만 만든다', () => {
  test('event/data 두 줄 + 빈 줄', () => {
    const s = fakeSink();
    assert.equal(writeEvent(s, 'new_message', { workspace_id: 'w' }), true);
    assert.equal(s.frames.join(''), 'event: new_message\ndata: {"workspace_id":"w"}\n\n');
  });

  test('⛔ 죽은 소켓에서 던지지 않고 false 를 준다 — 브로드캐스트 한가운데서 터지면 뒤가 통째로 누락된다', () => {
    const s = fakeSink();
    s.alive = false;
    assert.equal(writeEvent(s, 'x', {}), false);
  });
});

describe('모니터 브로드캐스트 — 전부에게 · 본문 없이', () => {
  test('⭐ 워크스페이스 라벨이 달라도 전부 받는다 — write_gen 은 표 단위라 거를 근거가 없다', () => {
    const a = fakeSink();
    const b = fakeSink();
    const all = fakeSink();
    monitorConnect('ws-a', a);
    monitorConnect('ws-b', b);
    monitorConnect(null, all); // Explorer 워크스페이스 목록 — 라벨 없음(`*`)

    const sent = monitorBroadcast('changed', { tables: ['messages'] });
    assert.equal(sent, 3);
    for (const s of [a, b, all]) assert.equal(parse(s.frames).length, 1);
  });

  test('아무도 안 보고 있으면 0 — 던지지 않는다', () => {
    assert.equal(monitorBroadcast('changed', { tables: ['messages'] }), 0);
  });

  test('⛔ 이벤트에 본문을 싣지 않는다 — 표 이름뿐, 행·값·워크스페이스는 없다', () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    monitorBroadcast('changed', { tables: ['messages', 'message_targets'] });
    const [ev] = parse(s.frames);
    assert.equal(ev.event, 'changed');
    assert.deepEqual(
      ev.data,
      { tables: ['messages', 'message_targets'] },
      '페이로드가 늘면 REST 응답과 두 모양이 갈라진다',
    );
  });
});

describe('수명 — 죽은 구독자를 남기지 않는다', () => {
  test('⭐ 쓰기에 실패하면 즉시 정리된다 — /sse 의 좀비를 되풀이하지 않는다', () => {
    const s = fakeSink();
    monitorConnect('ws', s);
    assert.equal(monitorCount(), 1);

    s.alive = false;
    assert.equal(monitorBroadcast('changed', { tables: ['messages'] }), 0, '죽은 소켓에 보냈다고 세면 안 된다');
    assert.equal(monitorCount(), 0, '실패한 구독자가 맵에 남아 있다');
  });

  test('명시적 해제로 사라진다 · 두 번 해제해도 안전하다', () => {
    const id = monitorConnect('ws', fakeSink());
    monitorDisconnect(id, 'client_close');
    assert.equal(monitorCount(), 0);
    monitorDisconnect(id, 'client_close');
    assert.equal(monitorCount(), 0);
  });

  test('모르는 id 를 해제해도 안전하다', () => {
    monitorDisconnect('nope', 'x');
    assert.equal(monitorCount(), 0);
  });
});
