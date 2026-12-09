// create_entry 응답 경고(src/entries/repeat.ts · 2026-12-07) — 막지 않고 숫자만 돌려준다.
//   ① 알릴 것이 없으면 warnings 칸이 없다(예전 응답 꼴 그대로)
//   ② repeats_previous = 같은 워크스페이스 · kind · to_role 의 바로 앞 엔트리와 칸끼리 견준 되풀이(같음 · 거의 같음)가
//      30% 이상이고 1,000자 이상일 때만 · 저장은 그대로
//   ③ near_size_limit = 가장 크게 실릴 꼴이 한도의 80% 이상
//   ④ 경고 때문에 응답이 한도를 넘지 않는다(fitWarnings) · 비교 순수 함수의 경계
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

import { sqlite } from '../src/db';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerCreateEntry, registerGetLatest } from '../src/tools/entries';
import { ENTRY_SAFE_CHARS } from '../src/entries/fit';
import {
  FUZZY_PAIR_CAP,
  NEAR_LIMIT_RATIO,
  REPEAT_SIMILAR,
  REPEAT_WARN_MIN_CHARS,
  REPEAT_WARN_RATIO,
  entryWarnings,
  fitWarnings,
  repeatStats,
  similarity,
  type EntryWarning,
} from '../src/entries/repeat';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerCreateEntry, registerGetLatest]);

const WS = 'ew';
const AUTHOR = 'ew-p-a';
const countEntries = () => (sqlite.prepare('SELECT COUNT(*) c FROM entries').get() as { c: number }).c;

/** 씨앗마다 다른 글(한글 음절을 의사 난수로) — 다른 항목끼리는 글자 두 개 묶음이 거의 겹치지 않는다 */
function prose(seed: string, len: number): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  let s = '';
  for (let i = 0; i < len; i++) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    s += String.fromCodePoint(0xac00 + ((h >>> 8) % 2000));
  }
  return s;
}
/** 칸마다 항목 n 개 · 항목 len 자 — tag 로 항목 글을 가른다 */
const items = (tag: string, n: number, len: number) => Array.from({ length: n }, (_, i) => `${tag} ${i} ` + prose(`${tag}-${i}`, len));
const args = (role: string, body: { decided?: string[]; pending?: string[]; next_actions?: string[] }, extra: Record<string, unknown> = {}) => ({
  workspace: WS,
  kind: 'handoff',
  from_agent_id: AUTHOR,
  to_role: role,
  summary: '요약',
  ...body,
  ...extra,
});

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

describe('① 알릴 것이 없으면 칸도 없다', () => {
  test('첫 엔트리 · 다른 to_role · 다른 kind · 짧은 되풀이 = warnings 없음(응답 꼴 그대로)', async () => {
    const body = { decided: items('결정', 5, 300), pending: items('남은', 5, 300), next_actions: items('다음', 5, 300) };
    const first = await call('create_entry', args('r-none', body));
    assert.equal(first.warnings, undefined);
    assert.deepEqual(
      Object.keys(first),
      ['entry_id', 'workspace', 'kind', 'from_agent_id', 'to_role', 'summary', 'decided', 'pending', 'next_actions', 'pointers', 'status', 'supersedes_id', 'created_at', 'acked_at', 'acked_by', 'note'],
      '예전 응답 칸 그대로',
    );
    // 같은 본문이라도 다른 to_role · 다른 kind 와는 견주지 않는다
    assert.equal((await call('create_entry', args('r-none-2', body))).warnings, undefined);
    assert.equal((await call('create_entry', args('r-none', body, { kind: 'report' }))).warnings, undefined);
    // 짧은 인계의 몇 줄 되풀이(1,000자 미만)는 비율이 높아도 알리지 않는다
    const short = { decided: ['짧은 결정 하나'], pending: ['짧은 남은 일 하나'] };
    await call('create_entry', args('r-short', short));
    assert.equal((await call('create_entry', args('r-short', short))).warnings, undefined);
  });
});

