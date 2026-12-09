// docs/REST.md(조회용 REST 문서 · 2026-10-29 소유자 요청)가 낡지 않게 — 경로 정본 = src/auth/access.ts
//   ① 표(REST_ACCESS · MCP_HTTP_ACCESS)의 GET 경로가 문서에 모두 있다(새 조회 경로를 더하면 문서에도)
//   ② 문서에 적힌 GET 경로가 표에 모두 있다(경로를 걷으면 문서에서도 — 없는 주소를 안내하지 않게)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MCP_HTTP_ACCESS, REST_ACCESS } from '../src/auth/access';

const DOC = readFileSync(path.join(__dirname, '..', 'docs', 'REST.md'), 'utf8');
const inTable = new Set(
  [...Object.keys(REST_ACCESS), ...Object.keys(MCP_HTTP_ACCESS)].filter((k) =>
    k.startsWith('GET '),
  ),
);
const inDoc = new Set([...DOC.matchAll(/`(GET \/[^`\s]*)`/g)].map((m) => m[1]));

test('① 표의 GET 경로가 docs/REST.md 에 모두 있다', () => {
  assert.ok(inTable.size > 20, `표에서 GET 경로를 ${inTable.size}개만 찾았다 — 표 이름이 바뀌었나`);
  const missing = [...inTable].filter((k) => !inDoc.has(k));
  assert.deepEqual(missing, [], 'docs/REST.md "모든 GET 경로" 표에 한 줄씩 더한다');
});

test('② docs/REST.md 의 GET 경로가 표에 모두 있다(없는 주소를 안내하지 않는다)', () => {
  assert.ok(inDoc.size > 20, `문서에서 GET 경로를 ${inDoc.size}개만 찾았다 — 꼴이 바뀌었나`);
  const stale = [...inDoc].filter((k) => !inTable.has(k));
  assert.deepEqual(stale, [], 'src/auth/access.ts 에 없는 경로 — 문서에서 걷거나 이름을 고친다');
});
