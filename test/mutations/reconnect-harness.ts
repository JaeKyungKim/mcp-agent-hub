// 재접속 시험대 계기(중계기 TLS · 격리 가드 · 2층 재접속 줄 · 늦은 복구 관찰 · 장면 고르기)
// 옮김: 세션 임시 폴더의 mutate-rc3.cjs · mutate-rc3b.cjs · mutate-rc3c.cjs(목록만 · 10-28 #1117 ⑧) — 돌리기 = npm run mutate -- reconnect-harness
import type { MutationBundle } from './types';

export default {
  about:
    '재접속 시험대 계기(중계기 TLS · 격리 가드 · 2층 재접속 줄 · 늦은 복구 관찰 · 장면 고르기)',
  tests: ['test/reconnect-harness.test.ts'],
  mutations: [
    {
      id: 'R1',
      name: 'resetAll 이 TLS 소켓에 RST',
      edits: [
        {
          file: 'test/reconnect/fault-proxy.ts',
          from: "      this.endExchange(c, 'proxy');\n      this.reset(c.raw);\n      if (c.upstream) this.reset(c.upstream);",
          to: "      this.endExchange(c, 'proxy');\n      this.reset(c.client);\n      if (c.upstream) this.reset(c.upstream);",
        },
      ],
    },
    {
      id: 'R2',
      name: '반쯤 열기가 TLS 소켓에 RST',
      edits: [
        {
          file: 'test/reconnect/fault-proxy.ts',
          from: "      c.halfOpen = true;\n      this.endExchange(c, 'proxy');\n      this.reset(c.raw);",
          to: "      c.halfOpen = true;\n      this.endExchange(c, 'proxy');\n      this.reset(c.client);",
        },
      ],
    },
    {
      id: 'R3',
      name: 'TLS 로 안 감쌈',
      edits: [
        {
          file: 'test/reconnect/fault-proxy.ts',
          from: '      ? new tls.TLSSocket(raw, { isServer: true, secureContext: this.secureContext })',
          to: '      ? raw',
        },
      ],
    },
    {
      id: 'R4',
      name: '손잡이 실패를 안 셈',
      edits: [
        {
          file: 'test/reconnect/fault-proxy.ts',
          from: '      if (!c.secure) {',
          to: '      if (false) {',
        },
      ],
    },
    {
      id: 'R5',
      name: '주소가 늘 http',
      edits: [
        {
          file: 'test/reconnect/fault-proxy.ts',
          from: "    const scheme = this.opts.tls || this.opts.upstreamTls ? 'https' : 'http';",
          to: "    const scheme = 'http';",
        },
      ],
    },
    {
      id: 'R6',
      name: '라이브 DB 를 안 막음',
      edits: [
        {
          file: 'test/reconnect/hub.ts',
          from: "  if (live(o.dbPath, ['hub.db'])) return",
          to: '  if (false) return',
        },
      ],
    },
    {
      id: 'R7',
      name: 'start 가 가드를 안 봄',
      edits: [
        {
          file: 'test/reconnect/hub.ts',
          from: '    if (problem) throw new Error(',
          to: '    if (false) throw new Error(',
        },
      ],
    },
    {
      id: 'R8',
      name: '부모 HUB_* 를 안 지움',
      edits: [
        {
          file: 'test/reconnect/hub.ts',
          from: '    if (INHERITED_HUB_ENV.test(k)) stripped.push(k);',
          to: '    if (false) stripped.push(k);',
        },
      ],
    },
    {
      id: 'R9',
      name: '진행 중 포기도 끝으로',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: 'final: !/another reconnect/.test(why) };',
          to: 'final: true };',
        },
      ],
    },
    {
      id: 'R10',
      name: 'debug 재접속 줄을 안 모음',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: '    if (step) this.reconnect.push({ at, step });',
          to: '    if (false) this.reconnect.push({ at, step });',
        },
      ],
    },
    {
      id: 'R11',
      name: 'reconnectFinal 이 final 을 안 봄',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    return this.exited || this.reconnect.some((e) => e.step.kind === 'gave-up' && e.step.final);",
          to: "    return this.exited || this.reconnect.some((e) => e.step.kind === 'gave-up');",
        },
      ],
    },
    {
      id: 'R12',
      name: 'mcp-remote 늘 --allow-http',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "  return [proxyJs, url, ...(url.startsWith('http:') ? ['--allow-http'] : [])];",
          to: "  return [proxyJs, url, '--allow-http'];",
        },
      ],
    },
    {
      id: 'R13',
      name: '긴 장면이 기본에',
      edits: [
        {
          file: 'test/reconnect/scenarios.ts',
          from: 'all.filter((s) => o.long || !s.long)',
          to: 'all.filter((s) => true || o.long || !s.long)',
        },
      ],
    },
    {
      id: 'R14',
      name: '허브 TLS 가 D · E 를 안 뺌',
      edits: [
        {
          file: 'test/reconnect/scenarios.ts',
          from: '    chosen = chosen.filter((s) => !s.needsPlaintext);',
          to: '    chosen = chosen.filter((s) => s === s);',
        },
      ],
    },
    {
      id: 'R15',
      name: 'mcp-remote 가 없어도 돈다',
      edits: [
        {
          file: 'test/reconnect/run.ts',
          from: '  if (wantsMcpRemote && !mcpRemote)',
          to: '  if (false)',
        },
      ],
    },
    {
      id: 'R16',
      name: '연결 줄의 시각을 안 봄',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: '      this.connectedAt.some((a) => a >= t) ||',
          to: '      this.connectedAt.length > 0 ||',
        },
      ],
    },
    {
      id: 'R17',
      name: 'Reconnected 줄의 시각을 안 봄',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "      this.reconnect.some((e) => e.step.kind === 'reconnected' && e.at >= t)",
          to: "      this.reconnect.some((e) => e.step.kind === 'reconnected')",
        },
      ],
    },
    {
      id: 'R18',
      name: '연결 줄을 안 남김',
      edits: [
        { file: 'test/reconnect/drivers.ts', from: '      this.connectedAt.push(at);', to: '' },
      ],
    },
    {
      id: 'R19',
      name: '끝 포기를 안 기다림 끝으로 셈',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    if (d.reconnectFinal()) return 'gave-up';",
          to: '',
        },
      ],
    },
    {
      id: 'R20',
      name: '프로세스 종료를 안 봄',
      edits: [
        { file: 'test/reconnect/drivers.ts', from: "    if (!d.alive()) return 'exited';", to: '' },
      ],
    },
    {
      id: 'R21',
      name: '--late-deadline 검증 없음',
      edits: [
        {
          file: 'test/reconnect/run.ts',
          from: "  if (!(a.lateDeadlineS > 0)) throw new Error('--late-deadline 은 0 보다 큰 초여야 한다');",
          to: '',
        },
      ],
    },
    {
      id: 'R22',
      name: 'GET 스트림 포기를 재접속으로 셈',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    else if (s.kind !== 'stream-gave-up' && state !== 'final') state = 'cycling';",
          to: "    else if (state !== 'final') state = 'cycling';",
        },
      ],
    },
    {
      id: 'R23',
      name: '끝 뒤 사다리 줄이 끝을 덮음',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    else if (s.kind !== 'stream-gave-up' && state !== 'final') state = 'cycling';",
          to: "    else if (s.kind !== 'stream-gave-up') state = 'cycling';",
        },
      ],
    },
    {
      id: 'R24',
      name: '장애 전 줄도 셈',
      edits: [
        { file: 'test/reconnect/drivers.ts', from: '    if (e.at < since) continue;', to: '' },
      ],
    },
    {
      id: 'R25',
      name: '다시 붙어도 조용으로 안 돌아감',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    if (s.kind === 'reconnected') state = 'quiet';",
          to: "    if (s.kind === 'reconnected') continue;",
        },
      ],
    },
    {
      id: 'R26',
      name: '끝 포기 뒤 다시 붙음을 안 셈',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    if (s.kind === 'reconnected') state = 'quiet';",
          to: "    if (s.kind === 'reconnected' && state !== 'final') state = 'quiet';",
        },
      ],
    },
    {
      id: 'R27',
      name: '끝 아닌 포기를 끝으로 셈',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "    else if (s.kind === 'gave-up' && s.final) state = 'final';",
          to: "    else if (s.kind === 'gave-up') state = 'final';",
        },
      ],
    },
    {
      id: 'R28',
      name: '조용해도 늘 기다림(고치기 전)',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "  if (d.alive() && d.reconnectState(faultAt) === 'quiet') return { why: 'quiet', at: now() };",
          to: '',
        },
      ],
    },
    {
      id: 'R29',
      name: '프로세스 종료를 안 봄',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "  if (d.alive() && d.reconnectState(faultAt) === 'quiet') return { why: 'quiet', at: now() };",
          to: "  if (d.reconnectState(faultAt) === 'quiet') return { why: 'quiet', at: now() };",
        },
      ],
    },
    {
      id: 'R30',
      name: '상태를 복구 시각부터 셈',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "  if (d.alive() && d.reconnectState(faultAt) === 'quiet') return { why: 'quiet', at: now() };",
          to: "  if (d.alive() && d.reconnectState(restoreAt) === 'quiet') return { why: 'quiet', at: now() };",
        },
      ],
    },
    {
      id: 'R31',
      name: '상태를 보기 전에 debug 를 안 읽음',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: '  d.pollDebug();\n  if (d.alive() && d.reconnectState(faultAt)',
          to: '  if (d.alive() && d.reconnectState(faultAt)',
        },
      ],
    },
    {
      id: 'R32',
      name: 'GET 스트림 포기 줄을 안 읽음',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: "  if (/SSE GET-stream reconnection exhausted/.test(text)) return { kind: 'stream-gave-up' };",
          to: '',
        },
      ],
    },
    {
      id: 'R33',
      name: '요약에 GET 스트림 포기를 안 남김',
      edits: [
        {
          file: 'test/reconnect/drivers.ts',
          from: '  if (stream) parts.push(`GET 스트림 재연결 포기 ${t(stream.at)}(전송은 살려 둠)`);',
          to: '',
        },
      ],
    },
  ],
} satisfies MutationBundle;
