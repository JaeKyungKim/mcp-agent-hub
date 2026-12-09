// 리포트 상태 화면(2026-10-15) — 거르개 · 칩 수 · 편집기 칸 · 띠가 **실제로 그려지는가**.
//
// ⚠️ 이 저장소의 FE 테스트 규칙: "예외가 안 났다"로는 아무것도 보장되지 않는다 — 글자가 실제로 나왔는지 단언한다.
// 상태 표는 손으로 베끼지 않고 **서버 정본(src/reports/status.ts)의 stateCatalog() 를 그대로** 쓴다 —
// 화면이 서버 규칙과 갈라지면(필수 칸을 안 그리는 등) 여기서 빨개진다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { stateCatalog } from '../../src/reports/status';
import { StatusBadge, StatusBanner, StatusEditor } from '../src/components/reports/StatusBits';
import {
  editorFields,
  matchesStatusView,
  statusBody,
  statusCounts,
  type ReportStatus,
  type StatusCatalog,
} from '../src/components/reports/statusView';

const catalog = stateCatalog() as unknown as StatusCatalog;
const spec = (s: string) => catalog.states.find((x) => x.state === s);

describe('거르개 · 칩 수 — 서버가 준 hidden·stalled 만 본다', () => {
  const rows = [
    { status: null, hidden: false },
    { status: 'draft', hidden: false, stalled: true },
    { status: 'awaiting_decision', hidden: false },
    { status: 'on_hold', hidden: false, reviewOverdue: true },
    { status: 'retracted', hidden: true, stalled: true },
    { status: 'closed', hidden: true },
  ];

  test('open = 숨김 아닌 것 · hidden = 숨김만 · stalled = 숨김 아닌 멈춤?·날 지남 · 상태 이름 = 그것만', () => {
    assert.equal(rows.filter((r) => matchesStatusView(r, 'open')).length, 4);
    assert.equal(rows.filter((r) => matchesStatusView(r, 'hidden')).length, 2);
    assert.deepEqual(
      rows.filter((r) => matchesStatusView(r, 'stalled')).map((r) => r.status),
      ['draft', 'on_hold'],
      '숨김 상태의 stalled 는 세지 않는다',
    );
    assert.deepEqual(
      rows.filter((r) => matchesStatusView(r, 'awaiting_decision')).map((r) => r.status),
      ['awaiting_decision'],
    );
  });

  test('칩 수', () => {
    const c = statusCounts(rows);
    assert.deepEqual(c.byState, { draft: 1, awaiting_decision: 1, on_hold: 1 });
    assert.equal(c.stalled, 2);
    assert.equal(c.hidden, 2);
  });
});

describe('편집기 — 서버 표의 필수 칸을 그대로', () => {
  test('상태마다 필수 칸이 먼저 · 받는 칸만 본문에', () => {
    for (const s of catalog.states) {
      const f = editorFields(s);
      assert.deepEqual(
        f.filter((x) => x.required).map((x) => x.field),
        s.requires,
        s.state,
      );
    }
    const body = statusBody('n', 'on_hold', spec('on_hold'), {
      reason: ' 사용자 결정 뒤 ',
      review_at: '2026-11-01',
      target: '받지 않는 칸',
    });
    assert.deepEqual(body, {
      name: 'n',
      state: 'on_hold',
      reason: '사용자 결정 뒤',
      reviewAt: '2026-11-01',
    });
  });

  test('그려 보기 — 모든 상태가 고를 수 있게 나오고, 폐기면 이유(필수)가 보인다', () => {
    const html = renderToStaticMarkup(
      createElement(StatusEditor, {
        workspaceId: 'w',
        name: 'n',
        catalog,
        current: { state: 'discarded', reason: '다른 길로' },
        onDone: () => {},
        onCancel: () => {},
      }),
    );
    for (const s of catalog.states) assert.ok(html.includes(s.label), `선택지 ${s.label}`);
    assert.ok(html.includes('이유'), '폐기의 필수 칸');
    assert.ok(html.includes('다른 길로'), '지금 값이 채워진다');
    assert.ok(html.includes('상태 지우기'), '지금 상태가 있으면 지우기 버튼');
  });
});

describe('리포트 머리 띠 · 배지', () => {
  const retracted: ReportStatus = {
    state: 'retracted',
    label: '철회',
    tone: 'danger',
    hidden: true,
    reason: '측정 조건이 틀렸다',
    target: null,
    decider: null,
    reviewAt: null,
    setBy: 'team_a-x',
    setVia: 'mcp',
    setAt: '2026-10-15T01:00:00.000Z',
    atReportId: 1101,
    notice: '⚠️ 철회됨 — 이 내용을 믿지 마세요. 이유: 측정 조건이 틀렸다.',
  };

  test('유효 상태면 이름 · 알림 문장 · 정한 쪽 · 판 번호가 나온다', () => {
    const html = renderToStaticMarkup(
      createElement(StatusBanner, { status: retracted, lapsed: null }),
    );
    assert.ok(html.includes('철회'));
    assert.ok(html.includes('이 내용을 믿지 마세요'));
    assert.ok(html.includes('team_a-x'));
    assert.ok(html.includes('#1101'));
    assert.ok(html.includes('bg-red-900'), '철회는 빨간 띠');
  });

  test('풀린 상태만 있으면 그 문장 · 둘 다 없으면 아무것도 안 그린다', () => {
    const html = renderToStaticMarkup(
      createElement(StatusBanner, {
        status: null,
        lapsed: {
          state: 'confirmed',
          label: '확정',
          atReportId: 900,
          notice: '확정은 판 #900 기준이었고 그 뒤 새 판이 올라왔습니다',
        },
      }),
    );
    assert.ok(html.includes('판 #900 기준'));
    assert.equal(
      renderToStaticMarkup(createElement(StatusBanner, { status: null, lapsed: null })),
      '',
    );
  });

  test('배지는 이름을 그린다', () => {
    const html = renderToStaticMarkup(
      createElement(StatusBadge, { label: '결정 대기', tone: 'warn' }),
    );
    assert.ok(html.includes('결정 대기') && html.includes('bg-amber-900'));
  });
});
