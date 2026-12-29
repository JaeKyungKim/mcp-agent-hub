// 리포트 템플릿 · 대분류(기획 리포트 #2785 hub-report-templates-plan 3판 · 05 절 ③ · src/reports/templates.ts · category-*.ts · drizzle/0049)
//   ① 절 맞추기 규칙 — 꼴(굵게 · 번호 · 기호 · 괄호) · 들어 있음 · 영어 낱말 머리 · 블록이 곧 절 · 깊이 · 한 제목이 여럿을 채움
//   ② 견본 넷의 절 짜임(#2768 · #2770 · #2771 · #2772 의 제목 그대로) = 자기 템플릿에선 빠짐 0 · 남의 템플릿에선 빠짐 있음(판별력)
//   ③ 카탈로그 — 목록은 작게(이름 · 대분류 · 한 줄) · 뼈대는 종류 하나씩 · 모르는 이름 거절 · 글 빠짐 0(ko · en)
//   ④ register_report — 템플릿 경고(목록 밖 = 받고 경고 + 일반) · 빠진 권장 절 · 템플릿 이어받기 · 일반은 경고 없음
//   ⑤ update_report_blocks — 이번 고침으로 빠진 권장 절만(바탕 판의 옛 빠짐은 되풀이하지 않는다)
//   ⑥ 목록 — category 칸 · 거르개(MCP · REST) · 모르는 대분류 거절 · 고른 줄이 템플릿 기본값을 이긴다 · SQL = 서비스(categoryOf)
//   ⑦ setReportCategory · 옛 문서 분류 넣기(말림 · 쓰기 · 멱등 · 못 읽음이면 쓰기 0 · 없는 문서 · 겹침 · 기본값과 같으면 줄을 만들지 않는다)
//   ⑧ 분류표 CSV 읽기 · 스크립트(--db 없으면 거절 · 말림 쓰기 0 · --apply)
//   ⑨ 사람이 대시보드에서 바꾸기(11-23 소유자 A안) — PUT /workspaces/:ws/reports/category · 모르는 대분류 400 · 리포트 · 워크스페이스 없음 404 ·
//      같은 값 = 쓰기 0 · 지우기(default) = 템플릿 기본값으로 · set_by user · via dashboard · 바뀐 때만 로그 한 줄(ip · ua) · REST 목록만 categoryChosen ·
//      MCP 툴 없음(로그인 없이 거절은 test/auth-gate.test.ts 가 표의 모든 세션 줄을 실제 요청으로 본다)
//   ⑩ 절 사전(12-03 소유자 "큰 뼈대인 템플릿만 독립 · 안의 요소는 공유") — 모든 권장 절 = 사전의 그 객체 · 같은 뜻 절을 같이 씀 · 이름만 템플릿마다 ·
//      변경 미리보기(change-preview)의 절차 = code 블록
// 돌연변이 = npm run mutate -- report-templates
import './setup-testdb';
import { TEST_DB_PATH, TEST_TMP_DIR } from './setup-testdb';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { FastifyInstance } from 'fastify';

import { sqlite } from '../src/db';
import { buildApiApp } from '../src/api/index';
import { registerRegisterAgent } from '../src/tools/register-agent';
import { registerRegisterReport, registerListReportTemplates, registerListReports } from '../src/tools/report';
import { registerUpdateReportBlocks } from '../src/tools/report-update';
import {
  REPORT_CATEGORIES,
  SECTION_RULES,
  TEMPLATE_RULES,
  categoryOfTemplate,
  enForm,
  headingsOf,
  koForm,
  missingSections,
  sectionPresent,
  templateRuleOf,
  templateText,
} from '../src/reports/templates';
import { REPORT_CATALOG, templateSkeleton } from '../src/reports/catalog';
import { BRIEF_LIMITS } from '../src/reports/schema';
import { categoryOf, importReportCategories, setReportCategory } from '../src/reports/category-store';
import { categoryFromText, parseCsv, readCategoryTable } from '../src/reports/category-import';
import { inKo, withLang } from '../src/i18n';
import { setLogSinksForTest } from '../src/util/log';
import { TOOL_ACCESS } from '../src/auth/access';
import { TOOL_MANIFEST } from '../src/tools/manifest';
import { makeToolHarness } from './helpers';

const { call } = makeToolHarness([registerRegisterAgent, registerRegisterReport, registerListReportTemplates, registerListReports, registerUpdateReportBlocks]);
const WS = 'rtpl';
const A = 'rtpl-p-a';
let app: FastifyInstance;

before(async () => {
  await call('register_agent', { workspace: WS, project: 'p', laptop: 'a' });
  app = await buildApiApp();
});
after(async () => {
  try {
    await app?.close();
    sqlite.close();
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  } catch {
    // best-effort
  }
});

const sec = (title: string, ...blocks: unknown[]) => ({ type: 'section', title, blocks: blocks.length ? blocks : [{ type: 'bullets', items: [{ text: 'x' }] }] });
const hero = { type: 'hero', title: '머리', stats: [{ value: '1', label: 'n' }] };
const conclusion = { type: 'conclusion', title: '한 줄로', body: ['끝'] };
const keys = (template: string, blocks: unknown[]) => missingSections(template, blocks).map((s) => s.key);

