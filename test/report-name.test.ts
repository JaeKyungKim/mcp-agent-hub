// 리포트 name 다듬기(리포트 #2211 리포트-1 · 결정 ⑦ · 묶음 L · 11-16) — register_report 가 저장 때:
//   ① 앞뒤 빈칸을 걷는다(" a " = "a" 의 새 판 — 옛 판은 다른 리포트로 갈렸다) · ② 빈 값 = 이름 없음(null — 옛 판은 "   " 이 이름)
//   ③ '#' 로 시작하면 report_name_invalid · 아무것도 안 쓴다 — 이름 없는 판의 검색 색인 주소(#<번호>)를 지우던 것을 막는다(이름 없는 판은 계속 찾힌다)
//   ④ 빈 name + status = status_needs_name(이름 없음과 같다)
//   ⑤ (#3780 C1-5) the readers — get_report · list_report_versions · set_report_status · update_report_blocks — trim the name too
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerGetReport, registerListReportVersions, registerRegisterReport, registerSetReportStatus } from '../src/tools/report';
import { registerUpdateReportBlocks } from '../src/tools/report-update';
import { searchHub } from '../src/search/store';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([
  registerRegisterAgent,
  registerRegisterReport,
  registerGetReport,
  registerListReportVersions,
  registerSetReportStatus,
  registerUpdateReportBlocks,
]);
const WS = 'rn';
const A = 'rn-p-a';
const reg = (name: unknown, extra: Record<string, unknown> = {}, text = 'body') =>
  call('register_report', { workspace: WS, title: 't', blocks: [{ type: 'callout', kind: 'info', text }], ...(name === undefined ? {} : { name }), ...extra });
const reports = () => (sqlite.prepare('SELECT COUNT(*) AS n FROM reports').get() as { n: number }).n;
const storedName = (id: number) => (sqlite.prepare('SELECT name FROM reports WHERE id = ?').get(id) as { name: string | null }).name;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
});
after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

describe('register_report name', () => {
  test('⭐ ① 앞뒤 빈칸을 걷는다 — " a " 는 "a" 의 새 판', async () => {
    const one = await reg('  plan-a  ');
    assert.equal(one.name, 'plan-a');
    assert.equal(storedName(one.id), 'plan-a');
    const two = await reg('plan-a');
    assert.equal(two.version, 2, '같은 리포트의 둘째 판');
  });

  test('② 빈 값 = 이름 없음(null · version 없음)', async () => {
    const r = await reg('   ');
    assert.equal(r.name, null);
    assert.equal(storedName(r.id), null);
    assert.equal(r.version, undefined);
  });

  test('⭐ ③ "#" 로 시작 = report_name_invalid · 쓰기 0 · 이름 없는 판의 색인이 그대로', async () => {
    const nameless = await reg(undefined, {}, 'quokkaword nameless');
    assert.equal(nameless.name, null);
    const before = reports();
    for (const bad of [`#${nameless.id}`, `  #x`]) {
      const r = await reg(bad, {}, 'other');
      assert.equal(r.error, 'report_name_invalid', bad);
    }
    assert.equal(reports(), before, '아무것도 안 썼다');
    const hit = searchHub('quokkaword', { workspace: WS });
    assert.deepEqual(hit.hits.map((h) => h.ref), [`#${nameless.id}`], '이름 없는 판이 계속 찾힌다');
  });

  test('④ 빈 name + status = status_needs_name', async () => {
    const r = await reg('  ', { status: 'draft' });
    assert.equal(r.error, 'status_needs_name');
  });
});

describe('reading by name (#3780 C1-5)', () => {
  test('⭐ ⑤ readers trim the name too — " read-me " finds "read-me"', async () => {
    const base = await reg('read-me');
    const padded = '  read-me  ';
    const got = await call('get_report', { workspace: WS, name: padded });
    assert.equal(got.id, base.id, `get_report: ${JSON.stringify(got).slice(0, 200)}`);
    const vs = await call('list_report_versions', { workspace: WS, name: padded });
    assert.equal(vs.latestId, base.id, `list_report_versions: ${JSON.stringify(vs).slice(0, 200)}`);
    const st = await call('set_report_status', { workspace: WS, name: padded, state: 'draft', from_agent_id: A });
    assert.equal(st.latestId, base.id, `set_report_status: ${JSON.stringify(st).slice(0, 200)}`);
    const up = await call('update_report_blocks', {
      workspace: WS,
      name: padded,
      from_agent_id: A,
      base_id: base.id,
      ops: [{ op: 'replace', i: 0, block: { type: 'callout', kind: 'info', text: 'changed' } }],
    });
    assert.equal(up.version, 2, `update_report_blocks: ${JSON.stringify(up).slice(0, 200)}`);
    assert.equal(storedName(up.id), 'read-me', 'the new version keeps the stored name');
  });
});
