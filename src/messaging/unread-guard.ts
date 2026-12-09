// 보내기 전 미읽 확인 — send_message · reply_message · send_direct_message 의 선택 인자 `require_no_unread`.
//
// 왜(2026-10-10 · team_a 에이전트 요청 ③): "읽지 않은 메시지가 있는데 보내는 실수가 반복돼" 그쪽 kit 에 send_guarded.sh 를
// 따로 두고 썼다(그날만 네 번 막았다). 클라이언트마다 같은 스크립트를 두는 대신 서버에서 한다("해법은 서버 내장").
// 기본은 꺼짐 — 켠 호출만 달라진다(기존 호출은 바이트까지 그대로).
//
// 계약: 거절은 **아무것도 쓰지 않는다**(touchAgent 도 안 한다 — 배달 함수보다 먼저 본다). 셈은 inbox 와 같다
// (`readInbox` = read_messages 기본 모드가 받아 갈 수). ⚠️ 확인하는 순간과 쓰는 순간 사이에 도착한 메시지는 못 막는다 —
// 에이전트 스크립트도 같은 틈이 있었고(그쪽 확인), 잠금으로 닫을 일이 아니다.
import { z } from 'zod';
import { readInbox } from './inbox';
import { err } from '../tools/_response';
import { tr } from '../i18n';

export const requireNoUnreadArg = z
  .boolean()
  .optional()
  .describe(
    'true 면 **내게 안 읽은 메시지가 있을 때 보내지 않고** unread_pending 으로 거절합니다(아무것도 쓰지 않음 · 기본 false). ' +
      '확인과 발송 사이에 도착한 메시지는 막지 못합니다.',
  );

/** 켜졌고 미읽이 있으면 거절 응답, 아니면 null. 발신자가 없으면 null — 그 오류는 배달 함수가 늘 하던 말로 낸다. */
export function unreadRefusal(fromAgentId: string, enabled: boolean | undefined) {
  if (!enabled) return null;
  const box = readInbox(fromAgentId);
  if (!box || box.pending === 0) return null;
  return err(
    'unread_pending',
    tr`안 읽은 메시지가 ${box.pending}건 있어 보내지 않았습니다. read_messages 로 받아 확인한 뒤 다시 보내세요.`,
    { pending: box.pending, latest_msg_id: box.latestMsgId },
  );
}
