// 검사 없는 비공개 표면 — 목록이 정본(사람 로그인 남은 과정 #2449 Q4 "권고대로" · 리포트 #2211 묶음 L · 11-16 · test/access-gate.test.ts 결).
//
// ■ 무엇: 접근 표(src/auth/access.ts)의 세 표에서 grade 가 public 이 아닌데 today(지금 실제로 거는 검사)가 빈 줄 = **아무 검사 없이** 열린 비공개 표면.
//   11-16 에 65곳(툴 62 · REST 3 · 4000 경로 0) → 11-17 2a-3(로그인 없는 /mcp = 401 · 리포트 #2484)이 툴 62 를 덮었다(툴 줄 today = mcp_auth) → REST 3.
// ■ 왜: 새 툴 · 경로는 등급을 받고 태어나지만(access-gate ①) 검사 없이 태어나도 초록이었다 — 열린 표면이 조용히 늘 수 있었다.
//   이 시험은 그 이름을 **적어 두고** 새로 늘면 빨개진다(검사를 걸거나 · 까닭과 함께 이 목록에 넣는다) · 줄면 목록도 줄이라고 빨개진다(낡은 목록 금지).
// 남았던 REST 셋(다른 팀에 약속 #9831 — 에이전트 대기 루프 · 머신 상태 읽기)은 3단계 ①(11-20 · 계획 #2584 Q1 "먼저 센다" · 세기만) →
//   ②(11-23 · 다른 팀 알림 #10414 · today read_token = src/auth/read-auth.ts gateRead)로 닫았다 → **세 목록 모두 빈 배열**(계획 #2584 02 절 끝 기준 ①).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MCP_HTTP_ACCESS, REST_ACCESS, TOOL_ACCESS, type Access } from '../src/auth/access';

/** 목록(11-16 처음 적음) — 늘리려면 까닭을 줄 끝에(검사를 걸 수 있으면 걸고 여기서 뺀다) · 수는 적지 않는다(목록이 정본) */
const UNCHECKED_TOOLS: string[] = []; // 11-17 2a-3 — 툴은 모두 /mcp 고르는 문 뒤(access.ts 툴 줄 today = mcp_auth)
const UNCHECKED_REST: string[] = []; // 11-23 3단계 ② — 읽기 셋에 read_token(access.ts)
const UNCHECKED_MCP_HTTP: string[] = [];

const unchecked = (t: Readonly<Record<string, Access>>) =>
  Object.entries(t)
    .filter(([, a]) => a.grade !== 'public' && a.today.length === 0)
    .map(([k]) => k)
    .sort();

function sameList(where: string, now: string[], listed: string[]): void {
  const want = [...listed].sort();
  const added = now.filter((k) => !want.includes(k));
  const gone = want.filter((k) => !now.includes(k));
  assert.deepEqual(
    added,
    [],
    `${where}: 검사 없는 비공개 표면이 새로 생겼다 — ${added.join(', ')} · access.ts 의 today 에 검사를 걸거나, 못 걸면 까닭과 함께 이 시험의 목록에 넣는다(2a-3 의 할 일)`,
  );
  assert.deepEqual(gone, [], `${where}: 목록에 있는데 이제 검사가 있거나 없어졌다 — ${gone.join(', ')} · 이 시험의 목록에서도 뺀다(낡은 목록 금지)`);
}

test('⭐ 툴 — 검사 없는 비공개 툴 = 목록', () => {
  sameList('TOOL_ACCESS', unchecked(TOOL_ACCESS), UNCHECKED_TOOLS);
});

test('⭐ REST — 검사 없는 비공개 경로 = 목록', () => {
  sameList('REST_ACCESS', unchecked(REST_ACCESS), UNCHECKED_REST);
});

test('4000 경로 — 검사 없는 비공개 경로 = 목록', () => {
  sameList('MCP_HTTP_ACCESS', unchecked(MCP_HTTP_ACCESS), UNCHECKED_MCP_HTTP);
});

test('표를 읽었고(탐색기 고장 방지) 목록 안 겹침 없음', () => {
  const all = [...UNCHECKED_TOOLS, ...UNCHECKED_REST, ...UNCHECKED_MCP_HTTP];
  assert.equal(new Set(all).size, all.length, '목록 안 겹침');
  assert.ok(Object.keys(TOOL_ACCESS).length > 60 && Object.keys(REST_ACCESS).length > 50, '표를 읽었다');
});
