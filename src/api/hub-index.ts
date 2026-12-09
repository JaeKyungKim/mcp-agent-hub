// 루트 색인 `GET /` — MCP(4000)·REST(4001) 두 포트가 **같은 내용**을 답한다.
//
// 왜: curl 로 허브를 더듬는 에이전트(스크립트를 짜는 쪽)가 처음 닿는 자리인데 두 포트 모두 404 였다.
// 거기서 "기다릴 땐 어디를 보면 되나" 가 바로 보이게 한다(소유자 요청 2026-10-06 — DM 없이 스스로 찾게).
// 주소는 요청이 들어온 호스트로 만든다(`restBase` — 파일 보관소·안내문과 같은 규칙).
import { filesConfig, restBase } from '../files/store';
import { hubScheme } from '../util/hub-tls';
import { hubMcpPort } from '../util/ports';
import { agentIdPlaceholder, inboxPlaceholderUrl, waitHowto } from '../messaging/inbox';
import { WAIT_INBOX_SCRIPT, agentScriptUrl } from '../agent-scripts/catalog';
import { tr } from '../i18n';

function hostOf(requestUrl: string): string {
  let host = '127.0.0.1';
  try {
    host = new URL(requestUrl).hostname || host;
  } catch {
    /* 기본값 */
  }
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

/** `requestUrl` = 들어온 요청의 절대 주소(Host 헤더로 만든 것). */
export function hubIndex(requestUrl: string, env: NodeJS.ProcessEnv = process.env) {
  const rest = restBase(filesConfig(env), requestUrl);
  // 기본값 = src/util/ports.ts(src/index.ts 의 PORT_MCP 와 같은 출처) — env 는 부를 때마다 읽는다(filesConfig 와 같은 이유).
  const mcpPort = hubMcpPort(env);
  return {
    name: 'mcp-agent-hub',
    mcp: `${hubScheme()}://${hostOf(requestUrl)}:${mcpPort}/mcp`,
    rest,
    inbox: {
      url: inboxPlaceholderUrl(rest),
      how: tr`${agentIdPlaceholder()} = register_agent 가 준 자기 ID. 새 메시지를 기다릴 때 ${waitHowto()}`,
      script: agentScriptUrl(rest, WAIT_INBOX_SCRIPT),
    },
    scripts: {
      url: `${rest}/scripts`,
      how: tr`허브가 권하는 스크립트 목록 — 각 항목의 url 을 curl 로 받아 셸로 돌린다(쓰는 법·종료 코드·sha256 포함)`,
    },
    endpoints: {
      'GET /agents/<agent_id>/inbox': tr`안 읽은 메시지 개수만 — 쓰기·읽음 처리 없음(REST)`,
      'GET /scripts': tr`허브가 권하는 스크립트 목록 · GET /scripts/<file> 가 본문(REST)`,
      'GET /health': tr`허브 상태 · 실행 중인 커밋 · 툴 수(REST)`,
      'GET /tools': tr`MCP 툴 목록과 설명(REST)`,
      'POST /mcp': tr`MCP(Streamable HTTP) — 메시지 받기·보내기는 MCP 툴 read_messages·send_message`,
    },
  };
}
