// MCP 세션 표(M5 · 리포트 #2211 "3차 코드 점검" 01 절 · 11-12) — 머리 `mcp-session-id` 가 Object.prototype 의 이름이어도
// "있는 세션"이 아니다. 옛 표(src/index.ts transports · sessionMeta)는 일반 객체라 `__proto__` · `constructor` · `toString` 이
// 있는 세션으로 읽혔고, 지금은 bindingMismatch(undefined, …) 가 우연히 던져 500 HTML(스택이 본문에) + error 로그 스택으로 끝났다
// (격리 허브 실측 11-12: 넷 × POST · GET · DELETE 모두 500 · 무작위 UUID = 404 JSON). 0b994e0(11-05) 전에는 그 자리에서
// lastReqAt · agentId 를 Object.prototype 에 썼다(프로세스 전체 객체 오염).
//
//   ① knownSession — 상속 이름 · UUID 꼴이 아닌 값 · 문자열이 아닌 값 = 모르는 세션 / 표 자신의 칸인 UUID = 있는 세션 / 지우면 모르는 세션
//   ② sessionTable — 프로토타입 없음 · `__proto__` 를 칸 이름으로 써도 Object.prototype 이 안 바뀐다
//   ③ 배선(src/index.ts) — 두 표가 sessionTable 로 · 머리 sid 로 표를 찾는 곳은 모두 knownSession 을 거친다
//      (판정이 맞아도 index.ts 에 옛 `sessionId && transports[sessionId]` 가 되살아나면 조용히 옛 동작 — 단위 시험으론 못 잡는다)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { SESSION_ID_SHAPE, knownSession, sessionTable } from '../src/mcp/session-table';

const INHERITED = [
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty',
  'valueOf',
  'isPrototypeOf',
  '__defineGetter__',
];

describe('① knownSession — 머리 값으로 표를 찾는 판정 한 곳', () => {
  test('⭐ Object.prototype 의 이름은 어느 표에서도 모르는 세션(새 표 · 옛 일반 객체 표 둘 다)', () => {
    const fresh = sessionTable<object>();
    const legacy: Record<string, object> = {};
    for (const sid of INHERITED) {
      assert.equal(knownSession(fresh, sid), false, sid);
      assert.equal(knownSession(legacy, sid), false, `일반 객체 표에서도 ${sid}`);
    }
  });

  test('⭐ 표 자신의 칸인 UUID 만 있는 세션 · 지우면 모르는 세션 · 무작위 UUID 는 모르는 세션', () => {
    const t = sessionTable<{ n: number }>();
    const sid = randomUUID();
    assert.equal(knownSession(t, sid), false, '넣기 전');
    t[sid] = { n: 1 };
    assert.equal(knownSession(t, sid), true);
    assert.equal(knownSession(t, randomUUID()), false);
    delete t[sid];
    assert.equal(knownSession(t, sid), false, '지운 뒤');
  });

  test('허브가 준 꼴(randomUUID · 소문자)이 아니면 표에 칸이 있어도 머리 값으로는 못 찾는다', () => {
    const t = sessionTable<number>();
    const keys = [
      'not-a-uuid',
      '',
      ' ',
      randomUUID().toUpperCase(),
      `${randomUUID()} `,
      `x${randomUUID()}`,
      `{${randomUUID()}}`,
    ];
    for (const k of keys) t[k] = 1;
    for (const k of keys) assert.equal(knownSession(t, k), false, JSON.stringify(k));
    for (let i = 0; i < 50; i++)
      assert.equal(
        SESSION_ID_SHAPE.test(randomUUID()),
        true,
        '허브가 실제로 만드는 값은 꼴에 맞는다',
      );
  });

  test('상속된 칸은 UUID 꼴이어도 있는 세션이 아니다(자기 칸만)', () => {
    const sid = randomUUID();
    const t = Object.create({ [sid]: 'inherited' }) as Record<string, string>;
    assert.equal(knownSession(t, sid), false);
  });

  test('문자열이 아닌 머리 값(중복 머리 배열 · 없음)은 모르는 세션', () => {
    const sid = randomUUID();
    const t = sessionTable<number>();
    t[sid] = 1;
    for (const v of [undefined, null, 1, [sid], { sid }])
      assert.equal(knownSession(t, v), false, String(v));
  });
});

describe('② sessionTable — 프로토타입 없는 표', () => {
  test('⭐ 프로토타입이 null · 상속 이름이 없다 · `__proto__` 칸을 써도 Object.prototype 이 그대로', () => {
    const t = sessionTable<unknown>();
    assert.equal(Object.getPrototypeOf(t), null);
    for (const k of INHERITED) assert.equal(t[k], undefined, k);
    t['__proto__'] = { polluted: true };
    assert.equal(
      ({} as Record<string, unknown>).polluted,
      undefined,
      'Object.prototype 이 오염됐다',
    );
    assert.equal(Object.getPrototypeOf(t), null);
    assert.deepEqual(Object.keys(t), ['__proto__'], '그냥 칸 하나');
  });

  test('Object.keys · entries · for…in 이 예전 표처럼 돈다(요약 · 수거 · 기기 화면이 쓴다)', () => {
    const t = sessionTable<number>();
    const a = randomUUID();
    const b = randomUUID();
    t[a] = 1;
    t[b] = 2;
    assert.deepEqual(Object.keys(t).sort(), [a, b].sort());
    assert.deepEqual(
      Object.entries(t)
        .map(([, v]) => v)
        .sort(),
      [1, 2],
    );
    const seen: string[] = [];
    for (const k in t) seen.push(k);
    assert.deepEqual(seen.sort(), [a, b].sort());
  });
});

describe('③ 배선 — src/index.ts', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'index.ts'), 'utf8').replace(/\r\n/g, '\n');
  const handler = (method: string) => {
    const start = src.indexOf(`app.${method}('/mcp', async (req, res) => {`);
    assert.ok(start > 0, `app.${method}('/mcp') 를 못 찾았다`);
    return src.slice(start, src.indexOf('\n});', start));
  };

  test('⭐ 두 표 모두 sessionTable 로 만든다 — 일반 객체 표가 다시 나타나지 않는다', () => {
    assert.match(src, /\nconst transports = sessionTable<StreamableHTTPServerTransport>\(\);\n/);
    assert.match(src, /\nconst sessionMeta = sessionTable<SessionMeta>\(\);\n/);
    assert.doesNotMatch(src, /(transports|sessionMeta)\s*:\s*Record<[^>]*>\s*=\s*\{\s*\}/);
  });

  test('⭐ POST · GET · DELETE 는 머리 sid 를 knownSession 으로만 판정한다(옛 참 거짓 판정 0)', () => {
    for (const m of ['post', 'get', 'delete']) {
      const h = handler(m);
      assert.match(
        h,
        /if \(knownSession\(transports, sessionId\) && knownSession\(sessionMeta, sessionId\) && bindingMismatch\(sessionMeta\[sessionId\]\.auth, auth\)\) \{/,
        `${m}: 묶인 신원 대조 앞`,
      );
      assert.match(h, /knownSession\(transports, sessionId\)\)/, `${m}: 세션 찾기`);
      assert.doesNotMatch(
        h,
        /sessionId && (transports|sessionMeta)\[sessionId\]/,
        `${m}: 옛 판정이 남았다`,
      );
      assert.doesNotMatch(h, /!(transports|sessionMeta)\[sessionId\]/, `${m}: 옛 판정이 남았다`);
    }
  });
});
