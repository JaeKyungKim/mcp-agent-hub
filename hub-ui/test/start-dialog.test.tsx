// 시작하기 체크리스트 그려 보기(../src/start/GettingStarted.tsx · 12-01). 규칙 · 기억 · 자료는 start-view.test.ts(돌연변이 getting-started) —
// 이 파일은 JSX 라 돌연변이 실행기 밖(손으로): 단계 차례 · 상태 표시 · 진행 · 복사 칸에 허브 주소 · 로그인이 꺼진 허브 · 준비 끝 · 위 막대 단추 ·
// 창 접근성(dialog · 이름 · Esc) · 영어에 한글 0 · 틀 토큰(색 값 · 채운 단추 0) · App 배선.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { StartButton, StartDialogView, type StartDialogViewProps } from '../src/start/GettingStarted';
import { EMPTY_FACTS, judgeSteps, setupCommands, type StartAuth, type StartFacts } from '../src/start/startView';
import { TopBar } from '../src/nav/TopBar';
import { setLang } from '../src/i18n';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const HANGUL = /[가-힣]/;
const noop = () => {};

const SIGNED_IN: StartAuth = { loading: false, error: null, mode: 'session', accounts: true, authenticated: true, login: 'owner' };
const NO_ACCOUNT: StartAuth = { loading: false, error: null, mode: 'session', accounts: false, authenticated: false, login: null };
/** 로그인이 꺼진 허브 — 127.0.0.1 만 받는 설치 */
const LOOPBACK_ONLY: StartAuth = { loading: false, error: null, mode: 'off', accounts: false, authenticated: false, login: null };

const EMPTY_HUB: StartFacts = { ...EMPTY_FACTS, agents: 0, messages: false, reports: false, logins: 0, paired: 0, devices: [], restPort: 4001 };

function view(auth: StartAuth, facts: StartFacts, extra: Partial<StartDialogViewProps> = {}): string {
  const props: StartDialogViewProps = {
    steps: judgeSteps(auth, facts),
    login: auth.login,
    setupUrl: auth.accounts === false && auth.mode === 'session' ? 'https://localhost:4001/setup' : null,
    tlsCmd: 'npx tsx scripts/make-hub-tls.ts',
    agents: facts.agents,
    commands: setupCommands('192.0.2.10', facts.restPort ?? 4001),
    hostKnown: true,
    onClose: noop,
    onSkipOtherPc: noop,
    ...extra,
  };
  return renderToStaticMarkup(createElement(StartDialogView, props));
}

/** 그 단계의 <li> 조각 */
const stepHtml = (html: string, id: string) => {
  const at = html.indexOf(`data-step="${id}"`);
  assert.ok(at > 0, `단계 ${id} 가 없다`);
  const end = html.indexOf('</li>', at);
  return html.slice(at, end);
};
/** 복사 칸의 글(HTML 이스케이프를 푼 것) */
const copyTexts = (html: string) =>
  [...html.matchAll(/<code data-copy-text=""[^>]*>([^<]*)<\/code>/g)].map((m) =>
    m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&'),
  );

