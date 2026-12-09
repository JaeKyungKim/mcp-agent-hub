// Machines 탭 — 기한 · 줄 생존은 **서버가 판정한 끝**으로만(리포트 #2211 중-3 · 11-13 · ⛔ 루트 규칙 "머신 잠금 판정은 rules.ts 에서만").
// 옛 화면은 expiresAt(임대 끝) · lastSeenAt 5분 + "10분" 글로 다시 판정해 기동 · 깨어남 유예 안의 잠금을 빨간 "기한 지남" + [강제 해제] 옆에,
// 생존 신호(MCP 허브 호출)로 사는 줄을 노랑 "10분 넘게 소식이 없으면"으로 그렸다. 서버 쪽 = test/machines-judged-ends.test.ts.
// 이 파일은 순수 규칙 + 배선(소스)만 — 돌연변이 실행기가 돌릴 수 있게 JSX 없이(그려 보기 = machines-view.test.tsx · 돌연변이 audit3-h-machines).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { forceReasonOrStop, hhmm, holderEnd, queueEnd, statusHeadline } from '../src/components/machines/machinesView';

const now = Date.parse('2026-10-11T05:00:00.000Z');

test('⭐ 쥔 잠금의 끝 — 서버가 판정한 끝(effectiveExpiresAt)으로만 · 임대 끝이 지났어도 유예 안이면 남음 · 까닭은 title', () => {
  const lease = {
    expiresAt: '2026-10-11T04:50:00.000Z',
    expiresAtLocal: '2026-10-11T13:50:00.000+09:00',
  };
  const graced = holderEnd(
    {
      ...lease,
      effectiveExpiresAt: '2026-10-11T05:08:00.000Z',
      effectiveExpiresAtLocal: '2026-10-11T14:08:00.000+09:00',
    },
    now,
  );
  assert.deepEqual(
    [graced.text, graced.overdue],
    ['8분 남음', false],
    '임대 끝은 지났지만 서버는 유예로 쥔 것으로 본다',
  );
  assert.equal(
    graced.title,
    '임대 끝 10-11 13:50 — 허브가 다시 뜬(깨어난) 뒤 유예라 10-11 14:08 까지 쥔 것으로 봅니다',
  );
  const plain = holderEnd(
    {
      ...lease,
      effectiveExpiresAt: lease.expiresAt,
      effectiveExpiresAtLocal: lease.expiresAtLocal,
    },
    now,
  );
  assert.deepEqual(plain, { text: '기한 지남 10분', overdue: true }, '끝 = 임대 끝이면 title 없음');
  assert.deepEqual(
    holderEnd({ ...lease, effectiveExpiresAt: null, effectiveExpiresAtLocal: null }, now),
    { text: '—', overdue: false },
    '서버 값이 없으면 — (임대 끝으로 다시 셈하지 않는다)',
  );
});

test('⭐ 줄의 생존 — 서버의 timesOutAt 으로만 · 5분 안이면 노랑 + 그 시각 · 지났으면 다음 판정 · 멀면 조용', () => {
  const far = queueEnd({ timesOutAt: '2026-10-11T05:09:00.000Z' }, now);
  assert.deepEqual([far.warn, far.text], [false, '']);
  assert.equal(
    far.title,
    `생존 신호 = 감싸기 스크립트의 대기 주소 호출(MCP 로 선 줄은 그 에이전트의 허브 호출도) — 끊기면 ${hhmm('2026-10-11T05:09:00.000Z')} 에 줄에서 빠진다`,
  );
  const near = queueEnd({ timesOutAt: '2026-10-11T05:05:00.000Z' }, now);
  assert.deepEqual(
    [near.warn, near.text],
    [true, ` · ${hhmm('2026-10-11T05:05:00.000Z')} 까지 소식이 없으면 줄에서 빠집니다`],
  );
  const gone = queueEnd({ timesOutAt: '2026-10-11T04:59:59.000Z' }, now);
  assert.deepEqual([gone.warn, gone.text], [true, ' · 소식이 끊겨 다음 판정 때 줄에서 빠집니다']);
  const none = queueEnd({ timesOutAt: null }, now);
  assert.deepEqual([none.warn, none.text], [false, '']);
  assert.doesNotMatch(none.title, /—\s*에/);
});