// 견본 넷의 절 짜임 — 허브 견본 리포트(초안 · 이 허브의 글)의 블록 종류 · 제목 그대로(본문은 짧게)
const SAMPLES: Record<string, unknown[]> = {
  'daily-report': [
    hero,
    sec('오늘 한 일'),
    sec('정한 것'),
    sec('사용자 결정'),
    sec('배포 대기열'),
    sec('새로 안 것'),
    sec('남은 것'),
    sec('다음'),
    conclusion,
  ],
  'daily-scrum': [
    hero,
    sec('지난 작업일(11-21) 결과'),
    sec('지난 인계 뒤 바뀐 것'),
    sec('오늘 할 일'),
    sec('기다리는 것'),
    sec('막힌 것', { type: 'callout', kind: 'warn', text: '없음' }),
    sec('사용자가 정할 것'),
    sec('순서 · 메모', { type: 'railPipeline', steps: [{ name: 'a' }] }),
    conclusion,
  ],
  'dev-plan': [hero, sec('배경과 목표 / 비목표'), sec('범위'), sec('실측 · 근거'), sec('정할 것'), sec('단계'), sec('위험'), sec('영향(툴 · 알림 · 배포)'), conclusion],
  // 변경 미리보기 = 소유자 견본 HTML(12-03)의 절 제목 그대로(자리 이름만 일반 말로) — 자리별 절은 이름이 자리라 code 블록으로 절차를 채운다
  'change-preview': [
    hero,
    sec('지금 안 되는 이유', { type: 'railPipeline', steps: [{ name: '노트북', tone: 'good' }, { name: '서버 방화벽', tone: 'danger' }] }),
    sec('정할 것'),
    sec('바꾼 뒤 누가 어디에 닿나'),
    sec('① 서버 — 방화벽 스크립트에 관리자 접속 추가', { type: 'code', subTitle: '걸리는 규칙 (한 줄)', content: 'x' }),
    sec('② 관리 페이지 — 표시만'),
    sec('③ 대상 PC — 현장에서 직접 (한 번)', { type: 'code', subTitle: '1 · SSH 서버 설치', content: 'x' }),
    sec('주의'),
    sec('작업과 반영 순서'),
    sec('이번에 하지 않는 것'),
  ],
  architecture: [
    hero,
    { type: 'defGrid', subTitle: '한눈에', items: [{ term: 'a', value: 'b' }] },
    sec('구성도', { type: 'mermaid', subTitle: '클라이언트 → 허브 PC', content: 'graph LR; a-->b' }),
    sec('구성 요소'),
    sec('흐름', { type: 'mermaid', subTitle: '메시지 쓰기 → 대시보드 갱신', content: 'sequenceDiagram\n a->>b: x' }),
    sec('설계 의도와 트레이드오프'),
    sec('한계'),
    sec('사용할 때 주의할 점'),
    sec('근거와 열린 질문'),
    conclusion,
  ],
};
// 새 데일리(brief 겉모양)의 절 이름 — 위 'daily-report' 는 일부러 옛 이름 그대로 둔다(옛 이름으로 써도 경고가 없어야 한다)
const DAILY = [
  hero,
  sec('확인할 일', { type: 'asks', items: [{ question: 'q', who: 'u' }] }),
  sec('오늘 한 일'),
  sec('문제와 조치'),
  sec('검증'),
  sec('결정 기록'),
  sec('다음 할 일'),
  sec('부록'),
];
const SPECIAL = ['daily-report', 'daily-scrum', 'dev-plan', 'architecture', 'change-preview'] as const;

describe('① 절 맞추기 규칙', () => {
  test('꼴 — 굵게 · 코드 · 번호 · 기호 · 괄호 · 빈칸 · 이모지를 빼고 소문자', () => {
    assert.equal(koForm('**01. 오늘 한 일** (11-21) ✅'), '01오늘한일1121');
    assert.equal(koForm('`순서` · 메모'), '순서메모');
    assert.equal(enForm('Done — Today!'), ' done today');
  });

  test('⭐ 들어 있으면 있다 — 날짜 · 괄호가 끼어도 · 합친 절은 둘 다 채운다', () => {
    const scrum = templateRuleOf('daily-scrum')!;
    const h = headingsOf([sec('지난 작업일(11-03 화) 한 것'), sec('기다리는 것 · 막힌 것'), sec('오늘 (11-17) 예상 작업')]);
    const present = scrum.sections.filter((s) => sectionPresent(s, h)).map((s) => s.key);
    assert.deepEqual(present, ['last_day', 'today', 'waiting', 'blocked']);
  });

  test('⭐ 영어는 낱말 머리에서 — 복수 · 꼬리는 되고 낱말 안쪽은 안 된다', () => {
    const daily = templateRuleOf('daily-report')!;
    const done = daily.sections.find((s) => s.key === 'done')!;
    const ud = daily.sections.find((s) => s.key === 'decided')!;
    assert.ok(sectionPresent(ud, headingsOf([sec('User decisions (verbatim)')])), '복수 꼬리');
    assert.ok(sectionPresent(done, headingsOf([sec('What we did')])));
    assert.ok(!sectionPresent(done, headingsOf([sec('Undone work')])), 'undone 안의 done 은 아니다');
    const ov = daily.sections.find((s) => s.key === 'overview')!;
    assert.ok(!sectionPresent(ov, headingsOf([sec('Unsummarized notes')])), 'unsummarized 안의 summary 는 아니다');
  });

  test('블록이 곧 절 — 한눈에 = hero · 맺음 = conclusion · 구성도 = mermaid(어디에 있든)', () => {
    assert.ok(!keys('dev-plan', [hero, conclusion]).includes('overview'));
    assert.ok(!keys('dev-plan', [hero, conclusion]).includes('closing'));
    assert.ok(keys('dev-plan', [sec('범위')]).includes('overview'), 'hero 없고 제목도 없으면 빠짐');
    assert.ok(!keys('architecture', [sec('x', { type: 'mermaid', content: 'graph LR; a-->b' })]).includes('diagram'), '절 안의 mermaid 도 센다');
  });

  test('제목 모음 — 깊이 무관 section 제목 · subTitle · conclusion 제목(hero 제목은 문서 제목이라 뺀다)', () => {
    const h = headingsOf([{ type: 'hero', title: '오늘 한 일' }, sec('바깥', sec('안쪽 범위', { type: 'table', subTitle: '위험 표', columns: ['a'], rows: [['1']] }))]);
    assert.deepEqual(h.ko.sort(), ['바깥', '안쪽범위', '위험표'].sort());
    assert.ok(h.types.has('table') && h.types.has('hero'));
  });

  test('일반 · 목록 밖 템플릿 = 빠짐 없음(권장 절이 없다)', () => {
    assert.deepEqual(keys('design-report', []), []);
    assert.deepEqual(keys('execution-plan', []), []);
    assert.deepEqual(keys('dev-plan', []), templateRuleOf('dev-plan')!.sections.map((s) => s.key), '빈 리포트 = 모두 빠짐(순서대로)');
  });

  test('daily — a section for days that have it is never missing; the old section names still count', () => {
    assert.deepEqual(keys('daily-report', []), ['overview', 'done', 'decided', 'next']);
    assert.deepEqual(keys('daily-report', DAILY), []);
    for (const old of ['정한 것', '사용자 결정 — 말 그대로', 'User decisions']) assert.deepEqual(keys('daily-report', [hero, sec('오늘 한 일'), sec(old), sec('다음')]), [], old);
  });
});

