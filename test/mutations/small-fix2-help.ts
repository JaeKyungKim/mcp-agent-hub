// 작은 고침 후속 ③(11-14 · 백로그 #2415 §08) — /help/login 1 절 데스크톱 채팅 줄이 대시보드 줄 이름을 옛 등록 이름 "MCP CLI Proxy" 로 적었다
//   (11-14 대시보드는 알아볼 이름 "mcp-remote 다리(데스크톱 앱 등)" + 자기신고 이름 작은 글).
// 지키는 것: 그 이름 = 알려진 다리 표 한 곳(src/auth/oauth/client-names.ts — 대시보드 사전도 그 글 · hub-ui/test/auth-view.test.ts 가 대조) ·
//   ko = 표의 ko · en = 표의 en · 둘 다 자기신고 이름을 함께 · 옛 글 없음.
// 돌리기 = npm run mutate -- small-fix2-help
import type { MutationBundle } from './types';

const KO = 'src/auth/help-login.ts';
const EN = 'src/auth/help-login-en.ts';

export default {
  about: '작은 고침 후속 ③ — /help/login 1 절이 부르는 대시보드 줄 이름 = 알려진 다리 표(ko · en) + 자기신고 이름 · 옛 "MCP CLI Proxy" 줄 글 없음',
  tests: ['test/help-login.test.ts'],
  mutations: [
    {
      id: 'H1',
      name: '옛 판 — 한국어 판이 "MCP CLI Proxy" 줄을 박는다',
      edits: [{ file: KO, from: '대시보드 접속 기기에 "${esc(HELP_BRIDGE.ko)}" 줄 · 자기신고 이름 ${esc(HELP_BRIDGE.name)})', to: '대시보드 접속 기기에 "MCP CLI Proxy" 줄)' }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
    {
      id: 'H2',
      name: '옛 판 — 영어 판이 "MCP CLI Proxy" 줄을 박는다',
      edits: [{ file: EN, from: 'a "${esc(k.bridge.en)}" row in the dashboard\'s Devices tab · self-reported name ${esc(k.bridge.name)})', to: 'an "MCP CLI Proxy" row in the dashboard\'s Devices tab)' }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
    {
      id: 'H3',
      name: '한국어 판이 알아볼 이름 대신 등록 이름을 줄 이름으로',
      edits: [{ file: KO, from: '"${esc(HELP_BRIDGE.ko)}" 줄', to: '"${esc(HELP_BRIDGE.name)}" 줄' }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
    {
      id: 'H4',
      name: '영어 판이 알아볼 이름 대신 등록 이름을 줄 이름으로',
      edits: [{ file: EN, from: 'a "${esc(k.bridge.en)}" row', to: 'a "${esc(k.bridge.name)}" row' }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
    {
      id: 'H5',
      name: '한국어 판에서 자기신고 이름이 빠진다(대시보드의 작은 글과 못 맞춘다)',
      edits: [{ file: KO, from: ' · 자기신고 이름 ${esc(HELP_BRIDGE.name)})', to: ')' }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
    {
      id: 'H6',
      name: '표에서 다른 줄을 고른다(그 다리 줄이 없을 때 = 조용히 넘기지 않는다)',
      edits: [{ file: KO, from: "KNOWN_CLIENT_NAMES.find((k) => k.key === 'mcp-remote')!", to: "KNOWN_CLIENT_NAMES.find((k) => k.key !== 'mcp-remote')!" }],
      expect: [/1 절 데스크톱 채팅 줄\(11-14 후속 ③\)/],
    },
  ],
} satisfies MutationBundle;
