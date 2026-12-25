// 3차 코드 점검 묶음 I 아홉째 — 대시보드 새 판: 조각 불러오기 실패 안내(리포트 #2211 · 11-14 · 소유자 "묶음 I 에 더해").
//   빌드마다 조각 이름이 바뀌어(100 중 76) 옛 탭의 동적 import 가 index.html(200 text/html)을 받고 실패했다 · Mermaid 는 그것을 그림 글 오류처럼
//   원문으로 내려앉혔다(리포트 #2403). 판정 = hub-ui/src/frame/newBuild.ts isChunkLoadError · 알림 = 띠(NewBuildBand) · 진입 견주기(탭이 다시 보일 때).
//   시험 = hub-ui/test/frame-options.test.ts "⑥ 대시보드 새 판"(판정 · 한 번만 · 미리 싣기 · 진입 · 설치 · 배선) · "쌓는 순서".
//   손으로(JSX 라 이 실행기 밖): hub-ui/test/frame-view.test.tsx "대시보드 새 판 띠" · hub-ui/test/report-blocks-render.test.tsx §7(Mermaid 두 갈래).
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-newbuild
import type { MutationBundle } from './types';

const NB = 'hub-ui/src/frame/newBuild.ts';

export default {
  about: '3차 점검 묶음 I 아홉째 — 대시보드 새 판(조각 불러오기 실패 판정 · 한 번 알림 · 미리 싣기 · 진입 견주기 · 띠 · Mermaid 두 갈래 배선)',
  tests: ['hub-ui/test/frame-options.test.ts'],
  mutations: [
    {
      id: 'K1',
      name: 'Chrome 의 조각 실패 글을 모른다',
      edits: [{ file: NB, from: '  /Failed to fetch dynamically imported module/i,\n', to: '' }],
      expect: [/조각 불러오기 실패의 꼴/],
    },
    {
      id: 'K2',
      name: '글이 있는 오류는 다 조각 실패로(그림 글 오류도 "새 판")',
      edits: [{ file: NB, from: "  return m !== '' && CHUNK_ERROR_PATTERNS.some((p) => p.test(m));", to: "  return m !== '';" }],
      expect: [/아닌 오류는 안 잡는다/],
    },
    {
      id: 'K3',
      name: 'REST 의 fetch 실패(Failed to fetch)도 조각 실패로',
      edits: [{ file: NB, from: '  /Failed to fetch dynamically imported module/i,', to: '  /Failed to fetch/i,' }],
      expect: [/아닌 오류는 안 잡는다/],
    },
    {
      id: 'K4',
      name: '새 판을 볼 때마다 알린다(처음 본 곳을 덮는다)',
      edits: [{ file: NB, from: '  if (seen) return;\n', to: '' }],
      expect: [/처음 한 번만 알린다/],
    },
    {
      id: 'K5',
      name: 'catch 가 무슨 오류든 새 판으로(Mermaid 그림 글 오류가 "새 판" 안내로)',
      edits: [{ file: NB, from: '  if (!isChunkLoadError(e)) return false;\n', to: '' }],
      expect: [/noteChunkError/],
    },
    {
      id: 'K6',
      name: 'vite:preloadError 를 막는다(부른 쪽 catch 가 오류를 못 받아 제 자리의 글을 못 고른다)',
      edits: [{ file: NB, from: 'export function onPreloadError(ev: Event): void {\n', to: 'export function onPreloadError(ev: Event): void {\n  ev.preventDefault();\n' }],
      expect: [/vite:preloadError/],
    },
    {
      id: 'K7',
      name: '진입 스크립트를 /assets 밖에서도(개발 서버의 /@vite/client 를 진입으로)',
      edits: [{ file: NB, from: '    if (src && /\\/assets\\/[^/?#]+\\.js(?:[?#].*)?$/.test(src)) return src;', to: '    if (src) return src;' }],
      expect: [/진입 스크립트/],
    },
    {
      id: 'K8',
      name: '탭이 보일 때마다 index.html 을 묻는다(60초에 한 번까지가 빠짐)',
      edits: [{ file: NB, from: '    if (t - last < ENTRY_CHECK_MS) return;\n', to: '' }],
      expect: [/탭이 다시 보일 때 견주기/],
    },
    {
      id: 'K18',
      name: '계속 띄워 둔 탭은 새 판을 모른다(다시 보일 때만 견준다)',
      edits: [{ file: NB, from: 'const timer = win.setInterval(onVisible, ENTRY_TICK_MS);', to: 'const timer = 0;' }],
      expect: [/계속 보이는 동안 때마다/],
    },
    {
      id: 'K9',
      name: 'index.html 을 못 받으면(허브 PC 대시보드 서버 부재) 새 판이라 한다',
      edits: [{ file: NB, from: '    } catch {\n      return;\n    }', to: "    } catch {\n      markNewBuild('entry');\n      return;\n    }" }],
      expect: [/탭이 다시 보일 때 견주기/],
    },
    {
      id: 'K10',
      name: 'Mermaid 가 무슨 실패든 "불러오기 실패"로(옛 화면의 반대 — 그림 글 오류를 새 판이라 한다)',
      edits: [{ file: 'hub-ui/src/components/reports/blocks.tsx', from: "        const kind = noteChunkError(e, 'mermaid') ? 'load' : 'parse';", to: "        const kind = 'load';" }],
      expect: [/배선 — main\.tsx 가 그리기 전에/],
    },
    {
      id: 'K11',
      name: '코드 색 강조기 조각 실패를 안 알린다',
      edits: [
        {
          file: 'hub-ui/src/components/reports/blocks.tsx',
          from: "        noteChunkError(e, 'highlight'); // 조각을 못 불러옴 = 대시보드 새 판(띠 · frame/newBuild.ts) — 코드는 색 없이 그대로\n",
          to: '',
        },
      ],
      expect: [/배선 — main\.tsx 가 그리기 전에/],
    },
    {
      id: 'K12',
      name: '사전 조각 실패를 안 알린다(언어 단추가 아무 말 없이 안 바뀐다)',
      edits: [{ file: 'hub-ui/src/i18n/index.ts', from: "      noteChunkError(e, 'dict');\n", to: '' }],
      expect: [/배선 — main\.tsx 가 그리기 전에/],
    },
    {
      id: 'K13',
      name: 'main.tsx 가 감시를 안 건다(vite:preloadError · 진입 견주기 없음)',
      edits: [{ file: 'hub-ui/src/main.tsx', from: '\ninstallNewBuildWatch()\n', to: '\n' }],
      expect: [/배선 — main\.tsx 가 그리기 전에/],
    },
    {
      id: 'K14',
      name: '띠 단추를 채운 색으로(승인 대기 띠와 같이 뜨면 채운 단추가 둘)',
      edits: [
        {
          file: 'hub-ui/src/frame/NewBuildBand.tsx',
          from: '      <button type="button" className={`ml-auto ${NOTICE_OUTLINE}`} onClick={onReload}>',
          to: '      <button type="button" className={`ml-auto ${NOTICE_ACTION}`} onClick={onReload}>',
        },
      ],
      expect: [/띠 단추는 윤곽/],
    },
    {
      id: 'K15',
      name: 'App 이 띠를 안 그린다',
      edits: [{ file: 'hub-ui/src/App.tsx', from: '      <NewBuildBand />\n', to: '' }],
      expect: [/쌓는 순서/],
    },
    {
      id: 'K16',
      name: '로그인 화면이 띠를 안 그린다(로그인 전 언어 단추의 사전 조각 실패가 조용하다)',
      edits: [{ file: 'hub-ui/src/auth/AuthGate.tsx', from: '        <NewBuildBand />\n', to: '' }],
      expect: [/배선 — main\.tsx 가 그리기 전에/],
    },
  ],
} satisfies MutationBundle;
