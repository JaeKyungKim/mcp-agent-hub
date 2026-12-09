// 3차 코드 점검 묶음 I — 대시보드-7 로그인 화면은 관문 코드(login_required · https_required)의 401 일 때만(리포트 #2211 · 11-14).
//   옛 axios 처리는 401 이면 무엇이든 대시보드 전체를 로그인 화면으로 보냈다 — HUB_TOKEN 이 걸린 쓰기(기술 분류 · 가이드 repo · 쇼케이스 · 이미지)의
//   'unauthorized…' 401 도(라이브 HUB_TOKEN 꺼짐 · 잠복). 관문 코드 = 서버 src/auth/gate.ts · login.ts · oauth/dashboard.ts.
//   시험 = hub-ui/test/auth-client.test.ts "isLoginWall" · "관문 코드가 아닌 401".
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-auth401
import type { MutationBundle } from './types';

const CLIENT = 'hub-ui/src/auth/authClient.ts';

export default {
  about: '3차 점검 묶음 I 대시보드-7 — 401 + 관문 코드일 때만 로그인 화면(HUB_TOKEN 거절은 그 화면에)',
  tests: ['hub-ui/test/auth-client.test.ts'],
  mutations: [
    {
      id: 'A1',
      name: '401 이면 무엇이든 로그인 화면(옛 처리)',
      edits: [{ file: CLIENT, from: '    if (isLoginWall(e.response.status, e.response.data) && !SELF.some((s) => url.startsWith(s))) {', to: '    if (e.response.status === 401 && !SELF.some((s) => url.startsWith(s))) {' }],
      expect: [/관문 코드가 아닌 401/],
    },
    {
      id: 'A2',
      name: '관문 판정이 코드를 안 본다',
      edits: [{ file: CLIENT, from: "  return typeof code === 'string' && LOGIN_WALL_CODES.includes(code)", to: '  return true' }],
      expect: [/isLoginWall/, /관문 코드가 아닌 401/],
    },
    {
      id: 'A3',
      name: 'https_required 를 관문 코드에서 뺀다(LAN 평문 허브가 로그인 화면으로 안 간다)',
      edits: [{ file: CLIENT, from: "export const LOGIN_WALL_CODES: readonly string[] = ['login_required', 'https_required']", to: "export const LOGIN_WALL_CODES: readonly string[] = ['login_required']" }],
      expect: [/isLoginWall/, /관문 코드가 아닌 401/],
    },
    {
      id: 'A4',
      name: '403 관문 코드도 로그인 화면',
      edits: [{ file: CLIENT, from: '  if (status !== 401) return false\n', to: '  if (status !== 401 && status !== 403) return false\n' }],
      expect: [/isLoginWall/],
    },
  ],
} satisfies MutationBundle;
