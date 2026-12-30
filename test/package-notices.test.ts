// 설치 꾸러미의 의존성 고지(scripts/package/notices.ts · 공개 1d · 리포트 #3466) — THIRD-PARTY-NOTICES.txt
//   ① 묶기 입력 → 꾸러미 자리(스코프 · 안쪽 node_modules 는 가장 안쪽 · (disabled): 머리 · 저장소 소스는 뺀다)
//   ② lock 의 실행 의존성(dev · 뿌리 · link 는 뺀다 · 자리 앞에 base)
//   ③ package.json 칸 풀기 — 라이선스(문자열 · {type} · 옛 배열) · 소스 주소(git+ · .git · 줄임 꼴) · 저자(남의 연락처는 옮기지 않는다)
//   ④ 모으기 — 라이선스 · 고지 파일(LICENSE → COPYING → NOTICE · 코드 파일은 아니다) · 멈춤(알 수 없음 · UNLICENSED · SEE LICENSE IN 인데
//      파일 없음 · server 자리에 package.json 없음) · 경고(파일 없음) · 같은 이름@판은 하나로(쓰임을 합친다) · 다른 판은 따로
//   ⑤ 글 — 요약 · 꾸러미마다 라이선스 글 · 소스 · 파일 없는 꾸러미의 문장 · 같은 입력 = 같은 글
//   ⑥ 꾸러미 폴더에 쓰기 — 멈춤이면 안 쓴다 · 대시보드 lock 없음 · 0 개 = 멈춤
//   ⑦ 이 저장소 그대로(묶기 metafile + 대시보드 lock + 네이티브) — 멈춤 0 · 주요 꾸러미가 들어간다 · 결과물 위생 게이트 걸림 0
//   ⑧ 빌드가 고지를 쓴다 — 모으기 뒤 · 도장 전(도장이 고지 파일의 sha256 을 담는다)
//   ⑨ 라이선스 파일이 없는 알려진 꾸러미(KNOWN_NO_LICENSE_FILE) = 표준 전문(MIT 저작권 줄 = 저자 · LGPL-3.0 + GPL-3.0) · 목록 밖 · 다른 라이선스 = 옛 경고 ·
//      전문 바이트 고정(sha256 · 12-07 소유자 "표준 본문 붙이기") · ⑦ 이 저장소엔 경고 0
//   ⑩ 파일이 일부만 덮는 꾸러미(12-08 리뷰 B1) — "A AND B" 인데 꾸러미 파일에 B 글이 없으면 B 의 표준 전문(LGPL = + GPL) · 글 = 꾸러미 파일 뒤에 문장 + 전문 ·
//      모르는 몫 = 경고 · OR · 괄호 · WITH = 안 본다 · ⑦ 이 저장소(Windows) = @img/sharp-win32-x64 에 LGPL 이 붙는다
import './setup-testdb'; // src 를 묶기 전에 DB_PATH 를 시험 DB 로

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bundleAll } from '../scripts/build-package';
import { nativeClosure, OS_TARGETS, readLock, type OsTarget } from '../scripts/export-manifest';
import { realCtx, scanFiles } from '../scripts/hygiene-scan';
import {
  andParts,
  authorOf,
  collectNotices,
  isLicenseFile,
  LICENSES_DIR,
  licenseOf,
  lockProductionDirs,
  NOTICES_FILE,
  packageDirsFromInputs,
  renderNotices,
  sourceOf,
  standardTexts,
  writeNoticesFile,
} from '../scripts/package/notices';

const REPO = join(__dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'package-notices-'));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const put = (f: string, s: string) => {
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, s);
};
const pkg = (root: string, rel: string, json: Record<string, unknown>, files: Record<string, string> = {}) => {
  put(join(root, rel, 'package.json'), JSON.stringify(json));
  for (const [f, t] of Object.entries(files)) put(join(root, rel, f), t);
};
const PRODUCT = { name: 'hub', version: '9.9.9', commit: 'a'.repeat(40) };

