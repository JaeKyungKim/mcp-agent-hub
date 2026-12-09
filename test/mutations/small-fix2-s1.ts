// 작은 고침 후속 ②(11-14 · 백로그 #2415 §08) — S1 알림(한 에이전트 ID 를 두 기기가 24시간 안에 씀)의 기기 글이
//   줄의 꼴 `client:<id 앞 12>(자기신고 이름)(.115)` 이었다(기기 키 · 대시보드엔 그 id 가 없다 · 알려진 다리도 "MCP CLI Proxy").
// 지키는 것: 다른 알림과 같은 꼴(notices.ts clientText · deviceText = clientLabel · deviceLabel 이 쓰는 함수) · 주소 = 그 기기가 보인 주소의 끝자리 ·
//   같은 글 둘이면 등록 id 앞 8자로 가른다(다르면 안 붙인다) · 기록(auth_events detail) · 로그 줄은 옛 꼴 그대로.
// 시험 test/auth-notices.test.ts(S1 글) · test/client-names.test.ts(clientLabel 꼴 그대로) · test/auth-s1.test.ts(기록 칸).
// 돌리기 = npm run mutate -- small-fix2-s1
import type { MutationBundle } from './types';

const S1 = 'src/auth/agent-two-devices.ts';
const N = 'src/auth/notices.ts';
const T = ['test/auth-notices.test.ts', 'test/client-names.test.ts', 'test/auth-s1.test.ts'];

export default {
  about: '작은 고침 후속 ② — S1 알림의 기기 = 다른 알림과 같은 꼴(알려진 다리 · 자기신고 이름 + 주소 끝자리) · 같은 글 둘이면 등록 id · 기록 칸은 그대로',
  tests: T,
  mutations: [
    {
      id: 'S1',
      name: '옛 판 — 알림 글에 줄의 꼴(client:<id>(이름)) + 주소 끝자리',
      edits: [
        {
          file: S1,
          from: "  const base = items.map(({ k, ip }) => (k.kind === 'client' ? clientText(k.ref, names.get(`client:${k.ref}`), ip) : deviceText(k.ref, names.get(`device:${k.ref}`), ip)));",
          to: "  const base = items.map(({ k, ip }) => `${labelOf(k, names)}(${ip ? ip.split('.').pop() : '?'})`);",
        },
      ],
      expect: [/S1 글의 기기\(11-14 후속 ②\) — 알려진 다리/, /S1 글의 기기\(11-14 후속 ②\) — 기기 토큰/],
    },
    {
      id: 'S2',
      name: '알림 글이 알려진 다리 이름을 안 본다(등록한 이름 그대로)',
      edits: [{ file: N, from: '  const known = knownClientName(rawName);\n', to: '  const known = null as ReturnType<typeof knownClientName>;\n' }],
      expect: [/S1 글의 기기\(11-14 후속 ②\) — 알려진 다리/, /clientLabel/],
    },
    {
      id: 'S3',
      name: '알림 글의 주소 = 그 기기의 주소가 아니라 지금 기기의 주소(앞 기기도 같은 끝자리)',
      edits: [{ file: S1, from: '...others.map((o) => ({ k: o, ip: o.lastIp }))', to: '...others.map((o) => ({ k: o, ip: login.ip }))' }],
      expect: [/S1 글의 기기\(11-14 후속 ②\)/],
    },
    {
      id: 'S4',
      name: '같은 글 둘을 가르지 않는다(한 기기를 두 번 쓴 것처럼 읽힌다)',
      edits: [{ file: S1, from: "base.indexOf(s) === base.lastIndexOf(s) ? s : tr`${s} 등록 ${items[i].k.ref.slice(0, 8)}`", to: 's' }],
      expect: [/같은 이름 · 같은 주소 끝자리 둘/],
    },
    {
      id: 'S5',
      name: '늘 등록 id 를 붙인다(다른 글에도)',
      edits: [{ file: S1, from: "base.indexOf(s) === base.lastIndexOf(s) ? s : tr`${s} 등록 ${items[i].k.ref.slice(0, 8)}`", to: 'tr`${s} 등록 ${items[i].k.ref.slice(0, 8)}`' }],
      expect: [/S1 글의 기기\(11-14 후속 ②\)/],
    },
    {
      id: 'S6',
      name: '기록 칸(auth_events detail)까지 알림 글의 꼴로 바뀐다(기계가 읽는 꼴이 깨진다)',
      edits: [{ file: S1, from: '    const device = labelOf(key, names);\n', to: "    const device = clientText(key.ref, names.get(`client:${key.ref}`), null);\n" }],
      expect: [/S1 글의 기기\(11-14 후속 ②\) — 알려진 다리/, /같은 클라이언트의 새 가족/],
    },
    {
      id: 'S7',
      name: '줄 · 기록의 이름을 줄이지 않는다(제어 문자가 줄에 남는다)',
      edits: [{ file: S1, from: "  const name = raw === undefined ? '' : oneLine(raw, NAME_MAX);", to: "  const name = raw ?? '';" }],
      expect: [/제어 문자는 빈칸으로/],
    },
  ],
} satisfies MutationBundle;
