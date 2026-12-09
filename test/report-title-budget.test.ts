// 등록 응답의 긴 제목(src/tools/report.ts fitTitle · 2026-10-23 · 백로그 #1431 §01 ①) — 등록 응답은 제목을 그대로 되돌려준다.
// 라이브 최장 제목 34,744자(3만 넘는 것 4)면 응답이 한도에 가깝고, 조금 더 길면 **판은 들어갔는데** 가드가 response_too_large 로
// 바꿨다(쓰기는 핸들러 안에서 이미 끝났다 — 에이전트는 실패로 보고 다시 올린다). 제목 길이 상한(거절)은 두지 않는다(소유자 결정).
//   ① 한도 안이면 예전 응답 그대로(바이트 — 옛 구현의 응답을 아래에 둔다)
//   ② 넘으면 title 만 앞 160자 + title_truncated · title_chars · title_note · 판에는 전체 제목 · 라이브 길에서도 오류가 아니다
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport } from '../src/tools/report';
import { registerAllTools } from '../src/tools/registry';
import { REPORT_SAFE_CHARS } from '../src/reports/store';
import { lintReport, warningsField } from '../src/reports/lint';
import { makeToolHarness } from './helpers';

const { call, handlers } = makeToolHarness([registerRegisterAgent, registerRegisterReport]);
const text = async (name: string, args: Record<string, unknown>) => (await handlers[name](args)).content[0].text;
const LIMIT = REPORT_SAFE_CHARS;

const WS = 'rt';
const A = 'rt-p-a';
const BLOCKS = [{ type: 'callout', kind: 'info', text: 'x' }];
const versions = (name: string) => (sqlite.prepare('SELECT COUNT(*) c FROM reports WHERE name = ?').get(name) as { c: number }).c;
const storedTitle = (id: number) => (sqlite.prepare('SELECT title FROM reports WHERE id = ?').get(id) as { title: string }).title;
const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** 옛 구현(2026-10-23 전)의 등록 응답 — name · from_agent_id 를 준 호출 · 상태 없음. 바꾸지 말 것 */
function legacyRegister(id: number, title: string, name: string, version: number) {
  return {
    id,
    title,
    template: 'design-report',
    name,
    version,
    path: `/reports/${id}`,
    note: `고칠 때는 바꾼 블록만 update_report_blocks(workspace="${WS}", name="${name}", base_id=${id}, ops=[...]) 로 보내면 됩니다(통째로 다시 보내려면 같은 name 으로 register_report — 어느 쪽이든 새 판이 최신본이 됨). 나중에 찾기=list_reports(workspace="${WS}", from_agent_id="${A}") · 기존 내용 읽어 수정=get_report(workspace="${WS}", name="${name}"). 대시보드 Reports 탭에서도 열람·다운로드.`,
    ...warningsField(lintReport({ title, blocks: BLOCKS, readLimit: LIMIT })),
  };
}

/** 라이브와 같은 길(registerAllTools — 모르는 인자 거절 + 응답 예산 가드) */
function liveHarness() {
  const hs: Record<string, (a: unknown, e: unknown) => Promise<{ content: { text: string }[] }>> = {};
  registerAllTools({ registerTool: (n: string, _c: unknown, h: (typeof hs)[string]) => void (hs[n] = h) } as unknown as McpServer);
  return async (name: string, args: Record<string, unknown>) => JSON.parse((await hs[name](args, {})).content[0].text);
}

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
});

describe('register_report 등록 응답의 긴 제목', () => {
  test('한도 안이면 예전 응답 그대로(바이트) — 짧은 제목 · 라이브 최장(34,744자)과 같은 길이의 제목', async () => {
    for (const [name, title] of [['rt-short', '짧은 제목'], ['rt-34744', 'L ' + '제'.repeat(34_742)]] as const) {
      const t = await text('register_report', { workspace: WS, from_agent_id: A, name, title, blocks: BLOCKS });
      const id = JSON.parse(t).id as number;
      assert.equal(t, JSON.stringify(legacyRegister(id, title, name, 1), null, 2), name);
    }
  });

  test('넘으면 title 만 앞 160자 + title_truncated · title_chars · title_note — 판에는 전체 제목 · 응답은 한도 안', async () => {
    const title = 'T ' + '제'.repeat(LIMIT);
    const t = await text('register_report', { workspace: WS, from_agent_id: A, name: 'rt-huge', title, blocks: BLOCKS });
    assert.ok(t.length <= LIMIT, `${t.length}`);
    const r = JSON.parse(t);
    assert.equal(r.error, undefined);
    assert.equal(r.title_truncated, true);
    assert.equal(r.title_chars, LIMIT + 2);
    assert.equal(r.title, title.slice(0, 160) + '…');
    assert.match(r.title_note, new RegExp(`REST GET /reports/${r.id} `));
    assert.match(r.title_note, new RegExp(`get_report\\(id=${r.id}, head=true\\)`));
    assert.match(r.title_note, /전체 제목이 그대로/);
    assert.match(r.title_note, /다시 등록하지 마세요/);
    // 나머지 칸은 예전과 같다(순서까지 — 제목 뒤에 세 칸이 끼어들 뿐)
    const legacy = legacyRegister(r.id, title, 'rt-huge', 1);
    const { title: _t, title_truncated: _a, title_chars: _b, title_note: _c, ...restNow } = r;
    const { title: _l, ...restOld } = legacy;
    assert.deepEqual(restNow, JSON.parse(JSON.stringify(restOld)));
    assert.deepEqual(Object.keys(r).slice(0, 5), ['id', 'title', 'title_truncated', 'title_chars', 'title_note']);
    assert.equal(storedTitle(r.id), title, '판에는 전체 제목');
    assert.equal(versions('rt-huge'), 1);
  });

  test('라이브 길(registerAllTools)에서도 response_too_large 가 아니다 — 판은 한 번만', async () => {
    const live = liveHarness();
    const title = 'U ' + '제'.repeat(LIMIT + 5_000);
    const r = await live('register_report', { workspace: WS, from_agent_id: A, name: 'rt-live', title, blocks: BLOCKS });
    assert.equal(r.error, undefined, JSON.stringify(r).slice(0, 300));
    assert.equal(r.title_truncated, true);
    assert.equal(r.version, 1);
    assert.equal(versions('rt-live'), 1);
    assert.equal(storedTitle(r.id), title);
  });

  test('서로게이트 쌍(이모지)을 반으로 자르지 않는다 · title_chars 는 코드포인트 수', async () => {
    const title = '😀'.repeat(LIMIT);
    const r = await call('register_report', { workspace: WS, from_agent_id: A, name: 'rt-emoji', title, blocks: BLOCKS });
    assert.equal(r.title_truncated, true);
    assert.equal(r.title_chars, LIMIT);
    assert.equal(r.title, '😀'.repeat(160) + '…');
    assert.doesNotMatch(r.title, loneSurrogate);
    assert.equal(storedTitle(r.id), title);
  });
});
