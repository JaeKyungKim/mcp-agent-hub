// [Return] 의 "내려간 때" = 살아 있음 기록(src/mcp/alive-mark.ts · 10-29 백로그 작은 잔여)
// 지키는 것: 기록이 마지막 활동보다 늦으면 그것으로 · 줄에 밝힘 · 기동 뒤 · 이상한 값은 버림 · 기동 때 바로 한 번 쓴다 · index.ts 는 읽고 나서 쓴다
// 돌리기 = npm run mutate -- boot-alive
import type { MutationBundle } from './types';

export default {
  about: '[Return] 의 "내려간 때" = 살아 있음 기록(src/mcp/alive-mark.ts)',
  tests: ['test/boot-return.test.ts'],
  mutations: [
    {
      id: 'A1',
      name: '살아 있음 기록을 무시(늘 마지막 활동)',
      edits: [{ file: 'src/mcp/boot-return.ts', from: "const downFrom: DownFrom = alive !== null && alive >= lastActivity ? 'alive' : 'activity';", to: "const downFrom: DownFrom = 'activity';" }],
      expect: [/^⑤ 조용히/, /^⑤ 밤새/],
    },
    {
      id: 'A2',
      name: '기동 뒤 기록도 받아들임',
      edits: [{ file: 'src/mcp/boot-return.ts', from: 'Number.isFinite(aliveAt) && aliveAt < bootAt ?', to: 'Number.isFinite(aliveAt) ?' }],
      expect: [/^⑤ 밤새/],
    },
    {
      id: 'A3',
      name: '줄에 "(살아 있음 기록)"을 안 밝힘',
      edits: [{ file: 'src/mcp/boot-return.ts', from: "${r.downFrom === 'alive' ? '(살아 있음 기록)' : ''}", to: '' }],
      expect: [/^⑤ 조용히/],
    },
    {
      id: 'A4',
      name: '기동 때 바로 한 번 쓰지 않음(첫 기록이 5분 뒤)',
      edits: [{ file: 'src/mcp/alive-mark.ts', from: "  guardJob('alive-mark', () => markAlive(), EV.job.failed)();\n", to: '' }],
      expect: [/^⑤ 기록을/],
    },
    {
      id: 'A5',
      name: 'index.ts 가 기록을 시작한 뒤에 지난 기록을 읽음',
      // 11-07 — 두 줄 사이에 기동 기록(noteHubBoot · src/mcp/hub-boots.ts)이 들어왔다: 기록 시작을 보고 앞으로 옮긴다(뜻 그대로)
      edits: [
        { file: 'src/index.ts', from: '  noteHubBoot(BUILD, readAliveAt());\n  startAliveMark();', to: '  noteHubBoot(BUILD, readAliveAt());' },
        {
          file: 'src/index.ts',
          from: '  startBootReturnReport({ delayMs: Number(process.env.HUB_BOOT_RETURN_MS) || undefined, aliveAt: readAliveAt() });',
          to: '  startAliveMark();\n  startBootReturnReport({ delayMs: Number(process.env.HUB_BOOT_RETURN_MS) || undefined, aliveAt: readAliveAt() });',
        },
      ],
      expect: [/^⑤ index\.ts/],
    },
  ],
} satisfies MutationBundle;
