// 툴 글(제목 · 설명 · 인자 설명)의 언어 — 덧씌우기 표(src/i18n/tools · 다국어 2단계 · 리포트 #2374 05 · docs/claude/i18n.md "툴 글"):
//   ① ⭐ ko = 같은 객체 — HUB_LANG 이 없으면 겹이 없다 · tools/list 가 옛 길(언어 겹 없는 등록)과 바이트까지 같다 · manifest 도 같은 것(지문 그대로)
//   ② 영어 표가 지금 원문과 맞다 — 빠짐 · 남음 · 낡음(옮긴 뒤 원문이 바뀜 = 도장 ≠ 원문) · 도장 없음 0(scripts/i18n-tools.ts drift 와 같은 판정)
//   ③ en tools/list = 한국어 판에서 글만 바뀐 것 — 제목 · 설명 · 인자 설명이 표의 글 · 스키마 JSON 은 설명 자리만 다르고 칸 순서까지 같다 ·
//      어노테이션 title 도 영어 제목 · 파싱 꼴(필수 · 기본값 · 검사)이 같다
//   ③c 설명은 그 설명을 쥔 마디에서 바꾼다 — 감싼 겹(optional · default) 바깥에 새 설명을 얹지 않는다(안쪽에 한국어가 남지 않는다 · 받은 스키마는 그대로)
//   ④ 영어 글 규칙 — 한글 0 · NFKC 로 바뀌는 글자 0 · 빈 값 0 · 원문의 코드 이름(snake_case · camelCase · 경로 · #번호) 보존 · 줄 수 같음
//   ⑤ 지문 — en manifest 는 설명 · 인자 설명이 달라 지문이 바뀐다(그 첫 기동에 hub:tools 알림 · 되돌려도 알림) · 기동은 허브 언어로 잰다
//   ⑥ 기동 길 — 자식 프로세스에 HUB_LANG=en 이면 tools/list · 안내문이 영어(env 를 처음 읽어 고정하는 길 그대로)
// 돌연변이 = npm run mutate -- i18n-p2-tools
import './setup-testdb';
import { TEST_TMP_DIR } from './setup-testdb';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';

import { TOOL_REGISTRARS, withToolAnnotations } from '../src/tools/registry';
import { TOOL_MANIFEST, toolManifestFor } from '../src/tools/manifest';
import { withResponseBudget } from '../src/tools/response-budget';
import { withStrictArgs } from '../src/tools/unknown-args';
import { diffTools, toolPrints, worthNotice } from '../src/tools/tool-changes';
import { localizeToolConfig, withToolLang, TOOL_TEXT_EN } from '../src/i18n/tools';
import { relabelShape } from '../src/i18n/tools/relabel';
import { setHubLangForTest } from '../src/i18n/lang';
import { serverInstructions } from '../src/mcp/instructions';
import { sqlite } from '../src/db';
import {
  HANGUL,
  driftReport,
  koToolText,
  listTools,
  toolTextOf,
  walkDescriptions,
  type ListedTool,
} from './_i18n-tools';

