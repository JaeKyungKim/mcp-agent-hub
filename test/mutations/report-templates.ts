// 리포트 템플릿 · 대분류(11-23 · 기획 리포트 #2785 05 절 ③ · src/reports/templates.ts · lint.ts · catalog.ts · category-sql.ts · category-store.ts ·
//   category-import.ts · scripts/import-report-categories.ts · src/tools/report.ts · routes/reports.ts · change-token) —
//   시험 test/report-templates.test.ts(+ 감시 표 = test/change-token.test.ts · 화면 = hub-ui/test/report-category-view.test.ts).
// 지키는 것: 절 맞추기(꼴 · 들어 있음 · 영어 낱말 머리 · 블록이 곧 절 · 깊이 · subTitle) · 경고(빠진 절 · 목록 밖은 준 값만 · update 는 이번에 빠진 것만) ·
//   템플릿 이어받기 · 목록 칸 · 거르개(MCP · REST · 모르는 이름) · 고른 줄 › 템플릿 기본값 · 분류 넣기(말림 쓰기 0 · 못 읽음 쓰기 0 · 기본값과 같으면 줄 없음 ·
//   겹침) · 표 읽기(고칠 대분류) · 스크립트(--db · 없는 DB) · 감시 표 · 목록 크기 · 화면 칩 · 거르개 · 배지 ·
//   사람이 바꾸기(11-23 소유자 A안 — PUT 경로 · 세션 줄 · 지우기 · 같은 값 쓰기 0 · 거절 코드 · 바뀐 때만 로그 · set_by user · REST 만 categoryChosen ·
//   표의 clear · 화면 편집기(지우기 단추 · 다시 읽기 · 본문)) · 절 사전(12-03 — 템플릿은 사전의 절을 가리킨다 · 이름만 템플릿마다 ·
//   합친 낱말 · 절차 = code 블록 · 작성 안내의 전문 템플릿 목록은 표에서).
// 돌리기 = npm run mutate -- report-templates
import type { MutationBundle } from './types';

const T = 'src/reports/templates.ts';
const L = 'src/reports/lint.ts';
const C = 'src/reports/catalog.ts';
const SQL = 'src/reports/category-sql.ts';
const ST = 'src/reports/category-store.ts';
const IM = 'src/reports/category-import.ts';
const SCR = 'scripts/import-report-categories.ts';
const TOOL = 'src/tools/report.ts';
const REST = 'src/api/routes/reports.ts';
const CT = 'src/api/change-token.ts';
const UIV = 'hub-ui/src/components/reports/categoryView.ts';
const UIL = 'hub-ui/src/components/reports/ReportCardList.tsx';
const UIT = ['hub-ui/test/report-category-view.test.ts'];
const ACC = 'src/auth/access.ts';
const UIB = 'hub-ui/src/components/reports/CategoryBits.tsx';

