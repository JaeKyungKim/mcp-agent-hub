// 작은 고침 ②(11-14 · 리포트 hub-auth-k6 #2276 04 절 R7) — 알려진 다리의 자기신고 이름("MCP CLI Proxy" = mcp-remote)을 알아볼 이름으로.
// 지키는 것: 표 한 곳(src/auth/oauth/client-names.ts · 글자 그대로 맞추기) · 경고판 글(알아볼 이름 + 주소 끝자리 + "자기신고 이름") ·
//   REST clientNameMatch(알려진 이름만 · 모르는 이름은 칸 없음 = 응답이 예전과 같다 · clientName 은 등록한 그대로) · 대시보드 규칙(authView clientNameView — 알아볼 이름 · 자기신고 작은 글 · 툴팁 · 모르는 키) ·
//   사전 ko 글 = 서버 표의 ko. 그리기(AuthPanels.tsx · JSX)는 실행기 밖 — hub-ui/test/auth-panels.test.tsx 를 손으로.
// 돌리기 = npm run mutate -- client-display-name
import type { MutationBundle } from './types';

const TABLE = 'src/auth/oauth/client-names.ts';
const N = 'src/auth/notices.ts';
const DASH = 'src/auth/oauth/dashboard.ts';
const VIEW = 'hub-ui/src/components/devices/authView.ts';
const KO = 'hub-ui/src/i18n/ko/devices.ts';
const EN = 'hub-ui/src/i18n/en/devices.ts';
const U = ['hub-ui/test/auth-view.test.ts'];

