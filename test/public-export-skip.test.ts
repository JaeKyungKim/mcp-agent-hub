// 공개 내보내기 건너뛰기(test/_public-export.ts)가 조용히 빈 검사가 되지 않게 — 개발 저장소 표식은 공개 범위 밖이고, 이 저장소에서는
// 표식이 있어 개발 저장소의 입력을 건너뛰지 않는다(공개 계획 #3466 · 12-01).
//   ① 표식은 공개 범위 밖 — 공개 트리에는 없다(새면 공개 트리에서도 "개발 저장소"로 읽혀 건너뛰기가 안 된다)
//   ② 판정 — 표식이 있는 자리 = 개발 저장소(입력이 없으면 던진다) · 없는 자리 = 까닭 글(무엇 · 자리)
//   ③ 개발 체크아웃(운영 노트 폴더 docs/claude 가 작업 폴더에 있다 — 표식과 따로인 신호)에서는 건너뛰지 않는다 — 쓰는 두 입력(루트 CLAUDE.local.md · plugin 사본)을 실제로 본다
//   ④ 배선 — 쓰는 두 시험(admin-page · i18n-scripts)이 skip 을 devOnly 에서 받는다
// 돌연변이 = npm run mutate -- public-export-skip
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DEV_MARKER, devOnly, isDevRepo } from './_public-export';
import { inPublicScope } from '../scripts/export-manifest';

const ROOT = join(__dirname, '..');

test('① 표식은 공개 범위 밖이다', () => {
  assert.equal(inPublicScope(DEV_MARKER), false, `${DEV_MARKER} 가 공개 범위에 들었다 — 공개 트리에서도 개발 저장소로 읽힌다`);
});

test('② 판정 — 표식이 있으면 건너뛰지 않는다(입력이 없으면 던진다) · 없으면 까닭 글', () => {
  const dev = mkdtempSync(join(tmpdir(), 'pubexp-dev-'));
  const pub = mkdtempSync(join(tmpdir(), 'pubexp-pub-'));
  try {
    mkdirSync(join(dev, 'docs', 'claude'), { recursive: true });
    writeFileSync(join(dev, DEV_MARKER), '# deploy\n');
    writeFileSync(join(dev, 'CLAUDE.local.md'), '# x\n');
    assert.equal(isDevRepo(dev), true);
    assert.equal(devOnly(dev, 'CLAUDE.local.md', '운영 규칙'), false);
    assert.throws(() => devOnly(dev, 'plugin/x', '사본'), /건너뛰지 않는다/, '개발 저장소에서 입력이 없으면 조용히 건너뛰었다');
    assert.equal(isDevRepo(pub), false);
    const why = devOnly(pub, 'CLAUDE.local.md', '운영 규칙');
    assert.ok(typeof why === 'string' && why.includes('공개 내보내기') && why.includes('CLAUDE.local.md') && why.includes('운영 규칙'), String(why));
  } finally {
    rmSync(dev, { recursive: true, force: true });
    rmSync(pub, { recursive: true, force: true });
  }
});

// A second signal, apart from the marker file: the private notes folder (docs/claude) is on disk. On the maintainer's machine it
// sits untracked next to the public tree; a fresh clone does not have it. If only the marker file is moved or renamed, ③ turns red.
// (It used to be "git tracks docs/claude", which is never true in this repository, so ③ was always skipped.)
const opsNotes = existsSync(join(ROOT, 'docs', 'claude'));

test(
  '③ 개발 체크아웃(운영 노트 docs/claude 가 작업 폴더에 있다)에서는 건너뛰지 않는다 — 표식이 있고 루트 CLAUDE.local.md · plugin 사본을 실제로 본다',
  { skip: opsNotes ? false : '공개 저장소를 새로 받은 자리 — 운영 노트(docs/claude)가 없다' },
  () => {
    assert.equal(isDevRepo(ROOT), true, `docs/claude 가 있는데 ${DEV_MARKER} 가 없다 — 공개 내보내기 건너뛰기가 개발 체크아웃에서 돌아 시험이 빈다`);
    assert.equal(devOnly(ROOT, 'CLAUDE.local.md', '운영 규칙'), false);
    assert.equal(devOnly(ROOT, 'plugin/lan-agent-hub/scripts', '설정 플러그인 사본'), false);
  },
);

test('④ 배선 — 두 시험은 건너뛰기를 devOnly 에서 받는다(글자 상수 · 늘 건너뛰기로 바꾸지 않는다)', () => {
  const read = (f: string) => readFileSync(join(ROOT, 'test', f), 'utf8');
  assert.match(read('admin-page.test.ts'), /\{ skip: devOnly\(ROOT, 'CLAUDE\.local\.md', /, 'admin-page: 루트 CLAUDE.local.md 단언의 skip');
  const i18n = read('i18n-scripts.test.ts');
  assert.match(i18n, /const pluginSkip = devOnly\(process\.cwd\(\), 'plugin\/lan-agent-hub\/scripts', /, 'i18n-scripts: 사본 판정');
  assert.match(i18n, /\{ skip: pluginSkip \}/, 'i18n-scripts: 사본 단언의 skip');
});
