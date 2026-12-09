// 기능 가이드 freshness 가 이벤트 루프를 막지 않는다(2026-10-20 B8 · 백로그 #1219 §07) — 다시 깨지지 않게 지키는 관문:
//   ① src 의 동기 자식 프로세스(execFileSync · execSync · spawnSync)는 허용 목록에만 — 기동 때 한 번 도는 build-info 뿐.
//      REST · MCP 가 한 프로세스라 요청 경로의 동기 git 하나가 허브 전체를 멈춘다(첫 조회 git 26~39번 = 2.8~4.0초였다).
//   ② 비동기 git API(그 모듈들의 `export async function` — 이름을 소스에서 뽑는다)를 **기다리지 않고 값처럼** 쓰지 않는다.
//      `!isGitRepo(x)` · `a && isGitRepo(x)` · `{ branches: listMirrorBranches() }` 는 tsc 도 못 잡는다(Promise 는 늘 참 ·
//      응답에 `{}` 로 실림) — 2단계 돌연변이가 실제로 빠져나갔다. 허용 = await · return · 화살표 반환 · Promise.all 배열 · .then.
//   ③ 행동: 캐시 없는 배치 계산(서로 다른 앵커 여럿)이 도는 동안 같은 프로세스의 짧은 타이머가 계속 돈다.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { computeFreshnessBatch } from '../src/git/freshness';

const SRC = path.join(__dirname, '..', 'src');
function srcFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) out.push(p);
    }
  };
  walk(SRC);
  return out;
}
const rel = (p: string) => path.relative(SRC, p).replace(/\\/g, '/');

describe('기능 가이드 freshness — 이벤트 루프를 막지 않는다(B8)', () => {
  test('① src 의 동기 자식 프로세스는 허용 목록(기동 때 한 번)에만', () => {
    const ALLOWED = new Set(['util/build-info.ts']); // 기동 때 한 번(BUILD 상수) — 요청 경로가 아니다
    const hits: string[] = [];
    for (const f of srcFiles()) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((l, i) => {
          if (/^\s*(\/\/|\*)/.test(l)) return;
          if (/\b(execFileSync|execSync|spawnSync)\(/.test(l) && !ALLOWED.has(rel(f))) hits.push(`${rel(f)}:${i + 1}`);
        });
    }
    assert.deepEqual(hits, [], '요청 경로에 동기 자식 프로세스 — src/git/run.ts 의 runGit(비동기)을 쓴다');
  });

  test('② 비동기 git API 를 기다리지 않고 값처럼 쓰지 않는다(tsc 가 못 잡는 자리)', () => {
    const MODULES = ['git/run.ts', 'git/freshness.ts', 'git/freshness-cache.ts', 'feature-guides/guide-view.ts', 'feature-guides/repo-registry.ts'];
    const api = new Set<string>();
    for (const m of MODULES) {
      for (const mm of readFileSync(path.join(SRC, m), 'utf8').matchAll(/^export async function (\w+)/gm)) api.add(mm[1]);
    }
    assert.ok(api.size >= 15 && api.has('isGitRepo') && api.has('listMirrorBranches') && api.has('runGit'), `API 이름 ${[...api].join(',')}`);

    const ok = (call: ts.Node): boolean => {
      let n: ts.Node = call;
      let p = n.parent;
      while (p && ts.isParenthesizedExpression(p)) {
        n = p;
        p = p.parent;
      }
      if (!p) return false;
      if (ts.isAwaitExpression(p) || ts.isReturnStatement(p)) return true;
      if (ts.isArrowFunction(p) && p.body === n) return true; // () => f(...)
      if (ts.isPropertyAccessExpression(p) && p.expression === n && ['then', 'catch', 'finally'].includes(p.name.text)) return true;
      if (ts.isArrayLiteralExpression(p) && p.parent && ts.isCallExpression(p.parent) && p.parent.expression.getText() === 'Promise.all') return true;
      // Promise 를 담아 두는 자리 — 담은 뒤 기다린다(캐시 · 나눠 쓰기). 늘리면 여기에 이유와 함께.
      if (ts.isVariableDeclaration(p) && p.initializer === n) {
        const where = `${rel(call.getSourceFile().fileName)}:${p.name.getText()}`;
        return ['git/freshness-cache.ts:tip'].includes(where);
      }
      return false;
    };
    const bad: string[] = [];
    let seen = 0;
    for (const f of srcFiles()) {
      const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && api.has(node.expression.text)) {
          seen++;
          if (!ok(node)) {
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
            bad.push(`${rel(f)}:${line + 1} ${node.getText().slice(0, 60)}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    assert.ok(seen >= 30, `검사가 돌았다는 증거 — 호출 ${seen}곳`);
    assert.deepEqual(bad, [], '기다리지 않고 값처럼 쓴 비동기 호출(Promise 는 늘 참 · 응답에 {} 로 실린다)');
  });

  describe('③ 행동 — 캐시 없는 배치 계산 중에도 타이머가 돈다', () => {
    let repo: string;
    const anchors: string[] = [];
    before(() => {
      repo = mkdtempSync(path.join(tmpdir(), 'fg-async-'));
      const g = (...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', timeout: 10_000 }).trim();
      g('init', '-q');
      for (let i = 0; i < 8; i++) {
        writeFileSync(path.join(repo, `f${i}.ts`), `export const v = ${i};\n`);
        g('add', '-A');
        g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', `c${i}`);
        anchors.push(g('rev-parse', 'HEAD'));
      }
    });
    after(() => rmSync(repo, { recursive: true, force: true }));

    test('서로 다른 앵커 8개(git 약 30번) — 타이머의 최장 간격 < 전체의 절반', async () => {
      const items = anchors.map((a, i) => ({ anchor: a, keyFiles: [`f${i}.ts`] }));
      let last = performance.now();
      let maxGap = 0;
      const tick = setInterval(() => {
        const now = performance.now();
        maxGap = Math.max(maxGap, now - last);
        last = now;
      }, 5);
      const t0 = performance.now();
      const res = await computeFreshnessBatch(repo, items);
      const end = performance.now();
      clearInterval(tick);
      maxGap = Math.max(maxGap, end - last); // 내내 막혔으면 타이머가 한 번도 못 돈다 — 마지막 간격도 센다
      const total = end - t0;
      assert.equal(res.length, 8);
      assert.equal(res[7].freshness.state, 'fresh');
      assert.equal(res[0].freshness.state, 'fresh', 'f0 은 그 뒤로 안 바뀌었다');
      assert.equal(res[0].commitsSince, 7);
      assert.ok(maxGap < total / 2, `최장 간격 ${maxGap.toFixed(0)}ms · 전체 ${total.toFixed(0)}ms`);
    });
  });
});
