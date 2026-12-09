// 공개 저장소의 첫 커밋 만들기(scripts/export-public.ts · 공개 계획 #3466 3단계 리허설)
// 지키는 것: (P) 자리 · 작성자 · 메시지 거절(종료 2 — 저장소 안 out · worktree ↔ 본 체크아웃 · 대소문자 · 이름 앞부분만 같은 옆 폴더 ·
//   비어 있지 않은 out · noreply 아닌 author · 한글 메시지) · (L) 공개 목록(범위 · 모드 · 이름 바꾸기 · 링크 — 쓰기 전에 멈춤) ·
//   (H) 위생(파일 · 커밋 메시지 — git init 전에 멈춤) · (W) 바이트 · 모드 그대로(바이너리 · CRLF 로 든 blob · 실행 비트 · committer) ·
//   (V · C) 대조(blob sha · 모드 · 빠짐 · 남음 · 빼는 자리(CLAUDE.local.md · 루트 밖 CLAUDE.md 따로) · 이름 바꾸기 바이트 · 루트 CLAUDE.md
//   그대로 · 커밋 하나 · 부모 · author · committer) · (B) cat-file 읽기 ·
//   (X) CLI 종료 코드
// ⚠️ P5(대소문자)는 대소문자를 안 가리는 OS(Windows · macOS)에서만 잡힌다 — 이 실행기는 로컬에서 돈다.
// 돌리기 = npm run mutate -- export-public
import type { MutationBundle } from './types';

const S = 'scripts/export-public.ts';

