// 같은 뜻 상수 — 정본 하나에서 파생(리포트 #2211 §06 · 묶음 G2 · 2026-11-13). 값은 그대로 · 손 베낌이 다시 생기면 빨강.
//   ① 목록 줄 긴 글 160 · 한 건 요약 1000 — 정본 ROW_TEXT_HEAD · FIT_TEXT_HEAD(src/tools/response-budget.ts)를 엔트리 목록 · 엔트리 한 건 ·
//      실행 히스토리가 가져간다(쓰임 · 주석 · 시험이 같은 정책: 코드포인트 앞 n 자 + '…')
//   ② 시간 단위 — HOUR_MS · DAY_MS 는 src/util/time-units.ts 하나 · 86_400_000 같은 인라인 없음(이름 붙은 지역 정책은 그 자리 그대로)
//   ③ 인증 — "마지막 사용은 1분에 한 번"(src/auth/last-used.ts)을 다섯 자리가 가져간다 · PENDING_MS 라는 이름은 OAuth 승인 진행 하나
//      (첫 등록의 ① → ② 대기는 뜻이 달라 SETUP_PENDING_MS 로 갈랐다)
// 게이트는 TypeScript AST 로 본다(글 · 주석 속 숫자는 노드가 아니다 — test/ports.test.ts 와 같은 결).
import './setup-testdb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { FIT_TEXT_HEAD, ROW_TEXT_HEAD, headText } from '../src/tools/response-budget';
import { ENTRY_SUMMARY_HEAD, summaryHead } from '../src/entries/list';
import { FIT_ITEM_HEAD, FIT_SUMMARY_HEAD } from '../src/entries/fit';
import { TITLE_HEAD, titleHead } from '../src/flow/history';
import { DAY_MS, HOUR_MS } from '../src/util/time-units';
import { WEEK_MS, weekSince } from '../src/flow/day';
import { TOUCH_EVERY_MS } from '../src/auth/last-used';
import { IDLE_MS } from '../src/auth/web-session';

const REPO = path.resolve(__dirname, '..');
const rel = (f: string) => path.relative(REPO, f).replace(/\\/g, '/');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(n) ? [p] : [];
  });
const SRC = walk(path.join(REPO, 'src'));

/** 이 파일의 변수 선언 — 이름 · 초기값 글 · 초기값이 숫자식(숫자와 연산자뿐)인가 · 줄 */
function decls(file: string): Array<{ name: string; init: string; numeric: boolean; at: string }> {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: Array<{ name: string; init: string; numeric: boolean; at: string }> = [];
  const numeric = (n: ts.Node): boolean =>
    ts.isNumericLiteral(n) ||
    (ts.isParenthesizedExpression(n) && numeric(n.expression)) ||
    (ts.isBinaryExpression(n) && numeric(n.left) && numeric(n.right));
  const visit = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
      out.push({
        name: n.name.text,
        init: n.initializer.getText(),
        numeric: numeric(n.initializer),
        at: `${rel(file)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`,
      });
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
const ALL = SRC.flatMap((f) => decls(f).map((d) => ({ ...d, file: rel(f) })));

test('① 머리 — 160 · 1000 은 response-budget.ts 의 둘뿐 · 엔트리 · 히스토리는 그 이름에서 가져온다', () => {
  assert.ok(ALL.length > 1000, `선언을 ${ALL.length}개만 읽었다 — 게이트가 헛돈다`);
  assert.deepEqual(
    [ROW_TEXT_HEAD, FIT_TEXT_HEAD],
    [160, 1000],
    '값은 그대로(바꾸려면 응답 바이트 · 시험이 같이 바뀐다)',
  );
  // 숫자로 정한 *_HEAD 는 정본 둘뿐
  const numericHeads = ALL.filter((d) => /_HEAD$/.test(d.name) && d.numeric).map(
    (d) => `${d.file} ${d.name}`,
  );
  assert.deepEqual(numericHeads.sort(), [
    'src/tools/response-budget.ts FIT_TEXT_HEAD',
    'src/tools/response-budget.ts ROW_TEXT_HEAD',
  ]);
  // 파생 넷 — 선언 그대로(같은 출처) + 값
  const want: Record<string, string> = {
    ENTRY_SUMMARY_HEAD: 'ROW_TEXT_HEAD',
    FIT_ITEM_HEAD: 'ROW_TEXT_HEAD',
    TITLE_HEAD: 'ROW_TEXT_HEAD',
    FIT_SUMMARY_HEAD: 'FIT_TEXT_HEAD',
  };
  for (const [name, from] of Object.entries(want)) {
    const d = ALL.filter((x) => x.name === name);
    assert.equal(d.length, 1, `${name} 선언이 ${d.length}개`);
    assert.equal(
      d[0].init,
      from,
      `${d[0].at} ${name} = ${d[0].init} — 정본 ${from} 에서 가져와야 한다`,
    );
  }
  assert.deepEqual(
    [ENTRY_SUMMARY_HEAD, FIT_ITEM_HEAD, TITLE_HEAD, FIT_SUMMARY_HEAD],
    [ROW_TEXT_HEAD, ROW_TEXT_HEAD, ROW_TEXT_HEAD, FIT_TEXT_HEAD],
  );
  // 같은 정책 — 코드포인트 앞 n 자 + '…' 가 세 자르개에서 같은 답(자르개 합치기는 G3 의 몫)
  const long = '가😀'.repeat(ROW_TEXT_HEAD);
  assert.equal(titleHead(long), headText(long));
  assert.equal(summaryHead(long), headText(long));
  assert.equal([...(headText(long) ?? '')].length, ROW_TEXT_HEAD + 1);
});

test('② 시간 단위 — HOUR_MS · DAY_MS 는 time-units.ts 하나 · 인라인 하루 · 한 시간 숫자 없음 · 7일 경계 그대로', () => {
  assert.deepEqual([HOUR_MS, DAY_MS, WEEK_MS], [3_600_000, 86_400_000, 604_800_000]);
  const units = ALL.filter((d) => /^(MINUTE|HOUR|DAY|WEEK)_MS$/.test(d.name)).map(
    (d) => `${d.file} ${d.name} = ${d.init}`,
  );
  assert.deepEqual(units.sort(), [
    'src/flow/day.ts WEEK_MS = 7 * DAY_MS',
    'src/util/time-units.ts DAY_MS = 24 * HOUR_MS',
    'src/util/time-units.ts HOUR_MS = 60 * 60 * 1000',
  ]);
  // 하루 · 한 시간을 한 숫자로 쓴 곳(옛 reports/status.ts · tools/tool-changes.ts · util/hub-tls.ts)
  const big = SRC.flatMap((f) => {
    const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isNumericLiteral(n) && [86_400_000, 3_600_000].includes(Number(n.text)))
        out.push(
          `${rel(f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.getText()}`,
        );
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  });
  assert.deepEqual(big, [], '하루 · 한 시간 = src/util/time-units.ts 의 DAY_MS · HOUR_MS');
  const t = Date.UTC(2026, 10, 13, 8, 42, 17);
  assert.equal(
    weekSince(t),
    Date.UTC(2026, 10, 13, 8) - 7 * 24 * 3_600_000,
    '7일 경계 = 시 단위로 내린 뒤 7일 전(D2 그대로)',
  );
});

