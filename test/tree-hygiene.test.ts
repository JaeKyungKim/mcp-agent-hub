// 내보낼 트리의 위생 게이트 — 공개 소스로 내보낼 코드 쪽 추적 파일에 개인 흔적 · 비밀 키가 새로 들어오면 빨강
// (리포트 hub-open-source-readiness #2202 §03 "게이트" 줄 · 소유자 11-07 "권장대로" · ADR-005 #3170 ① ②).
//
// ■ 규칙의 정본 = scripts/hygiene-scan.ts(무엇을 보나 · 빨강이면 · 결과물 게이트 CLI) — 결과물 게이트와 같은 함수를 쓴다.
// ■ 범위의 정본 = scripts/export-manifest.ts 의 공개 트리(PUBLIC_SCOPE · D4 · 12-01 공개 문서 · .github 더함 · 플러그인 뺌) — 내보내는 것이 바뀌면 그것만 고친다.
// ■ 정말 그대로 둬야 하면 ALLOW 에 한 줄(까닭 한 줄) — 짧게 · 더는 안 맞는 줄이 남으면 이 시험이 빨강.
// ■ 실패 글에는 값을 싣지 않는다(파일 · 줄 · 규칙만) — 시험 출력이 로그 · CI 로 나가도 새지 않게. 이 파일의 견본도
//   그때 이어 붙여 만든다(이 파일이 제 규칙에 걸리지 않게).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { applyAllow, findLeaks, ownDirsOf, ownLanBands, readIfaces, realCtx, RULE_LABEL, scanFiles, type Ctx, type Rule } from '../scripts/hygiene-scan';
import { inPublicScope as inScope, publicList } from '../scripts/export-manifest';

const ROOT = join(__dirname, '..');

/** 그대로 둬야 하는 자리 — { file, rule, why(한 줄) }. 짧게 · 낡은 줄은 시험이 잡는다. */
const ALLOW: { file: string; rule: Rule; why: string }[] = [];

/** 탐색기가 조용히 고장 나 0개를 읽고 초록이 되는 것을 막는 하한 — 만든 날 셈의 절반 남짓(셈은 git ls-files 로 다시 잰다). */
const MIN_FILES = 400;

// ─── 규칙 자체 시험(견본은 이어 붙여 만든다) ───────
const ip = (...o: (number | string)[]) => o.join('.');
const none: Ctx = { ownBands: [], ownDirs: [], hostname: null };
const rules = (text: string, ctx: Ctx = none) => findLeaks(text, ctx).map((h) => h.rule);

test('① 대역 — 192.168 은 예시 대역(셋째 0 · 1)만 · 정규식 꼴도 · 이 PC 대역', () => {
  assert.deepEqual(rules(`a ${ip(192, 168, 50, 7)} b`), ['lan-band']);
  assert.deepEqual(rules(['192', '168', '50', ''].join('\\.')), ['lan-band'], '정규식 안 이스케이프 꼴');
  assert.deepEqual(rules(['192', '168', '50', '9'].join('\\\\.')), ['lan-band'], '문자열 안 정규식 꼴');
  for (const ok of [ip(192, 168, 1, 7), ip(192, 168, 0, 7), ip(192, 0, 2, 7), ip(10, 0, 0, 5), `x${ip(1192, 168, 50, 7)}`, ip(192, 168, 'x', 'y')])
    assert.deepEqual(rules(ok), [], ok);
  const own: Ctx = { ...none, ownBands: [ip(10, 20, 30)] };
  assert.deepEqual(rules(ip(10, 20, 30, 4), own), ['own-band']);
  assert.deepEqual(rules(['10', '20', '30', ''].join('\\.'), own), ['own-band']);
  for (const ok of [ip(10, 20, 31, 4), ip(110, 20, 30, 4), ip(10, 20, 300, 4)]) assert.deepEqual(rules(ok, own), [], ok);
  // 대역과 같은 글자의 판(주소 꼴 아님)은 걸지 않는다 · 주소 꼴(.x · /24)은 건다(12-02 CI 러너의 대역 10.1.0 이 package-lock 의 "^10.1.0" 에 걸렸다)
  for (const ok of [`"^${ip(10, 20, 30)}"`, `${ip(10, 20, 30)}-beta`, `v${ip(10, 20, 30)}`, `react-markdown-${ip(10, 20, 30)}.tgz`]) assert.deepEqual(rules(ok, own), [], ok);
  for (const bad of [`${ip(10, 20, 30)}.x`, `${ip(10, 20, 30)}/24`]) assert.deepEqual(rules(bad, own), ['own-band'], bad);
});