describe('창 — 다섯 단계 · 상태 · 진행', () => {
  test('⭐ 빈 허브(로그인함) — 다섯 단계 차례 · ① 만 끝 · 진행 1/5 · 할 일은 번호 · 끝은 체크 · 읽기용 상태 글', () => {
    const html = view(SIGNED_IN, EMPTY_HUB);
    const order = [...html.matchAll(/data-step="(\w+)" data-state="(\w+)"/g)].map((m) => `${m[1]}=${m[2]}`);
    assert.deepEqual(order, ['account=done', 'thisPc=todo', 'otherPc=todo', 'agent=todo', 'first=todo']);
    assert.match(stepHtml(html, 'account'), /data-mark="done"/);
    assert.match(stepHtml(html, 'agent'), /data-mark="todo"[^>]*>4<\/span>/);
    assert.match(html, /aria-valuenow="1"/);
    assert.ok(html.includes('5단계 중 1단계 끝'));
    assert.ok(stepHtml(html, 'account').includes('로그인돼 있습니다 — owner'));
    assert.match(stepHtml(html, 'agent'), /<span class="sr-only"> — 할 일<\/span>/);
    assert.ok(html.includes('>나중에</button>'), '아직이면 "나중에"');
    assert.doesNotMatch(html, /data-ready=""/);
  });

  test('⭐ 창 접근성 — dialog · aria-modal · 이름(제목) · 설명 · 초점을 받는다(tabindex -1) · ✕ 에 읽기 이름 · h1 없음(화면 이름이 유일한 h1)', () => {
    const html = view(SIGNED_IN, EMPTY_HUB);
    assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="getting-started-title" aria-describedby="getting-started-intro" tabindex="-1"/);
    assert.match(html, /<h2 id="getting-started-title"[^>]*>시작하기<\/h2>/);
    assert.match(html, /<button type="button" aria-label="시작하기 닫기" title="시작하기 닫기"/);
    assert.doesNotMatch(html, /<h1/);
    assert.ok(read('../src/start/GettingStarted.tsx').includes("if (e.key === 'Escape') {"), 'Esc 로 닫는다');
  });

  test('⭐ ③ 다른 PC — PowerShell 이 먼저 · macOS · Linux 는 펼쳐 보기 · 복사 칸에 허브 주소 · 포트가 채워진다 · 복사 단추 둘', () => {
    const html = view(SIGNED_IN, { ...EMPTY_HUB, restPort: 4101 });
    const other = stepHtml(html, 'otherPc');
    const texts = copyTexts(other);
    assert.deepEqual(texts, [setupCommands('192.0.2.10', 4101).ps1, setupCommands('192.0.2.10', 4101).sh]);
    assert.ok(texts[0].includes('http://192.0.2.10:4101/scripts/setup-hub-tls.ps1'));
    assert.ok(other.indexOf('setup-hub-tls.ps1') < other.indexOf('<details'), 'PowerShell 이 먼저');
    assert.match(other, /<details[^>]*><summary[^>]*>macOS · Linux · Git Bash<\/summary>/);
    assert.equal(other.split('data-copy=""').length - 1, 2);
    assert.match(other, /aria-label="복사 — PowerShell"/);
    assert.ok(!other.includes('192.0.2.10:5173'), '주소를 알면 안내 줄이 없다');
    assert.match(other, /data-skip=""[^>]*>이 PC 만 쓰기 — 건너뛰기</);
  });

  test('⭐ 허브 주소를 모르면(localhost 로 연 대시보드) 자리표 + 안내 한 줄', () => {
    const html = view(SIGNED_IN, EMPTY_HUB, { commands: setupCommands('<허브 주소>', 4001), hostKnown: false });
    const other = stepHtml(html, 'otherPc');
    assert.ok(copyTexts(other)[0].includes('http://<허브 주소>:4001/'));
    assert.ok(other.includes('LAN 주소로 열면(예: https://192.0.2.10:5173) 주소가 채워집니다'));
  });

  test('⭐ ④ 에이전트 — 예문 복사 칸(지어낸 워크스페이스) · 등록되면 끝 + 예문은 접어 둔다', () => {
    const todo = stepHtml(view(SIGNED_IN, EMPTY_HUB), 'agent');
    const [prompt] = copyTexts(todo);
    assert.ok(prompt.includes('register_agent') && prompt.includes('"my-team"'), prompt);
    const done = stepHtml(view(SIGNED_IN, { ...EMPTY_HUB, agents: 2 }), 'agent');
    assert.ok(done.includes('에이전트 2곳이 등록돼 있습니다.'));
    assert.match(done, /<details[^>]*><summary[^>]*>다시 보기<\/summary>/);
  });

  test('⑤ 첫 메시지 — Flow · Reports 로 가는 고리(#/flow · #/reports)', () => {
    const first = stepHtml(view(SIGNED_IN, EMPTY_HUB), 'first');
    assert.match(first, /<a href="#\/flow"[^>]*>Flow 열기<\/a>/);
    assert.match(first, /<a href="#\/reports"[^>]*>Reports 열기<\/a>/);
  });

  test('① 계정 0개 — 등록 주소(새 탭 · noopener) + 허브 PC 에서만 · 채운 단추가 아니다', () => {
    const acc = stepHtml(view(NO_ACCOUNT, EMPTY_HUB), 'account');
    assert.match(acc, /<a href="https:\/\/localhost:4001\/setup" target="_blank" rel="noopener noreferrer" class="[^"]*border-control-line[^"]*">계정 만들기<\/a>/);
    assert.ok(acc.includes('허브 PC 의 브라우저에서만 열립니다'));
    assert.doesNotMatch(acc, /bg-action/);
  });

  test('① LAN 평문 — 인증서 명령 = 허브가 준 것(꾸러미면 꾸러미 도구 · 12-02) · 화면에 명령을 다시 적지 않는다', () => {
    const lanPlain: StartAuth = { loading: false, error: null, mode: 'https_required', accounts: false, authenticated: false, login: null };
    const acc = stepHtml(view(lanPlain, EMPTY_HUB, { tlsCmd: 'node tools/make-hub-tls.cjs' }), 'account');
    assert.match(acc, />node tools\/make-hub-tls\.cjs</);
    assert.doesNotMatch(acc, /scripts\/make-hub-tls/);
  });

  test('⭐ 로그인이 꺼진 허브(127.0.0.1 만) — ① 그 사정 한 줄 · ③ "이 PC 만" 건너뜀(명령 없음) · ② 는 /mcp connected 안내', () => {
    const html = view(LOOPBACK_ONLY, { ...EMPTY_HUB, logins: null, paired: null });
    const acc = stepHtml(html, 'account');
    assert.match(acc, /data-state="skipped"/);
    assert.ok(acc.includes('이 허브는 이 PC 만 받아서 로그인이 없습니다.'));
    assert.ok(acc.includes('127.0.0.1(HUB_HOST 기본값)'));
    const other = stepHtml(html, 'otherPc');
    assert.match(other, /data-state="skipped"/);
    assert.ok(other.includes('이 설치는 이 PC 만 받습니다'));
    assert.deepEqual(copyTexts(other), [], '명령을 보이지 않는다');
    assert.doesNotMatch(other, /data-skip=""/);
    assert.ok(stepHtml(html, 'thisPc').includes('mcp-agent-hub 가 connected 로 보이는지'));
    assert.ok(html.includes('5단계 중 2단계 끝'), '건너뜀도 끝낸 셈');
  });

  test('사람이 ③ 을 건너뛰면 — 건너뜀 + 되돌리기', () => {
    const steps = judgeSteps(SIGNED_IN, EMPTY_HUB, { skipOtherPc: true });
    const html = renderToStaticMarkup(
      createElement(StartDialogView, {
        steps,
        login: 'owner',
        setupUrl: null,
        tlsCmd: 'npx tsx scripts/make-hub-tls.ts',
        agents: 0,
        commands: setupCommands('192.0.2.10', 4001),
        hostKnown: true,
        onClose: noop,
        onSkipOtherPc: noop,
      }),
    );
    const other = stepHtml(html, 'otherPc');
    assert.match(other, /data-state="skipped"/);
    assert.match(other, /data-unskip=""[^>]*>되돌리기</);
  });

  test('⭐ 다 끝나면 — 준비 끝(role=status) · 진행 5/5 · 단추 = 닫기 · 설명 = 다시 안 뜬다', () => {
    const all: StartFacts = { ...EMPTY_HUB, agents: 1, messages: true, logins: 1, devices: [{ hubPc: false, claude: true }] };
    const html = view(SIGNED_IN, all);
    assert.match(html, /<p role="status" data-ready=""[^>]*>준비 끝<\/p>/);
    assert.match(html, /aria-valuenow="5"/);
    assert.ok(html.includes('>닫기</button>'));
    assert.ok(html.includes('이 창은 더 저절로 뜨지 않고'));
    assert.match(html, /data-complete=""/);
  });

  test('자료를 못 받은 단계 = 확인 중(번호는 흐리게) + 한 줄', () => {
    const html = view(SIGNED_IN, EMPTY_FACTS);
    const agent = stepHtml(html, 'agent');
    assert.match(agent, /data-state="unknown"/);
    assert.match(agent, /data-mark="unknown"[^>]*text-frame-muted/);
    assert.ok(agent.includes('허브 자료를 아직 받지 못했습니다.'));
  });
});

