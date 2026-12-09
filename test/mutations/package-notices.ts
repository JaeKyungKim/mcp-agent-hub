// 설치 꾸러미의 의존성 고지(scripts/package/notices.ts · build-package.ts · 공개 1d · 리포트 #3466) — test/package-notices.test.ts
// 지키는 것: 묶기 입력 → 꾸러미 자리(가장 안쪽 · 스코프) · lock 의 dev 빼기 · 라이선스 · 소스 · 저자 칸 풀기(남의 이메일을 안 옮긴다) ·
//   라이선스 파일 고르기(코드 파일 아님 · 차례) · 멈춤(알 수 없음 · UNLICENSED) · 같은 이름@판 합치기 · 글에 라이선스 글 · 멈춤이면 안 쓴다 ·
//   빌드가 도장 전에 고지를 쓴다 · 파일 없는 알려진 꾸러미의 표준 전문(목록 · 라이선스 같음 · MIT 저작권 줄 · LGPL + GPL · 12-07) ·
//   파일이 일부만 덮는 꾸러미(AND 식의 빠진 몫 = 표준 전문 · 글 · OR 는 안 본다 · 12-08 리뷰 B1)
// 돌리기 = npm run mutate -- package-notices
import type { MutationBundle } from './types';

const N = 'scripts/package/notices.ts';
const B = 'scripts/build-package.ts';