after(() => {
  try {
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const ROOT = join(__dirname, '..');

/** 등록 함수가 넘기는 설정 그대로(가짜 서버) */
function rawConfigs(): Map<string, { title?: string; description?: string; inputSchema?: Record<string, z.ZodType> }> {
  const out = new Map();
  const fake = { registerTool: (name: string, config: unknown) => void out.set(name, config) } as unknown as McpServer;
  for (const r of TOOL_REGISTRARS) r(fake);
  return out;
}

async function listOf(s: McpServer): Promise<string> {
  const c = new Client({ name: 'c', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await s.connect(st);
  await c.connect(ct);
  const text = JSON.stringify(await c.listTools());
  await c.close();
  return text;
}

test('① ⭐ ko = 같은 객체 · tools/list 는 언어 겹 없는 옛 길과 바이트까지 같다 · manifest 그대로', async () => {
  const configs = rawConfigs();
  assert.equal(configs.size, TOOL_MANIFEST.length);
  for (const [name, cfg] of configs) assert.equal(localizeToolConfig(name, cfg, 'ko'), cfg, `${name}: ko 는 받은 설정 그대로`);
  const fake = { registerTool: () => {} } as unknown as McpServer;
  assert.equal(withToolLang(fake, 'ko'), fake, 'ko 면 겹을 씌우지 않는다');
  assert.equal(toolManifestFor('ko'), TOOL_MANIFEST);
  // 옛 길 — 언어 겹 없이 같은 감싸개 사슬(shared-tool-defs ② 와 같은 꼴)
  const old = new McpServer({ name: 'mcp-agent-hub', version: '1.0.0' }, { capabilities: { logging: {} } });
  const guarded = withToolAnnotations(withResponseBudget(withStrictArgs(old)));
  for (const register of TOOL_REGISTRARS) register(guarded);
  const now = await listTools('ko');
  assert.equal(now.text, await listOf(old), 'HUB_LANG 없음 = 예전 tools/list 바이트 그대로');
});

test('② 영어 표가 지금 원문과 맞다 — 빠짐 · 남음 · 낡음 · 도장 없음 0', async () => {
  const ko = await koToolText();
  assert.equal(Object.keys(ko.tools).length, TOOL_MANIFEST.length);
  assert.ok(Object.keys(TOOL_TEXT_EN).length >= 70, `영어 표의 툴 ${Object.keys(TOOL_TEXT_EN).length}`);
  const lines = driftReport(ko);
  assert.deepEqual(lines, [], '원문을 고쳤으면 영어를 다시 옮기고 npx tsx scripts/i18n-tools.ts stamp <툴>');
  // 판별력 — 원문 한 칸이 바뀌면 낡음 · 한 칸이 빠지면 빠짐
  const changed = structuredClone(ko);
  changed.tools.send_message.description += ' x';
  assert.ok(driftReport(changed).some((l) => l.startsWith('낡음 send_message.description')));
  const fewer = structuredClone(ko);
  fewer.tools.send_message.args.extra_arg = '새 인자';
  assert.ok(driftReport(fewer).some((l) => l.startsWith('빠짐 send_message:extra_arg')));
});

/** JSON Schema 의 설명만 표의 글로 바꾼 사본(경로 = walkDescriptions) */
function withEnglish(schema: unknown, args: Readonly<Record<string, string>>): unknown {
  const copy = structuredClone(schema);
  walkDescriptions(copy, (p, node) => {
    if (p in args) node.description = args[p];
  });
  return copy;
}

test('③ en tools/list = 한국어 판에서 글만 바뀐 것(스키마 칸 순서까지 · 어노테이션 title · 파싱 꼴 같음)', async () => {
  const ko = await listTools('ko');
  const en = await listTools('en');
  assert.deepEqual(en.tools.map((t) => t.name), ko.tools.map((t) => t.name), '툴 순서');
  const byName = new Map<string, ListedTool>(ko.tools.map((t) => [t.name, t]));
  let args = 0;
  for (const e of en.tools) {
    const k = byName.get(e.name)!;
    const row = TOOL_TEXT_EN[e.name];
    assert.ok(row, `${e.name}: 영어 표에 없다`);
    assert.equal(e.title, row.title ?? k.title, `${e.name}.title`);
    assert.equal(e.description, row.description, `${e.name}.description`);
    assert.equal(JSON.stringify(e.inputSchema), JSON.stringify(withEnglish(k.inputSchema, row.args)), `${e.name}: 스키마는 설명 자리만 다르다(칸 순서 포함)`);
    assert.equal(e.annotations?.title, e.title, `${e.name}: 어노테이션 title = 영어 제목`);
    assert.deepEqual({ ...e.annotations, title: undefined }, { ...k.annotations, title: undefined }, `${e.name}: 어노테이션 힌트 그대로`);
    args += Object.keys(row.args).length;
  }
  assert.ok(args >= 300, `바꾼 인자 설명 ${args}`);
  // 영어 글이 실제로 실렸다(빈손 금지)
  const enText = toolTextOf(en.tools);
  assert.ok(Object.values(enText).every((t) => !HANGUL.test(`${t.title}${t.description}${Object.values(t.args).join('')}`)), 'en tools/list 에 한글이 남았다');
  // 파싱 꼴 — 빈 인자 · 기본값 · 검사(key_files min 1)가 같다
  const cfg = rawConfigs();
  for (const [name, c] of cfg) {
    if (!c.inputSchema) continue;
    const enCfg = localizeToolConfig(name, c, 'en');
    const parse = (s: Record<string, z.ZodType>, v: unknown) => {
      const r = z.object(s).safeParse(v);
      return r.success ? { ok: true, data: r.data } : { ok: false, issues: r.error.issues.map((i) => `${i.path.join('.')}:${i.code}`) };
    };
    assert.deepEqual(parse(enCfg.inputSchema!, {}), parse(c.inputSchema, {}), `${name}: 빈 인자 파싱`);
  }
  const fg = cfg.get('set_feature_guide')!;
  const fgEn = localizeToolConfig('set_feature_guide', fg, 'en');
  const sample = { key_files: [] };
  assert.equal(z.object(fgEn.inputSchema!).shape.key_files.safeParse([]).success, false, 'key_files min(1) 검사가 남는다');
  assert.equal(z.object(fg.inputSchema!).shape.key_files.safeParse(sample.key_files).success, false);
  const sm = cfg.get('send_message')!;
  const smEn = localizeToolConfig('send_message', sm, 'en');
  assert.equal(smEn.inputSchema!.type.parse(undefined), 'notify', '기본값 그대로');
  assert.notEqual(smEn.inputSchema, sm.inputSchema, '새 shape(받은 것은 고치지 않는다)');
  assert.ok(HANGUL.test(sm.inputSchema!.type.description ?? ''), '툴 파일의 스키마는 한국어 그대로');
  assert.equal(smEn.inputSchema!.type.description, TOOL_TEXT_EN.send_message.args.type, '영어 마디 = 영어 표');
  // 안쪽(배열 항목의 칸)도 — 새 마디를 만들고 원래 마디의 def 를 고치지 않는다(툴 파일의 스키마 상수는 세션끼리 나눠 쓴다)
  type Inner = { _zod: { def: { element: { shape: Record<string, z.ZodType> } } } };
  const koInner = (fg.inputSchema!.key_files as unknown as Inner)._zod.def.element.shape;
  const enInner = (fgEn.inputSchema!.key_files as unknown as Inner)._zod.def.element.shape;
  assert.equal(koInner.path.description, 'repo 기준 상대 경로', '한국어 마디는 그대로');
  assert.equal(enInner.path.description, TOOL_TEXT_EN.set_feature_guide.args['key_files[].path']);
});

test('③b en 안내문 — 한국어 판과 같은 줄 짜임 · 주소 줄의 자리표는 인코딩하지 않는다', () => {
  const base = 'http://192.168.1.20:4001';
  const ko = serverInstructions(base);
  const restore = setHubLangForTest('en');
  const en = (() => {
    try {
      return serverInstructions(base);
    } finally {
      restore();
    }
  })();
  assert.equal(en.split('\n').length, ko.split('\n').length, '줄 수');
  assert.equal(en.split('\n')[2], '', '셋째 줄 = 빈 줄(머리 뒤)');
  assert.ok(en.includes(`  GET ${base}/agents/<your agent ID>/inbox`), en);
  assert.ok(ko.includes(`  GET ${base}/agents/<내 에이전트 ID>/inbox`), ko);
  assert.ok(en.includes(`GET ${base}/scripts`) && en.includes(`${base}/help/login`));
  assert.ok(!HANGUL.test(en), en);
});

/** 원문에서 코드 이름으로 보이는 것(test/i18n-exp/check.ts codeTokens 와 같은 규칙) */
function codeTokens(s: string): string[] {
  const out = new Set<string>();
  const add = (re: RegExp) => {
    for (const m of s.matchAll(re)) out.add(m[0]);
  };
  add(/[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*[A-Za-z0-9]/g);
  add(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g);
  add(/(?<![\w.])\/[A-Za-z][\w\-/:.{}]*/g);
  add(/#\d+/g);
  add(/\{[a-z]+\}/g);
  return [...out].sort();
}

test('③c 설명은 그 설명을 쥔 마디에서 바꾼다 — 감싼 겹 바깥에 얹지 않는다(안쪽 한국어가 남지 않는다 · 받은 스키마 그대로)', () => {
  // 지금 zod 는 바깥 겹의 설명이 안쪽 것을 같은 칸에 덮어 tools/list 로는 둘이 같아 보인다(③ 이 못 가른다) — 안쪽이 이기는 판이 오면 한국어가 샌다.
  const item = z.string().describe('항목');
  const shape = {
    a: z.string().describe('가').optional(),
    b: z.number().describe('나').default(3),
    c: z.array(item).describe('목록').optional(),
  };
  const out = relabelShape(shape, { a: 'English a', b: 'English b', c: 'English c', 'c[]': 'English item' }, 't');
  const desc = (s: z.ZodType) => z.globalRegistry.get(s)?.description;
  const inner = (s: z.ZodType) => (s as unknown as { _zod: { def: { innerType: z.ZodType } } })._zod.def.innerType;
  const element = (s: z.ZodType) => (s as unknown as { _zod: { def: { element: z.ZodType } } })._zod.def.element;
  assert.equal(desc(out.a), undefined, 'optional 겹에 새 설명을 얹었다');
  assert.equal(desc(inner(out.a)), 'English a');
  assert.equal(desc(out.b), undefined, 'default 겹에 새 설명을 얹었다');
  assert.equal(desc(inner(out.b)), 'English b');
  assert.equal(out.b.parse(undefined), 3, '기본값 그대로');
  assert.equal(desc(out.c), undefined);
  assert.equal(desc(inner(out.c)), 'English c');
  assert.equal(desc(element(inner(out.c))), 'English item');
  assert.equal(desc(inner(shape.a)), '가', '받은 스키마를 고쳤다');
  assert.equal(desc(item), '항목', '받은 스키마를 고쳤다(배열 항목)');
});

test('④ 영어 글 규칙 — 한글 0 · NFKC 그대로 · 빈 값 0 · 코드 이름 보존 · 줄 수 같음', async () => {
  const ko = await koToolText();
  const bad: string[] = [];
  let n = 0;
  for (const [name, row] of Object.entries(TOOL_TEXT_EN)) {
    const k = ko.tools[name];
    if (!k) continue; // ② 가 잡는다
    const pairs: [string, string | null, string | undefined][] = [
      ['description', k.description, row.description],
      ...(row.title !== undefined ? ([['title', k.title, row.title]] as [string, string | null, string][]) : []),
      ...Object.entries(row.args).map(([p, v]) => [`args[${p}]`, k.args[p] ?? null, v] as [string, string | null, string]),
    ];
    for (const [where, src, e] of pairs) {
      n++;
      const at = `${name}.${where}`;
      if (typeof e !== 'string' || !e.trim()) bad.push(`${at}: 빈 값`);
      else {
        if (HANGUL.test(e)) bad.push(`${at}: 한글`);
        if (e.normalize('NFKC') !== e) bad.push(`${at}: NFKC 로 바뀌는 글자 ${JSON.stringify([...new Set([...e].filter((c) => c.normalize('NFKC') !== c))].join(''))}`);
        if (src !== null) {
          const missing = codeTokens(src).filter((tok) => !e.includes(tok));
          if (missing.length) bad.push(`${at}: 코드 이름 빠짐 ${missing.join(' ')}`);
          if (src.split('\n').length !== e.split('\n').length) bad.push(`${at}: 줄 수 ${src.split('\n').length} → ${e.split('\n').length}`);
        }
      }
    }
  }
  assert.ok(n >= 400, `본 칸 ${n}`);
  assert.deepEqual(bad, []);
});

test('⑤ 지문 — en 은 설명 · 인자 설명이 달라 바뀐다(그 첫 기동에 알림) · 기동은 허브 언어의 manifest 로 잰다', () => {
  const ko = toolPrints(TOOL_MANIFEST);
  const en = toolPrints(toolManifestFor('en'));
  assert.equal(toolManifestFor('en'), toolManifestFor('en'), '언어마다 한 번 만든다');
  const d = diffTools(ko, en);
  assert.equal(d.added.length + d.removed.length, 0);
  assert.ok(d.params.length > 50, `인자 설명이 바뀐 툴 ${d.params.length}`);
  assert.ok(worthNotice(d), 'ko → en 첫 기동 = hub:tools 알림(문서에 적었다)');
  assert.ok(worthNotice(diffTools(en, ko)), 'en → ko 로 되돌린 첫 기동도 알림');
  assert.deepEqual(diffTools(ko, toolPrints(toolManifestFor('ko'))), { added: [], removed: [], params: [], described: [] });
  const index = readFileSync(join(ROOT, 'src', 'index.ts'), 'utf8');
  assert.match(index, /announceToolChanges\(\{ manifest: toolManifestFor\(hubLangSetting\(\)\.lang\), commit: BUILD\.commit \}\)/);
});

test('⑥ 기동 길 — 자식 프로세스에 HUB_LANG=en 이면 tools/list · 안내문이 영어(처음 읽어 고정)', () => {
  const script = [
    "import './test/setup-testdb';",
    "import { listTools } from './test/_i18n-tools';",
    "import { serverInstructions } from './src/mcp/instructions';",
    "import { hubLang } from './src/i18n/lang';",
    'void (async () => {',
    "  const lang = hubLang();",
    "  const instr = serverInstructions('http://192.168.1.20:4001');",
    "  const r = await listTools(lang, instr);",
    "  const sm = r.tools.find((x) => x.name === 'send_message');",
    // 한국어 manifest(정본 · REST /tools 의 한국어 · 지문의 바탕)는 HUB_LANG=en 이어도 한국어 원문 — 설명을 만드는 함수가 tr 을 써도(inKo)
    "  const { TOOL_MANIFEST } = await import('./src/tools/manifest');",
    "  const st = TOOL_MANIFEST.find((x) => x.name === 'set_report_status');",
    "  console.log(JSON.stringify({ lang, instr: r.instructions, desc: sm && sm.description, koStatus: st && st.description }));",
    '  process.exit(0);',
    '})();',
  ].join('\n');
  const run = (env: Record<string, string>) => {
    const out = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, ...env, NODE_TEST_CONTEXT: '' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    return JSON.parse(out.trim().split('\n').pop()!) as { lang: string; instr: string; desc: string; koStatus: string };
  };
  const en = run({ HUB_LANG: 'en' });
  assert.equal(en.lang, 'en');
  assert.match(en.koStatus, /draft\(초안 — 아직 고치는 중 — 인용하지 말 것\)/, '한국어 manifest 는 HUB_LANG=en 이어도 한국어 원문(등록 = inKo)');
  assert.ok(!/Draft/.test(en.koStatus), en.koStatus);
  assert.equal(en.desc, TOOL_TEXT_EN.send_message.description);
  assert.match(en.instr, /^MCP Agent Hub — a hub where agents exchange/);
  assert.ok(!HANGUL.test(en.instr), `영어 안내문에 한글: ${en.instr}`);
  // 없음 · 빈 값 = ko 는 같은 프로세스 안에서 본다(① · test/hub-lang.test.ts ① ② — 자식을 하나 더 띄우면 7초가 더 든다)
});

test('⑦ 툴 글은 허브의 시간대와 무관하다 — TZ 가 달라도 칸마다 같은 도장(12-02 CI 러너 = UTC 에서 read_messages 설명에 "지금 UTC+00:00" 이 들어가 영어 표가 낡음)', () => {
  // 툴 정의는 기동 때 한 번 만들어 고정된다(src/tools/CLAUDE.md) — 같은 프로세스에서 TZ 를 바꿔도 다시 안 만들어서 자식 둘로 잰다
  const script = [
    "import './test/setup-testdb';",
    "import { flatKo, koToolText, stampOf } from './test/_i18n-tools';",
    'void (async () => {',
    '  const f = flatKo(await koToolText());',
    '  console.log(JSON.stringify({ off: new Date().getTimezoneOffset(), s: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, stampOf(v)])) }));',
    '  process.exit(0);',
    '})();',
  ].join('\n');
  const run = (tz: string) => {
    const out = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, TZ: tz, NODE_TEST_CONTEXT: '' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    return JSON.parse(out.trim().split('\n').pop()!) as { off: number; s: Record<string, string> };
  };
  const [utc, seoul] = [run('UTC'), run('Asia/Seoul')];
  assert.deepEqual([utc.off, seoul.off], [0, -540], '시험 전제 — 자식의 시간대가 TZ 를 따른다');
  const differ = Object.keys({ ...utc.s, ...seoul.s }).filter((k) => utc.s[k] !== seoul.s[k]);
  assert.deepEqual(differ, [], '시간대마다 글이 다른 칸 — 지금 시각 · 오프셋을 툴 글에 넣지 않는다(값에 싣는다)');
});
