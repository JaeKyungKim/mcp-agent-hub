// 기능 가이드 동기화 실패 사유(../src/components/guides/guideSync.ts · 11-14 리포트 #2211 대시보드-4 · 돌연변이 audit3-i)
// 지키는 것: 동기화 실패(502 { ok:false, error })의 사유를 그린다(옛 화면은 "동기화 요청 실패"로 버렸다) · 사람 글(message)을 먼저 ·
//   본문이 없으면(허브 부재 = 프록시 502 · 끊김) null(= "요청 실패") · 두 화면(Guides 머리 [동기화] · repo 관리 [sync])의 catch 가 이것을 쓴다 ·
//   닿지 않던 try 의 data.ok === false 갈래가 없다(2xx 가 아니면 axios 가 던진다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { failReason, keptRegistration } from '../src/components/guides/guideSync';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
/** axios 가 2xx 밖에서 던지는 꼴(auth-client.test.ts 의 어댑터와 같다) */
const refused = (status: number, data: unknown) => {
  const cfg = { headers: {} } as InternalAxiosRequestConfig;
  return new AxiosError(`status ${status}`, String(status), cfg, {}, { data, status, statusText: String(status), headers: {}, config: cfg });
};

test('⭐ 동기화 실패 = 502 { ok:false, error } — git 이 준 사유를 돌려준다', () => {
  const e = refused(502, { workspace: 'w', project: '', syncable: true, ok: false, error: 'fatal: could not read Username for https://example.invalid' });
  assert.equal(failReason(e), 'fatal: could not read Username for https://example.invalid');
});

test('관문 거절(401 · 403 { error: 코드, message }) — 사람 글을 먼저', () => {
  assert.equal(failReason(refused(403, { error: 'csrf', message: '요청 확인 글자가 맞지 않습니다' })), '요청 확인 글자가 맞지 않습니다');
  assert.equal(failReason(refused(400, { ok: false, error: '  미러에 브랜치가 없습니다  ' })), '미러에 브랜치가 없습니다', '앞뒤 빈칸은 걷는다');
});

test('⭐ 사유가 없으면 null — 허브 부재(프록시 502 빈 본문 · HTML) · 끊김(응답 없음) · 글이 아닌 값', () => {
  const none: unknown[] = [
    refused(502, ''),
    refused(502, '<html>Bad Gateway</html>'),
    refused(502, null),
    refused(500, {}),
    refused(502, { error: '' }),
    refused(502, { error: '   ' }),
    refused(502, { error: 42, message: { x: 1 } }),
    new AxiosError('Network Error', 'ERR_NETWORK'),
    new Error('boom'),
    null,
    undefined,
    'x',
  ];
  for (const e of none) assert.equal(failReason(e), null, String(e));
});

test('a register whose first clone failed left a row — with its branch warning, if any; anything else left nothing (audit #3780 C1-8)', () => {
  const failed = { ok: false, registered: true, branch: 'dev', error: 'clone failed' };
  assert.deepEqual(keptRegistration(refused(502, failed)), { branchWarning: '' });
  assert.deepEqual(keptRegistration(refused(502, { ...failed, branch: '', branchWarning: 'no such branch' })), { branchWarning: 'no such branch' });
  for (const e of [refused(422, { ...failed, registered: false }), refused(400, { ok: false, error: 'bad url' }), refused(502, '<html>'), new Error('boom'), null])
    assert.equal(keptRegistration(e), null, String(e));
  // the panel re-reads its list then, so the kept row is visible next to the error
  assert.match(read('../src/components/guides/RepoManager.tsx'), /const kept = keptRegistration\(e\);[\s\S]{0,400}?if \(kept\) onChanged\(\);/);
});

test('⭐ 배선 — 두 [동기화] 의 catch 가 사유를 보이고(없으면 "요청 실패") · 닿지 않던 data.ok === false 갈래가 없다', () => {
  const page = read('../src/components/guides/GuidesPage.tsx');
  const repo = read('../src/components/guides/RepoManager.tsx');
  assert.match(page, /\} catch \(e\) \{\n[^\n]*\n\s+const why = failReason\(e\);\n\s+setSync\(\{ loading: false, msg: why \? L\.failed\(why\) : L\.syncRequestFailed, tone: 'err' \}\);/);
  assert.match(repo, /\} catch \(e\) \{\n[^\n]*\n\s+const why = failReason\(e\);\n\s+setMsg\(\{ text: why \? L\.syncFailed\(why\) : L\.syncRequestFailed, tone: 'err' \}\);/);
  // 조건 꼴만 본다(주석의 설명 글은 빼고) — 옛 꼴 `} else if (data.ok === false) {` · `if (data.ok === false || data.syncable === false) {`
  for (const [name, src] of [['GuidesPage', page], ['RepoManager', repo]] as const)
    assert.ok(!/if \(data\.ok === false\s*(\)|\|\|)/.test(src), `${name} — 502 는 던지므로 try 안의 data.ok === false 는 닿지 않는다`);
  // 거꾸로 — 옛 꼴이면 이 검사가 잡는다(검사가 헛돌지 않게)
  assert.ok(/if \(data\.ok === false\s*(\)|\|\|)/.test('      if (data.ok === false || data.syncable === false) {'));
  assert.ok(/if \(data\.ok === false\s*(\)|\|\|)/.test('      } else if (data.ok === false) {'));
});
