// 자식 프로세스는 모두 windowsHide — **소스를 직접 훑어 강제한다**.
//
// ■ 왜(2026-10-19 소유자 신고): 허브 PC 에 "허브 콘솔 말고 새 콘솔이 떴다 사라졌다"를 여러 번 했다. pm2 아래 허브는 콘솔이
//   없어서, windowsHide 없이 띄운 콘솔 프로그램(node · git)은 Windows 가 **새 콘솔 창**을 만들어 준다. 그때 빠져 있던 자리 중
//   지금 남은 것 = 기동 때의 git(util/build-info.ts)(나머지 자식 프로세스 자리는 10-28 기능을 걷으며 함께 사라졌다).
// ■ 왜 정적 게이트인가: 창이 뜨는지는 시험에서 볼 수 없다(콘솔 없는 부모 · 데스크톱 세션이 필요하다). 빠뜨림은 소스에서 보인다.
// ■ 예외가 필요해지면 이 파일에 이유를 적고 ALLOWED 에 넣는다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', 'src');
/** windowsHide 없이 띄워도 되는 자리 — 없다. 늘리려면 위 주석에 이유를 먼저 적을 것. */
const ALLOWED: string[] = [];
/** 스캐너가 조용히 고장 나 0곳을 찾고 초록이 되는 것을 막는 하한(10-19 에 찾은 자리 7 · 10-20(B8) 동기 git 둘이 src/git/run.ts 한 곳으로 → 6
 *  · 10-28 그 자식 프로세스들을 쓰던 기능을 걷어 남은 자리 4 = 묶은 판 git · 기능 가이드 저장소 git · git 실행기 · 기동 git). */
const MIN_SITES = 4;
// child_process 의 함수 이름 — 앞이 `.`·글자가 아니어야(정규식 `.exec(` · 메서드 호출은 빼고 가져온 함수 호출만)
const CALL = /(?<![.\w$])(spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(/g;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|js|cjs|mjs)$/.test(p)) out.push(p);
  }
  return out;
}

interface Site { loc: string; hidden: boolean }

function sites(): Site[] {
  const found: Site[] = [];
  for (const f of files(SRC)) {
    const src = readFileSync(f, 'utf8');
    if (!/['"](node:)?child_process['"]/.test(src)) continue;
    for (const m of src.matchAll(CALL)) {
      const at = m.index ?? 0;
      // 이 줄이 주석이면 건너뛴다
      const lineStart = src.lastIndexOf('\n', at) + 1;
      if (/^\s*(\/\/|\*)/.test(src.slice(lineStart, at))) continue;
      // 괄호 매칭으로 호출 전체(인자 목록 끝)를 잡는다
      let depth = 0;
      let end = -1;
      for (let i = at + m[0].length - 1; i < src.length; i++) {
        if (src[i] === '(') depth++;
        else if (src[i] === ')' && --depth === 0) { end = i; break; }
      }
      const call = src.slice(at, end > 0 ? end : undefined);
      found.push({
        loc: `${f.slice(SRC.length + 1).replace(/\\/g, '/')}:${src.slice(0, at).split('\n').length}`,
        hidden: /windowsHide:\s*true/.test(call),
      });
    }
  }
  return found;
}

describe('자식 프로세스 게이트 — child_process 호출은 예외 없이 windowsHide: true', () => {
  test('스캐너가 실제로 호출부를 찾는다(빈손 초록 방지)', () => {
    const n = sites().length;
    assert.ok(n >= MIN_SITES, `child_process 호출부를 ${n}곳만 찾았다(하한 ${MIN_SITES}) — 스캐너가 고장 났거나 호출이 사라졌다`);
  });
  test('모든 호출부에 windowsHide: true 가 있다', () => {
    const missing = sites().filter((s) => !s.hidden && !ALLOWED.includes(s.loc.replace(/:\d+$/, '')));
    assert.deepEqual(missing.map((s) => s.loc), [], 'windowsHide 없는 자식 프로세스 — 콘솔 없는 허브(pm2)에서 새 콘솔 창이 뜬다');
  });
});