describe('② 견본 넷의 절 짜임', () => {
  for (const id of SPECIAL) {
    test(`⭐ ${id} — 자기 템플릿에선 빠짐 0 · 남의 템플릿에선 빠짐 있음`, () => {
      assert.deepEqual(keys(id, SAMPLES[id]), [], `${id} 견본이 자기 뼈대에서 경고를 받는다`);
      for (const other of SPECIAL.filter((t) => t !== id)) assert.ok(keys(other, SAMPLES[id]).length > 0, `${id} 견본이 ${other} 뼈대도 채운다 — 맞추기가 너무 느슨하다`);
    });
  }
});

describe('③ 카탈로그', () => {
  test('⭐ 목록은 작게 — 이름 · 대분류 · 한 줄만(뼈대 없음) · 대분류 다섯 · 전문 템플릿 다섯 + 일반', () => {
    const c = REPORT_CATALOG;
    assert.deepEqual(c.templates.map((t) => t.id), ['daily-report', 'daily-scrum', 'dev-plan', 'architecture', 'change-preview', 'design-report']);
    for (const t of c.templates) assert.deepEqual(Object.keys(t).sort(), ['category', 'description', 'id', 'title']);
    assert.deepEqual(c.templates.map((t) => t.category), ['report', 'report', 'plan', 'design', 'ops', 'general']);
    assert.deepEqual(c.categories.map((x) => x.id), [...REPORT_CATEGORIES]);
    assert.deepEqual(c.categories.map((x) => x.label), ['리포트', '기획서', '설계', '운영/안내', '일반']);
    assert.ok(JSON.stringify(c.templates, null, 2).length < 2_000, '목록이 커졌다 — 뼈대는 종류 하나씩');
  });

  test('⭐ 뼈대 — 권장 절(순서 · 기획 #2785 04 절 둘째 표) · 겉모양 · 모르는 이름 = template_not_found', async () => {
    const r = await call('list_report_templates', { template: 'dev-plan' });
    assert.equal(r.template.id, 'dev-plan');
    assert.equal(r.template.category, 'plan');
    assert.deepEqual(
      r.template.sections.map((s: { title: string }) => s.title),
      ['한눈에', '배경과 목표 / 비목표', '범위', '정할 것', '단계', '위험', '영향', '맺음'],
    );
    assert.deepEqual(r.template.look, { theme: 'dark', layout: 'full', themes: ['dark', 'paper', 'brief'] });
    assert.equal(r.samples, undefined, '뼈대 응답에 블록 카탈로그를 싣지 않는다');
    assert.equal(r.templates, undefined);
    const daily = (await call('list_report_templates', { template: 'daily-report' })).template;
    assert.deepEqual(
      daily.sections.map((s: { title: string; optional?: boolean }) => (s.optional ? `(${s.title})` : s.title)),
      ['한눈에', '(확인할 일)', '오늘 한 일', '(문제와 조치)', '(검증)', '결정 기록', '다음 할 일', '(부록)'],
    );
    assert.deepEqual(daily.look, { theme: 'brief', layout: 'full', themes: ['brief', 'dark'] });
    assert.ok(daily.sections.every((s: { hint?: string }) => s.hint) && daily.guide.length >= 3, 'what goes where, and how to write it');
    const lengths = daily.guide.find((g: string) => g.startsWith('길이'));
    for (const [what, max] of Object.entries(BRIEF_LIMITS)) assert.match(lengths, new RegExp(`(?<!\\d)${max}자`), `${what} — told before the writing, not only after it`);
    assert.ok(daily.rules.includes('optional') && !r.template.rules.includes('optional'));
    assert.equal(r.template.guide, undefined);
    const scrum = await call('list_report_templates', { template: 'daily-scrum' });
    assert.deepEqual(
      scrum.template.sections.map((s: { title: string }) => s.title),
      ['한눈에', '지난 작업일', '오늘 할 일', '기다리는 것', '막힌 것', '사용자가 정할 것', '순서 · 메모'],
    );
    const cp = await call('list_report_templates', { template: 'change-preview' });
    assert.equal(cp.template.category, 'ops');
    assert.deepEqual(
      cp.template.sections.map((s: { title: string }) => s.title),
      ['한눈에', '지금 상태 · 안 되는 이유', '정할 것', '바꾼 뒤', '절차', '주의', '누가 · 순서', '이번에 하지 않는 것'],
    );
    assert.deepEqual(cp.template.sections.find((s: { key: string }) => s.key === 'steps').counts_as, ['code']);
    const none = await call('list_report_templates', { template: 'nope' });
    assert.equal(none.error, 'template_not_found');
    assert.deepEqual(none.templates, TEMPLATE_RULES.map((t) => t.id));
    const whole = await call('list_report_templates', {});
    assert.ok(Array.isArray(whole.blocks) && Array.isArray(whole.samples), '인자 없이 = 예전처럼 블록 카탈로그까지');
  });

  test('작성 안내의 전문 템플릿 목록 = 권장 절이 있는 템플릿(표에서 만든다 · 일반은 빠짐)', () => {
    const a = REPORT_CATALOG.authoring;
    for (const t of TEMPLATE_RULES) assert.equal(a.includes(inKo(() => templateText(t.id)!.title)), t.sections.length > 0, t.id);
  });

  test('글 빠짐 0 — 템플릿마다 이름 · 한 줄 · 모든 절 이름(ko · en · key 로 떨어지지 않는다)', () => {
    for (const lang of ['ko', 'en'] as const) {
      withLang(lang, () => {
        for (const t of TEMPLATE_RULES) {
          const x = templateText(t.id);
          assert.ok(x && x.title && x.description, `${lang} ${t.id}`);
          for (const s of t.sections) assert.ok(x.sections[s.key]?.title && x.sections[s.key].title !== s.key, `${lang} ${t.id}.${s.key}`);
          const sk = templateSkeleton(t.id)!;
          assert.equal(sk.sections.length, t.sections.length);
          if (lang === 'en') assert.ok(!/[가-힣]/.test(JSON.stringify(sk)), `en 뼈대에 한글 — ${t.id}`);
        }
      });
    }
  });
});