describe('위 막대 "시작하기" 단추', () => {
  test('⭐ 단추 — 탭이 아니라 창(aria-haspopup=dialog · 닫힘 = aria-expanded false) · 폰에선 아이콘만(이름은 남는다) · 윤곽 꼴', () => {
    const html = renderToStaticMarkup(createElement(StartButton));
    assert.match(html, /^<button type="button" data-start-button="" title="시작하기 — 처음 쓰는 다섯 단계 보기" aria-label="시작하기 — 처음 쓰는 다섯 단계 보기" aria-haspopup="dialog" aria-expanded="false" class="[^"]*border-control-line/);
    assert.match(html, /<span class="hidden sm:inline">시작하기<\/span>/);
    assert.doesNotMatch(html, /href=/, '탭(주소)이 아니다');
  });

  test('⭐ 위 막대에 놓인다 — 언어 토글 앞 · 없으면 자리째 없다', () => {
    const withStart = renderToStaticMarkup(createElement(TopBar, { tab: 'flow', error: null, start: createElement(StartButton) }));
    const at = withStart.indexOf('data-start-button');
    assert.ok(at > 0);
    assert.ok(at < withStart.indexOf('화면 언어 — English'), '언어 토글 앞');
    const without = renderToStaticMarkup(createElement(TopBar, { tab: 'flow', error: null }));
    assert.doesNotMatch(without, /data-start-button/);
  });
});