test('① 묶기 입력 → 꾸러미 자리 — 스코프 · 가장 안쪽 node_modules · (disabled): · 역슬래시 · 저장소 소스는 뺀다 · 겹침 없이 이름순', () => {
  assert.deepEqual(
    packageDirsFromInputs([
      'src/index.ts',
      'node_modules/fastify/lib/route.js',
      'node_modules/fastify/fastify.js',
      'node_modules/@modelcontextprotocol/sdk/dist/cjs/server/index.js',
      'node_modules/a/node_modules/b/index.js',
      'node_modules/a/node_modules/@s/c/x.js',
      '(disabled):node_modules/ws/browser.js',
      'hub-ui/node_modules/react/index.js',
      'node_modules\\zod\\lib\\index.js',
      'scripts/apply-sql.ts',
    ]),
    [
      'hub-ui/node_modules/react',
      'node_modules/@modelcontextprotocol/sdk',
      'node_modules/a/node_modules/@s/c',
      'node_modules/a/node_modules/b',
      'node_modules/fastify',
      'node_modules/ws',
      'node_modules/zod',
    ],
  );
});

test('② lock 의 실행 의존성 — dev · 뿌리 · link 는 뺀다 · base 를 앞에', () => {
  const f = join(work, 'lock.json');
  put(
    f,
    JSON.stringify({
      packages: {
        '': { name: 'x' },
        'node_modules/react': {},
        'node_modules/vite': { dev: true },
        'node_modules/a/node_modules/b': { optional: true },
        'node_modules/linked': { link: true },
        'node_modules/opt-dev': { devOptional: true },
      },
    }),
  );
  assert.deepEqual(lockProductionDirs(f, 'hub-ui'), ['hub-ui/node_modules/a/node_modules/b', 'hub-ui/node_modules/opt-dev', 'hub-ui/node_modules/react']);
  assert.deepEqual(lockProductionDirs(f, ''), ['node_modules/a/node_modules/b', 'node_modules/opt-dev', 'node_modules/react']);
});

test('③ package.json 칸 — 라이선스 · 소스 주소 · 저자(이메일 · 주소는 옮기지 않는다)', () => {
  assert.equal(licenseOf({ license: 'MIT' }), 'MIT');
  assert.equal(licenseOf({ license: { type: 'BSD-3-Clause' } }), 'BSD-3-Clause');
  assert.equal(licenseOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }), '(MIT OR Apache-2.0)');
  assert.equal(licenseOf({ licenses: [{ type: 'ISC' }] }), 'ISC');
  assert.equal(licenseOf({}), '');
  assert.equal(sourceOf({ repository: { type: 'git', url: 'git+https://github.com/o/r.git' } }), 'https://github.com/o/r');
  assert.equal(sourceOf({ repository: 'git://github.com/o/r.git' }), 'https://github.com/o/r');
  assert.equal(sourceOf({ repository: 'o/r' }), 'https://github.com/o/r');
  assert.equal(sourceOf({ repository: 'github:o/r' }), 'https://github.com/o/r');
  assert.equal(sourceOf({ homepage: 'https://example.com/p' }), 'https://example.com/p');
  assert.equal(sourceOf({}), '');
  assert.equal(authorOf({ author: 'Jane Doe <jane@example.com> (https://example.com)' }), 'Jane Doe');
  assert.equal(authorOf({ author: { name: 'Acme', email: 'x@example.com' } }), 'Acme');
  assert.equal(authorOf({}), '');
  for (const f of ['LICENSE', 'license', 'LICENSE.md', 'LICENCE.txt', 'LICENSE-MIT', 'COPYING.LESSER', 'NOTICE']) assert.ok(isLicenseFile(f), f);
  for (const f of ['license.js', 'LICENSE.json', 'notice.d.ts', 'licenses', 'README.md', 'index.js']) assert.ok(!isLicenseFile(f), f);
});

