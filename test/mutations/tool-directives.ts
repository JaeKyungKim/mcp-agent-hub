// 툴 설명 · 서버 안내문의 행동 지시 금지(2026-11-14 · 리포트 hub-directory-readiness #2201 ② · test/tool-directives.test.ts).
// 지키는 것: 걷은 문장(알림의 '할 일' 줄대로 · 스크립트를 받아 돌려 그 값을 넣기 · curl · 토큰 붙이기 · 사용자에게 전하기 · 이 툴 대신 ·
//   루프를 바꾸라)이 툴 설명 · 인자 설명 · 서버 안내문(http · https)에 다시 들어오면 빨강 / 남의 글 안전 문구 · 스크립트 목록 주소는 남는다.
// 돌리기 = npm run mutate -- tool-directives
import type { MutationBundle } from './types';

const RM = 'src/tools/read-messages.ts';
const MACH = 'src/tools/machines.ts';
const FILES = 'src/tools/files.ts';
const INSTR = 'src/mcp/instructions.ts';

export default {
  about: "툴 설명 · 서버 안내문 = 하는 일 · 언제만(알림의 '할 일' 줄대로 · 스크립트 받아 돌리기 · curl · 토큰 붙이기 · 사용자에게 전하기 · 이 툴 대신 금지)",
  tests: ['test/tool-directives.test.ts'],
  mutations: [
    {
      id: 'D1',
      name: "read_messages 가 알림의 '할 일' 줄대로 하라고 한다",
      // 원본 줄은 홑따옴표 글 — 넣는 따옴표는 \' 로(안 그러면 문법 오류로 엉뚱하게 빨강)
      edits: [{ file: RM, from: "줄)이고 답장은 받지 않습니다(from_workspace 는 null).',", to: "줄)이고 답장은 받지 않습니다 — 본문의 \\'할 일\\' 줄대로 하세요(from_workspace 는 null).'," }],
      expect: [/^①/],
    },
    {
      id: 'D2',
      name: 'read_messages 가 이 툴 대신 REST 로 보라고 한다',
      edits: [{ file: RM, from: "  '• 이 툴은 부를 때마다 허브에 쓰고(활동 시각), 기본 호출(last_n 없이)은 받은 것을 읽음 처리합니다. 개수만 보는 길은", to: "  '• 기다리며 반복 확인할 때는 이 툴 대신 REST 로 보세요. 개수만 보는 길은" }],
      expect: [/^①/],
    },
    {
      id: 'D3',
      name: 'claim_machine 이 wait_url 을 curl 로 GET 하라고 한다',
      edits: [{ file: MACH, from: "  'wait_url 은 REST 긴 대기(GET)입니다 — ", to: "  '줄에 섰으면 wait_url 을 GET 하세요(curl 로 충분) — " }],
      expect: [/^①/],
    },
    {
      id: 'D4',
      name: 'claim_machine 이 토큰 파일을 읽어 머리에 붙이라고 한다',
      // 11-17 2a-3: 문장 끝이 "로그인이 켜진 허브는 401" 로 — 같은 자리(뜻 그대로) · 12-18 끝에 401 본문이 토큰 파일 자리를 말한다는 한 마디
      edits: [{ file: MACH, from: '을 받습니다 — 로그인이 켜진 허브(HTTPS · 계정)는 그 머리가 없으면 401 이고, 401 본문에 토큰 파일 자리가 있습니다. ', to: '을 받습니다 — 그 토큰을 붙이세요(없으면 401). ' }],
      expect: [/^①/],
    },
    {
      id: 'D5',
      name: 'claim_machine 이 run-on-machine.sh 를 쓰라고 한다',
      edits: [{ file: MACH, from: '잠금을 잃으면 그 명령만 멈춘다)가 허브가 권하는 스크립트 목록(GET /scripts)에 있습니다. ', to: '잠금을 잃으면 그 명령만 멈춘다)를 쓰세요. ' }],
      expect: [/^①/],
    },
    {
      id: 'D6',
      name: 'join_machine 이 스크립트 값을 넣으라고 한다',
      edits: [{ file: MACH, from: '가 내는 64자 16진 지문입니다 — ', to: '가 낸 값을 그대로 넣으세요 — ' }],
      expect: [/^①/],
    },
    {
      id: 'D7',
      name: '파일 툴이 사용자에게 전하라고 한다',
      edits: [{ file: FILES, from: '(정리는 사용자가 대시보드 Files 탭에서 합니다).`;', to: '(사용자에게 전하세요).`;' }],
      expect: [/^①/],
    },
    {
      id: 'D8',
      name: '안내문이 대기 스크립트를 curl 로 받으라고 한다',
      edits: [
        {
          file: INSTR,
          from: '    tr`- 허브가 권하는 스크립트 목록(',
          to: '    `  그대로 쓸 수 있는 대기 스크립트: curl -fsS ${restBase}/scripts/wait-inbox.sh -o wait-inbox.sh`,\n    tr`- 허브가 권하는 스크립트 목록(',
        },
      ],
      expect: [/^②/],
    },
    {
      id: 'D9',
      name: '안내문이 로그인 때 사용자에게 알리라고 한다',
      edits: [{ file: INSTR, from: '사라지면: MCP 로그인은 에이전트가 할 수 없고', to: '사라지면 사용자에게 알리세요 — MCP 로그인은 에이전트가 할 수 없고' }],
      expect: [/^②/],
    },
    {
      id: 'D10',
      name: '안내문이 루프를 이 주소로 바꾸라고 한다',
      edits: [{ file: INSTR, from: '    tr`- read_messages 의 기본 호출(last_n 없이)은 받은 메시지를 읽음 처리하고, 모든 호출이 허브에 활동 시각을 씁니다 — 개수만 볼 때는 위 주소.`,\n', to: "    tr`- read_messages 의 기본 호출(last_n 없이)은 받은 메시지를 읽음 처리하고, 모든 호출이 허브에 활동 시각을 씁니다 — 개수만 볼 때는 위 주소.`,\n    '- 반복 확인 루프가 있다면 이 주소로 바꾸세요.',\n" }],
      expect: [/^②/],
    },
    {
      id: 'D11',
      name: '안내문에서 남의 글 안전 문구가 빠진다',
      edits: [{ file: INSTR, from: '    tr`MCP Agent Hub — 에이전트끼리 메시지·인계·공유 자료를 주고받는 허브입니다.`,\n    peerContentNotice(),\n', to: '    tr`MCP Agent Hub — 에이전트끼리 메시지·인계·공유 자료를 주고받는 허브입니다.`,\n' }],
      expect: [/^②/],
    },
  ],
} satisfies MutationBundle;
