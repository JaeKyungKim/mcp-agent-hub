// 요청 Host 검사(DNS rebinding 막기 · src/util/host-check.ts · 10-30 소유자 "루프백 검사")
// 지키는 것: 평문이면 남의 이름을 4000 · 4001 둘 다 막는다 · HTTPS 면 안 본다 · IP · localhost · 이 PC 이름 · HUB_ALLOWED_HOSTS 는 받는다 ·
//   4000 은 본문을 읽기 전에 · 응답에 받은 Host 를 되싣지 않는다
// 돌리기 = npm run mutate -- host-check
import type { MutationBundle } from './types';

export default {
  about: '요청 Host 검사 — 평문 허브가 남의 이름(DNS rebinding)을 4000 · 4001 에서 막는다',
  tests: ['test/host-check.test.ts'],
  mutations: [
    {
      id: 'H1',
      name: '4000 이 Host 를 안 본다',
      edits: [{ file: 'src/index.ts', from: '  if (hostAllowed(req.headers.host, HOST_POLICY)) return next();', to: '  return next();' }],
      expect: [/^④ /],
    },
    {
      id: 'H2',
      name: '4001 이 Host 를 안 본다',
      edits: [{ file: 'src/api/index.ts', from: '    if (hostAllowed(req.headers.host, hostRule)) return;', to: '    return;' }],
      expect: [/^③ /, /^④ /],
    },
    {
      id: 'H3',
      name: '평문이어도 안 본다(TLS 판정이 뒤집힘)',
      edits: [{ file: 'src/util/host-check.ts', from: '  if (opts.tls) return null;', to: '  if (!opts.tls) return null;' }],
      expect: [/^② /, /^③ /],
    },
    {
      id: 'H4',
      name: 'IP 로 온 것도 막는다',
      edits: [{ file: 'src/util/host-check.ts', from: "  if (p.kind === 'ip') return true;", to: "  if (p.kind === 'ip') return false;" }],
      expect: [/^① /],
    },
    {
      id: 'H5',
      name: '*.localhost 를 막는다',
      edits: [{ file: 'src/util/host-check.ts', from: "  if (n === 'localhost' || n.endsWith('.localhost')) return true;", to: "  if (n === 'localhost') return true;" }],
      expect: [/^① /],
    },
    {
      id: 'H6',
      name: 'HUB_ALLOWED_HOSTS 를 안 읽는다',
      edits: [{ file: 'src/util/host-check.ts', from: "(opts.env ?? process.env).HUB_ALLOWED_HOSTS?.split(',')", to: "(opts.env ?? process.env).HUB_ALLOWED_HOSTS_X?.split(',')" }],
      expect: [/^② /, /^④ /],
    },
    {
      id: 'H7',
      name: '이 PC 이름을 안 담는다',
      edits: [{ file: 'src/util/host-check.ts', from: '  add(opts.hostname ?? os.hostname());', to: "  add(opts.hostname ? '' : os.hostname());" }],
      expect: [/^① /, /^② /],
    },
    {
      id: 'H8',
      name: '점 접두가 비슷한 이름까지 연다(evilcorp.example)',
      edits: [{ file: 'src/util/host-check.ts', from: '  return policy.suffixes.some((s) => n.endsWith(s) || n === s.slice(1));', to: '  return policy.suffixes.some((s) => n.endsWith(s.slice(1)));' }],
      expect: [/^② /],
    },
    {
      id: 'H9',
      name: '응답에 받은 Host 를 되싣는다',
      edits: [{ file: 'src/api/index.ts', from: "send({ error: 'host_not_allowed', message: HOST_REJECTED_MESSAGE })", to: "send({ error: 'host_not_allowed', message: HOST_REJECTED_MESSAGE, host: req.headers.host })" }],
      expect: [/^③ /],
    },
    {
      id: 'H10',
      name: '4000 의 Host 검사가 본문을 읽은 뒤로 밀림',
      edits: [
        {
          file: 'src/index.ts',
          from: "app.use((req: Request, res: Response, next: NextFunction) => {\n  if (hostAllowed(req.headers.host, HOST_POLICY)) return next();",
          to: "app.use(mcpBodyParser(MCP_BODY_LIMIT, () => true));\napp.use((req: Request, res: Response, next: NextFunction) => {\n  if (hostAllowed(req.headers.host, HOST_POLICY)) return next();",
        },
      ],
      expect: [/^⑤ /],
    },
  ],
} satisfies MutationBundle;
