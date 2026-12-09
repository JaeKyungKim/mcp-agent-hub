// 모든 쓰기 트랜잭션은 immediate 여야 한다 — **소스를 직접 훑어 강제한다**.
//
// ■ 왜 런타임 테스트로 안 되나
// context-write-busy / tech-write-busy 는 락을 쥐고 "얼마나 기다렸나"를 재는데, 그 방식은
// **읽기로 시작하는 트랜잭션에서만 판별력이 있다**. 쓰기로 시작하는 트랜잭션은 deferred 라도
// 락을 처음부터 잡아 busy handler 가 먹히므로, immediate 를 빼도 테스트가 초록이다.
// 즉 현재 무해한 자리는 런타임으로 지킬 방법이 없다 — 그런데 그 자리가 **가장 위험하다**:
// 맨 앞에 조회 한 줄이 들어가는 순간 조용히 "즉시 실패"로 바뀌고, 아무 테스트도 안 깨진다.
//
// ■ 그래서 규칙을 코드 모양에 건다
// db.transaction( ... ) 호출부를 괄호 매칭으로 찾아 behavior: 'immediate' 가 있는지 본다.
// 문자열 grep 이 아니라 괄호 매칭인 이유: grep 은 트랜잭션 블록의 경계를 몰라 옆 호출의
// immediate 를 자기 것으로 착각한다(2026-08-13 에 실제로 그렇게 틀린 수를 셌다).
//
// ■ 읽기 전용 트랜잭션이 필요해지면
// 이 게이트를 고쳐라 — 다만 "왜 예외인지"를 여기 적고 나서 고쳐라. 예외를 조용히 늘리면
// 규칙이 있으나 마나가 된다.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 스캐너가 조용히 고장 나 0곳을 찾고 초록이 되는 것을 막는 하한. */
const MIN_SITES = 10;

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

interface Site { loc: string; immediate: boolean }

function transactionSites(): Site[] {
  const sites: Site[] = [];
  for (const f of tsFiles('src')) {
    const src = readFileSync(f, 'utf8');
    const NEEDLE = 'db.transaction(';
    let from = 0;
    for (;;) {
      const at = src.indexOf(NEEDLE, from);
      if (at < 0) break;
      from = at + 1;
      // 괄호 매칭으로 호출 전체(인자 목록 끝)를 잡는다.
      let depth = 0;
      let end = -1;
      for (let i = at + NEEDLE.length - 1; i < src.length; i++) {
        const c = src[i];
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) { end = i; break; }
        }
      }
      const call = end > 0 ? src.slice(at, end) : src.slice(at);
      sites.push({
        loc: `${f.replace(/\\/g, '/')}:${src.slice(0, at).split('\n').length}`,
        immediate: /behavior:\s*'immediate'/.test(call),
      });
    }
  }
  return sites;
}

describe('쓰기 트랜잭션 게이트 — db.transaction 은 예외 없이 immediate', () => {
  test('스캐너가 실제로 호출부를 찾는다 (빈손 초록 방지)', () => {
    const sites = transactionSites();
    assert.ok(
      sites.length >= MIN_SITES,
      `db.transaction 호출부를 ${sites.length}곳만 찾았다(하한 ${MIN_SITES}). ` +
        '스캐너가 고장 났거나 호출 표기가 바뀌었다 — 이 상태의 초록은 아무것도 보장하지 않는다.',
    );
  });

  test('모든 호출부에 behavior: \'immediate\' 가 있다', () => {
    const missing = transactionSites().filter((s) => !s.immediate);
    assert.deepEqual(
      missing.map((s) => s.loc),
      [],
      'immediate 없는 db.transaction:\n  ' + missing.map((s) => s.loc).join('\n  ') +
        '\n\ndrizzle 기본은 BEGIN DEFERRED 이고, deferred 는 읽기로 시작해 쓰기로 승격할 때' +
        ' SQLite 가 busy handler 를 부르지 않고 즉시 SQLITE_BUSY 를 낸다.' +
        ' 쓰기로 시작하면 지금은 안 물리지만, 맨 앞에 조회 한 줄이 들어가는 순간 조용히 깨진다.',
    );
  });
});
