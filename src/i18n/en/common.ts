// English — messages shared by several areas (workspace / agent not found ...)
// Keys = the Korean originals (tr`…` · {0} {1} … = values) — generated from the source, translated by agents (D7: responses · REST text are
// agent-reviewed) · terms = test/i18n-exp/translate-guide.md · check = npx tsx scripts/i18n-msgs.ts check.
import type { Msgs } from '.';

export const common: Msgs = {
  // src/entries/list.ts:142 (+1)
  "더 오래된 것 이어 받기: 같은 조건 + before_id={0}. ":
    "Continue with older ones: same conditions + before_id={0}. ",
  // src/reports/status.ts:301 (+1)
  "없음":
    "none",
  // src/tools/caller-check.ts:79 (+12)
  "워크스페이스 {0}가 존재하지 않습니다.":
    "Workspace {0} does not exist.",
  // src/tools/delete-agent.ts:35 (+4)
  "에이전트 {0}가 존재하지 않습니다.":
    "Agent {0} does not exist.",
  // src/tools/feature-guide/patch.ts:62 (+2)
  "{0}/{1} 가이드가 없습니다.":
    "Guide {0}/{1} does not exist.",
  // src/tools/feature-guide/write.ts:70 (+1)
  "워크스페이스 {0}가 존재하지 않습니다. (먼저 register_agent로 워크스페이스가 생성되어야 합니다)":
    "Workspace {0} does not exist. (The workspace must first be created by register_agent)",
  // src/tools/files.ts:485 (+2)
  "통째로 보내면 {0}자라 허브의 응답 한도를 넘습니다(한도 {1}자) — ":
    "Sent whole, the response would be {0} characters, which exceeds the hub's response limit ({1} characters) — ",
};