test('⭐ 맨 위 상태 — 기한 지남도 서버가 판정한 끝으로만(유예 안이면 사용 중)', () => {
  const at = (effectiveExpiresAt: string) =>
    statusHeadline(
      {
        holders: [
          { mode: 'exclusive', expiresAt: '2026-10-11T04:50:00.000Z', effectiveExpiresAt } as never,
        ],
        queue: [],
        grantableNow: [],
      },
      now,
    );
  const late = at('2026-10-11T04:50:00.000Z');
  assert.equal(late.tone, 'overdue');
  assert.match(
    late.detail,
    /기한이 지났습니다\(허브 기동 · 깨어남 유예까지 지남\)\. 허브가 1분 안에 정리합니다/,
  );
  assert.equal(
    at('2026-10-11T05:08:00.000Z').tone,
    'held',
    '임대 끝은 지났지만 서버가 유예로 쥔 것으로 본다',
  );
});

test('⭐ 배선 — 화면은 판정한 끝만 본다(임대 끝 · lastSeenAt 으로 다시 판정하지 않는다)', () => {
  const page = readFileSync(
    new URL('../src/components/machines/MachinesPage.tsx', import.meta.url),
    'utf8',
  );
  const view = readFileSync(
    new URL('../src/components/machines/machinesView.ts', import.meta.url),
    'utf8',
  );
  const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
  assert.equal(count(page, /holderEnd\(h, now\)/g), 2, '목록 카드 · 쥔 쪽 카드');
  assert.equal(count(page, /queueEnd\(q, now\)/g), 1, '줄 항목');
  assert.doesNotMatch(
    page,
    /remaining\(|olderThan|\.expiresAt\b|\.effectiveExpiresAt\b/,
    '화면 파일이 끝 시각을 직접 셈하지 않는다',
  );
  assert.deepEqual(
    page.match(/\blastSeenAt\b/g),
    ['lastSeenAt'],
    'lastSeenAt 은 "대기 확인" 시각 표시 하나뿐',
  );
  assert.match(page, /localShort\(q\.lastSeenAt\)/);
  const head = view.slice(
    view.indexOf('export function statusHeadline('),
    view.indexOf('/** 쥔 잠금의 진행 막대'),
  );
  assert.match(head, /holderEnd\(h, now\)\.overdue/);
  assert.doesNotMatch(head, /remaining\(|expiresAt/);
  assert.doesNotMatch(
    view,
    /olderThan|\.lastSeenAt\b/,
    '규칙 파일에도 lastSeenAt 판정이 없다(뷰 칸 이름만)',
  );
});

test('⭐ force release — cancelling the reason prompt stops it (audit #3780 M11) · an empty answer is an empty reason', () => {
  assert.deepEqual(forceReasonOrStop(null), { go: false });
  assert.deepEqual(forceReasonOrStop(''), { go: true, reason: '' });
  assert.deepEqual(forceReasonOrStop('drill'), { go: true, reason: 'drill' });
  // wiring — the page asks through the helper and returns on cancel, before anything is sent
  const page = readFileSync(new URL('../src/components/machines/MachinesPage.tsx', import.meta.url), 'utf8');
  const at = page.indexOf('const asked = forceReasonOrStop(window.prompt(');
  assert.ok(at > 0, 'the page asks through forceReasonOrStop');
  const stop = page.indexOf('if (!asked.go) return;', at);
  const post = page.indexOf('/force-release', at);
  assert.ok(stop > at && post > stop, 'returns on cancel before the force-release request');
});