test('③ 인증 — 마지막 사용 1분은 last-used.ts 하나 · 다섯 자리가 가져간다 · PENDING_MS 이름은 하나', () => {
  assert.equal(TOUCH_EVERY_MS, 60_000);
  assert.ok(TOUCH_EVERY_MS < IDLE_MS, '조르기가 유휴(1시간)보다 짧아야 유휴 판정이 산다');
  // 쓰는 자리 다섯 — 그 이름이 last-used 에서 오거나 그것으로 정해진다
  const sites: Record<string, string> = {
    'src/auth/web-session.ts': 'TOUCH_EVERY_MS',
    'src/auth/oauth/devices.ts': 'TOUCH_EVERY_MS',
    'src/auth/oauth/script-tokens.ts': 'TOUCH_EVERY_MS',
    'src/auth/oauth/store.ts': 'NOTE_CALL_EVERY_MS',
    'src/auth/agent-devices.ts': 'WRITE_EVERY_MS',
  };
  for (const [file, name] of Object.entries(sites)) {
    const text = readFileSync(path.join(REPO, file), 'utf8');
    assert.match(
      text,
      /import \{ TOUCH_EVERY_MS \} from '(\.\.\/|\.\/)last-used';/,
      `${file} 가 last-used 에서 안 가져온다`,
    );
    const own = ALL.filter((d) => d.file === file && d.name === name);
    if (name === 'TOUCH_EVERY_MS')
      assert.equal(own.length, 0, `${file} 가 TOUCH_EVERY_MS 를 다시 선언했다`);
    else {
      assert.equal(own.length, 1, `${file} 의 ${name}`);
      assert.equal(own[0].init, 'TOUCH_EVERY_MS', `${own[0].at} ${name} = ${own[0].init}`);
    }
  }
  // 인증 쪽 *_EVERY_MS 를 숫자로 정한 곳은 last-used.ts 뿐
  const numericEvery = ALL.filter(
    (d) => d.file.startsWith('src/auth/') && /_EVERY_MS$/.test(d.name) && d.numeric,
  ).map((d) => `${d.file} ${d.name}`);
  assert.deepEqual(numericEvery, ['src/auth/last-used.ts TOUCH_EVERY_MS']);
  // 같은 이름 · 다른 뜻을 갈랐다 — PENDING_MS = OAuth 승인 진행(oauth/pending.ts) 하나
  assert.deepEqual(
    ALL.filter((d) => d.name === 'PENDING_MS').map((d) => d.file),
    ['src/auth/oauth/pending.ts'],
  );
  assert.deepEqual(
    ALL.filter((d) => d.name === 'SETUP_PENDING_MS').map((d) => `${d.file} ${d.init}`),
    ['src/auth/setup.ts 10 * 60 * 1000'],
    '첫 등록 대기는 10분 그대로',
  );
  // 화면 글의 "10분" 도 그 값에서
  assert.match(
    readFileSync(path.join(REPO, 'src/auth/setup.ts'), 'utf8'),
    /다시 하세요\(\$\{SETUP_PENDING_MS \/ 60_000\}분 안에\)/,
  );
});
