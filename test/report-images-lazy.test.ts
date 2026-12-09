// sharp 는 첫 업로드 때 싣는다(src/api/routes/images.ts loadSharp · 2026-10-26 메모리 조사 C4a · docs/PREVIEW-memory-reduction.md §4-3).
//   ① 이미지 라우트 · REST 앱을 실어도 sharp 는 아직 안 실렸다(값 import 면 tsx 가 require 로 바꿔 모듈 캐시에 들어간다)
//   ② 첫 업로드가 sharp 를 싣고 처리한다 · 두 번째도 같다(한 번 실은 것을 다시 쓴다)
//   ③ 소스 관문 — images.ts 는 sharp 를 타입으로만 import 한다
// 묶은 판 쪽(정적 require 없음 · 동적 import 있음)은 test/live-bundle.test.ts ④ 가 본다.
import './setup-testdb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { processImage } from '../src/api/routes/images';
import { buildApiApp } from '../src/api/index';

const sharpLoaded = () =>
  Object.keys(require.cache).some((k) => k.split(sep).join('/').includes('/node_modules/sharp/'));

// 1×1 PNG(RGBA) — 공개된 최소 PNG
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('① 이미지 라우트 · REST 앱을 실어도 sharp 는 아직 안 실렸다', async () => {
  const app = await buildApiApp();
  try {
    assert.equal(sharpLoaded(), false, 'sharp 가 기동 때 실렸다 — images.ts 의 값 import 를 되살렸나');
  } finally {
    await app.close();
  }
});

test('② 첫 업로드가 sharp 를 싣고 처리한다 · 두 번째도 같은 결과', async () => {
  const a = await processImage(PNG_1X1);
  assert.equal(a.ok, true, a.ok ? '' : a.reason);
  const b = await processImage(PNG_1X1);
  assert.equal(b.ok, true);
  if (a.ok && b.ok) {
    assert.equal(a.img.mime, 'image/png');
    assert.equal(a.img.width, 1);
    assert.equal(a.img.id, b.img.id, '같은 바이트 → 같은 id(재인코딩이 결정적)');
  }
});

test('② 스니프에서 걸리는 업로드는 sharp 없이 끝난다(예전과 같은 415)', async () => {
  const r = await processImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 415);
});

test('③ images.ts 는 sharp 를 타입으로만 import 한다(값 import = 기동 때 적재)', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'api', 'routes', 'images.ts'), 'utf8');
  const lines = src.split('\n').filter((l) => !l.trim().startsWith('//'));
  const valueImports = lines.filter((l) => /^import\s+(?!type\b)[^;]*from\s+'sharp'/.test(l.trim()));
  assert.deepEqual(valueImports, [], 'sharp 를 값으로 import 하면 기동 때 싣는다(rss 약 10MB)');
  assert.ok(lines.some((l) => /^import type sharp from 'sharp';$/.test(l.trim())), '타입 import 가 없다');
  assert.ok(src.includes("import('sharp')"), '동적 import 가 없다');
});