test('④ 모으기 — 파일 차례 · 멈춤 · 경고 · 같은 이름@판은 하나(쓰임 합침) · 다른 판은 따로', () => {
  const r = join(work, 'collect');
  pkg(r, 'node_modules/a', { name: 'a', version: '1.0.0', license: 'MIT' }, { NOTICE: 'notice a\r\n', LICENSE: 'MIT a\r\n', 'license.js': 'code' });
  pkg(r, 'node_modules/b', { name: 'b', version: '1.0.0', license: 'ISC', author: 'B Dev <b@example.com>' });
  pkg(r, 'node_modules/c', { name: 'c', version: '1.0.0' });
  pkg(r, 'node_modules/d', { name: 'd', version: '1.0.0', license: 'UNLICENSED' }, { LICENSE: 'all rights reserved' });
  pkg(r, 'node_modules/e', { name: 'e', version: '1.0.0', license: 'SEE LICENSE IN terms.txt' });
  pkg(r, 'node_modules/x/node_modules/a', { name: 'a', version: '2.0.0', license: 'MIT' }, { 'LICENSE.md': 'MIT a2' });
  pkg(r, 'hub-ui/node_modules/a', { name: 'a', version: '1.0.0', license: 'MIT' }, { LICENSE: 'MIT a\n' });
  const c = collectNotices(r, {
    server: ['node_modules/a', 'node_modules/b', 'node_modules/c', 'node_modules/d', 'node_modules/e', 'node_modules/gone'],
    dashboard: ['hub-ui/node_modules/a', 'node_modules/x/node_modules/a', 'hub-ui/node_modules/not-installed'],
    native: [],
  });
  assert.deepEqual(c.entries.map((e) => `${e.name}@${e.version}`), ['a@1.0.0', 'a@2.0.0', 'b@1.0.0', 'c@1.0.0', 'd@1.0.0', 'e@1.0.0'], '이름 → 판 차례');
  const a1 = c.entries[0];
  assert.deepEqual(a1.usedIn, ['server', 'dashboard'], '같은 이름@판 = 쓰임 합침');
  assert.deepEqual(a1.texts.map((t) => t.file), ['LICENSE', 'NOTICE'], 'LICENSE 먼저 · 코드 파일(license.js)은 아니다');
  assert.equal(a1.texts[0].text, 'MIT a', '줄 끝 정리 · 끝 공백 걷기');
  assert.deepEqual(c.entries[1].usedIn, ['dashboard']);
  assert.equal(c.entries[2].author, 'B Dev');
  assert.deepEqual(c.warnings.map((w) => w.split(' ')[0]), ['b@1.0.0'], '라이선스 칸만 있고 파일 없음 = 경고');
  assert.deepEqual(
    c.problems.map((p) => p.split(' ')[0]).sort(),
    ['c@1.0.0', 'd@1.0.0', 'e@1.0.0', 'node_modules/gone'].sort(),
    '알 수 없음 · UNLICENSED · SEE LICENSE IN 인데 파일 없음 · server 자리에 package.json 없음(대시보드의 안 깔린 자리는 건너뛴다)',
  );
});

test('⑤ 글 — 요약 · 라이선스 글 · 소스 · 파일 없는 꾸러미 문장 · 같은 입력 = 같은 글', () => {
  const entries = [
    { name: 'a', version: '1.0.0', license: 'MIT', texts: [{ file: 'LICENSE', text: 'MIT text of a' }], source: 'https://github.com/o/a', author: '', usedIn: ['server' as const, 'dashboard' as const] },
    { name: 'b', version: '2.0.0', license: 'ISC', texts: [], source: '', author: 'B Dev', usedIn: ['native' as const] },
    {
      name: 'c',
      version: '3.0.0',
      license: 'Apache-2.0',
      texts: [
        { file: 'LICENSE', text: 'Apache text' },
        { file: 'NOTICE', text: 'Notice text' },
      ],
      source: '',
      author: '',
      usedIn: ['server' as const],
    },
  ];
  const t = renderNotices(entries, PRODUCT);
  assert.equal(renderNotices(entries, PRODUCT), t, '같은 입력 = 같은 글');
  assert.match(t, /^THIRD-PARTY SOFTWARE NOTICES\n/);
  assert.match(t, /hub 9\.9\.9 \(commit aaaaaaa\)/);
  assert.match(t, /SUMMARY \(3 components\)/);
  assert.match(t, / {2}a@1\.0\.0 — MIT — server, dashboard\n/);
  assert.match(t, /MIT text of a/);
  assert.match(t, /Source: https:\/\/github\.com\/o\/a/);
  assert.match(t, /The package ships no license file\. Its package\.json declares the license ISC and the author B Dev\./);
  assert.match(t, /--- LICENSE ---\n\nApache text\n\n--- NOTICE ---\n\nNotice text/, '파일이 여럿이면 이름 머리');
  assert.ok(t.endsWith('\n') && !t.includes('\r'));
});