describe('⑩ 절 사전 — 템플릿은 큰 뼈대(절 key 순서)만 · 절은 한 곳(12-03 소유자)', () => {
  test('⭐ 모든 템플릿의 권장 절 = 사전의 그 객체(템플릿 안에서 따로 적지 않는다)', () => {
    for (const t of TEMPLATE_RULES) {
      for (const s of t.sections) assert.equal(s, SECTION_RULES[s.key as keyof typeof SECTION_RULES], `${t.id}.${s.key} 가 사전 밖에서 따로 적혔다`);
    }
  });

  test('⭐ 같은 뜻은 한 절 — 정할 것 · 위험 · 단계 · 범위를 템플릿이 같이 쓴다 · 이름만 템플릿마다', () => {
    const users = (k: string) => TEMPLATE_RULES.filter((t) => t.sections.some((s) => s.key === k)).map((t) => t.id);
    assert.deepEqual(users('decisions'), ['daily-scrum', 'dev-plan', 'change-preview']);
    assert.deepEqual(users('risks'), ['dev-plan', 'change-preview']);
    assert.deepEqual(users('phases'), ['dev-plan', 'change-preview']);
    assert.deepEqual(users('scope'), ['dev-plan', 'change-preview']);
    const title = (id: string, k: string) => inKo(() => templateText(id)!.sections[k].title);
    assert.equal(title('daily-scrum', 'decisions'), '사용자가 정할 것');
    assert.equal(title('dev-plan', 'decisions'), '정할 것');
    assert.equal(title('change-preview', 'risks'), '주의');
    assert.equal(title('dev-plan', 'risks'), '위험');
    // 낱말은 합집합 — 스크럼의 옛 낱말(결정 대기) · 미리보기의 낱말(주의 · 하지 않는 것)이 다른 템플릿에서도 같은 절을 채운다
    assert.ok(!keys('daily-scrum', [sec('사용자 결정 대기')]).includes('decisions'));
    assert.ok(!keys('dev-plan', [sec('주의')]).includes('risks'));
    assert.ok(!keys('dev-plan', [sec('이번에 하지 않는 것')]).includes('scope'));
  });

  test('⭐ 절차 = code 블록(자리 이름 절) — 명령이 없으면 빠짐', () => {
    assert.ok(!keys('change-preview', [sec('③ 대상 PC', { type: 'code', content: 'x' })]).includes('steps'));
    assert.ok(keys('change-preview', [sec('③ 대상 PC')]).includes('steps'));
    assert.ok(!keys('change-preview', [sec('설치 절차')]).includes('steps'), '제목 낱말로도');
  });
});