export default {
  about:
    '작은 고침 ② — 알려진 다리 이름(MCP CLI Proxy = mcp-remote)은 알아볼 이름 + 자기신고 이름 · 표 한 곳 · REST clientNameMatch · 대시보드 사전',
  tests: ['test/client-names.test.ts'],
  mutations: [
    {
      id: 'C1',
      name: '표의 이름이 mcp-remote 가 등록하는 이름과 다르다(대소문자)',
      edits: [
        {
          file: TABLE,
          from: "    name: 'MCP CLI Proxy',\n",
          to: "    name: 'MCP CLI proxy',\n",
        },
      ],
      expect: [/"MCP CLI Proxy" = mcp-remote/],
    },
    {
      id: 'C2',
      name: '대소문자를 안 가리고 맞춘다',
      edits: [
        {
          file: TABLE,
          from: 'KNOWN_CLIENT_NAMES.find((k) => k.name === name)',
          to: 'KNOWN_CLIENT_NAMES.find((k) => k.name.toLowerCase() === name.toLowerCase())',
        },
      ],
      expect: [/"MCP CLI Proxy" = mcp-remote/],
    },
    {
      id: 'C3',
      name: '앞뒤 빈칸을 걷고 맞춘다',
      edits: [
        {
          file: TABLE,
          from: 'KNOWN_CLIENT_NAMES.find((k) => k.name === name)',
          to: 'KNOWN_CLIENT_NAMES.find((k) => k.name === name.trim())',
        },
      ],
      expect: [/"MCP CLI Proxy" = mcp-remote/],
    },
    {
      id: 'C4',
      name: '경고판 글이 알려진 이름을 안 본다(옛 판 — "MCP CLI Proxy(이 PC)")',
      edits: [
        {
          file: N,
          from: "  if (known) return tr`${currentLang() === 'en' ? known.en : known.ko}(${ip ? `${ipTail(ip)} · ` : ''}자기신고 이름 ${name})`;\n",
          to: '',
        },
      ],
      expect: [/clientLabel/, /쓸기가 여는 경고판 알림 글/],
    },
    {
      id: 'C5',
      name: '경고판 글에서 "자기신고" 표시를 뺀다(확인한 것처럼 읽힌다)',
      edits: [{ file: N, from: '자기신고 이름 ${name})`;', to: '${name})`;' }],
      expect: [/clientLabel/],
    },
    {
      id: 'C6',
      name: '알려진 이름의 경고판 글에서 주소 끝자리가 빠진다',
      edits: [
        { file: N, from: "(${ip ? `${ipTail(ip)} · ` : ''}자기신고 이름", to: '(자기신고 이름' },
      ],
      expect: [/clientLabel/],
    },
    {
      id: 'C7',
      name: 'REST 가 알려진 이름에도 clientNameMatch 를 안 싣는다',
      edits: [
        { file: DASH, from: '        ...(match ? { clientNameMatch: match } : {}),\n', to: '' },
      ],
      expect: [/알려진 이름 = "mcp-remote"/],
    },
    {
      id: 'C9',
      name: '모르는 이름에도 clientNameMatch 칸(null)을 싣는다 — 응답이 예전과 달라진다',
      edits: [
        {
          file: DASH,
          from: '...(match ? { clientNameMatch: match } : {}),',
          to: 'clientNameMatch: match ?? null,',
        },
      ],
      expect: [/알려진 이름 = "mcp-remote"/],
    },
    {
      id: 'C8',
      name: 'REST 가 clientName 을 알아볼 이름으로 바꿔 싣는다(등록한 이름이 사라진다)',
      edits: [
        {
          file: DASH,
          from: '        clientName: f.clientName,\n',
          to: '        clientName: knownClientName(f.clientName)?.ko ?? f.clientName,\n',
        },
      ],
      expect: [/알려진 이름 = "mcp-remote"/],
    },
    {
      id: 'U1',
      name: '대시보드가 서버의 clientNameMatch 를 안 본다(옛 판 — 등록한 이름만)',
      edits: [
        {
          file: VIEW,
          from: '  const known = f.clientNameMatch ? table[f.clientNameMatch] : undefined;',
          to: '  const known: string | undefined = undefined;',
        },
      ],
      tests: U,
      expect: [/클라이언트 이름\(11-14\)/],
    },
    {
      id: 'U2',
      name: '알아볼 이름 옆 자기신고 이름(작은 글)이 빠진다',
      edits: [{ file: VIEW, from: 'self: L.selfName(f.clientName),', to: 'self: null,' }],
      tests: U,
      expect: [/클라이언트 이름\(11-14\)/],
    },
    {
      id: 'U3',
      name: '알아볼 이름의 툴팁이 빠진다',
      edits: [
        {
          file: VIEW,
          from: 'title: L.knownClientTitle(f.clientName) };',
          to: 'title: undefined };',
        },
      ],
      tests: U,
      expect: [/클라이언트 이름\(11-14\)/],
    },
    {
      id: 'U4',
      name: '사전에 없는 키면 이름이 빈다(등록한 이름으로 돌아가지 않는다)',
      edits: [
        {
          file: VIEW,
          from: '  if (!known) return { text: f.clientName, self: null, title: undefined };',
          to: '  if (!f.clientNameMatch) return { text: f.clientName, self: null, title: undefined };',
        },
      ],
      tests: U,
      expect: [/클라이언트 이름\(11-14\)/],
    },
    {
      id: 'U5',
      name: '사전 ko 글이 서버 표(경고판 · 허용 화면 글)와 다르다',
      edits: [
        {
          file: KO,
          from: "      'mcp-remote': 'mcp-remote 다리(데스크톱 앱 등)',",
          to: "      'mcp-remote': '데스크톱 앱(mcp-remote)',",
        },
      ],
      tests: U,
      expect: [/서버 한 곳/],
    },
    {
      id: 'U6',
      name: '사전 en 글이 서버 표(허용 화면 영어 글)와 다르다',
      edits: [
        {
          file: EN,
          from: "      'mcp-remote': 'mcp-remote bridge (desktop app etc.)',",
          to: "      'mcp-remote': 'Desktop app (mcp-remote)',",
        },
      ],
      tests: U,
      expect: [/서버 한 곳/],
    },
  ],
} satisfies MutationBundle;