test('⑥ 꾸러미 폴더에 쓰기 — 멈춤이면 안 쓴다 · 대시보드 lock 없음 · 0 개 = 멈춤', () => {
  const r = join(work, 'write-root');
  pkg(r, 'node_modules/a', { name: 'a', version: '1.0.0', license: 'MIT' }, { LICENSE: 'MIT a' });
  pkg(r, 'hub-ui/node_modules/react', { name: 'react', version: '19.0.0', license: 'MIT' }, { LICENSE: 'MIT react' });
  pkg(r, 'hub-ui/node_modules/vite', { name: 'vite', version: '8.0.0', license: 'MIT' }, { LICENSE: 'MIT vite' }); // 깔려 있어도 dev 는 안 싣는다
  put(join(r, 'hub-ui', 'package-lock.json'), JSON.stringify({ packages: { '': {}, 'node_modules/react': {}, 'node_modules/vite': { dev: true } } }));
  const out = join(work, 'write-out');
  mkdirSync(out, { recursive: true });
  const ok = writeNoticesFile(out, r, { serverInputs: ['node_modules/a/index.js', 'src/x.ts'], natives: [], product: PRODUCT });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.file, join(out, NOTICES_FILE));
  const text = readFileSync(ok.file, 'utf8');
  assert.match(text, /a@1\.0\.0 — MIT — server/);
  assert.match(text, /react@19\.0\.0 — MIT — dashboard/);
  assert.match(text, /\nMIT a\n[\s\S]*\nMIT react\n/, '라이선스 글이 들어간다(요약만이 아니다)');
  assert.ok(!text.includes('vite'), 'dev 의존성은 깔려 있어도 안 싣는다');

  const out2 = join(work, 'write-out-2');
  mkdirSync(out2, { recursive: true });
  pkg(r, 'node_modules/c', { name: 'c', version: '1.0.0' });
  const bad = writeNoticesFile(out2, r, { serverInputs: ['node_modules/c/index.js'], natives: [], product: PRODUCT });
  assert.ok(bad.problems.some((p) => p.startsWith('c@1.0.0')));
  assert.equal(bad.file, undefined);
  assert.equal(existsSync(join(out2, NOTICES_FILE)), false, '멈춤이면 파일을 안 쓴다');

  const r3 = join(work, 'no-ui-lock');
  pkg(r3, 'node_modules/a', { name: 'a', version: '1.0.0', license: 'MIT' }, { LICENSE: 'MIT a' });
  assert.ok(writeNoticesFile(out2, r3, { serverInputs: ['node_modules/a/i.js'], natives: [], product: PRODUCT }).problems.some((p) => p.includes('hub-ui/package-lock.json')));
  put(join(r3, 'hub-ui', 'package-lock.json'), JSON.stringify({ packages: { '': {} } }));
  assert.ok(writeNoticesFile(out2, r3, { serverInputs: ['src/only.ts'], natives: [], product: PRODUCT }).problems.some((p) => p.includes('0 이다')));
});