describe('④ register_report — 템플릿 경고 · 이어받기', () => {
  const reg = (name: string | undefined, blocks: unknown[], template?: string) =>
    call('register_report', { workspace: WS, from_agent_id: A, title: `t ${name}`, blocks, ...(name ? { name } : {}), ...(template !== undefined ? { template } : {}) });
  const tplOf = (id: number) => (sqlite.prepare('SELECT template FROM reports WHERE id = ?').get(id) as { template: string }).template;
  const codes = (r: { warnings?: { code: string }[] }) => (r.warnings ?? []).map((w) => w.code);

  test('⭐ 빠진 권장 절 = missing_sections 하나(순서대로 key · 판은 그대로)', async () => {
    const r = await reg('d1', [hero, sec('오늘 한 일'), sec('다음')], 'daily-report');
    assert.ok(r.id, JSON.stringify(r));
    const w = r.warnings.find((x: { code: string }) => x.code === 'missing_sections');
    assert.deepEqual(w.missing, ['decided']);
    assert.equal(w.path, 'blocks');
    assert.match(w.message, /결정 기록/);
    assert.match(w.message, /list_report_templates\(template="daily-report"\)/);
    assert.equal(tplOf(r.id), 'daily-report');
  });

  test('look — a daily report takes the brief theme unless one is named; every other template stores what it was given', async () => {
    const metaOf = (id: number) => JSON.parse((sqlite.prepare('SELECT data FROM reports WHERE id = ?').get(id) as { data: string }).data).meta;
    const daily = (meta?: unknown) => call('register_report', { workspace: WS, title: 'd', blocks: DAILY, template: 'daily-report', name: 'look', ...(meta ? { meta } : {}) });
    const first = await daily();
    assert.deepEqual(metaOf(first.id), { theme: 'brief' });
    assert.deepEqual(metaOf((await daily({ tag: 't', layout: 'plain' })).id), { tag: 't', layout: 'plain', theme: 'brief' });
    assert.deepEqual(metaOf((await daily({ theme: 'dark' })).id), { theme: 'dark' }, 'a named theme stays');
    const inherited = await call('register_report', { workspace: WS, title: 'd', blocks: DAILY, name: 'look' });
    assert.deepEqual(metaOf(inherited.id), { theme: 'brief' }, 'the template of the version before counts');
    assert.equal(metaOf((await reg('look-plan', SAMPLES['dev-plan'], 'dev-plan')).id), null);
    assert.deepEqual(first.warnings, undefined);
    // the lengths of the look are told in the answer: of a new report, and of an update for what it changed
    const wordy = await call('register_report', { workspace: WS, title: '가'.repeat(41), blocks: DAILY, name: 'look' });
    assert.deepEqual(wordy.warnings.map((w: { code: string; path: string }) => [w.code, w.path]), [['long_text', 'title']]);
    const upd = (block: unknown, base_id: number) => call('update_report_blocks', { workspace: WS, from_agent_id: A, name: 'look', base_id, ops: [{ op: 'replace', i: 2, block }] });
    const longer = await upd(sec(`오늘 한 일 ${'가'.repeat(20)}`), wordy.id);
    assert.deepEqual(longer.warnings.map((w: { code: string; path: string }) => [w.code, w.path]), [['long_text', 'blocks[2].title']]);
  });

  test('견본처럼 다 있으면 경고 칸 자체가 없다(예전 응답 그대로)', async () => {
    const r = await reg('d2', SAMPLES['daily-report'], 'daily-report');
    assert.equal(r.warnings, undefined, JSON.stringify(r.warnings));
  });

  test('⭐ 목록 밖 템플릿 = 그대로 저장 · unknown_template 경고 · 대분류 일반(거절하지 않는다)', async () => {
    const r = await reg('x1', [hero], 'execution-plan');
    assert.ok(r.id, JSON.stringify(r));
    assert.equal(tplOf(r.id), 'execution-plan');
    assert.deepEqual(codes(r), ['unknown_template']);
    assert.equal(categoryOf(WS, 'x1'), 'general');
  });

  test('⭐ template 을 빼면 같은 name 의 직전 판 템플릿을 이어받는다(대분류가 조용히 일반으로 바뀌지 않게) · 처음이면 design-report', async () => {
    const one = await reg('p1', SAMPLES['dev-plan'], 'dev-plan');
    const two = await reg('p1', [hero, sec('범위')]);
    assert.equal(tplOf(two.id), 'dev-plan');
    assert.ok(codes(two).includes('missing_sections'), '이어받은 템플릿으로 검사한다');
    assert.ok(!codes(two).includes('unknown_template'));
    assert.equal(categoryOf(WS, 'p1'), 'plan');
    const three = await reg('p1', [hero], 'design-report');
    assert.equal(tplOf(three.id), 'design-report', '밝히면 바뀐다');
    assert.equal(categoryOf(WS, 'p1'), 'general');
    const fresh = await reg('p-new', [hero]);
    assert.equal(tplOf(fresh.id), 'design-report');
    const nameless = await reg(undefined, [hero]);
    assert.equal(tplOf(nameless.id), 'design-report');
    assert.ok(one.id < two.id);
  });

  test('옛 목록 밖 템플릿을 이어받으면 조용히(준 값이 아니다) · 일반은 경고 없음', async () => {
    await reg('x2', [hero], 'verification-report');
    const again = await reg('x2', [hero]);
    assert.equal(again.warnings, undefined, JSON.stringify(again.warnings));
    const gen = await reg('g1', [{ type: 'callout', kind: 'info', text: 'a' }], 'design-report');
    assert.equal(gen.warnings, undefined);
  });
});

describe('⑤ update_report_blocks — 이번 고침으로 빠진 권장 절만', () => {
  const upd = (name: string, base_id: number, ops: unknown[]) => call('update_report_blocks', { workspace: WS, from_agent_id: A, name, base_id, ops });

  test('⭐ 있던 권장 절을 빼면 missing_sections(그 절만) · 옛 빠짐은 되풀이하지 않는다', async () => {
    const blocks = SAMPLES['daily-report'].filter((b) => (b as { title?: string }).title !== '다음'); // 처음부터 next 가 빠진 판
    const base = await call('register_report', { workspace: WS, from_agent_id: A, name: 'u1', title: 'u', template: 'daily-report', blocks });
    assert.deepEqual(base.warnings.find((w: { code: string }) => w.code === 'missing_sections').missing, ['next']);
    // 다른 블록만 고침 — 옛 빠짐(next)은 다시 알리지 않는다
    const edit = await upd('u1', base.id, [{ op: 'replace', i: 1, block: sec('오늘 한 일', { type: 'bullets', items: [{ text: '고침' }] }) }]);
    assert.ok(edit.id, JSON.stringify(edit));
    assert.equal(edit.warnings, undefined, JSON.stringify(edit.warnings));
    // 오늘 한 일을 빼면 그것만
    const idx = blocks.findIndex((b) => (b as { title?: string }).title === '오늘 한 일');
    const cut = await upd('u1', edit.id, [{ op: 'remove', i: idx }]);
    assert.deepEqual(cut.warnings?.find((w: { code: string }) => w.code === 'missing_sections')?.missing, ['done'], JSON.stringify(cut));
    assert.match(cut.warnings[0].message, /이번 고침으로/);
  });
});

