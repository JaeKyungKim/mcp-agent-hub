// 내보낼 목록 + 결과물 위생 게이트(ADR-005 #3170 ① ② · scripts/export-manifest.ts · scripts/hygiene-scan.ts)
// 지키는 것: (M) 공개 트리 = 범위 안 추적 파일만 · 꾸러미 소스 입력이 정의마다 있다 · 추적 입력은 공개 트리 안 · 빌드 결과 없음을 안다 ·
//   네이티브 닫힘이 OS · cpu · libc · ! 를 가린다 · 깔 때만 쓰는 것을 뺀다 · 안쪽 node_modules 먼저 · lock 에 없는 딸림 · dev · 깔렸나(판까지) ·
//   CLI 종료 코드 · 목록 · (P) 가지치기(11-25 소유자 "권고안으로"): 빌드 · 문서 · 시험 전용은 빼고 라이선스 · 바이너리는 남긴다 ·
//   안쪽 node_modules · 실행 파일 목록 · 입구(types 제외) · 라이선스 검사 · --scan
//   (G) 결과물 스캔이 실제로 파일을 읽는다(아래 폴더까지) · 같은 규칙(키 머리 · 이 PC 폴더) · 훑는 자리 자신 · 바이너리엔 이 PC 규칙만
//   (latin1 · utf16le 짝 · 홀 자리) · CLI 종료 코드(걸림 1 · 읽은 파일 0 = 2) · 출력에 값이 없다 · 추적 파일 게이트와 같은 훑기 길
//   (G3 = 두 게이트가 함께 빨강)
//   (R) the public repository: every tracked file is in the scope · README.md is in it · `public --check` · .md links resolve
//   (folders count · code spans do not) · the two READMEs link to each other · reader-facing paths (code spans included)
//   do not lead into the private notes
// ⚠️ 바꿀 글에 주소 · 경로 · 키 머리를 글자 그대로 넣지 않는다(이 파일도 공개 트리 안).
// 돌리기 = npm run mutate -- export-gate
import type { MutationBundle } from './types';

const M = 'scripts/export-manifest.ts';
const G = 'scripts/hygiene-scan.ts';
const TM = ['test/export-manifest.test.ts'];
const TG = ['test/hygiene-scan.test.ts'];