test('⑦ 이 저장소 그대로 — 멈춤 0 · 주요 꾸러미 · 결과물 위생 게이트 걸림 0', async () => {
  const out = join(work, 'real');
  const b = await bundleAll(REPO, out, { commit: 'c'.repeat(40) });
  assert.ok(b.inputs.length > 100 && b.inputs.some((i) => i.startsWith('src/')), `묶기 입력 ${b.inputs.length}`);
  const here = `${process.platform}-${process.arch}`;
  const natives = here in OS_TARGETS ? nativeClosure(readLock(REPO), OS_TARGETS[here as OsTarget]).natives.map((n) => n.path) : [];
  const r = writeNoticesFile(out, REPO, { serverInputs: b.inputs, natives, product: PRODUCT });
  assert.deepEqual(r.problems, [], '라이선스를 알 수 없는 의존성이 있다 — 그 꾸러미를 보고 고지를 정한다');
  const has = (n: string, use: string) => r.entries.some((e) => e.name === n && e.usedIn.includes(use as never));
  for (const n of ['fastify', '@modelcontextprotocol/sdk', 'zod', 'drizzle-orm']) assert.ok(has(n, 'server'), `server ${n}`);
  if (existsSync(join(REPO, 'hub-ui', 'node_modules', 'react'))) assert.ok(has('react', 'dashboard'), 'dashboard react');
  // PixiJS (the games of the Scenarios tab) and everything it brings: each with its own license text, and nothing but MIT · ISC · BSD
  const ui = (JSON.parse(readFileSync(join(REPO, 'hub-ui', 'package-lock.json'), 'utf8')) as { packages: Record<string, { dependencies?: Record<string, string> }> }).packages;
  const brought = new Set(['pixi.js']);
  for (const n of brought) for (const d of Object.keys(ui[`node_modules/${n}`]?.dependencies ?? {})) brought.add(d);
  assert.ok(brought.size > 5, `the lock does not say what pixi.js needs: ${[...brought].join(' ')}`);
  if (existsSync(join(REPO, 'hub-ui', 'node_modules', 'pixi.js')))
    for (const n of brought) {
      const e = r.entries.find((x) => x.name === n && x.usedIn.includes('dashboard'));
      assert.ok(e?.texts.length, `${n} — no license text in the notices`);
      assert.match(e.license, /^(MIT|ISC|BSD-3-Clause)$/, n);
    }
  if (natives.length) assert.ok(has('better-sqlite3', 'native'), 'native better-sqlite3');
  assert.ok(!r.entries.some((e) => /^(typescript|vite|eslint|tsx)$/.test(e.name)), '빌드 · 개발 도구가 끼었다');
  for (const e of r.entries) assert.ok(e.license || e.texts.length, `${e.name} — 라이선스 칸도 글도 없다`);
  // 12-07 소유자 "표준 본문 붙이기" — 파일 없는 꾸러미는 모두 알려진 목록(표준 전문) · 새로 온 것이 있으면 여기서 멈춘다(보고 목록에 넣는다)
  assert.deepEqual(r.warnings, [], '라이선스 파일이 없는 새 의존성 — 그 꾸러미를 보고 KNOWN_NO_LICENSE_FILE 에 넣을지 정한다');
  const drizzle = r.entries.find((e) => e.name === 'drizzle-orm');
  assert.ok(drizzle && drizzle.texts.length === 0 && drizzle.standard?.[0]?.file === 'Apache-2.0.txt', 'drizzle-orm = 표준 Apache-2.0 전문');
  // 12-08 리뷰 B1 — Windows 꾸러미의 sharp OS 판은 libvips DLL(LGPL)을 같이 싣는데 LICENSE 는 Apache 뿐 → LGPL(+ GPL) 전문이 붙어야
  const sharpWin = r.entries.find((e) => e.name === '@img/sharp-win32-x64');
  if (here === 'win32-x64' && natives.length) assert.ok(sharpWin, '시험 전제: Windows 꾸러미의 네이티브에 sharp OS 판이 있다');
  if (sharpWin) {
    assert.deepEqual(sharpWin.partial, ['LGPL-3.0-or-later']);
    assert.deepEqual(sharpWin.standard?.map((t) => t.file), ['LGPL-3.0.txt', 'GPL-3.0.txt']);
  }
  for (const e of r.entries) if (/LGPL/.test(e.license)) assert.ok(e.texts.some((t) => /GNU LESSER GENERAL PUBLIC LICENSE/.test(t.text)) || e.standard?.some((t) => t.file === 'LGPL-3.0.txt'), `${e.name} — LGPL 글이 없다`);
  const s = scanFiles(out, [NOTICES_FILE], realCtx(REPO, undefined, [out]));
  assert.equal(s.read, 1);
  assert.deepEqual(s.hits.map((h) => `${h.line} ${h.rule}`), [], '고지 글에 이 PC 흔적(값은 안 찍는다)');
});