test('② 이 PC 대역 읽기 — 사설 IPv4 /24 만 · 예시 대역 · 루프백 · 공인 · IPv6 는 뺀다', () => {
  const a = (address: string, family = 'IPv4', internal = false) => ({ address, family, internal }) as os.NetworkInterfaceInfo;
  const got = ownLanBands({
    lan: [a(ip(10, 20, 30, 4)), a('fe80::1', 'IPv6')],
    wg: [a(ip(172, 16, 9, 2))],
    home: [a(ip(192, 168, 1, 9))],
    pub: [a(ip(8, 8, 8, 8))],
    lo: [a(ip(127, 0, 0, 1), 'IPv4', true)],
  });
  assert.deepEqual(got.sort(), [ip(10, 20, 30), ip(172, 16, 9)]);
});

test('③ 경로 — 사용자 폴더 꼴(예시 이름은 받는다) · 이 PC 폴더(구분 · 대소문자 · MSYS 꼴)', () => {
  assert.deepEqual(rules(['C:', 'Users', 'jdoe', 'a.txt'].join('\\\\')), ['home-dir'], '문자열 안 \\\\');
  assert.deepEqual(rules(['c:', 'users', 'jdoe'].join('/')), ['home-dir']);
  assert.deepEqual(rules(` ${['', 'home', 'jdoe', 'x'].join('/')}`), ['home-dir']);
  assert.deepEqual(rules(`"${['', 'Users', 'jdoe', 'x'].join('/')}"`), ['home-dir']);
  for (const ok of [
    ['C:', 'Users', 'example', 'x'].join('/'),
    ['C:', 'Users', 'x', 'y'].join('\\\\'),
    ['C:', 'Users', '<you>', 'y'].join('/'),
    ['C:', 'Users', '%USERNAME%', 'y'].join('\\'),
    `https://h.example${['', 'home', 'jdoe'].join('/')}`,
    ['', 'api', 'users', 'jdoe'].join('/'),
  ])
    assert.deepEqual(rules(ok), [], ok);

  const own: Ctx = { ...none, ownDirs: ownDirsOf(['C:', 'Users', 'jdoe'].join('\\'), [['D:', 'work', 'proj'].join('\\')]) };
  assert.deepEqual(own.ownDirs, [['C:', 'Users', 'jdoe'].join('/'), ['D:', 'work', 'proj'].join('/'), ['D:', 'work'].join('/')]);
  for (const bad of [
    ['D:', 'work', 'proj', 'x'].join('\\\\'),
    ['D:', 'work', 'proj', 'x'].join('\\'),
    ['d:', 'WORK', 'other'].join('/'),
    ['', 'd', 'work', 'proj', 'x'].join('/'),
  ])
    assert.ok(rules(bad, own).includes('own-dir'), bad);
  const twice = ['D:', 'work', 'proj', 'x'].join('/');
  assert.deepEqual(findLeaks(`${twice}\n${twice}\n${twice}`, own).map((h) => h.line), [1, 2, 3], '줄마다 따로(앞 줄의 자리가 다음 줄을 가리지 않는다)');
  for (const ok of [['D:', 'workshop', 'x'].join('/'), ['D:', 'x', 'work', 'proj'].join('/'), ['E:', 'work2'].join('/')])
    assert.deepEqual(rules(ok, own), [], ok);
  assert.deepEqual(ownDirsOf('/root', ['/repo']), ['/root', '/repo'], '뿌리(/)는 뺀다');
  assert.deepEqual(ownDirsOf(['C:', 'Users', 'jdoe'].join('/'), [['C:', 'Users', 'repo'].join('/')]), [['C:', 'Users', 'jdoe'].join('/'), ['C:', 'Users', 'repo'].join('/')], '사용자 폴더의 뿌리는 뺀다');
});

