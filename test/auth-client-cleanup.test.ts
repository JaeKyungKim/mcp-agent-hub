// 작은 고침 후속 ④(11-14 · 백로그 #2415 §08) — 실행 시험 하네스(test/auth-client/*.ts)가 끝에 시험 계정 · 키 · 토큰을 지우나(소스로 — 하네스는
//   격리 허브 · 진짜 Claude Code 를 띄워 무겁다 · 실행은 따로).
// 왜: e2e-2a2.ts 만 안 지웠다 — 그 결과 폴더(results/e2e-2a2/ · gitignore)에 시험 계정(cred.json · 비밀번호 · TOTP 비밀) · 키 폴더 · Claude Code 설정
//   폴더(격리 허브의 OAuth access · refresh) · 가짜 HOME 의 스크립트 토큰 파일이 다음 실행까지 남았다(격리 허브의 것 · 라이브 무관).
//   다른 하네스(e2e-2a1 · e2e-k6 · e2e-f2 · e2e-plugin · cc-idle-probe · guide-shots · devices-shots)는 마지막 finally 에서 지운다.
// 지키는 것: ① 시험 계정을 읽는 하네스는 모두 마지막 finally 에서 cred.json · keys 를 지운다 ② e2e-2a2 = 씨앗부터 try 안(씨앗이 실패해도) ·
//   Claude Code · 허브를 내린 뒤 지운다(쥔 파일) · 설정 폴더(cc-*) · 가짜 HOME(home-*)까지 · 조사용(DB · 로그 · 결과)은 남긴다 · 남은 것 확인 칸 ·
//   결과 폴더(OUT) 안만.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(__dirname, 'auth-client');
const src = (f: string) => readFileSync(join(DIR, f), 'utf8').replace(/\r\n/g, '\n');
function lastFinally(s: string): string {
  const i = s.lastIndexOf('} finally {');
  assert.ok(i > 0, 'finally 가 없다');
  return s.slice(i);
}

describe('하네스 끝 정리 — 시험 계정 · 키 · 토큰(11-14 후속 ④)', () => {
  test('⭐ 시험 계정(cred.json)을 쓰는 하네스는 모두 마지막 finally 에서 cred.json · keys 를 지운다', () => {
    // 씨앗(e2e-2a1-seed.ts)은 부모가 준 폴더에 계정을 적기만 한다 — 지우기는 부르는 하네스 몫
    const users = readdirSync(DIR).filter((f) => f.endsWith('.ts') && f !== 'e2e-2a1-seed.ts' && /'cred\.json'/.test(src(f)));
    assert.ok(users.length >= 6 && users.includes('e2e-2a2.ts'), `하네스를 못 찾았다 — 꼴이 바뀌었나(${users.join(', ')})`);
    const covers = (f: string): boolean => {
      const s = src(f);
      const fin = lastFinally(s);
      // 그 자리에서 지운다(e2e-2a1 · e2e-k6 · e2e-f2 · e2e-plugin … 의 꼴)
      if (/rmSync\(/.test(fin) && /cred\\?\.json/.test(fin) && /\bkeys\b/.test(fin)) return true;
      // 지우는 함수를 부른다(e2e-2a2 의 꼴) — 그 이름 꼴이 계정 · 키를 덮어야
      const pat = s.match(/^const SECRET_ENTRIES = \/(.+)\/;$/m)?.[1];
      return /scrubSecrets\(\)/.test(fin) && !!pat && new RegExp(pat).test('cred.json') && new RegExp(pat).test('keys');
    };
    assert.deepEqual(users.filter((f) => !covers(f)), [], '끝에 시험 계정 · 키를 안 지우는 하네스');
  });

  test('⭐ e2e-2a2 — 씨앗부터 try 안 · 내린 뒤 지운다 · 설정 폴더 · 가짜 HOME 까지 · 조사용은 남긴다 · 남은 것 확인 칸 · 결과 폴더 안만', () => {
    const s = src('e2e-2a2.ts');
    const main = s.slice(s.indexOf('async function main(): Promise<void> {'));
    const tryAt = main.indexOf('\n  try {\n');
    assert.ok(tryAt > 0 && main.indexOf('    seed();') > tryAt, '씨앗(시험 계정 · 키를 만든다)이 try 밖이면 씨앗 · 계정 읽기가 실패할 때 안 지운다');
    const fin = lastFinally(s);
    const kill = fin.indexOf('c.kill();');
    const stop = fin.indexOf('await stopHub();');
    const scrub = fin.indexOf('scrubSecrets()');
    assert.ok(kill >= 0 && stop > kill && scrub > stop, 'Claude Code · 허브를 내린 뒤 지운다(파일을 쥔 채 지우면 실패)');
    assert.match(fin.slice(scrub), /check\('위생 — [^']*지웠다', /, '남은 것 확인 칸(결과에 실린다)');
    assert.ok(fin.indexOf("writeFileSync(join(OUT, 'results.json')") > scrub, '확인 칸까지 결과에 싣는다');

    const pat = s.match(/^const SECRET_ENTRIES = \/(.+)\/;$/m)?.[1];
    assert.ok(pat, '지울 이름 꼴(SECRET_ENTRIES)을 못 찾았다');
    const rx = new RegExp(pat);
    const used = [...new Set([...s.matchAll(/join\(OUT, '((?:cc|home)-[^']+)'/g)].map((m) => m[1]))];
    assert.ok(used.length >= 7, `설정 폴더 · 가짜 HOME 이름을 못 찾았다(${used.join(', ')})`);
    for (const n of ['cred.json', 'keys', ...used]) assert.match(n, rx, `${n} — 비밀이 든 것(지운다)`);
    for (const n of ['hub.db', 'hub.db-wal', 'hub-1.log', 'debug-A.log', 'results.json', 'logs', 'files', 'cwd-A', 'mcp-oauth.json', 'run-on-machine.sh'])
      assert.doesNotMatch(n, rx, `${n} — 조사용 · 비밀 없음(남긴다)`);

    const at = s.indexOf('function scrubSecrets(');
    assert.ok(at > 0, '지우는 함수(scrubSecrets)가 없다');
    const fn = s.slice(at, s.indexOf('\n}\n', at));
    assert.match(fn, /readdirSync\(OUT\)/, '결과 폴더의 항목만 본다');
    assert.match(fn, /rmSync\(join\(OUT, [a-z]+\), \{ recursive: true, force: true, maxRetries: \d+, retryDelay: \d+ \}\)/, '결과 폴더 안만 · 방금 내린 프로세스가 쥔 파일은 다시 시도');
    assert.doesNotMatch(fn, /rmSync\((?!join\(OUT, )/, '결과 폴더 밖을 지우지 않는다');
  });
});
