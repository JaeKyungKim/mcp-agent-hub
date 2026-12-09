// 돌연변이 목록(test/mutations/*.ts)이 낡지 않았는지 — npm test 가 늘 본다(#1117 ⑧).
//   돌연변이는 따로 돌리는 검증기라(npm run mutate) 코드가 바뀌면 목록이 **조용히** 낡는다 → 여기서 시끄럽게:
//   바꿀 글이 원본에 정확히 한 번 · 파일 · 시험이 있다 · id 가 안 겹친다 · 바꾸면 실제로 달라진다 · 되돌리지 못한 일지가 없다.
//   여기서 걸리면 그 돌연변이의 from 을 지금 코드에 맞게 고친다(뜻이 같은 자리로) — 그 뒤 npm run mutate -- <묶음> 으로 잡히는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadBundles, problemsOf } from './mutations/core';

const ROOT = process.cwd();

test('돌연변이 목록 — 묶음마다 바꿀 글이 지금 코드에 정확히 한 번 있다(낡지 않았다)', async () => {
  const bundles = await loadBundles(ROOT);
  assert.ok(bundles.size >= 1, '묶음이 없다 — 아래 검사가 아무것도 안 본다');
  const problems: string[] = [];
  let n = 0;
  for (const [name, b] of bundles) {
    n += b.mutations.length;
    for (const p of problemsOf(ROOT, b, (f) => readFileSync(join(ROOT, f), 'utf8')))
      problems.push(`${name}: ${p}`);
  }
  assert.ok(n >= bundles.size, '돌연변이가 없다');
  assert.deepEqual(problems, [], '낡은 돌연변이가 있다 — from 을 지금 코드에 맞게 고친다');
});

test('돌연변이 일지가 남아 있지 않다(npm run mutate 가 되돌리지 못하고 멈추면 남는다 — 소스가 돌연변이 상태일 수 있다)', () => {
  assert.equal(
    existsSync(join(ROOT, 'test', 'mutations', '.journal.json')),
    false,
    'npm run mutate -- --list 로 되돌린 뒤 git diff 를 본다',
  );
});
