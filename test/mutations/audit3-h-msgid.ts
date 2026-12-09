// 3차 점검 묶음 H — get_message 번호 겹침 힌트 also_numbered(이 워크스페이스의 리포트 · 엔트리이기도 하면) · 허브 알림 답장 거절의
// get_message 안내에 workspace(리포트 #2211 중-10 · 11-13 · 응답 칸이 는 따로 커밋의 짝). 시험 = test/get-message-also-numbered.test.ts.
// 돌리기 = npm run mutate -- audit3-h-msgid
import type { MutationBundle } from './types';

const TOOL = 'src/tools/get-message.ts';
const READ = 'src/messaging/read-one.ts';
const SYSTEM = 'src/messaging/system.ts';
const REPLY = 'src/tools/reply-message.ts';
const HINT = '      const hint = also.length > 0 ? { also_numbered: also } : {};\n';

export default {
  about:
    '3차 점검 묶음 H 중-10 — 같은 워크스페이스의 리포트 · 엔트리 번호이기도 하면 힌트(성공 · 거절) · 남의 것 안 흘림 · 없으면 칸 없음 · 허브 알림 안내가 그대로 열린다',
  tests: ['test/get-message-also-numbered.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: '옛 판 — 힌트를 안 싣는다(엉뚱한 옛 메시지를 조용히 준다)',
      edits: [{ file: TOOL, from: HINT, to: '      const hint = {};\n' }],
      expect: [/① 성공 응답/, /③ 거절/],
    },
    {
      id: 'G2',
      name: '남의 워크스페이스 리포트까지 본다(격리 깨짐)',
      edits: [
        {
          file: READ,
          from: '.where(and(eq(reports.id, id), eq(reports.workspaceId, workspace)))',
          to: '.where(eq(reports.id, id))',
        },
      ],
      expect: [/② 남의 워크스페이스/],
    },
    {
      id: 'G3',
      name: '남의 워크스페이스 엔트리까지 본다(격리 깨짐)',
      edits: [
        {
          file: READ,
          from: '.where(and(eq(entries.id, id), eq(entries.workspaceId, workspace)))',
          to: '.where(eq(entries.id, id))',
        },
      ],
      expect: [/② 남의 워크스페이스/],
    },
    {
      id: 'G4',
      name: '거절(mismatch · 없음)에는 안 싣는다',
      edits: [
        {
          file: TOOL,
          from: '      if (!found.ok) return err(found.code, found.message, hint);\n',
          to: '      if (!found.ok) return err(found.code, found.message);\n',
        },
      ],
      expect: [/③ 거절/],
    },
    {
      id: 'G5',
      name: '해당 없어도 빈 칸을 싣는다(옛 응답과 바이트가 달라짐)',
      edits: [{ file: TOOL, from: HINT, to: '      const hint = { also_numbered: also };\n' }],
      expect: [/⑤ 해당 없으면/],
    },
    {
      id: 'G6',
      name: '엔트리를 여는 호출에 workspace 가 없다(그대로 부르면 거절)',
      edits: [
        {
          file: TOOL,
          from: '`get_entry(entry_id=${msg_id}, workspace=${JSON.stringify(workspace)})`',
          to: '`get_entry(entry_id=${msg_id})`',
        },
      ],
      expect: [/① 성공 응답/],
    },
    {
      id: 'G7',
      name: '옛 판 — 허브 알림 답장 거절이 답한 쪽의 워크스페이스를 모른다(자리표만)',
      edits: [
        {
          file: REPLY,
          from: '        const r = systemNoReply(refMsg.fromSystem, refMsg.id, mine?.workspace);\n',
          to: '        const r = systemNoReply(refMsg.fromSystem, refMsg.id);\n',
        },
      ],
      expect: [/⑦ get_message/],
    },
    {
      id: 'G8',
      name: '옛 판 — 안내의 get_message 에 workspace 가 없다',
      edits: [
        {
          file: SYSTEM,
          from: "`이 알림에 따른 할 일은 알림 본문의 '할 일' 줄에 있습니다: get_message(msg_id=${msgId}, workspace=${ws}).`",
          to: "`이 알림에 따른 할 일은 알림 본문의 '할 일' 줄에 있습니다: get_message(msg_id=${msgId}).`",
        },
      ],
      expect: [/⑦ get_message/],
    },
  ],
} satisfies MutationBundle;