export default {
  about: '공개 저장소의 첫 커밋(커밋 객체에서 공개 트리 · 바이트 그대로 · 위생 · 새 저장소 커밋 하나 · 대조 · push 안 함)',
  tests: ['test/export-public.test.ts'],
  mutations: [
    // ─── (P) 입력 · 자리 거절 ───
    {
      id: 'P1',
      name: 'noreply 가 아닌 author 를 받는다',
      edits: [{ file: S, from: String.raw`  if (!/^[^@\s]+@users\.noreply\.github\.com$/i.test(m[2])) return`, to: "  if (m[2] === '') return" }],
      expect: [/^② /],
    },
    {
      id: 'P2',
      name: '비어 있지 않은 out 에 쓴다',
      edits: [{ file: S, from: '  if (readdirSync(out).length > 0) return', to: '  if (readdirSync(out).length < 0) return' }],
      expect: [/^② /],
    },
    {
      id: 'P3',
      name: '저장소 안 out 을 받는다',
      edits: [{ file: S, from: '  if (repoCheckouts.some((c) => isInside(out, c))) return', to: '  if (repoCheckouts.length < 0) return' }],
      expect: [/^② /],
    },
    {
      id: 'P4',
      name: 'worktree 목록을 안 본다(worktree 에서 돌리면 본 체크아웃 안에 만든다)',
      edits: [{ file: S, from: '  return [top, ...list];', to: '  return [top];' }],
      expect: [/^② /],
    },
    {
      id: 'P5',
      name: '대소문자를 안 가리는 OS 에서도 대소문자를 가린다',
      edits: [{ file: S, from: "const CASELESS = process.platform === 'win32' || process.platform === 'darwin';", to: 'const CASELESS = false;' }],
      expect: [/^⑤ /],
    },
    {
      id: 'P6',
      name: '이름 앞부분만 같은 옆 폴더를 안으로 본다',
      edits: [{ file: S, from: '  return c === p || c.startsWith(`${p}/`);', to: '  return c.startsWith(p);' }],
      expect: [/^⑤ /],
    },
    {
      id: 'P7',
      name: '한글 커밋 메시지를 받는다',
      edits: [{ file: S, from: String.raw`  if (/[ᄀ-ᇿ㄰-㆏가-힯]/.test(msg)) return`, to: "  if (msg === '') return" }],
      expect: [/^② /],
    },
    // ─── (L) 공개 목록 ───
    {
      id: 'L1',
      name: '공개 범위를 안 거른다(커밋의 모든 파일)',
      edits: [{ file: S, from: '    const pub = lsTree(top, commit).filter((e) => inPublicScope(e.path));', to: '    const pub = lsTree(top, commit);' }],
      expect: [/^③ /], // ① 도 빨개지지만 ① 은 내보내기 원본에서만 돈다(공개 저장소에선 건너뜀) — 두 꼴 모두에서 잡는 ③ 만 기대
    },
    {
      id: 'L2',
      name: '심볼릭 링크 · 하위 모듈 모드를 안 본다',
      edits: [{ file: S, from: "    .filter((e) => e.type !== 'blob' || !FILE_MODES.has(e.mode))", to: "    .filter((e) => e.type === '')" }],
      expect: [/^④ /, /^⑤ /],
    },
    {
      id: 'L3',
      name: '이름 바꾸기 문제(원본 없음 · 겹침)를 버린다',
      edits: [{ file: S, from: '    const { map, problems } = exportMap(pub.map((e) => e.path));', to: '    const { map } = exportMap(pub.map((e) => e.path));\n    const problems: string[] = [];' }],
      expect: [/^④ /],
    },
    {
      id: 'L4',
      name: '공개 목록 문제가 있어도 쓴다',
      edits: [{ file: S, from: "    if (problems.length) return stop('공개 목록 문제', problems,", to: "    if (problems.length < 0) return stop('공개 목록 문제', problems," }],
      expect: [/^④ /],
    },
    {
      id: 'L5',
      name: '공개 밖을 가리키는 .md 링크를 안 본다',
      edits: [{ file: S, from: '    if (links.length) return stop(', to: '    if (links.length < 0) return stop(' }],
      expect: [/^④ /],
    },
    // ─── (H) 위생 ───
    {
      id: 'H1',
      name: '쓴 파일의 위생 걸림을 안 본다',
      edits: [{ file: S, from: '    if (scan.hits.length || msgHits.length) {', to: '    if (msgHits.length) {' }],
      expect: [/^④ /],
    },
    {
      id: 'H2',
      name: '커밋 메시지에 위생을 안 건다',
      edits: [{ file: S, from: '    const msgHits = findLeaks(message, ctx);', to: "    const msgHits = findLeaks('', ctx);" }],
      expect: [/^④ /],
    },
    // ─── (W) 바이트 · 모드 그대로 ───
    {
      id: 'W1',
      name: 'blob 을 글로 바꿔 쓴다(바이너리가 깨진다)',
      edits: [{ file: S, from: '      writeFileSync(f, bytesOf(m.from));', to: "      writeFileSync(f, bytesOf(m.from).toString('utf8'));" }],
      expect: [/^③ /],
    },
    {
      id: 'W2',
      name: '객체를 필터를 거쳐 만든다(text=auto 가 CRLF 로 든 blob 을 바꾼다)',
      edits: [{ file: S, from: "'hash-object', '-w', '--no-filters', '--stdin-paths'", to: "'hash-object', '-w', '--stdin-paths'" }],
      expect: [/^③ /, /^⑥ /],
    },
    {
      id: 'W3',
      name: '인덱스에 원본 모드 대신 100644(실행 비트를 잃는다)',
      edits: [{ file: S, from: '    g([\'update-index\', \'-z\', \'--index-info\'], map.map((m, i) => `${byPath.get(m.from)!.mode} ${hashed[i]}', to: "    g(['update-index', '-z', '--index-info'], map.map((m, i) => `100644 ${hashed[i]}" }],
      expect: [/^③ /], // ① 도 빨개지지만 ① 은 내보내기 원본에서만 돈다(공개 저장소에선 건너뜀) — 두 꼴 모두에서 잡는 ③ 만 기대
    },
    {
      id: 'W4',
      name: 'committer 를 --author 로 정하지 않는다(이 PC 의 git 설정이 들어간다)',
      edits: [{ file: S, from: ', GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email };', to: ' };' }],
      expect: [/^③ /], // ① 도 빨개지지만 ① 은 내보내기 원본에서만 돈다(공개 저장소에선 건너뜀) — 두 꼴 모두에서 잡는 ③ 만 기대
    },
    // ─── (V) 대조 ───
    {
      id: 'V1',
      name: '대조가 blob sha 를 안 견준다',
      edits: [{ file: S, from: '      if (a.sha !== b.sha) problems.push(', to: "      if (a.sha === '') problems.push(" }],
      expect: [/^⑤ /],
    },
    {
      id: 'V2',
      name: '대조가 모드를 안 견준다',
      edits: [{ file: S, from: '      if (a.mode !== b.mode) problems.push(', to: "      if (a.mode === '') problems.push(" }],
      expect: [/^⑤ /],
    },
    {
      id: 'V3',
      name: '대조가 새 커밋에 빠진 파일을 모른다',
      edits: [{ file: S, from: '    else if (!b) problems.push(`${m.to} — 새 커밋에 없다(← ${m.from})`);', to: '    else if (!b) void m;' }],
      expect: [/^⑤ /],
    },
    {
      id: 'V4',
      name: '대조가 공개 목록에 없는 파일을 모른다',
      edits: [{ file: S, from: '  for (const e of dst) if (!want.has(e.path)) problems.push(', to: "  for (const e of dst) if (e.path === '') problems.push(" }],
      expect: [/^⑤ /],
    },
    {
      id: 'V5',
      name: '대조가 빼는 자리(CLAUDE.local.md · docs/claude · bridge · plugin · 루트 밖 CLAUDE.md)를 안 본다',
      edits: [{ file: S, from: '    if (n > 0) problems.push(`${re} — 새 커밋에', to: '    if (n < 0) problems.push(`${re} — 새 커밋에' }],
      expect: [/^⑤ /],
    },
    {
      id: 'V6',
      name: '대조가 이름 바꾸기 바이트(README.md) · 루트 CLAUDE.md 를 따로 안 본다',
      edits: [{ file: S, from: '    if (!a || !b || a.sha !== b.sha) problems.push(`${to} — ${from} 의 바이트가 아니다', to: "    if (from === '') problems.push(`${to} — ${from} 의 바이트가 아니다" }],
      expect: [/^⑤ /],
    },
    {
      id: 'V7',
      name: '대조가 CLAUDE.local.md(이 PC 운영 규칙)를 빼는 자리로 안 본다',
      edits: [{ file: S, from: String.raw`export const MUST_NOT: readonly RegExp[] = [/(^|\/)CLAUDE\.local\.md$/i, `, to: 'export const MUST_NOT: readonly RegExp[] = [' }],
      expect: [/^⑤ /],
    },
    {
      id: 'V8',
      name: '대조가 루트 CLAUDE.md(공개용 한 줄)가 원본 루트 그대로인지 안 본다',
      edits: [{ file: S, from: "Object.freeze({ 'README.md': 'README.en.md', 'CLAUDE.md': 'CLAUDE.md' });", to: "Object.freeze({ 'README.md': 'README.en.md' });" }],
      expect: [/^⑤ /],
    },
    {
      id: 'V9',
      name: '대조가 루트 밖 CLAUDE.md(폴더 노트)를 빼는 자리로 안 본다',
      edits: [{ file: S, from: String.raw`/^plugin\//i, /\/CLAUDE\.md$/i];`, to: String.raw`/^plugin\//i];` }],
      expect: [/^⑤ /],
    },
    // ─── (C) 커밋 ───
    {
      id: 'C1',
      name: '커밋 수를 안 본다',
      edits: [{ file: S, from: '  if (c.commits !== 1) problems.push(', to: '  if (c.commits < 0) problems.push(' }],
      expect: [/^⑤ /],
    },
    {
      id: 'C2',
      name: '부모가 있어도 모른다',
      edits: [{ file: S, from: '  if (c.parents.length > 0) problems.push(', to: '  if (c.parents.length < 0) problems.push(' }],
      expect: [/^⑤ /],
    },
    {
      id: 'C3',
      name: 'author 를 안 본다',
      edits: [{ file: S, from: '  if (c.author !== w) problems.push(', to: "  if (c.author === '') problems.push(" }],
      expect: [/^⑤ /],
    },
    {
      id: 'C4',
      name: 'committer 를 안 본다',
      edits: [{ file: S, from: '  if (c.committer !== w) problems.push(', to: "  if (c.committer === '') problems.push(" }],
      expect: [/^⑤ /],
    },
    // ─── (B) cat-file 읽기 · (X) CLI ───
    {
      id: 'B1',
      name: '잘린 cat-file 출력을 받는다',
      edits: [{ file: S, from: '    if (!Number.isSafeInteger(end) || end >= buf.length || buf[end] !== 0x0a) throw', to: '    if (!Number.isSafeInteger(end)) throw' }],
      expect: [/^⑤ /],
    },
    {
      id: 'X1',
      name: 'CLI 가 늘 종료 0',
      edits: [{ file: S, from: 'if (require.main === module) process.exit(main(process.argv.slice(2)));', to: 'if (require.main === module) process.exit(main(process.argv.slice(2)) && 0);' }],
      expect: [/^⑥ /],
    },
  ],
} satisfies MutationBundle;