test('⑨ 라이선스 파일이 없는 알려진 꾸러미 — 표준 전문(MIT = 저자가 저작권 줄 · Apache-2.0 · LGPL-3.0 + GPL-3.0) · 목록 밖 · 라이선스가 다르면 옛 경고 · 전문 바이트 고정(12-07)', () => {
  // 공식 전문 그대로(Ubuntu base-files /usr/share/common-licenses — GNU · Apache 배포본과 같은 sha256) — 손대면 여기서 멈춘다
  const sha = (f: string) => createHash('sha256').update(readFileSync(join(LICENSES_DIR, f))).digest('hex');
  assert.equal(sha('Apache-2.0.txt'), 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30');
  assert.equal(sha('GPL-3.0.txt'), '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986');
  assert.equal(sha('LGPL-3.0.txt'), 'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118');
  const r = join(work, 'known');
  pkg(r, 'node_modules/qrcode-generator', { name: 'qrcode-generator', version: '2.0.4', license: 'MIT', author: 'Kazuhiko Arase' });
  pkg(r, 'node_modules/agent-base', { name: 'agent-base', version: '6.0.2', license: 'MIT' });
  pkg(r, 'node_modules/drizzle-orm', { name: 'drizzle-orm', version: '0.45.2', license: 'Apache-2.0', author: 'Drizzle Team' });
  pkg(r, 'node_modules/@img/sharp-libvips-linux-x64', { name: '@img/sharp-libvips-linux-x64', version: '1.3.4', license: 'LGPL-3.0-or-later' });
  pkg(r, 'node_modules/abstract-logging', { name: 'abstract-logging', version: '2.0.1', license: 'ISC' }); // 목록과 다른 라이선스
  pkg(r, 'node_modules/newcomer', { name: 'newcomer', version: '1.0.0', license: 'MIT' }); // 목록 밖
  pkg(r, 'node_modules/https-proxy-agent', { name: 'https-proxy-agent', version: '5.0.1', license: 'MIT' }, { LICENSE: 'own MIT text' }); // 파일이 있으면 그것
  const c = collectNotices(r, {
    server: ['node_modules/qrcode-generator', 'node_modules/agent-base', 'node_modules/drizzle-orm', 'node_modules/abstract-logging', 'node_modules/newcomer', 'node_modules/https-proxy-agent'],
    native: ['node_modules/@img/sharp-libvips-linux-x64'],
  });
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.warnings.map((w) => w.split(' ')[0]).sort(), ['abstract-logging@2.0.1', 'newcomer@1.0.0'], '목록 밖 · 라이선스가 다르면 옛 경고');
  const by = (n: string) => c.entries.find((e) => e.name === n)!;
  assert.deepEqual(by('qrcode-generator').texts, [], '꾸러미 자신의 파일 칸은 그대로 비었다');
  assert.match(by('qrcode-generator').standard![0].text, /^MIT License\n\nCopyright \(c\) Kazuhiko Arase\n\nPermission is hereby granted, free of charge/);
  assert.match(by('agent-base').standard![0].text, /^MIT License\n\nCopyright \(c\) the agent-base authors\n/, '저자가 없으면 "the <이름> authors"');
  assert.equal(by('drizzle-orm').standard![0].text, readFileSync(join(LICENSES_DIR, 'Apache-2.0.txt'), 'utf8').trimEnd());
  assert.deepEqual(by('@img/sharp-libvips-linux-x64').standard!.map((t) => t.file), ['LGPL-3.0.txt', 'GPL-3.0.txt'], 'LGPL-3.0 은 GPL-3.0 을 함께');
  assert.deepEqual(by('abstract-logging').standard, [], '라이선스가 목록과 다르면 표준 전문을 안 붙인다');
  assert.deepEqual(by('https-proxy-agent').standard, [], '자기 파일이 있으면 그것만');
  const t = renderNotices(c.entries, PRODUCT);
  assert.match(t, /\(The package ships no license file\. Its package\.json declares the license Apache-2\.0 and the author Drizzle Team\. The standard Apache-2\.0 text follows\.\)\n\n\s*Apache License/);
  assert.match(t, /declares the license MIT and the author Kazuhiko Arase\. The standard MIT text follows \(copyright line from package\.json\)\.\)\n\nMIT License\n\nCopyright \(c\) Kazuhiko Arase/);
  assert.match(t, /\n--- LGPL-3\.0\.txt ---\n\n\s*GNU LESSER GENERAL PUBLIC LICENSE[\s\S]*\n--- GPL-3\.0\.txt ---\n\n\s*GNU GENERAL PUBLIC LICENSE/);
  assert.match(t, /declares the license MIT\.\)\n/, '목록 밖은 옛 문장 그대로(표준 전문 없음)');
  assert.ok(!t.includes('{{COPYRIGHT}}'));
  assert.equal(standardTexts('BSD-3-Clause', 'x', ''), null, '모르는 라이선스 = 없음');
  assert.equal(standardTexts('MIT', 'x', '', join(work, 'no-such-dir')), null, '전문 파일이 없으면 없음');
});