export default {
  about: '설치 꾸러미의 의존성 고지(THIRD-PARTY-NOTICES.txt) — 무엇을 싣고 언제 멈추나',
  tests: ['test/package-notices.test.ts'],
  mutations: [
    {
      id: 'N1',
      name: '안쪽 node_modules 에서 바깥 꾸러미를 고른다(첫 마디)',
      edits: [{ file: N, from: 'for (let m = re.exec(p); m; m = re.exec(p)) last = m;', to: 'last = re.exec(p);' }],
      expect: [/^① /],
    },
    {
      id: 'N2',
      name: '스코프 꾸러미(@scope/name)를 한 마디로 자른다',
      edits: [{ file: N, from: 'const re = /(?:^|\\/)node_modules\\/((?:@[^/]+\\/)?[^/]+)/g;', to: 'const re = /(?:^|\\/)node_modules\\/([^/]+)/g;' }],
      expect: [/^① /],
    },
    {
      id: 'N3',
      name: 'lock 의 dev 의존성까지 싣는다',
      edits: [{ file: N, from: 'if (!k || v.dev || v.link) continue;', to: 'if (!k || v.link) continue;' }],
      expect: [/^② /, /^⑥ /],
    },
    {
      id: 'N4',
      name: '저자 칸의 이메일을 그대로 옮긴다',
      edits: [{ file: N, from: "if (typeof a === 'string') return a.replace(/\\s*<[^>]*>/g, '')", to: "if (typeof a === 'string') return a" }],
      expect: [/^③ /],
    },
    {
      id: 'N5',
      name: '소스 주소의 git+ 머리를 안 걷는다',
      edits: [{ file: N, from: "url = url.replace(/^git\\+/, '')", to: 'url = url' }],
      expect: [/^③ /],
    },
    {
      id: 'N6',
      name: '이름만 맞으면 코드 파일(license.js)도 라이선스 글로 싣는다',
      edits: [{ file: N, from: 'export const isLicenseFile = (f: string): boolean => LICENSE_FILE_RE.test(f) && !NOT_TEXT_RE.test(f);', to: 'export const isLicenseFile = (f: string): boolean => LICENSE_FILE_RE.test(f);' }],
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'N7',
      name: '라이선스 파일 차례를 안 본다(NOTICE 가 LICENSE 앞에 올 수 있다)',
      edits: [{ file: N, from: '.sort((a, b) => fileRank(a) - fileRank(b) || (a < b ? -1 : a > b ? 1 : 0));', to: '.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));' }],
      expect: [/^④ /],
    },
    {
      id: 'N8',
      name: '라이선스를 알 수 없어도(칸 · 파일 모두 없음) 멈추지 않는다',
      edits: [{ file: N, from: "else if (!license && texts.length === 0) problems.push(", to: 'else if (false) problems.push(' }],
      expect: [/^④ /, /^⑥ /],
    },
    {
      id: 'N9',
      name: 'UNLICENSED 를 받는다',
      edits: [{ file: N, from: 'if (/^UNLICEN[CS]ED$/i.test(license)) problems.push(', to: 'if (/^$x/.test(license)) problems.push(' }],
      expect: [/^④ /],
    },
    {
      id: 'N10',
      name: '같은 이름@판을 두 번 싣는다(쓰임을 안 합친다)',
      edits: [{ file: N, from: '      if (had) {\n', to: '      if (had && false) {\n' }],
      expect: [/^④ /],
    },
    {
      id: 'N11',
      name: '글에 라이선스 글을 안 넣는다(요약만)',
      edits: [{ file: N, from: '      lines.push(t.text);\n', to: '      void t;\n' }],
      expect: [/^⑤ /, /^⑥ /],
    },
    {
      id: 'N12',
      name: '멈춤이 있어도 파일을 쓴다',
      edits: [{ file: N, from: '  if (c.problems.length) return c;\n', to: '' }],
      expect: [/^⑥ /],
    },
    {
      id: 'N13',
      name: '빌드가 고지를 안 쓴다',
      edits: [
        {
          file: B,
          from: '    const notices = writeNoticesFile(dir, root, { serverInputs: b.inputs, natives: list.natives.map((n) => n.path), product: { name: pkg.name, version: pkg.version, commit } });\n',
          to: '    const notices = { warnings: [] as string[], problems: [] as string[], entries: [] as unknown[] };\n',
        },
      ],
      expect: [/^⑧ /],
    },
    {
      id: 'N14',
      name: '빌드가 고지 멈춤을 넘긴다',
      edits: [{ file: B, from: '    if (notices.problems.length) return fail(dir, name, notices.problems.map((p) => `고지: ${p}`));\n', to: '' }],
      expect: [/^⑧ /],
    },
    // ─── 12-07 파일 없는 꾸러미의 표준 전문(소유자 "표준 본문 붙이기") ───
    {
      id: 'N15',
      name: '알려진 꾸러미도 표준 전문 없이 경고만',
      edits: [{ file: N, from: 'if (texts.length === 0 && license && KNOWN_NO_LICENSE_FILE[name] === license) {', to: 'if (false) {' }],
      expect: [/^⑨ /],
    },
    {
      id: 'N16',
      name: 'package.json 라이선스가 목록과 달라도 표준 전문을 붙이려 한다',
      edits: [{ file: N, from: 'KNOWN_NO_LICENSE_FILE[name] === license) {', to: 'KNOWN_NO_LICENSE_FILE[name]) {' }],
      expect: [/^⑨ /],
    },
    {
      id: 'N17',
      name: 'MIT 틀의 저작권 줄을 안 채운다',
      edits: [{ file: N, from: "out.push({ file: f, text: text.replace('{{COPYRIGHT}}', author || `the ${name} authors`) });", to: 'out.push({ file: f, text });' }],
      expect: [/^⑨ /],
    },
    {
      id: 'N18',
      name: 'LGPL-3.0 에 GPL-3.0 전문을 안 붙인다',
      edits: [{ file: N, from: "'LGPL-3.0-or-later': ['LGPL-3.0.txt', 'GPL-3.0.txt'],", to: "'LGPL-3.0-or-later': ['LGPL-3.0.txt']," }],
      expect: [/^⑨ /],
    },
    // ─── 12-08 리뷰 B1 — 파일이 일부만 덮는 꾸러미(sharp Windows 판 = Apache 파일 + libvips LGPL DLL) ───
    {
      id: 'N19',
      name: 'AND 식의 빠진 몫을 안 본다(Windows 꾸러미에 LGPL 전문이 없다)',
      edits: [{ file: N, from: 'for (const part of texts.length ? (andParts(license) ?? []) : []) {', to: 'for (const part of [] as string[]) {' }],
      expect: [/^⑩ /, /^⑦ /],
    },
    {
      id: 'N20',
      name: '붙인 전문을 글에 안 쓴다(꾸러미 파일이 있으면 표준 전문을 건너뛴다)',
      edits: [{ file: N, from: '    if (e.texts.length && e.partial?.length) {', to: '    if (false) {' }],
      expect: [/^⑩ /],
    },
    {
      id: 'N21',
      name: '고르는 식(OR · 괄호)도 몫마다 본다',
      edits: [{ file: N, from: '  if (!/\\sAND\\s/i.test(s) || /[()]|\\sOR\\s|\\sWITH\\s/i.test(s)) return null;', to: '  if (!/\\sAND\\s/i.test(s)) return null;' }],
      expect: [/^⑩ /],
    },
    {
      id: 'N22',
      name: '꾸러미 파일이 그 몫을 담았어도 표준 전문을 붙인다(표지를 안 본다)',
      edits: [{ file: N, from: '        if (mark && texts.some((t) => mark.test(t.text))) continue;\n', to: '' }],
      expect: [/^⑩ /],
    },
  ],
} satisfies MutationBundle;
