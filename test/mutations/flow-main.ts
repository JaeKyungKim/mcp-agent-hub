// 메인 화면(Flow 탭) 서버 ①(11-07 · 기획 hub-main-page-plan #2196 · src/flow/CLAUDE.md) — 시험 test/flow-main-page.test.ts · test/hub-boots.test.ts.
// 지키는 것: 줄기 규칙(D4 — 30분 · 그날 밖 답 대상 · 그날 뒤 답 · 허브 알림 빼기) · 기다림(답 · 인계 접기 · 꺼진 에이전트 · 풀린 상태) ·
//   히스토리(잠금 한 건 한 줄 · 남의 잠금 · 알림 묶음) · 본문 0 · 덮는 색인만 · 변경 토큰(7일 경계 · history 는 안 건다) · 격리 · 열람 기록 ·
//   기동 기록(순서 · append-only · 표 없음 견딤).
// 돌리기 = npm run mutate -- flow-main
import type { MutationBundle } from './types';

const TH = 'src/flow/threads.ts';
const NOW = 'src/flow/now.ts';
const HIS = 'src/flow/history.ts';
const ROUTES = 'src/api/routes/flow.ts';

export default {
  about: '메인 화면 서버 — 줄기 규칙 · 기다림 · 히스토리 · 본문 0 · 덮는 색인 · 변경 토큰 · 격리 · 열람 기록 · 기동 기록',
  tests: ['test/flow-main-page.test.ts', 'test/hub-boots.test.ts'],
  mutations: [
    {
      id: 'F1',
      name: '답 대상이 없는 메시지를 30분 안이어도 합치지 않는다',
      edits: [{ file: TH, from: 't - pt <= gapMs) union(m.id, p.id);', to: 't - pt < 0) union(m.id, p.id);' }],
      expect: [/^30분 경계/, /^기획 실측 그대로/],
    },
    {
      id: 'F2',
      name: '그날 밖의 답 대상은 묶지 않는다(같은 옛 메시지에 단 답들이 따로)',
      edits: [{ file: TH, from: 'if (m.ref !== null) union(m.id, inDay.has(m.ref) ? m.ref : -m.ref);', to: 'if (m.ref !== null) { if (inDay.has(m.ref)) union(m.id, m.ref); }' }],
      expect: [/^그날 — 답 대상/, /^기획 실측 그대로/],
    },
    {
      id: 'F3',
      name: '열림을 그날 안의 답만으로 본다(다음 날 답을 모른다)',
      // 11-14 #2211 파일-4 — 그날 뒤는 답 없는 그날 질문 번호에 단 답만 찾는다(scope.ts answeredFrom) · 같은 자리를 뺀다(뜻 그대로)
      edits: [{ file: TH, from: '  if (hi !== null) for (const id of answeredFrom(ws, hi, unanswered, scope.agents)) answered.add(id);\n', to: '' }],
      expect: [/^그날 — 답 대상/],
    },
    {
      id: 'F4',
      name: '허브 알림을 줄기에 넣는다',
      edits: [{ file: TH, from: 'const conv = msgs.filter((m) => !m.system);', to: 'const conv = msgs;' }],
      expect: [/^그날 — 답 대상/],
    },
    {
      id: 'F5',
      name: '답이 달린 질문도 "답 없음"으로',
      edits: [{ file: NOW, from: "m.type === 'question' && !refs.has(m.id))", to: "m.type === 'question')" }],
      expect: [/^답 없는 질문/],
    },
    {
      id: 'F6',
      name: '7일 넘은 인계를 접지 않는다',
      edits: [{ file: NOW, from: '    if (Number.isFinite(t) && t < sinceMs) handoffsFolded++;\n    else handoffs.push', to: '    handoffs.push' }],
      expect: [/^답 없는 질문/],
    },
    {
      id: 'F7',
      name: '켜진 에이전트의 안 읽음도 "꺼진 에이전트"로 센다',
      edits: [{ file: NOW, from: "a.status === 'offline')", to: "a.status !== 'deleted')" }],
      expect: [/^답 없는 질문/],
    },
    {
      id: 'F8',
      name: '새 판으로 풀린 결정 대기도 보인다',
      edits: [{ file: NOW, from: '.filter((r) => r.latestId !== null && r.atId >= r.latestId)', to: '.filter((r) => r.latestId !== null)' }],
      expect: [/^답 없는 질문/],
    },
    {
      id: 'F9',
      name: '잠금 줄에 연장 수를 안 싣는다(접기를 잃음)',
      edits: [{ file: HIS, from: 'extended: (ext.get(c.id) as { n: number }).n,', to: 'extended: 0,' }],
      expect: [/^그날의 일/, /^history — 감시 밖/],
    },
    {
      id: 'F10',
      name: '남의 워크스페이스 잠금도 싣는다',
      edits: [{ file: HIS, from: 'WHERE c.workspace_id = ? AND c.requested_at < ?', to: 'WHERE (c.workspace_id = ? OR 1) AND c.requested_at < ?' }],
      expect: [/^그날의 일/],
    },
    {
      id: 'F11',
      name: '허브 알림을 묶지 않는다(에이전트마다 한 줄)',
      edits: [{ file: HIS, from: 'const k = `${m.from}|${at}`;', to: 'const k = `${m.id}`;' }],
      expect: [/^그날의 일/],
    },
    {
      id: 'F12',
      name: '목록에 본문이 새어 나간다(머리 질의가 content 를 읽는다)',
      edits: [{ file: 'src/flow/scope.ts', from: "'SELECT id, type, ref_msg_id AS ref, created_at AS at, from_agent_id AS fromAgent, from_system AS fromSystem FROM messages WHERE workspace_id = ? AND id >= ?", to: "'SELECT id, content AS type, ref_msg_id AS ref, created_at AS at, from_agent_id AS fromAgent, from_system AS fromSystem FROM messages WHERE workspace_id = ? AND id >= ?" }],
      expect: [/응답 바이트에 본문/],
    },
    {
      id: 'F13',
      name: '머리 질의가 덮는 색인 밖 칸(is_direct)을 읽는다 — 표를 연다',
      edits: [{ file: 'src/flow/scope.ts', from: "from_system AS fromSystem FROM messages WHERE workspace_id = ? AND id >= ?", to: "from_system AS fromSystem, is_direct AS d FROM messages WHERE workspace_id = ? AND id >= ?" }],
      expect: [/^쓰는 SQL 의 계획/],
    },
    {
      id: 'F14',
      name: '변경 토큰에 7일 경계를 안 싣는다(한 시간 뒤에도 옛 창의 304)',
      edits: [{ file: ROUTES, from: 'notModified(req, reply, `now:${ws}:${since}`,', to: 'notModified(req, reply, `now:${ws}`,' }],
      expect: [/^now — 시가 바뀌면/],
    },
    {
      id: 'F15',
      name: '히스토리에 변경 토큰을 건다(감시 밖 재료가 바뀌어도 낡은 304)',
      edits: [{ file: ROUTES, from: '    return historyView(ws, day);', to: "    if (notModified(req, reply, `history:${ws}:${day.date}`, ['messages'])) return '';\n    return historyView(ws, day);" }],
      expect: [/^history — 감시 밖/],
    },
    {
      id: 'F16',
      name: '메시지 한 건의 워크스페이스 격리를 뺀다',
      edits: [{ file: 'src/messaging/read-one.ts', from: 'const visible = msg.workspaceId === workspace ||', to: 'const visible = true ||' }],
      expect: [/^격리 · 거절/],
    },
    {
      id: 'F17',
      name: '줄기 본문을 열람 기록에서 뺀다(access 표 read)',
      edits: [{ file: 'src/auth/access.ts', from: "'GET /threads/:id': { ...ms, read: true,", to: "'GET /threads/:id': { ...ms," }],
      expect: [/^세션 열람 기록/],
    },
    {
      id: 'F18',
      name: '기동 기록을 살아 있음 기록 뒤에 남긴다(지난 값이 지워진 뒤 읽는다)',
      edits: [
        { file: 'src/index.ts', from: '  noteHubBoot(BUILD, readAliveAt());\n  startAliveMark();', to: '  startAliveMark();\n  noteHubBoot(BUILD, readAliveAt());' },
      ],
      expect: [/^④ index\.ts/],
    },
    {
      id: 'F19',
      name: '기동 기록을 고칠 수 있다(append-only 트리거 빠짐)',
      edits: [{ file: 'drizzle/0041_main_page.sql', from: 'BEFORE UPDATE ON `hub_boots`\nFOR EACH ROW', to: 'BEFORE UPDATE ON `hub_boots`\nFOR EACH ROW WHEN 0' }],
      expect: [/^② append-only/],
    },
    {
      id: 'F20',
      name: '표가 없으면 기동이 던진다(배포 창에 허브가 못 뜬다)',
      edits: [
        {
          file: 'src/mcp/hub-boots.ts',
          from: '  try {\n    return recordHubBoot(build, aliveAtMs);\n  } catch (e) {\n    log(EV.hub.bootRecordFailed, { message: errorMessage(e) }, { err: e });\n    return null;\n  }',
          to: '  return recordHubBoot(build, aliveAtMs) ?? (log(EV.hub.bootRecordFailed, { message: errorMessage(null) }), null);',
        },
      ],
      expect: [/^⑤ 표가 없으면/],
    },
  ],
} satisfies MutationBundle;