test('⑩ 파일이 일부만 덮는 꾸러미(12-08 리뷰 B1) — AND 식의 빠진 몫 = 표준 전문 · 꾸러미 파일 뒤에 문장 + 전문 · 모르는 몫 = 경고 · OR · 괄호 · WITH = 안 본다', () => {
  assert.deepEqual(andParts('Apache-2.0 AND LGPL-3.0-or-later'), ['Apache-2.0', 'LGPL-3.0-or-later']);
  for (const x of ['MIT', '(MIT OR Apache-2.0)', 'MIT OR Apache-2.0', '(MIT AND Zlib)', 'GPL-2.0 WITH Classpath-exception-2.0 AND MIT', ''])
    assert.equal(andParts(x), null, JSON.stringify(x));
  const r = join(work, 'partial');
  const apache = readFileSync(join(LICENSES_DIR, 'Apache-2.0.txt'), 'utf8');
  pkg(r, 'node_modules/@img/sharp-win32-x64', { name: '@img/sharp-win32-x64', version: '0.35.5', license: 'Apache-2.0 AND LGPL-3.0-or-later' }, { LICENSE: apache });
  pkg(r, 'node_modules/both', { name: 'both', version: '1.0.0', license: 'Apache-2.0 AND LGPL-3.0-or-later' }, { LICENSE: apache, 'COPYING.LESSER': 'GNU LESSER GENERAL PUBLIC LICENSE\nown copy' });
  pkg(r, 'node_modules/odd', { name: 'odd', version: '1.0.0', license: 'MIT AND BSD-3-Clause' }, { LICENSE: 'Permission is hereby granted, free of charge, own MIT' });
  pkg(r, 'node_modules/either', { name: 'either', version: '1.0.0', license: '(MIT OR Apache-2.0)' }, { LICENSE: 'Permission is hereby granted, free of charge' });
  const c = collectNotices(r, { native: ['node_modules/@img/sharp-win32-x64', 'node_modules/both', 'node_modules/odd', 'node_modules/either'] });
  assert.deepEqual(c.problems, []);
  const by = (n: string) => c.entries.find((e) => e.name === n)!;
  assert.deepEqual(by('@img/sharp-win32-x64').partial, ['LGPL-3.0-or-later'], 'Apache 파일만 있다 = LGPL 몫이 빠졌다');
  assert.deepEqual(by('@img/sharp-win32-x64').standard?.map((t) => t.file), ['LGPL-3.0.txt', 'GPL-3.0.txt'], 'LGPL 은 GPL 을 함께');
  assert.equal(by('both').partial, undefined, '꾸러미 파일이 두 몫을 다 담았다');
  assert.deepEqual(by('both').standard, []);
  assert.equal(by('either').partial, undefined, '고르는 식(OR)은 안 본다');
  assert.deepEqual(c.warnings, ['odd@1.0.0 — 라이선스 파일이 BSD-3-Clause 몫을 담았는지 모른다(package.json = MIT AND BSD-3-Clause)'], '표지 · 전문이 없는 몫 = 경고');
  const t = renderNotices(c.entries, PRODUCT);
  const at = t.indexOf('@img/sharp-win32-x64@0.35.5\nLicense:');
  const tail = t.slice(at);
  assert.ok(at > 0 && tail.indexOf('Apache License') < tail.indexOf("(The package's own license file does not include the LGPL-3.0-or-later text"), '꾸러미 파일 → 문장');
  assert.match(tail, /declares \(Apache-2\.0 AND LGPL-3\.0-or-later\)\. The standard text follows\.\)\n\n--- LGPL-3\.0\.txt ---\n\n\s*GNU LESSER GENERAL PUBLIC LICENSE[\s\S]*\n--- GPL-3\.0\.txt ---\n\n\s*GNU GENERAL PUBLIC LICENSE/);
  assert.ok(!t.slice(t.indexOf('both@1.0.0\nLicense:')).split('='.repeat(78))[2]?.includes('The standard text follows'), '다 담은 꾸러미엔 문장이 없다');
});

test('⑧ 빌드가 고지를 쓴다 — 모으기(꾸러미 목록 복사) 뒤 · 도장 전(도장이 고지 파일까지 담는다)', () => {
  const src = readFileSync(join(REPO, 'scripts', 'build-package.ts'), 'utf8');
  const copy = src.indexOf('for (const f of shippedFiles(list))');
  const notice = src.indexOf('writeNoticesFile(dir, root, { serverInputs: b.inputs');
  const stamp = src.indexOf('const stamp = writeStamp(dir, info);');
  assert.ok(copy > 0 && notice > 0 && stamp > 0, '자리를 못 찾았다(이름이 바뀌었으면 이 시험도)');
  assert.ok(copy < notice && notice < stamp, '차례 = 모으기 → 고지 → 도장');
  assert.match(src.slice(notice, stamp), /if \(notices\.problems\.length\) return fail\(/, '고지 멈춤이면 빌드가 멈춘다');
});