test('④ 이 PC 이름 — 대소문자 무시 · 마디 경계 · 짧거나 흔한 이름은 건너뛴다 · 첫 마디', () => {
  const name = ['my', 'box01'].join('_');
  const ctx: Ctx = { ...none, hostname: `${name}.local` };
  assert.deepEqual(rules(`http://${name}:4001`, ctx), ['host-name']);
  assert.deepEqual(rules(`${name.toUpperCase()}.lan`, ctx), ['host-name']);
  for (const ok of [`a${name}`, `${name}2`, `${name}-x`]) assert.deepEqual(rules(ok, ctx), [], ok);
  assert.deepEqual(rules('pc01', { ...none, hostname: 'pc01' }), [], '짧은 이름');
  assert.deepEqual(rules("name: 'ubuntu'", { ...none, hostname: 'Ubuntu' }), [], '흔한 기본 이름');
});

test('⑤ 개인 키 머리 — PEM 의 PRIVATE KEY 머리줄(종류 무관) · 인증서는 아니다', () => {
  for (const kind of ['', 'EC ', 'RSA ', 'ENCRYPTED ', 'OPENSSH '])
    assert.deepEqual(rules(`-----BEGIN ${kind}${'PRIVATE'} KEY-----`), ['private-key'], kind);
  assert.deepEqual(rules(`-----BEGIN ${'CERTIFICATE'}-----`), []);
  assert.deepEqual(rules('BEGIN PRIVATE' + ' KEY'), [], '머리줄 꼴이 아니면');
});

test('⑥ 범위 · 허용 목록 — 코드 · 공개 문서 · README · .github 는 안 · 폴더 CLAUDE.md · 운영 노트 docs · 플러그인은 밖 · 낡은 허용 줄', () => {
  for (const f of [
    'src/a.ts',
    'hub-ui/src/a.tsx',
    'hub-ui/package.json',
    'test/fixtures/x.ts',
    'test/reconnect/README.md',
    'test/i18n-exp/translate-guide.md',
    'scripts/a.ts',
    'drizzle/0001_x.sql',
    'init.sh',
    'package.json',
    'tsconfig.test.json',
    '.gitignore',
    'LICENSE',
    'README.md',
    'README.ko.md',
    'SECURITY.md',
    'CLAUDE.md',
    '.github/workflows/ci.yml',
    '.github/ISSUE_TEMPLATE/bug_report.yml',
    'docs/README.md',
    'docs/REST.md',
    'docs/DESIGN-hub-auth.md',
    'docs/history/RUN_GUIDE.md',
  ])
    assert.ok(inScope(f), f);
  for (const f of [
    'docs/a.md',
    'docs/claude/deploy.md',
    'docs/PREVIEW-memory-reduction.md',
    'docs/BACKLOG-public-auth-and-file-transfer.md',
    'docs/test-results.md',
    'docs/2026-08-12-next-session-onboarding.md',
    'docs/sql-test-scenarios/01-hierarchy.sql',
    'docs/history/x/deep.md',
    'docs/DEV-001.docx.pdf',
    'src/x/CLAUDE.md',
    'CLAUDE.local.md',
    'hub-ui/CLAUDE.md',
    'RestAPI/api-requests.http',
    'ADR-002.docx.pdf',
  ])
    assert.ok(!inScope(f), f);
  // 설정 플러그인(12-01 공개 계획 #3466 P4 — 첫 공개에서 뺀다) · 그것만 보는 시험 · 폴더 CLAUDE.md 크기 시험(공개판엔 그 파일이 없다)
  for (const f of ['plugin/lan-agent-hub/README.md', 'plugin/lan-agent-hub/skills/x/SKILL.md', 'plugin/.claude-plugin/marketplace.json', 'test/plugin-c2.test.ts', 'test/auth-client/e2e-plugin.ts', 'test/claude-md-budget.test.ts', 'test/hub-bridge.test.ts'])
    assert.ok(!inScope(f), f);
  for (const f of ['test/plugin-other.test.ts', 'test/auth-client/e2e-2a1.ts', 'test/claude-md.test.ts', 'test/hub-bridge-x.test.ts']) assert.ok(inScope(f), `${f} — 제외는 그 파일만`);
  // 재접속 기준표(12-01 리포트 #3464 C2 — 실측 기록만 밖 · 시험 안내 · 번역 용어집은 위 공개 쪽)
  for (const f of ['test/reconnect/baselines/x.md', 'test/reconnect/baselines/4778b26.md']) assert.ok(!inScope(f), f);
  // 비공개(11-25 소유자 "공개 하지 않습니다") — 보류 시제품 · nginx 예시
  for (const f of ['bridge/a.cjs', 'bridge/hub-bridge.cjs', 'nginx.conf.example']) assert.ok(!inScope(f), f);
  const hits = [
    { file: 'a.ts', line: 1, rule: 'lan-band' as Rule },
    { file: 'b.ts', line: 2, rule: 'host-name' as Rule },
  ];
  const { rest, stale } = applyAllow(hits, [
    { file: 'a.ts', rule: 'lan-band' },
    { file: 'c.ts', rule: 'own-dir' },
  ]);
  assert.deepEqual(rest.map((h) => h.file), ['b.ts'], '같은 파일 · 같은 규칙만 받는다');
  assert.deepEqual(stale, [{ file: 'c.ts', rule: 'own-dir' }], '안 맞는 허용 줄 = 낡음');
  assert.deepEqual(applyAllow(hits, [{ file: 'a.ts', rule: 'host-name' }]).rest.length, 2, '규칙이 다르면 안 받는다');
});