export default {
  about: '내보낼 목록(공개 트리 · 꾸러미 입력 · OS 별 네이티브) + 결과물 위생 게이트(아무 폴더 · 파일에 같은 규칙)',
  tests: ['test/export-manifest.test.ts', 'test/hygiene-scan.test.ts', 'test/tree-hygiene.test.ts'],
  mutations: [
    // ─── (M) 내보낼 목록 ───
    {
      id: 'M1',
      name: '공개 트리가 제외(폴더 CLAUDE.md · CLAUDE.local.md · docs · README · PDF)를 안 본다',
      edits: [{ file: M, from: '  PUBLIC_SCOPE.include.some((r) => r.test(file)) && !PUBLIC_SCOPE.exclude.some((r) => r.test(file));', to: '  PUBLIC_SCOPE.include.some((r) => r.test(file));' }],
      tests: TM,
      expect: [/^① /, /^⑥ /],
    },
    // ─── (R) public repository invariants — every tracked file in scope · README.md in scope · .md links · repository shape ───
    {
      id: 'R1',
      name: 'README.md 가 다시 공개 범위 밖이다(위생 게이트가 영어 README 를 안 본다)',
      edits: [{ file: M, from: '    /^CLAUDE\\.local\\.md$/,\n', to: '    /^CLAUDE\\.local\\.md$/,\n    /^README\\.md$/,\n' }],
      tests: [...TM, 'test/tree-hygiene.test.ts'],
      expect: [/^① /, /^⑥ /],
    },
    {
      id: 'R2',
      name: '공개 범위 밖 추적 파일(커밋한 비공개 노트)을 모른다',
      edits: [{ file: M, from: '  return tracked.filter((f) => !inPublicScope(f));', to: '  return tracked.filter((f) => f === "");' }],
      tests: TM,
      expect: [/^① /, /^⑥ /],
    },
    {
      id: 'R3',
      name: 'CLI public --check 가 아무것도 더 보지 않는다',
      edits: [{ file: M, from: '    if (check) {', to: '    if (check && files.length < 0) {' }],
      tests: TM,
      expect: [/^⑥ /],
    },
    {
      id: 'R4',
      name: '.md 링크가 공개 트리 밖을 가리켜도 모른다',
      edits: [{ file: M, from: '      if (!out.has(target) && !dirs.has(target)) problems.push(', to: '      if (target === "") problems.push(' }],
      tests: TM,
      expect: [/^⑥ /, /^⑩ /],
    },
    {
      id: 'R5',
      name: '폴더를 가리키는 .md 링크를 깨진 것으로 본다',
      edits: [{ file: M, from: '      if (!out.has(target) && !dirs.has(target)) problems.push(', to: '      if (!out.has(target)) problems.push(' }],
      tests: TM,
      expect: [/^⑩ /],
    },
    {
      id: 'R6',
      name: '코드 칸 안의 .md 링크까지 본다',
      edits: [{ file: M, from: '      .replace(/`[^`\\n]*`/g, \'\');', to: '      .replace(/^$/g, \'\');' }],
      tests: TM,
      expect: [/^⑩ /],
    },
    {
      id: 'R7',
      name: '한국어 README 의 언어 고리가 없는 파일을 가리킨다',
      edits: [{ file: 'README.ko.md', from: '[English](README.md) · **한국어**', to: '[English](README.en.md) · **한국어**' }],
      tests: TM,
      expect: [/^⑨ /, /^⑩ /],
    },
    {
      id: 'NR1',
      name: '노트 가리킴 검사가 코드 칸을 건너뛴다(링크 검사처럼) — REST.md 의 경로는 모두 코드 칸 안이다',
      edits: [{ file: M, from: "      lines = read(f).split('\\n');\n", to: "      lines = read(f).replace(/`[^`\\n]*`/g, '').split('\\n');\n" }],
      tests: TM,
      expect: [/^⑫ /],
    },
    {
      id: 'M2',
      name: '꾸러미 추적 입력이 공개 트리 밖이어도 모른다',
      edits: [{ file: M, from: '        if (!inPublicScope(f)) problems.push(', to: '        if (f === "") problems.push(' }],
      tests: TM,
      expect: [/^② /],
    },
    {
      id: 'M3',
      name: '정의에 맞는 추적 파일이 0 이어도 모른다',
      edits: [{ file: M, from: '      if (got.length === 0) problems.push(`${s.pattern} 에 맞는', to: '      if (got.length < 0) problems.push(`${s.pattern} 에 맞는' }],
      tests: TM,
      expect: [/^② /],
    },
    {
      id: 'M4',
      name: '빌드 결과(hub-ui/dist)가 없어도 모른다',
      edits: [{ file: M, from: '      if (got.length === 0) problems.push(`${s.dir}/ 가 없다', to: '      if (got.length < 0) problems.push(`${s.dir}/ 가 없다' }],
      tests: TM,
      expect: [/^② /, /^⑥ /],
    },
    {
      id: 'M5',
      name: '네이티브 닫힘이 OS 를 안 가린다(optional 을 모두 싣는다)',
      edits: [{ file: M, from: '      if (k && fits(lock.packages[k], target)) visit(key, d);', to: '      if (k) visit(key, d);' }],
      tests: TM,
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'M6',
      name: 'libc 를 안 본다(linux 에 musl 판까지)',
      edits: [{ file: M, from: 'allowed(p.os, t.os) && allowed(p.cpu, t.cpu) && allowed(p.libc, t.libc);', to: 'allowed(p.os, t.os) && allowed(p.cpu, t.cpu);' }],
      tests: TM,
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'M7',
      name: '`!os` 를 안 본다',
      edits: [{ file: M, from: '  if (list.includes(`!${v}`)) return false;\n', to: '  // (돌연변이) ! 안 봄\n' }],
      tests: TM,
      expect: [/^④ /],
    },
    {
      id: 'M8',
      name: '빌드 때만 쓰는 것(node-addon-api)을 안 뺀다',
      edits: [{ file: M, from: 'for (const d of Object.keys(p.dependencies ?? {})) if (!skip.includes(d)) visit(key, d);', to: 'for (const d of Object.keys(p.dependencies ?? {})) if (skip !== null) visit(key, d);' }],
      tests: TM,
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'M9',
      name: '안쪽 node_modules 를 안 보고 끌어올린 판만 찾는다',
      edits: [{ file: M, from: '  let base = from;', to: "  let base = from && '';" }],
      tests: TM,
      expect: [/^④ /],
    },
    {
      id: 'M10',
      name: 'lock 에 없는 딸림을 모른다',
      edits: [{ file: M, from: '    if (!key) {\n      problems.push(', to: '    if (!key) {\n      return;\n      problems.push(' }],
      tests: TM,
      expect: [/^④ /],
    },
    {
      id: 'M11',
      name: 'dev 꾸러미가 닫힘에 들어도 모른다',
      edits: [{ file: M, from: '    if (p.dev) problems.push(', to: '    if (p.dev === null) problems.push(' }],
      tests: TM,
      expect: [/^④ /],
    },
    {
      id: 'M12',
      name: 'node_modules 에 안 깔려 있어도 모른다',
      edits: [{ file: M, from: '    if (v !== n.version) out.push(', to: '    if (v === null) out.push(' }],
      tests: TM,
      expect: [/^⑤ /, /^⑥ /],
    },
    {
      id: 'M13',
      name: '다른 판이 깔려 있어도 모른다(있기만 보면)',
      edits: [{ file: M, from: '    if (v !== n.version) out.push(', to: '    if (v === undefined) out.push(' }],
      tests: TM,
      expect: [/^⑤ /],
    },
    {
      id: 'M14',
      name: 'CLI package 가 빠지거나 걸려도 0',
      edits: [{ file: M, from: '    return r.problems.length || hits ? 1 : 0;', to: '    return 0;' }],
      tests: TM,
      expect: [/^⑥ /],
    },
    {
      id: 'M15',
      name: 'CLI package 가 깔린 네이티브의 실을 파일을 안 찍는다',
      edits: [{ file: M, from: '      if (p) p.keep.forEach((f) => out(`${n.path}/${f}`));', to: '      if (p) void p;' }],
      tests: TM,
      expect: [/^⑥ /],
    },
    {
      id: 'M16',
      name: 'CLI --scan 을 안 건다',
      edits: [{ file: M, from: '    if (scan) {', to: '    if (scan && !scan) {' }],
      tests: TM,
      expect: [/^⑥ /],
    },
    {
      id: 'M17',
      name: 'better-sqlite3 의 설치 스크립트(node-gyp rebuild)를 허용한다',
      edits: [{ file: 'package.json', from: '"better-sqlite3": false', to: '"better-sqlite3": true' }],
      tests: TM,
      expect: [/^③ /],
    },
    // ─── (P) 네이티브 가지치기 ───
    {
      id: 'P1',
      name: '라이선스 · 고지를 꼭 남기지 않는다(문서 규칙에 LICENSE.md 가 빠진다)',
      edits: [{ file: M, from: '  { re: LICENSE_RE, why:', to: '  { re: /^$/, why:' }],
      tests: TM,
      expect: [/^⑦ /, /^⑧ /],
    },
    {
      id: 'P2',
      name: '네이티브 바이너리를 꼭 남기지 않는다(build/ 규칙에 .node 가 빠진다)',
      edits: [{ file: M, from: String.raw`  { re: /\.(node|dll|so(\.\d+)*|dylib)$/, why: '네이티브 바이너리' },`, to: "  { re: /^$/, why: '네이티브 바이너리' }," }],
      tests: TM,
      // ⑦ 고정물의 build/Release/addon.node 가 잡는다 — 실제 node_modules(⑧)는 13.x 부터 prebuilds/ 라 build/ 아래 .node 가 없다(12-09)
      expect: [/^⑦ /],
    },
    {
      id: 'P3',
      name: '가지치기를 안 한다(빼는 규칙을 안 본다)',
      edits: [{ file: M, from: '    else if (PRUNE_DROP.some((d) => d.re.test(f))) drop.push(f);', to: '    else if (PRUNE_DROP.length < 0) drop.push(f);' }],
      tests: TM,
      expect: [/^⑥ /, /^⑦ /, /^⑧ /],
    },
    {
      id: 'P4',
      name: '문서(README · .md)를 안 뺀다',
      edits: [{ file: M, from: String.raw`  { re: /\.(md|markdown)$|(^|\/)(README|CHANGELOG|HISTORY)(\.[^/]*)?$/i, why: '문서' },`, to: "  { re: /^$/, why: '문서' }," }],
      tests: TM,
      // ⑧(실제 node_modules)은 예전엔 bindings 의 README 걸림으로 같이 빨개졌다 — 꾸러미가 bindings 를 싣지 않으면서(D18 ③) 실은 문서에
      // 걸림이 없어 ⑧ 은 통과한다(11-26 · ADR-005 ③). 문서 규칙은 ⑥ · ⑦ 이 지킨다.
      expect: [/^⑥ /, /^⑦ /],
    },
    {
      id: 'P5',
      name: '안쪽 node_modules 를 꾸러미째 싣는다',
      edits: [{ file: M, from: '    if (NESTED.test(f) || otherPrebuild(f, target)) drop.push(f);', to: '    if ((NESTED.test(f) && f === "") || otherPrebuild(f, target)) drop.push(f);' }],
      tests: TM,
      expect: [/^⑦ /],
    },
    {
      id: 'P6',
      name: '실행 파일이 가지치기에 빠져도 모른다',
      edits: [{ file: M, from: '    else if (!hit.some((f) => kept.has(f))) out.push(', to: '    else if (hit.length < 0) out.push(' }],
      tests: TM,
      expect: [/^⑦ /],
    },
    {
      id: 'P7',
      name: '실행 파일 목록에 없는 꾸러미를 모른다',
      edits: [{ file: M, from: '  if (rows.length === 0) out.push(', to: '  if (rows.length < 0) out.push(' }],
      tests: TM,
      expect: [/^⑦ /],
    },
    {
      id: 'P8',
      name: '입구가 가지치기에 빠져도 모른다',
      edits: [{ file: M, from: '    if (f && !kept.has(f)) out.push(', to: '    if (f && f === "") out.push(' }],
      tests: TM,
      expect: [/^⑦ /],
    },
    {
      id: 'P9',
      name: '입구에서 types 조건을 안 뺀다(뺀 .d.ts 를 입구로 본다)',
      edits: [{ file: M, from: "    if (key === 'types') return;", to: "    if (key === '') return;" }],
      tests: TM,
      expect: [/^⑦ /, /^⑧ /],
    },
    {
      id: 'P10',
      name: '라이선스를 뺐는지 안 본다',
      edits: [{ file: M, from: '  for (const f of files) if (!kept.has(f) && !NESTED.test(f) && LICENSE_RE.test(f)) out.push(', to: '  for (const f of files) if (f === "" && LICENSE_RE.test(f)) out.push(' }],
      tests: TM,
      expect: [/^⑦ /],
    },
    // ─── (G) 결과물 위생 게이트 ───
    {
      id: 'G1',
      name: '결과물 스캔이 파일을 하나도 안 모은다',
      edits: [{ file: G, from: '      else if (st.isFile()) files.push(r);', to: '      else if (st.isFile()) void r;' }],
      tests: TG,
      expect: [/^① /, /^⑥ /],
    },
    {
      id: 'G2',
      name: '아래 폴더로 안 내려간다',
      edits: [{ file: G, from: '      else if (st.isDirectory()) walk(a, r);', to: '      else if (st.isDirectory()) void a;' }],
      tests: TG,
      expect: [/^① /, /^③ /],
    },
    {
      id: 'G3',
      name: '모든 파일을 바이너리로 보고 건너뛴다(두 게이트가 같은 훑기 길 — 함께 빨강)',
      edits: [{ file: G, from: '    if (buf.includes(0)) {', to: '    if (buf.length >= 0) {' }],
      tests: [...TG, 'test/tree-hygiene.test.ts'],
      expect: [/^① /, /^⭐ /],
    },
    {
      id: 'G4',
      name: '개인 키 머리 규칙을 끈다(규칙 정본 하나 — 결과물 게이트도 놓친다)',
      edits: [{ file: G, from: "    if (RE_PRIVATE_KEY.test(l)) hit('private-key');", to: '    void RE_PRIVATE_KEY;' }],
      tests: TG,
      expect: [/^① /, /^⑥ /],
    },
    {
      id: 'G5',
      name: '이 PC 폴더 규칙을 끈다(묶은 판 꼴을 놓친다)',
      edits: [{ file: G, from: "    if (dirs.some((r) => r.test(l))) hit('own-dir');", to: '    void dirs;' }],
      tests: TG,
      expect: [/^③ /],
    },
    {
      id: 'G6',
      name: '훑는 자리 자신을 이 PC 값에 안 더한다',
      edits: [{ file: G, from: 'realCtx(REPO_ROOT, readIfaces(), [base]);', to: 'realCtx(REPO_ROOT, readIfaces(), [base].slice(1));' }],
      tests: TG,
      expect: [/^⑤ /],
    },
    {
      id: 'G7',
      name: 'CLI 가 걸려도 0',
      edits: [{ file: G, from: '(값은 찍지 않는다 — 규칙은 scripts/hygiene-scan.ts 머리)`);\n  return 1;', to: '(값은 찍지 않는다 — 규칙은 scripts/hygiene-scan.ts 머리)`);\n  return 0;' }],
      tests: TG,
      expect: [/^⑥ /],
    },
    {
      id: 'G8',
      name: 'CLI 가 읽은 파일 0 을 깨끗으로 읽는다',
      edits: [{ file: G, from: '  if (r.read + r.binary === 0) return fail(', to: '  if (r.read + r.binary < 0) return fail(' }],
      tests: TG,
      expect: [/^⑥ /],
    },
    {
      id: 'G9',
      name: 'CLI 출력에 값(훑는 자리 절대 경로)을 싣는다',
      edits: [{ file: G, from: '  const summary = `훑음: 파일 ${r.files}', to: '  const summary = `${resolve(argv[0])} 훑음: 파일 ${r.files}' }],
      tests: TG,
      expect: [/^⑥ /],
    },
    {
      id: 'G10',
      name: '바이너리를 안 본다(이 PC 경로가 박힌 .node 를 실어 보낸다)',
      edits: [{ file: G, from: '      for (const rule of binaryLeaks(buf, ctx)) hits.push({ file, line: 0, rule });', to: '      void ctx;' }],
      tests: TG,
      expect: [/^④ /, /^⑥ /],
    },
    {
      id: 'G11',
      name: '바이너리를 latin1 로만 푼다(utf16le 넓은 글을 놓친다)',
      edits: [{ file: G, from: "  const views = [buf.toString('latin1'), buf.toString('utf16le'), buf.subarray(1).toString('utf16le')];", to: "  const views = [buf.toString('latin1')];" }],
      tests: TG,
      expect: [/^④ /, /^⑥ /],
    },
    {
      id: 'G12',
      name: 'utf16le 를 짝수 자리만 푼다(홀수 자리 넓은 글을 놓친다)',
      edits: [{ file: G, from: "  const views = [buf.toString('latin1'), buf.toString('utf16le'), buf.subarray(1).toString('utf16le')];", to: "  const views = [buf.toString('latin1'), buf.toString('utf16le')];" }],
      tests: TG,
      expect: [/^④ /],
    },
    {
      id: 'G13',
      name: '바이너리에 꼴 규칙까지 건다(남의 빌드 서버 경로 · 바이트 우연이 오탐)',
      edits: [{ file: G, from: 'if (BINARY_RULES.has(h.rule)) got.add(h.rule);', to: 'got.add(h.rule);' }],
      tests: TG,
      expect: [/^④ /],
    },
  ],
} satisfies MutationBundle;