describe('영어', () => {
  test('⭐ 영어 화면 — 다섯 단계 · 단추에 한글 0 · 같은 꼴', async () => {
    await setLang('en');
    try {
      const html = view(SIGNED_IN, EMPTY_HUB, { commands: setupCommands('192.0.2.10', 4001, 'en') });
      assert.equal(HANGUL.exec(html), null, html.slice(0, 400));
      assert.ok(copyTexts(html)[0].includes('setup-hub-tls.ps1?lang=en'), 'English screen asks the script for English');
      assert.ok(html.includes('1 of 5 steps done'));
      assert.ok(html.includes('Connect another PC'));
      const [, , prompt] = copyTexts(html);
      assert.ok(prompt.startsWith('Register yourself on MCP Agent Hub'), prompt);
      const done = view(LOOPBACK_ONLY, { ...EMPTY_HUB, agents: 1, messages: true, logins: null, paired: null, devices: [{ hubPc: true, claude: true }] });
      assert.equal(HANGUL.exec(done), null);
      assert.ok(done.includes('All set'));
      const button = renderToStaticMarkup(createElement(StartButton));
      assert.ok(button.includes('>Get started</span>'));
      assert.equal(HANGUL.exec(button), null);
    } finally {
      await setLang('ko');
    }
  });
});

describe('틀 · 배선', () => {
  const files = ['../src/start/GettingStarted.tsx', '../src/start/startView.ts', '../src/start/startData.ts', '../src/start/startOpen.ts'];
  const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  test('⭐ 색 값(#… · rgb · oklch) 0 · 채운 단추(bg-action) 0 — 화면 틀 토큰만(docs/claude/frame.md)', () => {
    for (const f of files) {
      const c = code(f);
      assert.doesNotMatch(c, /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b|\brgba?\(|oklch\(/, f);
      assert.doesNotMatch(c, /\bbg-action\b|NOTICE_ACTION/, f);
    }
  });

  test('⭐ App — 위 막대에 단추 · 창은 늘 두고 허브에 닿았는지(rest)를 넘긴다 · 탭(NAV)에 더하지 않았다', () => {
    const app = read('../src/App.tsx');
    assert.match(app, /start=\{<StartButton \/>\}/);
    assert.match(app, /<GettingStarted rest=\{rest\} \/>/);
    assert.doesNotMatch(read('../src/nav/menu.ts'), /'start'|getting/i);
  });

  test('⭐ 자동으로 뜰지는 허브에 닿은 뒤(rest = ok) 한 번 — decideAutoOpen · 정했으면 다시 안 묻는다', () => {
    const src = read('../src/start/GettingStarted.tsx');
    assert.match(src, /if \(rest !== 'ok' \|\| autoOpenDecided\(\)\) return;/);
    assert.match(src, /void decideAutoOpen\(loadMemo\(host\)\)\.then\(\(yes\) => \{/);
    assert.match(src, /markAutoOpenDecided\(\);\n\s+if \(yes\) openGettingStarted\(\);/);
  });

  test('⭐ 닫기 = 기억(dismissed) · 창이 열린 동안만 자료(stop) · 새로 끝난 단계 · 다 끝냄을 기억한다', () => {
    const src = read('../src/start/GettingStarted.tsx');
    assert.match(src, /const close = \(\) => \{\n\s+saveMemo\(host, \{ \.\.\.memo, dismissed: true \}\);\n\s+closeGettingStarted\(\);/);
    assert.match(src, /return \(\) => h\.stop\(\);\n\s+\}, \[auth\.authenticated\]\);/);
    // 새로 끝난 단계는 그리는 동안 맞추고(memoAfter = 없으면 null) · 브라우저에 적는 것만 effect(12-02 — effect 안 setState = 연쇄 렌더 · react-hooks/set-state-in-effect)
    assert.match(src, /const next = memoAfter\(memo, auth, facts\);\n\s+if \(next\) setMemo\(next\);/);
    assert.match(src, /if \(saved\.current === memo\) return;\n\s+saved\.current = memo;\n\s+saveMemo\(host, memo\);\n\s+\}, \[host, memo\]\);/);
    for (const m of src.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n {2}\}, \[/g)) assert.doesNotMatch(m[1], /\bsetMemo\(/, 'effect 안에서 setMemo — 그리는 동안 맞춘다');
  });
});