describe('⑥ 목록 — category 칸 · 거르개 · 고른 줄', () => {
  const listed = async (args: Record<string, unknown> = {}) => (await call('list_reports', { workspace: WS, include_hidden: true, limit: 500, ...args })).reports as { name: string; category: string }[];

  test('⭐ 각 행에 category(템플릿 기본값) · category 인자로 거른다 · 모르는 이름 = invalid_category', async () => {
    const rows = await listed();
    const by = Object.fromEntries(rows.filter((r) => r.name).map((r) => [r.name, r.category]));
    assert.equal(by.d1, 'report');
    assert.equal(by.x1, 'general', '목록 밖 템플릿 = 일반');
    assert.equal(by.g1, 'general');
    const plans = await listed({ category: 'report' });
    assert.ok(plans.length > 0 && plans.every((r) => r.category === 'report'));
    const bad = await call('list_reports', { workspace: WS, category: 'memo' });
    assert.equal(bad.error, 'invalid_category');
  });

  test('⭐ 고른 줄이 템플릿 기본값을 이긴다 — 새 판이 와도 그대로(문서 단위 · 상태처럼 풀리지 않는다)', async () => {
    const r = setReportCategory(WS, 'g1', 'ops', { id: 'import', via: 'import' });
    assert.ok(r.ok && r.changed && r.before === 'general');
    await call('register_report', { workspace: WS, from_agent_id: A, name: 'g1', title: 'v2', blocks: [{ type: 'callout', kind: 'info', text: 'b' }], template: 'daily-report' });
    assert.equal(categoryOf(WS, 'g1'), 'ops');
    assert.equal((await listed()).find((x) => x.name === 'g1')?.category, 'ops');
    assert.ok((await listed({ category: 'ops' })).some((x) => x.name === 'g1'));
  });

  test('⭐ REST — 같은 칸 · ?category= 거르개 · 모르는 이름 400 · GET /reports/templates(요청 언어)', async () => {
    const res = await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?hidden=include&limit=500` });
    assert.equal(res.statusCode, 200);
    const rows = res.json().data as { name: string; category: string }[];
    const mcp = await listed();
    const norm = (xs: { name: string; category: string }[]) => xs.map((x) => `${x.name}:${x.category}`).sort();
    assert.deepEqual(norm(rows), norm(mcp), 'REST 와 MCP 가 같은 대분류');
    const f = await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?hidden=include&category=ops,plan` });
    assert.ok(f.json().data.every((x: { category: string }) => x.category === 'ops' || x.category === 'plan'));
    assert.ok(f.json().data.length > 0);
    assert.equal((await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?category=memo` })).statusCode, 400);
    const ko = (await app.inject({ method: 'GET', url: '/reports/templates', headers: { 'accept-language': 'ko' } })).json();
    assert.deepEqual(ko.categories.map((c: { label: string }) => c.label), ['리포트', '기획서', '설계', '운영/안내', '일반']);
    assert.equal(ko.templates.length, TEMPLATE_RULES.length);
    const en = (await app.inject({ method: 'GET', url: '/reports/templates', headers: { 'accept-language': 'en' } })).json();
    assert.deepEqual(en.categories.map((c: { label: string }) => c.label), ['Report', 'Plan', 'Design', 'Ops/Guide', 'General']);
  });

  test('⭐ 목록 SQL = 서비스(categoryOf) — 줄 있음 · 없음 · 목록 밖 템플릿 · 이어받음', async () => {
    const rows = await listed();
    for (const r of rows.filter((x) => x.name)) assert.equal(r.category, categoryOf(WS, r.name), r.name);
    for (const t of TEMPLATE_RULES) assert.equal(categoryOfTemplate(t.id), t.category);
  });
});

describe('⑦ 대분류 쓰기 · 옛 문서 분류 넣기', () => {
  const rowsIn = () => (sqlite.prepare('SELECT COUNT(*) AS n FROM report_categories').get() as { n: number }).n;

  test('setReportCategory — 모르는 이름 · 없는 문서 거절(쓰기 0) · 같은 값이면 changed=false', () => {
    const n0 = rowsIn();
    const bad = setReportCategory(WS, 'g1', 'memo', { id: 'x', via: 'import' });
    assert.equal(bad.ok, false);
    assert.equal(!bad.ok && bad.code, 'category_invalid');
    const nf = setReportCategory(WS, 'no-such', 'plan', { id: 'x', via: 'import' });
    assert.equal(!nf.ok && nf.code, 'report_not_found');
    const same = setReportCategory(WS, 'g1', 'ops', { id: 'x', via: 'import' });
    assert.ok(same.ok && !same.changed);
    assert.equal(rowsIn(), n0);
  });

  const row = (line: number, name: string, raw: string, workspace = WS) => ({ line, workspace, name, raw, category: categoryFromText(raw) });

  test('⭐ 말림 = 쓰기 0 · 쓰기 = 한 번에 · 다시 넣으면 쓰기 0(멱등) · 기본값과 같으면 줄을 만들지 않는다', () => {
    const table = [row(1, 'd2', '설계'), row(2, 'p-new', '기획서'), row(3, 'x2', '일반'), row(4, 'g1', '운영/안내'), row(5, 'nope', '리포트'), row(6, 'd2', '리포트')];
    const n0 = rowsIn();
    const dry = importReportCategories(table, { apply: false });
    assert.equal(dry.applied, false);
    assert.equal(rowsIn(), n0, '말림이 썼다');
    assert.deepEqual(dry.counts, { set: 2, change: 0, same: 1, default: 1, not_found: 1, bad_category: 0, duplicate: 1 });
    assert.deepEqual(dry.byCategory, { design: 1, plan: 1 });
    assert.deepEqual(dry.problems.map((p) => p.outcome), ['not_found', 'duplicate']);
    const wet = importReportCategories(table, { apply: true });
    assert.equal(wet.applied, true);
    assert.equal(rowsIn(), n0 + 2);
    assert.equal(categoryOf(WS, 'd2'), 'design');
    assert.equal(categoryOf(WS, 'p-new'), 'plan');
    const set = sqlite.prepare("SELECT set_by AS b, set_via AS v FROM report_categories WHERE workspace_id = ? AND name = 'd2'").get(WS) as { b: string; v: string };
    assert.deepEqual(set, { b: 'import', v: 'import' });
    assert.equal(sqlite.prepare("SELECT 1 FROM report_categories WHERE workspace_id = ? AND name = 'x2'").get(WS), undefined, '기본값(일반)과 같은 줄은 만들지 않는다');
    const again = importReportCategories(table, { apply: true });
    assert.equal(again.counts.set + again.counts.change, 0, '멱등이 아니다');
    assert.equal(rowsIn(), n0 + 2);
    // 고른 값을 바꾸는 표 = change
    const ch = importReportCategories([row(1, 'd2', 'report')], { apply: true });
    assert.equal(ch.counts.change, 1);
    assert.equal(categoryOf(WS, 'd2'), 'report');
  });

  test('⭐ 못 읽은 대분류가 하나라도 있으면 --apply 여도 쓰기 0', () => {
    const n0 = rowsIn();
    const r = importReportCategories([row(1, 'd1', '기획서'), row(2, 'g1', '메모장')], { apply: true });
    assert.equal(r.applied, false);
    assert.equal(r.counts.bad_category, 1);
    assert.equal(r.problems[0].raw, '메모장');
    assert.equal(rowsIn(), n0);
    assert.equal(categoryOf(WS, 'd1'), 'report');
  });
});

describe('⑧ 분류표 CSV · 스크립트', () => {
  test('CSV — BOM · 따옴표 칸(쉼표 · "" · 줄바꿈) · CRLF · 빈 줄', () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n"multi\nline",z\n');
    assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', 'z']]);
  });

  test('⭐ 표 — "고칠 대분류" 가 차 있으면 이긴다 · 영어 머리 · 이름 빈 줄은 센다 · 머리가 모자라면 거절', () => {
    const t = readCategoryTable(
      ['"대분류(어림)","종류(어림)","확신","무엇으로 정함","고칠 대분류","고칠 종류","워크스페이스","이름"', '"리포트","데일리 리포트","높음","이름","기획서","","w","a"', '"설계","","중간","eyebrow","","","w","b"', '"일반","","검토","","","","w",""'].join('\r\n'),
    );
    assert.ok(t.ok);
    assert.deepEqual(t.ok && t.rows.map((r) => [r.name, r.category]), [['a', 'plan'], ['b', 'design']]);
    assert.equal(t.ok && t.skippedNoName, 1);
    const en = readCategoryTable('workspace,name,category\nw,a,ops/guide\n');
    assert.deepEqual(en.ok && en.rows.map((r) => r.category), ['ops']);
    const lack = readCategoryTable('이름,대분류\nx,리포트\n');
    assert.equal(lack.ok, false);
    assert.match(!lack.ok ? lack.error : '', /워크스페이스/);
  });

  test('대분류 글 — 한국어 · 영어 · id · 빈칸 · 가운뎃점 차이', () => {
    assert.equal(categoryFromText(' 운영 · 안내 '), 'ops');
    assert.equal(categoryFromText('Plan'), 'plan');
    assert.equal(categoryFromText('general'), 'general');
    assert.equal(categoryFromText('기획서'), 'plan');
    assert.equal(categoryFromText(''), null);
    assert.equal(categoryFromText('메모'), null);
  });

  const script = (args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', join(process.cwd(), 'scripts', 'import-report-categories.ts'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, DB_PATH: '' },
      timeout: 60_000,
    });

  test('⭐ 스크립트 — --db 없으면 거절(2) · 말림은 쓰기 0 · --apply 로 쓴다', () => {
    const csv = join(TEST_TMP_DIR, 'cats.csv');
    writeFileSync(csv, `워크스페이스,이름,대분류(어림),고칠 대분류\n${WS},x1,일반,설계\n`, 'utf8');
    const noDb = script([csv]);
    assert.equal(noDb.status, 2, noDb.stderr);
    assert.match(noDb.stderr, /--db/);
    const missingDb = script(['--db', join(TEST_TMP_DIR, 'nope.db'), csv]);
    assert.equal(missingDb.status, 2, '없는 DB 파일을 열지 않는다(빈 DB 를 만들지 않게)');
    assert.ok(!existsSync(join(TEST_TMP_DIR, 'nope.db')), '없는 DB 파일을 열어 빈 DB 를 만들었다');
    const dry = script(['--db', TEST_DB_PATH, csv]);
    assert.equal(dry.status, 0, dry.stderr + dry.stdout);
    assert.match(dry.stdout, /말림/);
    assert.match(dry.stdout, /새로 1/);
    assert.equal(categoryOf(WS, 'x1'), 'general', '말림이 썼다');
    const wet = script(['--db', TEST_DB_PATH, csv, '--apply']);
    assert.equal(wet.status, 0, wet.stderr + wet.stdout);
    assert.equal(categoryOf(WS, 'x1'), 'design');
    const again = script(['--db', TEST_DB_PATH, csv, '--apply']);
    assert.match(again.stdout, /새로 0 · 바꿈 0/);
  });

  test('한국어 굳힘(inKo) — 카탈로그 상수가 한국어', () => {
    assert.equal(inKo(() => templateText('daily-report')!.title), '데일리 리포트');
  });
});

describe('⑨ 사람이 대시보드에서 바꾸기(PUT /workspaces/:ws/reports/category · 11-23 소유자 A안)', () => {
  const lines: string[] = [];
  let restore: () => void = () => {};
  before(() => {
    restore = setLogSinksForTest({ out: (l) => lines.push(l), err: (l) => lines.push(l) });
  });
  after(() => restore());
  const put = (payload: unknown, ws = WS) =>
    app.inject({ method: 'PUT', url: `/workspaces/${ws}/reports/category`, payload: payload as object, remoteAddress: '192.168.1.20', headers: { 'user-agent': 'Mozilla/5.0 t' } });
  const gen = () => (sqlite.prepare("SELECT gen FROM write_gen WHERE name = 'report_categories'").get() as { gen: number }).gen;
  const rowOf = (name: string) =>
    sqlite.prepare('SELECT category, set_by AS b, set_via AS v FROM report_categories WHERE workspace_id = ? AND name = ?').get(WS, name) as
      | { category: string; b: string; v: string }
      | undefined;
  const catLines = () => lines.filter((l) => l.includes('[Reports] category:'));

  test('⭐ 고르기 — 200 · 줄(set_by user · via dashboard) · 바뀐 때만 로그 한 줄(ip · ua) · 감시 표 gen 이 오른다', async () => {
    lines.length = 0;
    const g0 = gen();
    const r = await put({ name: 'd1', category: 'plan' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { ok: true, changed: true, workspace: WS, name: 'd1', before: 'report', category: 'plan', chosen: true });
    assert.deepEqual(rowOf('d1'), { category: 'plan', b: 'user', v: 'dashboard' });
    assert.ok(gen() > g0, '감시 표가 안 셌다 — 대시보드가 안 깨어난다');
    assert.equal(catLines().length, 1);
    assert.match(catLines()[0], /\[Reports\] category: rtpl\/d1 report -> plan \(dashboard, ip=192\.168\.1\.20, ua=Mozilla\/5\.0 t\)$/);
    assert.equal(categoryOf(WS, 'd1'), 'plan');
  });

  test('⭐ 같은 값이면 쓰기 0(gen 그대로) · 로그 없음 · changed=false', async () => {
    lines.length = 0;
    const g0 = gen();
    const r = await put({ name: 'd1', category: 'plan' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().changed, false);
    assert.equal(gen(), g0, '같은 값인데 썼다');
    assert.equal(catLines().length, 0);
  });

  test('⭐ 지우기(category = 표의 clear) — 줄을 지워 템플릿 기본값으로 · 줄 없으면 쓰기 0', async () => {
    const clear = (await app.inject({ method: 'GET', url: '/reports/templates' })).json().clear;
    assert.equal(clear, 'default');
    lines.length = 0;
    const r = await put({ name: 'd1', category: clear });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { ok: true, changed: true, workspace: WS, name: 'd1', before: 'plan', category: 'report', chosen: false });
    assert.equal(rowOf('d1'), undefined, '지우기가 줄을 남겼다');
    assert.equal(categoryOf(WS, 'd1'), 'report', '템플릿 기본값으로 돌아가지 않았다');
    assert.match(catLines()[0], /rtpl\/d1 plan -> report \(template default\) \(dashboard, /);
    const g0 = gen();
    const again = await put({ name: 'd1', category: clear });
    assert.equal(again.json().changed, false);
    assert.equal(gen(), g0);
  });

  test('⭐ 거절은 쓰기 0 — 모르는 대분류 400 · 빈 칸 400 · 리포트 없음 404 · 워크스페이스 없음 404', async () => {
    const g0 = gen();
    const bad = await put({ name: 'd1', category: 'memo' });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.json().code, 'category_invalid');
    assert.equal((await put({ name: 'd1' })).statusCode, 400);
    assert.equal((await put({ category: 'plan' })).statusCode, 400);
    assert.equal((await put({ name: '  ', category: 'plan' })).statusCode, 400);
    const nf = await put({ name: 'no-such', category: 'plan' });
    assert.equal(nf.statusCode, 404);
    assert.equal(nf.json().code, 'report_not_found');
    assert.equal((await put({ name: 'd1', category: 'plan' }, 'no-ws')).statusCode, 404);
    assert.equal(gen(), g0, '거절인데 썼다');
    assert.equal(categoryOf(WS, 'd1'), 'report');
  });

  test('⭐ REST 목록만 categoryChosen(1 · 0) · MCP list_reports 행엔 없다', async () => {
    await put({ name: 'p-new', category: 'design' });
    const rows = (await app.inject({ method: 'GET', url: `/workspaces/${WS}/reports?hidden=include&limit=500` })).json().data as { name: string; categoryChosen: number; category: string }[];
    const by = Object.fromEntries(rows.filter((r) => r.name).map((r) => [r.name, r]));
    assert.equal(by['p-new'].categoryChosen, 1);
    assert.equal(by['p-new'].category, 'design');
    assert.equal(by['d1'].categoryChosen, 0);
    const mcp = (await call('list_reports', { workspace: WS, include_hidden: true, limit: 500 })).reports as Record<string, unknown>[];
    assert.ok(mcp.length > 0 && mcp.every((r) => !('categoryChosen' in r)), 'MCP 응답에 화면용 칸이 실렸다');
  });

  test('⭐ 에이전트가 바꾸는 MCP 툴은 없다(B안 아님) — 툴 목록 · 접근 표에 대분류 쓰기 툴 0', () => {
    const tools = TOOL_MANIFEST.map((t) => t.name);
    assert.ok(tools.includes('list_reports'), '툴 목록을 못 읽었다');
    const reportCat = (n: string) => n.includes('report') && n.includes('categor'); // tech 대분류 툴(set_tech_category …)은 다른 기능
    assert.deepEqual(tools.filter(reportCat), []);
    assert.deepEqual(Object.keys(TOOL_ACCESS).filter(reportCat), []);
  });
});