test('⑦ 이 PC 값 — 집 · 개발 폴더 · 그 부모 · 이름 · 대역을 실제로 읽는다(비교만 · 값은 찍지 않는다)', () => {
  const ctx = realCtx();
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const dirs = ctx.ownDirs.map(norm);
  assert.ok(dirs.includes(norm(os.homedir())), '집 폴더');
  assert.ok(dirs.includes(norm(ROOT)), '이 체크아웃');
  assert.ok(dirs.includes(norm(dirname(ROOT))), '이 체크아웃의 부모');
  assert.ok(ctx.hostname === os.hostname(), '이 PC 이름');
  assert.ok(JSON.stringify(ctx.ownBands) === JSON.stringify(ownLanBands(readIfaces())), '이 PC 대역');
  const fake = { lan: [{ address: ip(10, 20, 30, 4), family: 'IPv4', internal: false } as os.NetworkInterfaceInfo] };
  assert.ok(JSON.stringify(realCtx(ROOT, fake).ownBands) === JSON.stringify([ip(10, 20, 30)]), '넘긴 인터페이스의 대역을 담는다');
  const there = [ROOT, 'out', 'pkg'].join('/');
  const withExact = realCtx(ROOT, fake, [there]).ownDirs.map(norm);
  assert.ok(withExact.includes(norm(there)), 'exact(결과물 스캔의 훑는 자리)를 담는다');
  assert.ok(!realCtx(ROOT, fake, [[os.homedir(), 'zz-no-parent', 'b'].join('/')]).ownDirs.map(norm).includes(norm([os.homedir(), 'zz-no-parent'].join('/'))), 'exact 의 부모는 담지 않는다');
});

// ─── 트리 ───────────────────────────────────────────
test('⭐ 범위 안 추적 파일에 개인 흔적 · 개인 키가 없다(값은 찍지 않는다 — 파일 · 줄 · 규칙만)', () => {
  const ctx = realCtx(ROOT);
  const files = publicList(ROOT);
  assert.ok(files.length >= MIN_FILES, `범위 안 추적 파일을 ${files.length}개밖에 못 찾았다(하한 ${MIN_FILES}) — 탐색기 고장?`);
  const { hits, read } = scanFiles(ROOT, files, ctx); // 결과물 게이트(scripts/hygiene-scan.ts CLI)와 같은 길 — 없는 파일 · 바이너리는 건너뛴다
  assert.ok(read >= MIN_FILES, `읽은 파일 ${read}개 — 하한 ${MIN_FILES}`);
  const { rest, stale } = applyAllow(hits, ALLOW);
  assert.deepEqual(stale, [], 'ALLOW 에 더는 안 맞는 줄이 있다 — 지운다');
  assert.equal(
    rest.length,
    0,
    `내보낼 트리에 개인 흔적 ${rest.length}곳(값은 찍지 않는다 · 머리 주석 "빨강이면"):\n` +
      rest
        .slice(0, 40)
        .map((h) => `  ${h.file}:${h.line} ${RULE_LABEL[h.rule]}`)
        .join('\n'),
  );
});