describe('② repeats_previous', () => {
  test('바로 앞 엔트리와 칸끼리 견준 같음 · 거의 같음 — 숫자 · 칸별 · 저장은 그대로', async () => {
    const prevBody = { decided: items('결정', 6, 300), pending: items('남은', 6, 300), next_actions: items('다음', 6, 300) };
    const prev = await call('create_entry', args('r-rep', prevBody));
    // decided 는 새것만 · pending 은 둘은 글자 그대로 · 둘은 한 글자 바꿈(거의 같음) · next_actions 는 전부 그대로
    const nearSame = (s: string) => s.slice(0, -3) + '바뀜';
    const cur = {
      decided: items('새결정', 4, 300),
      pending: [prevBody.pending[0], prevBody.pending[1], nearSame(prevBody.pending[2]), nearSame(prevBody.pending[3]), ...items('새남은', 2, 300)],
      next_actions: prevBody.next_actions,
    };
    const before = countEntries();
    const out = await call('create_entry', args('r-rep', cur));
    assert.equal(countEntries(), before + 1, '저장은 그대로');
    assert.equal(out.status, 'active');
    assert.ok(Array.isArray(out.warnings));
    const w = out.warnings.find((x: EntryWarning) => x.code === 'repeats_previous');
    assert.ok(w, JSON.stringify(out.warnings));
    assert.equal(w.previous_entry_id, prev.entry_id);
    assert.equal(w.fields.decided, undefined, '새것만인 칸은 없다');
    assert.equal(w.fields.pending.items, 4, '같음 둘 + 거의 같음 둘');
    assert.equal(w.fields.next_actions.items, 6);
    assert.equal(w.items, 10);
    const total = [...cur.decided, ...cur.pending, ...cur.next_actions].reduce((n, s) => n + s.length, 0);
    assert.equal(w.total_chars, total);
    assert.equal(w.repeated_chars, w.fields.pending.chars + w.fields.next_actions.chars);
    assert.equal(w.ratio, Math.round((w.repeated_chars / total) * 100) / 100);
    assert.match(w.message, new RegExp(`#${prev.entry_id}`));
    assert.match(w.message, /저장은 그대로/);
  });

  test('칸끼리만 견준다 — 앞 엔트리의 pending 글이 이번 decided 에 와도 되풀이가 아니다', async () => {
    const prevBody = { pending: items('옮김', 8, 300) };
    await call('create_entry', args('r-cross', prevBody));
    const out = await call('create_entry', args('r-cross', { decided: prevBody.pending }));
    assert.equal(out.warnings, undefined);
  });

  test('바로 앞 하나만 — 그 앞(두 번 전)과 같아도 알리지 않는다 · 상태(acked · superseded)는 따지지 않는다', async () => {
    const a = { next_actions: items('절차', 8, 300) };
    const first = await call('create_entry', args('r-chain', a));
    await call('create_entry', args('r-chain', { next_actions: items('딴것', 8, 300) }, { supersedes: first.entry_id }));
    const out = await call('create_entry', args('r-chain', a));
    assert.equal(out.warnings, undefined, '두 번 전과 같은 것은 보지 않는다');
    const again = await call('create_entry', args('r-chain', a));
    assert.equal(again.warnings?.[0]?.code, 'repeats_previous');
    assert.equal(again.warnings[0].previous_entry_id, out.entry_id);
  });

  test('get_latest 응답에는 경고가 없다(인수자 쪽 꼴 그대로)', async () => {
    const latest = await call('get_latest', { workspace: WS, role: 'r-chain' });
    assert.equal(latest.found, true);
    assert.equal(latest.entry.warnings, undefined);
    assert.equal(latest.warnings, undefined);
  });
});

describe('③ near_size_limit', () => {
  test('가장 크게 실릴 꼴이 한도의 80% 이상이면 알린다 · 아래면 없다', async () => {
    const big = await call('create_entry', args('r-big', {}, { pointers: { notes: '마'.repeat(Math.ceil(ENTRY_SAFE_CHARS * 0.85)) } }));
    assert.equal(big.error, undefined);
    const w = big.warnings?.find((x: EntryWarning) => x.code === 'near_size_limit');
    assert.ok(w, JSON.stringify(big.warnings));
    assert.equal(w.limit, ENTRY_SAFE_CHARS);
    assert.ok(w.rendered_size >= ENTRY_SAFE_CHARS * NEAR_LIMIT_RATIO && w.rendered_size <= ENTRY_SAFE_CHARS);
    assert.match(w.message, /entry_too_large/);
    const small = await call('create_entry', args('r-small', {}, { pointers: { notes: '마'.repeat(Math.floor(ENTRY_SAFE_CHARS * 0.7)) } }));
    assert.equal(small.warnings, undefined);
  });
});

