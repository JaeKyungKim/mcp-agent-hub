// 허브 언어 HUB_LANG(src/i18n/lang.ts · 다국어 2단계 · 리포트 #2374 05 · docs/claude/i18n.md):
//   ① 판정 — 없음 · 빈 값 = ko(기본) · ko · en(공백 · 대소문자 무시) · 그 밖 = 모르는 값(ko + 경고)
//   ② 기동 때 한 번 읽어 고정 — 처음 부를 때 읽고 그 뒤 env 가 바뀌어도 그대로
//   ③ 기동 로그 — 언어 한 줄(info) · 모르는 값이면 경고 한 줄(code=hub.lang_invalid) · index.ts 배선
//   ④ ⛔ process.env.HUB_LANG 은 lang.ts 에서만 읽는다(src 를 훑는다)
//   ⑤ pm2 길 — ecosystem.config.js 가 .env 의 HUB_LANG 을 넘긴다 · .env 에 없으면 앱 설정이 예전과 같다(배포 종료 3 아님)
// 돌연변이 = npm run mutate -- i18n-p2-base
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { describeHubLang, hubLang, hubLangSetting, parseHubLang, setHubLangForTest } from '../src/i18n/lang';
import { EV } from '../src/util/log-events';

const ROOT = join(__dirname, '..');

test('① 판정 — 없음 · 빈 값 = ko · ko · en(공백 · 대소문자 무시) · 그 밖 = 모르는 값(ko)', () => {
  for (const v of [undefined, null, '', '   ']) assert.deepEqual(parseHubLang(v), { lang: 'ko', raw: null, invalid: false }, String(v));
  assert.deepEqual(parseHubLang('ko'), { lang: 'ko', raw: 'ko', invalid: false });
  assert.deepEqual(parseHubLang('en'), { lang: 'en', raw: 'en', invalid: false });
  assert.deepEqual(parseHubLang(' EN '), { lang: 'en', raw: 'EN', invalid: false });
  assert.deepEqual(parseHubLang('Ko'), { lang: 'ko', raw: 'Ko', invalid: false });
  for (const v of ['en-US', 'english', 'jp', 'kr', 'ko-KR', 'e n'])
    assert.deepEqual(parseHubLang(v), { lang: 'ko', raw: v, invalid: true }, v);
});

test('② 기동 때 한 번 읽어 고정 — 처음 부를 때 env 를 읽고 그 뒤로는 그대로', () => {
  const saved = process.env.HUB_LANG;
  const restore = setHubLangForTest(null); // 다음에 부를 때 env 를 읽는다
  try {
    process.env.HUB_LANG = 'en';
    assert.equal(hubLang(), 'en');
    process.env.HUB_LANG = 'ko';
    assert.equal(hubLang(), 'en', '기동 뒤 env 를 바꿔도 그대로');
    assert.equal(hubLangSetting().raw, 'en');
  } finally {
    restore();
    if (saved === undefined) delete process.env.HUB_LANG;
    else process.env.HUB_LANG = saved;
  }
});

test('③ 기동 로그 — 언어 한 줄 · 모르는 값이면 경고(code=hub.lang_invalid) · index.ts 배선', () => {
  assert.match(describeHubLang(parseHubLang(undefined)), /^ko\(HUB_LANG 없음 = 기본\)$/);
  assert.match(describeHubLang(parseHubLang('en')), /^en\(HUB_LANG/);
  assert.match(describeHubLang(parseHubLang('jp')), /^ko\(HUB_LANG 값을 몰라 기본\)$/);
  assert.equal(EV.hub.lang.level, 'info');
  assert.equal(EV.hub.langInvalid.level, 'warn');
  assert.equal(EV.hub.langInvalid.key, 'hub.lang_invalid');
  assert.match(EV.hub.langInvalid.text({ raw: 'en-US' }), /HUB_LANG="en-US" 는 모르는 값 — 한국어\(ko\)로 뜬다/);
  const index = readFileSync(join(ROOT, 'src', 'index.ts'), 'utf8');
  assert.match(index, /const HUB_LANG_SETTING = hubLangSetting\(\);\nlog\(EV\.hub\.lang, \{ line: describeHubLang\(HUB_LANG_SETTING\) \}\);\nif \(HUB_LANG_SETTING\.invalid && HUB_LANG_SETTING\.raw !== null\) log\(EV\.hub\.langInvalid, \{ raw: HUB_LANG_SETTING\.raw \}\);/);
});

function srcFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) srcFiles(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

test('④ ⛔ process.env.HUB_LANG 은 src/i18n/lang.ts 에서만 읽는다', () => {
  const hits = srcFiles(join(ROOT, 'src'))
    .filter((f) => /process\.env\.HUB_LANG\b|env\[['"]HUB_LANG['"]\]/.test(readFileSync(f, 'utf8')))
    .map((f) => relative(ROOT, f).split('\\').join('/'));
  assert.deepEqual(hits, ['src/i18n/lang.ts']);
});

test('⑤ pm2 길 — ecosystem 이 .env 의 HUB_LANG 을 넘긴다 · .env 에 없으면 앱 설정이 예전과 같다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcphub-hublang-'));
  try {
    const eco = join(dir, 'ecosystem.config.js');
    copyFileSync(join(ROOT, 'ecosystem.config.js'), eco);
    const req = createRequire(eco);
    const load = (envText: string) => {
      writeFileSync(join(dir, '.env'), envText);
      delete req.cache[req.resolve(eco)];
      return req(eco) as { apps: { name: string; env: Record<string, string> }[] };
    };
    const hubEnv = (c: { apps: { name: string; env: Record<string, string> }[] }) => c.apps.find((a) => a.name === 'mcp-hub')!.env;
    const withLang = load('HUB_HOST=0.0.0.0\nHUB_LANG=en\n');
    assert.equal(hubEnv(withLang).HUB_LANG, 'en');
    const without = load('HUB_HOST=0.0.0.0\n');
    assert.equal('HUB_LANG' in hubEnv(without), false, '.env 에 없으면 칸도 없다(앱 설정 sha256 이 예전과 같다 = 배포 종료 3 아님)');
    // 대시보드(hub-ui)는 브라우저 언어로 고른다 — 넘기지 않는다
    assert.equal('HUB_LANG' in withLang.apps.find((a) => a.name === 'hub-ui')!.env, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
