// 묶음 L 이 바꾼 동작과 툴 글이 맞는다(리포트 #2211 · 11-16 소유자 "툴 글 더함") — 툴 글은 tools/list 로 에이전트에게 가는 계약이다.
//   ① reply_message — 답하면 원본에서 **답한 쪽 받는 쪽 상태만** replied(05 · src/messaging/replied.ts) — 옛 "원본 flow_edge → replied" 는 틀린 말
//   ② delete_agent — 지우면 쥔 · 줄 선 머신 잠금도 끝난다 · 응답 ended_claims(07 · machines/store.ts endClaimsOfDeletedAgent)
//   ③ register_report 의 name — 앞뒤 공백 정리 · 비면 이름 없음 · '#' 시작 거절 report_name_invalid(08)
// 한국어(TOOL_MANIFEST = tools/list 기본)와 영어(HUB_LANG=en) 둘 다 본다 · 영어 글에 한글 0.
import './setup-testdb';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TOOL_MANIFEST, toolManifestFor, type ToolMeta } from '../src/tools/manifest';

const tool = (m: ToolMeta[], name: string) => {
  const t = m.find((x) => x.name === name);
  assert.ok(t, name);
  return t;
};
const param = (m: ToolMeta[], name: string, p: string) => tool(m, name).params.find((x) => x.name === p)?.description ?? '';

test('① reply_message — 답한 쪽 받는 쪽 상태만 replied(ko · en)', () => {
  const ko = tool(TOOL_MANIFEST, 'reply_message').description ?? '';
  assert.doesNotMatch(ko, /원본 flow_edge/);
  assert.match(ko, /그 받는 쪽 상태만 replied/);
  assert.match(ko, /다른 받는 쪽은 그대로/);
  const en = tool(toolManifestFor('en'), 'reply_message').description ?? '';
  assert.doesNotMatch(en, /original flow_edge/);
  assert.match(en, /only that recipient's status on the original becomes replied/);
  assert.match(en, /other recipients unchanged/);
});

test('② delete_agent — 쥔 · 줄 선 잠금도 끝난다 · ended_claims(ko · en)', () => {
  const ko = tool(TOOL_MANIFEST, 'delete_agent').description ?? '';
  assert.match(ko, /머신 잠금은 함께 끝납니다/);
  assert.match(ko, /ended_claims/);
  const en = tool(toolManifestFor('en'), 'delete_agent').description ?? '';
  assert.match(en, /Machine locks it holds or is queued for end along with it/);
  assert.match(en, /ended_claims/);
});

test("③ register_report name — 공백 정리 · 비면 이름 없음 · '#' 거절(ko · en)", () => {
  const ko = param(TOOL_MANIFEST, 'register_report', 'name');
  for (const re of [/앞뒤 공백은 지운다/, /비면 이름 없음/, /"#" 으로 시작하면 거절/, /report_name_invalid/]) assert.match(ko, re);
  const en = param(toolManifestFor('en'), 'register_report', 'name');
  for (const re of [/trimmed/, /empty means no name/, /starting with "#" is rejected/, /report_name_invalid/]) assert.match(en, re);
});

test('영어 글에 한글 0', () => {
  const en = toolManifestFor('en');
  const texts = [
    tool(en, 'reply_message').description,
    tool(en, 'delete_agent').description,
    param(en, 'register_report', 'name'),
  ];
  for (const s of texts) assert.doesNotMatch(s ?? '', /[가-힣]/);
});