export default {
  about: '리포트 템플릿 · 대분류 — 절 맞추기 · 경고 · 이어받기 · 목록 칸 · 거르개 · 고른 줄 · 분류 넣기 · 스크립트 · 감시 표 · 화면',
  tests: ['test/report-templates.test.ts'],
  mutations: [
    {
      id: 'RT1',
      name: '한국어 꼴이 기호 · 괄호를 남긴다(빈칸만 뺀다)',
      edits: [{ file: T, from: "  return s.normalize('NFKC').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, '');", to: "  return s.normalize('NFKC').toLowerCase().replace(/\\s+/gu, '');" }],
      expect: [/꼴 — 굵게/],
    },
    {
      id: 'RT2',
      name: '⭐ 들어 있음 대신 앞 낱말만(합친 절 · 날짜 낀 절이 경고를 부른다)',
      edits: [{ file: T, from: '  if (rule.ko.some((w) => h.ko.some((t) => t.includes(w)))) return true;', to: '  if (rule.ko.some((w) => h.ko.some((t) => t.startsWith(w)))) return true;' }],
      expect: [/들어 있으면 있다/],
    },
    {
      id: 'RT3',
      name: '⭐ 영어 꼴의 앞 빈칸(낱말 머리 경계)을 뺀다 — undone 이 done 을 채운다',
      edits: [{ file: T, from: "  return ` ${s.normalize('NFKC').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, ' ').trim()}`;", to: "  return s.normalize('NFKC').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, ' ').trim();" }],
      expect: [/영어는 낱말 머리에서/],
    },
    {
      id: 'RT4',
      name: '블록이 곧 절(hero · conclusion · mermaid)을 안 본다',
      edits: [{ file: T, from: '  if (rule.blocks?.some((t) => h.types.has(t))) return true;\n', to: '' }],
      expect: [/블록이 곧 절/],
    },
    {
      id: 'RT5',
      name: '절 안의 절(깊이)을 안 본다',
      edits: [{ file: T, from: "    if (o.type === 'section' && Array.isArray(o.blocks)) stack.push(...o.blocks);", to: '' }],
      expect: [/제목 모음/],
    },
    {
      id: 'RT6',
      name: '블록의 subTitle 을 제목으로 안 본다',
      edits: [{ file: T, from: "    if (typeof o.subTitle === 'string') titles.push(o.subTitle);", to: '' }],
      expect: [/제목 모음/],
    },
    {
      id: 'RT7',
      name: '⭐ 빠진 권장 절을 늘 빈 배열로(경고가 사라진다)',
      edits: [{ file: T, from: '  return rule.sections.filter((s) => !s.optional && !sectionPresent(s, h));', to: '  return rule.sections.filter((s) => !s.optional && !sectionPresent(s, h) && false);' }],
      expect: [/빠진 권장 절 = missing_sections/, /남의 템플릿에선 빠짐 있음/],
    },
    {
      id: 'RT8',
      name: '목록 밖 경고를 이어받은 옛 값에도 낸다(준 값만이어야)',
      edits: [{ file: L, from: '  if (t.given && !isKnownTemplate(t.id)) {', to: '  if (!isKnownTemplate(t.id)) {' }],
      expect: [/이어받으면 조용히/],
    },
    {
      id: 'RT9',
      name: '⭐ update 가 바탕 판의 옛 빠짐까지 되풀이한다',
      edits: [{ file: L, from: '  if (t.base) {\n    const before', to: '  if (false as boolean) {\n    const before' }],
      expect: [/옛 빠짐은 되풀이하지/],
    },
    {
      id: 'RT10',
      name: '⭐ template 을 빼면 직전 판 템플릿을 이어받지 않는다(대분류가 조용히 일반으로)',
      edits: [{ file: TOOL, from: '      const tpl = given ?? (reportName ? latestTemplateOf(workspace, reportName) : null) ?? DEFAULT_TEMPLATE;', to: '      const tpl = given ?? DEFAULT_TEMPLATE;' }],
      expect: [/직전 판 템플릿을 이어받는다/],
    },
    {
      id: 'RT11',
      name: '⭐ 목록 SQL 이 템플릿 기본값을 고른 줄보다 앞에 둔다',
      edits: [{ file: SQL, from: 'export const CATEGORY_SQL = `COALESCE(rc.category, ${TEMPLATE_CATEGORY_SQL})`;', to: 'export const CATEGORY_SQL = `COALESCE(${TEMPLATE_CATEGORY_SQL}, rc.category)`;' }],
      expect: [/고른 줄이 템플릿 기본값을 이긴다/, /목록 SQL = 서비스/],
    },
    {
      id: 'RT12',
      name: '목록 밖 템플릿의 대분류가 일반이 아니다(NULL)',
      edits: [{ file: SQL, from: ' ELSE ${lit(GENERAL_CATEGORY)} END`;', to: ' ELSE NULL END`;' }],
      expect: [/각 행에 category/],
    },
    {
      id: 'RT13',
      name: '대분류 거르개가 거르지 않는다',
      edits: [{ file: SQL, from: "  return ok.length ? `AND ${CATEGORY_SQL} IN (${ok.map(lit).join(', ')})` : 'AND 0';", to: "  return ok.length ? '' : 'AND 0';" }],
      expect: [/category 인자로 거른다/, /REST/],
    },
    {
      id: 'RT14',
      name: 'MCP list_reports 가 모르는 대분류를 거절하지 않는다(조용히 0건)',
      edits: [{ file: TOOL, from: "      if (badCat.length) return err('invalid_category',", to: "      if (badCat.length && false) return err('invalid_category'," }],
      expect: [/invalid_category/],
    },
    {
      id: 'RT15',
      name: 'REST 가 모르는 대분류에 400 을 주지 않는다',
      edits: [{ file: REST, from: '      if (badCat.length) {\n        reply.status(400);', to: '      if (badCat.length && false) {\n        reply.status(400);' }],
      expect: [/REST/],
    },
    {
      id: 'RT16',
      name: '⭐ 말림(apply 아님)이 쓴다',
      edits: [{ file: ST, from: "      if ((o === 'set' || o === 'change') && write) {", to: "      if (o === 'set' || o === 'change') {" }],
      expect: [/말림 = 쓰기 0/],
    },
    {
      id: 'RT17',
      name: '⭐ 못 읽은 대분류가 있어도 나머지를 쓴다',
      edits: [{ file: ST, from: '  if (rows.some((r) => !r.category)) return run(false); // 못 읽은 대분류 — 쓰지 않는다(applied=false)\n', to: '' }],
      expect: [/못 읽은 대분류가 하나라도/],
    },
    {
      id: 'RT18',
      name: '템플릿 기본값과 같은 대분류도 줄로 만든다(다음 판의 템플릿을 못 따라간다)',
      edits: [{ file: ST, from: "  return categoryOfTemplate(latest.template) === r.category ? 'default' : 'set';", to: "  return 'set';" }],
      expect: [/기본값과 같으면 줄을 만들지 않는다/],
    },
    {
      id: 'RT19',
      name: '표에 두 번 나온 문서를 겹침으로 안 본다',
      edits: [{ file: ST, from: "      let o: ImportOutcome = seen.has(key) ? 'duplicate' : planOne(r);", to: '      let o: ImportOutcome = planOne(r);' }],
      expect: [/말림 = 쓰기 0/],
    },
    {
      id: 'RT20',
      name: '⭐ "고칠 대분류" 를 안 본다(어림 값이 이긴다)',
      edits: [{ file: IM, from: "    const raw = fixed || (guess >= 0 ? (r[guess] ?? '').trim() : '');", to: "    const raw = (guess >= 0 ? (r[guess] ?? '').trim() : '') || fixed;" }],
      expect: [/고칠 대분류/],
    },
    {
      id: 'RT21',
      name: '⭐ 스크립트가 없는 DB 파일도 연다(빈 DB 가 생긴다)',
      edits: [{ file: SCR, from: 'if (!existsSync(dbPath)) usage(', to: 'if (false as boolean) usage(' }],
      expect: [/스크립트/],
    },
    {
      id: 'RT22',
      name: '목록이 뼈대(권장 절)까지 싣는다 — 카탈로그가 커진다',
      edits: [{ file: C, from: "    return { id: t.id, category: t.category, title: x?.title ?? t.id, description: x?.description ?? '' };", to: "    return { id: t.id, category: t.category, title: x?.title ?? t.id, description: x?.description ?? '', sections: t.sections };" }],
      expect: [/목록은 작게/],
    },
    {
      id: 'RT23',
      name: '⭐ 감시 표에서 report_categories 를 뺀다(분류를 넣어도 대시보드가 안 깨어난다)',
      edits: [{ file: CT, from: "  'report_categories',\n  // Kanban boards (drizzle/0051)", to: '  // Kanban boards (drizzle/0051)' }],
      tests: ['test/change-token.test.ts', ...UIT],
      expect: [/write_gen 트리거가 세는 표 = WATCHED_TABLES|이름이 서버와 같다/],
    },
    {
      id: 'RT24',
      name: '화면 칩이 숨김 상태 줄까지 센다',
      edits: [{ file: UIV, from: '    if (r.hidden) continue;\n', to: '' }],
      tests: UIT,
      expect: [/표 순서 · 수 = 숨김 상태 뺀 줄/],
    },
    {
      id: 'RT25',
      name: '⭐ 화면 목록 거르개에서 대분류를 뺀다',
      edits: [{ file: UIL, from: '      if (!matchesCategory(r, state.category)) return false;\n', to: '' }],
      tests: UIT,
      expect: [/거르개 · 칩 · 카드 배지/],
    },
    {
      id: 'RT26',
      name: '화면이 칸 없는 줄(옛 서버)을 일반으로 안 본다',
      edits: [{ file: UIV, from: "export const categoryOfRow = (r: { category?: string | null }): string => r.category || FALLBACK_CATEGORY;", to: "export const categoryOfRow = (r: { category?: string | null }): string => r.category ?? '';" }],
      tests: UIT,
      expect: [/하나뿐이면 칩 없음|matchesCategory/],
    },
    // ── 사람이 대시보드에서 바꾸기(11-23 소유자 A안)
    {
      id: 'RT27',
      name: '⭐ 대분류 PUT 을 세션 없이 연다(LAN 의 다른 브라우저가 로그인 없이 바꾼다)',
      edits: [{ file: ACC, from: "  'PUT /workspaces/:ws/reports/category': {\n    ...ms,", to: "  'PUT /workspaces/:ws/reports/category': {\n    ...pub," }],
      tests: ['test/auth-gate.test.ts'],
      expect: [/로그인 없이 리포트 확정|열린 목록/],
    },
    {
      id: 'RT28',
      name: '⭐ 지우기가 줄을 남긴다(템플릿 기본값으로 못 돌아간다)',
      edits: [{ file: ST, from: "    sqlite.prepare('DELETE FROM report_categories WHERE workspace_id = ? AND name = ?').run(ws, name);\n", to: '' }],
      expect: [/지우기\(category = 표의 clear\)/],
    },
    {
      id: 'RT29',
      name: '⭐ 같은 값이어도 쓴다(감시 표 gen · 기록이 헛되이 오른다)',
      edits: [{ file: ST, from: '  if (row && row.category === category) return { ok: true, changed: false, workspace: ws, name, before, category, chosen: true };\n', to: '' }],
      expect: [/같은 값이면 쓰기 0/],
    },
    {
      id: 'RT30',
      name: '거절 코드가 뒤바뀐다(리포트 없음 400 · 모르는 대분류 404)',
      edits: [{ file: REST, from: "      reply.status(r.code === 'report_not_found' ? 404 : 400);", to: "      reply.status(r.code === 'report_not_found' ? 400 : 404);" }],
      expect: [/거절은 쓰기 0/],
    },
    {
      id: 'RT31',
      name: '안 바뀌어도 로그를 찍는다',
      edits: [{ file: REST, from: '    if (r.changed) {\n      log(EV.reports.category,', to: '    if (true as boolean) {\n      log(EV.reports.category,' }],
      expect: [/같은 값이면 쓰기 0/],
    },
    {
      id: 'RT32',
      name: '대시보드가 고른 줄을 사람(user · dashboard)으로 남기지 않는다',
      edits: [{ file: REST, from: "    const r = setReportCategory(req.params.ws, name, category, { id: 'user', via: 'dashboard' });", to: "    const r = setReportCategory(req.params.ws, name, category, { id: 'import', via: 'import' });" }],
      expect: [/고르기 — 200/],
    },
    {
      id: 'RT33',
      name: '빈칸뿐인 name 을 400 으로 거절하지 않는다(다듬지 않는다)',
      edits: [{ file: REST, from: "    const name = typeof b.name === 'string' ? b.name.trim() : '';", to: "    const name = typeof b.name === 'string' ? b.name : '';" }],
      expect: [/거절은 쓰기 0/],
    },
    {
      id: 'RT34',
      name: '⭐ 화면용 칸(categoryChosen)이 MCP list_reports 에도 실린다',
      edits: [{ file: SQL, from: 'export const CATEGORY_COLS = `${CATEGORY_SQL} AS category`;', to: 'export const CATEGORY_COLS = `${CATEGORY_SQL} AS category, CASE WHEN rc.category IS NULL THEN 0 ELSE 1 END AS categoryChosen`;' }],
      expect: [/REST 목록만 categoryChosen/],
    },
    {
      id: 'RT35',
      name: '표(GET /reports/templates)에 지우기 값(clear)이 없다',
      edits: [{ file: REST, from: 'templates: templateList(), clear: CATEGORY_DEFAULT }));', to: 'templates: templateList() }));' }],
      tests: ['test/report-templates.test.ts', ...UIT],
      expect: [/지우기\(category = 표의 clear\)|이름이 서버와 같다 — PUT 경로/],
    },
    {
      id: 'RT36',
      name: '화면 편집기가 고른 줄이 없어도 "템플릿 기본값으로" 단추를 그린다',
      edits: [{ file: UIB, from: '        {chosen && clear && (', to: '        {clear && (' }],
      tests: UIT,
      expect: [/편집기 배선/],
    },
    {
      id: 'RT37',
      name: '⭐ 화면이 바꾼 뒤 목록을 다시 읽지 않는다(칩 · 배지가 늦게 맞는다)',
      edits: [{ file: UIL, from: '                      setEditingCat(null);\n                      reload();', to: '                      setEditingCat(null);' }],
      tests: UIT,
      expect: [/편집기 배선/],
    },
    {
      id: 'RT38',
      name: '화면이 지우기 값을 글자로 다시 짠다(서버 표의 clear 를 안 쓴다)',
      edits: [{ file: UIV, from: '  return catalog?.clear ? { name, category: catalog.clear } : null;', to: "  return { name, category: 'default' };" }],
      tests: UIT,
      expect: [/본문 · 지우기 값/],
    },
    // ── 절 사전 · 변경 미리보기(12-03 소유자 "큰 뼈대인 템플릿만 독립 · 안의 요소는 공유") ──
    {
      id: 'RT39',
      name: '⭐ 템플릿이 사전의 절을 가리키지 않고 따로 베껴 갖는다(같은 뜻이 두 벌)',
      edits: [{ file: T, from: 'keys.map((k) => SECTION_RULES[k]);', to: 'keys.map((k) => ({ ...SECTION_RULES[k] }));' }],
      expect: [/사전의 그 객체/],
    },
    {
      id: 'RT40',
      name: '⭐ 템플릿이 준 절 이름을 버린다(스크럼의 정할 것이 "사용자가 정할 것"이 아니게)',
      edits: [{ file: T, from: 'out[s.key] = { title: o?.title ?? base[s.key as SectionKey] ?? s.key,', to: 'out[s.key] = { title: base[s.key as SectionKey] ?? s.key,' }],
      expect: [/뼈대 — 권장 절/, /같은 뜻은 한 절/],
    },
    {
      id: 'RT41',
      name: '스크럼의 정할 것 이름 덮어쓰기를 뺀다',
      edits: [{ file: T, from: '          decisions: { title: tr`사용자가 정할 것` },\n', to: '' }],
      expect: [/뼈대 — 권장 절/],
    },
    {
      id: 'RT42',
      name: '⭐ 절차가 code 블록을 안 본다(자리 이름 절만 있는 미리보기가 절차 빠짐 경고)',
      edits: [{ file: T, from: "  steps: { blocks: ['code'], ko:", to: '  steps: { ko:' }],
      expect: [/절차 = code 블록/],
    },
    {
      id: 'RT43',
      name: '합친 낱말을 잃는다(위험 절이 미리보기의 "주의" 를 못 알아본다)',
      edits: [{ file: T, from: "  risks: { ko: ['위험', '리스크', '주의', '조심'],", to: "  risks: { ko: ['위험', '리스크', '조심']," }],
      expect: [/같은 뜻은 한 절/],
    },
    {
      id: 'RT44',
      name: '작성 안내의 전문 템플릿 목록에 일반까지 넣는다(표에서 거르지 않는다)',
      edits: [{ file: C, from: '  return TEMPLATE_RULES.filter((t) => t.sections.length > 0)', to: '  return TEMPLATE_RULES.filter((t) => t.id !== \'\')' }],
      expect: [/작성 안내의 전문 템플릿/],
    },
    {
      id: 'RT45',
      name: 'a day with nothing to ask is told that a section is missing',
      edits: [{ file: T, from: '!s.optional && !sectionPresent(s, h)', to: '!sectionPresent(s, h)' }],
      expect: [/a section for days that have it is never missing/],
    },
    {
      id: 'RT46',
      name: 'the look of the template replaces the theme the caller named',
      edits: [{ file: T, from: "if (theme === 'dark' || meta?.theme) return meta;", to: "if (theme === 'dark') return meta;" }],
      expect: [/takes the brief theme unless one is named/],
    },
    {
      id: 'RT47',
      name: 'a daily report is stored without its look',
      edits: [{ file: TOOL, from: 'const stored = metaWithLook(tpl, parsed.data.meta);', to: 'const stored = parsed.data.meta;' }],
      expect: [/takes the brief theme unless one is named/],
    },
    {
      id: 'RT48',
      name: 'the daily skeleton names another length than the check does',
      edits: [{ file: T, from: '머리 부제목 ${BRIEF_LIMITS.subtitle}자', to: '머리 부제목 200자' }],
      expect: [/뼈대 — 권장 절/],
    },
  ],
} satisfies MutationBundle;
