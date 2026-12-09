// 시험이 시험 DB 없이 허브 DB 를 열지 않는다(리포트 #2211 · 묶음 G3 · 11-13 — 묶음 G2 가 찾음).
//
// 왜: src/db/index.ts 는 불러오는 순간 DB 를 연다(DB_PATH › HUB_DATA_DIR/hub.db › **cwd/hub.db** — src/util/data-dir.ts) ·
// journal_mode = WAL · foreign_keys 를 건다. `import './setup-testdb'` 가 그보다 먼저 와야 임시 DB 로 간다. 그런데 시험 셋
// (hub-tls · plain-rest-guide · setup-hub-tls)이 setup-testdb 없이 src/api/index(→ src/db)를 불렀다 — worktree 에선 빈 hub.db 가
// 생겼고, **개발 폴더에서 npm test 를 돌리면 그 자리가 라이브 DB 다**(실행 폴더 .env 의 DB_PATH).
//
// 규칙(소스로 본다 — 실행 시험 하나하나를 띄우지 않고 import 그래프를 걷는다):
//   test/*.test.ts 가 (거쳐 가는 모듈까지) src/db/index.ts 에 닿으면, 그 길보다 **먼저** './setup-testdb' 를 불러야 한다.
//   다른 시험 도우미(test/*.ts)가 먼저 setup-testdb 를 부르고 db 에 닿으면 그 도우미는 "지킨" 것으로 본다.
//   실행 때 지워지는 import type · export type · 타입만 고른 import 는 길이 아니다 · 동적 import() · require() 는 길이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const TEST_DIR = join(ROOT, 'test');
const DB_INDEX = resolve(ROOT, 'src/db/index.ts');
const SETUP = resolve(TEST_DIR, 'setup-testdb.ts');

function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null; // 패키지 · node: — 허브 DB 를 열지 않는다
  const base = resolve(dirname(from), spec);
  for (const c of [base, base + '.ts', join(base, 'index.ts'), base.replace(/\.js$/, '.ts')]) {
    if (/\.(ts|mts|cts)$/.test(c) && existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/** 실행 때 모듈을 불러오는 지정자 — 나오는 순서대로 */
function runtimeSpecs(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const typeOnly = (d: ts.ImportDeclaration): boolean => {
    const c = d.importClause;
    if (!c) return false; // import 'x' — 부수 효과
    if (c.isTypeOnly) return true;
    const nb = c.namedBindings;
    return (
      !c.name &&
      !!nb &&
      ts.isNamedImports(nb) &&
      nb.elements.length > 0 &&
      nb.elements.every((e) => e.isTypeOnly)
    );
  };
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      if (!typeOnly(n)) out.push(n.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(n) &&
      n.moduleSpecifier &&
      ts.isStringLiteral(n.moduleSpecifier)
    ) {
      if (!n.isTypeOnly) out.push(n.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(n) &&
      n.arguments.length >= 1 &&
      ts.isStringLiteralLike(n.arguments[0]) &&
      (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(n.expression) && n.expression.text === 'require'))
    ) {
      out.push(n.arguments[0].text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

type Reach = 'none' | 'guarded' | 'unguarded';
const memo = new Map<string, Reach>();

/** 이 모듈을 부르면 허브 DB 가 열리나 — none(안 열림) · guarded(setup-testdb 뒤에만) · unguarded(그 전에 열린다) */
function reach(file: string): Reach {
  if (file === DB_INDEX) return 'unguarded';
  const seen = memo.get(file);
  if (seen) return seen;
  memo.set(file, 'none'); // 순환은 진행 중으로(낙관) — 다른 길에서 다시 걷힌다
  let guarded = false;
  let reaches = false;
  let verdict: Reach | null = null;
  for (const spec of runtimeSpecs(file)) {
    const r = resolveSpec(file, spec);
    if (!r) continue;
    if (r === SETUP) {
      guarded = true;
      continue;
    }
    const s = reach(r);
    if (s === 'none') continue;
    reaches = true;
    if (s === 'unguarded' && !guarded) {
      verdict = 'unguarded';
      break;
    }
  }
  const v: Reach = verdict ?? (reaches ? 'guarded' : 'none');
  memo.set(file, v);
  return v;
}

const testFiles = readdirSync(TEST_DIR)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => join(TEST_DIR, f));

test('① 걸음이 돌았다 — src/api/index 는 DB 에 닿고 · 시험 대부분이 setup-testdb 로 지킨다', () => {
  assert.equal(
    reach(resolve(ROOT, 'src/api/index.ts')),
    'unguarded',
    'src/api/index.ts → src/db 길을 못 찾았다(걸음이 헛돈다)',
  );
  assert.equal(
    reach(resolve(ROOT, 'src/util/limit.ts')),
    'none',
    '순수 모듈을 DB 에 닿는다고 본다',
  );
  const guarded = testFiles.filter((f) => reach(f) === 'guarded').length;
  assert.ok(testFiles.length > 100, `시험 파일이 ${testFiles.length} 개뿐`);
  assert.ok(guarded > 50, `setup-testdb 로 지키는 시험이 ${guarded} 개뿐 — 판정이 헛돈다`);
});

test('② DB 에 닿는 시험은 모두 그보다 먼저 setup-testdb 를 부른다(cwd/hub.db 를 열지 않는다)', () => {
  const bad = testFiles
    .filter((f) => reach(f) === 'unguarded')
    .map((f) => relative(ROOT, f).replace(/\\/g, '/'));
  assert.deepEqual(
    bad,
    [],
    `시험 DB 없이 허브 DB(DB_PATH 가 없으면 cwd/hub.db — 개발 폴더면 라이브 DB)를 연다: ${bad.join(', ')} — 맨 위에 import './setup-testdb';`,
  );
});