describe('④ 경계 — 순수 함수', () => {
  test('similarity: 같으면 1 · 한 글자 차이는 높고 · 다른 글은 낮다', () => {
    assert.equal(similarity('가나다라', '가나다라'), 1);
    const long = '배포는 deploy-live.sh 로만 하고 먼저 dry-run 을 돌린다 · 종료 2 는 새 마이그레이션';
    assert.ok(similarity(long, long.replace('먼저', '맨 먼저')) >= REPEAT_SIMILAR);
    assert.ok(similarity(long, '완전히 다른 문장입니다 여기에는 겹치는 말이 거의 없습니다') < 0.3);
    assert.equal(similarity('', ''), 1);
    assert.equal(similarity('가', '나'), 0);
  });

  test('repeatStats: 문자열 아닌 항목은 센다 밖 · 쌍이 상한을 넘으면 글자 그대로 같음만', () => {
    const s = repeatStats({ decided: ['가나다라마바', 3 as unknown as string] }, { decided: ['가나다라마바'] });
    assert.equal(s.items, 1);
    assert.equal(s.total_chars, 6);
    const n = Math.ceil(Math.sqrt(FUZZY_PAIR_CAP)) + 1;
    const prev = Array.from({ length: n }, (_, i) => `항목 ${i} 가나다라마바사아자차카타파하`);
    const cur = prev.map((x) => x + '!'); // 거의 같음 — 하지만 쌍이 상한을 넘는다
    assert.equal(repeatStats({ pending: cur }, { pending: prev }).items, 0);
    const few = prev.slice(0, 10);
    assert.equal(repeatStats({ pending: few.map((x) => x + '!') }, { pending: few }).items, 10, '상한 안이면 거의 같음도 센다');
  });

  test('entryWarnings: 비율 · 글자 문턱 둘 다 넘어야 · 앞 번호 없으면 없음', () => {
    const stats = (rep: number, total: number) => ({ items: 1, repeated_chars: rep, total_chars: total, fields: { pending: { items: 1, chars: rep } } });
    const at = (rep: number, total: number, prevId: number | null = 7) =>
      entryWarnings({ previousId: prevId, stats: stats(rep, total), ceiling: 0, limit: ENTRY_SAFE_CHARS }).map((w) => w.code);
    assert.deepEqual(at(REPEAT_WARN_MIN_CHARS, Math.floor(REPEAT_WARN_MIN_CHARS / REPEAT_WARN_RATIO)), ['repeats_previous']);
    assert.deepEqual(at(REPEAT_WARN_MIN_CHARS - 1, REPEAT_WARN_MIN_CHARS), [], '글자 문턱 아래');
    assert.deepEqual(at(5_000, 50_000), [], '비율 문턱 아래');
    assert.deepEqual(at(5_000, 6_000, null), [], '앞 엔트리 없음');
    const near = entryWarnings({ previousId: null, stats: null, ceiling: Math.ceil(ENTRY_SAFE_CHARS * NEAR_LIMIT_RATIO), limit: ENTRY_SAFE_CHARS });
    assert.deepEqual(near.map((w) => w.code), ['near_size_limit']);
    assert.deepEqual(entryWarnings({ previousId: null, stats: null, ceiling: Math.ceil(ENTRY_SAFE_CHARS * NEAR_LIMIT_RATIO) - 1, limit: ENTRY_SAFE_CHARS }), []);
  });

  test('fitWarnings: 한도를 넘기면 글을 빼고 · 그래도 넘으면 경고를 뺀다 · 없으면 예전 꼴', () => {
    const ws = entryWarnings({ previousId: 3, stats: { items: 2, repeated_chars: 2_000, total_chars: 2_500, fields: { pending: { items: 2, chars: 2_000 } } }, ceiling: 0, limit: 1 });
    assert.equal(ws.length, 1);
    const build = (pad: number) => (w: EntryWarning[]) => ({ pad: 'x'.repeat(pad), ...(w.length ? { warnings: w } : {}) });
    const size = (o: unknown) => JSON.stringify(o, null, 2).length;
    const withMsg = size(build(0)(ws));
    const bareW = ws.map((w) => { const c = { ...w }; delete c.message; return c; });
    const withoutMsg = size(build(0)(bareW));
    const limit = 2_000;
    const full = fitWarnings(ws, build(limit - withMsg), limit) as { warnings?: EntryWarning[] };
    assert.ok(full.warnings?.[0]?.message, '들어가면 그대로');
    const trimmed = fitWarnings(ws, build(limit - withoutMsg), limit) as { warnings?: EntryWarning[] };
    assert.ok(trimmed.warnings && trimmed.warnings[0].message === undefined, '글만 뺀다');
    assert.ok(size(trimmed) <= limit);
    const none = fitWarnings(ws, build(limit), limit) as { warnings?: EntryWarning[] };
    assert.equal(none.warnings, undefined, '그래도 넘으면 경고 없음');
    assert.deepEqual(fitWarnings([], build(10), limit), { pad: 'x'.repeat(10) });
  });
});
