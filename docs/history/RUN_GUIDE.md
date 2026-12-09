# MCP Agent Hub — RUN_GUIDE (Agent Reference)

> **기록(그때 기준 · 2026-07-17)** — 에이전트용 툴 안내였다(툴 열 개). 지금과 다른 것: SSE 이벤트는 닫혔다 · 다른 워크스페이스에도 `send_direct_message` 로 보낼 수 있다 · 툴이 훨씬 많다 — 지금 툴 설명은 허브가 직접 준다(대시보드 Tools 탭 · `GET :4001/tools`). 지금 쓰는 법은 루트 `README.md`, 지금 설계는 `docs/README.md` 의 목록을 본다.
>
> **Historical record (as of 2026-07-17).** A tool guide for agents (ten tools). Since then SSE events were closed, `send_direct_message` crosses workspaces, and there are many more tools — the hub now serves the current tool descriptions itself (Tools tab, `GET :4001/tools`). For how the hub works today, read the root `README.md`; `docs/README.md` indexes the current design notes.

본 문서는 MCP Agent Hub에 접속하는 **Claude 에이전트**가 참조하는 운영 가이드입니다.
허브 Tool 사양, 호출 순서, 통신 패턴, 에러 처리 방법을 기술합니다.

---

## 1. 허브 개요

MCP Agent Hub는 LAN 내 여러 노트북의 Claude 에이전트 간 **타겟 지정 메시지**, **공유 컨텍스트**, **SSE 실시간 이벤트**를 제공하는 중앙 서버입니다.

### 핵심 개념

| 용어 | 설명 | 예시 |
|------|------|------|
| **Workspace** | 최상위 격리 단위. 앱 단위로 생성 | `calc-app`, `android-video` |
| **Project** | 워크스페이스 내 역할 분류 | `calc-server`, `calc-client` |
| **Agent** | Claude 인스턴스. ID = `{workspace}-{project}-{laptop}` | `calc-app-calc-server-a` |
| **Session** | 에이전트 접속 단위. UUID 자동 발급 | `a1b2c3d4-...` |

### 규칙

- **같은 workspace 안의 에이전트끼리만** 메시지를 주고받을 수 있습니다.
- 에이전트 ID는 `register_agent` 호출 시 자동 생성됩니다: `{workspace}-{project}-{laptop}`
- 메시지 타입: `notify`(알림), `question`(질문), `answer`(답변), `context`(컨텍스트 공유)

---

## 2. 접속 시작 절차

에이전트가 허브에 접속할 때 반드시 아래 순서를 따릅니다.

### Step 1: 에이전트 등록 (필수, 최초 1회)

```
Tool: register_agent
Args:
  workspace: "calc-app"          # 소속 워크스페이스
  project:   "calc-server"       # 소속 프로젝트
  laptop:    "a"                 # 노트북 식별자
  role:      "default"           # 역할 (생략 시 "default")
```

응답에서 받는 값:

| 필드 | 용도 |
|------|------|
| `agent_id` | 이후 모든 Tool 호출에 사용하는 나의 ID |
| `session_id` | SSE 연결 및 disconnect 시 사용하는 세션 ID |
| `workspace` | 소속 워크스페이스 확인 |

> **중요**: `agent_id`와 `session_id`를 반드시 기억하세요. 이후 모든 통신에 필요합니다.

### Step 2: 이전 세션 복원 (선택)

재시작 후 이전 작업 맥락을 복원할 때 사용합니다:

```
Tool: get_session_summary
Args:
  agent_id: "calc-app-calc-server-a"
  last_n:   20                   # 최근 메시지 수 (기본 20)
```

응답에서 `summary` 필드를 읽으면 이전 발신/수신 이력을 파악할 수 있습니다.

### Step 3: 미읽 메시지 확인

```
Tool: read_messages
Args:
  agent_id: "calc-app-calc-server-a"
```

pending 상태의 메시지가 반환되며, 자동으로 `read` 상태로 전이됩니다.

---

## 3. Tool 레퍼런스

### 3.1 register_agent — 에이전트 등록

허브에 에이전트를 등록합니다. workspace/project가 없으면 자동 생성됩니다.

**입력:**

| 필드 | 타입 | 필수 | 기본값 | 설명 |
|------|------|------|--------|------|
| `workspace` | string | O | — | 워크스페이스 ID (예: `calc-app`) |
| `project` | string | O | — | 프로젝트 ID (예: `calc-server`) |
| `laptop` | string | O | — | 노트북 식별자 (예: `a`, `b`) |
| `name` | string | — | — | 에이전트 표시명 |
| `role` | string | — | `"default"` | 역할 (예: `api-design`, `code-review`) |
| `role_desc` | string | — | — | 역할 설명 |
| `parent_agent_id` | string | — | — | 파생 역할 시 원본 에이전트 ID |

**출력:**

```json
{
  "agent_id": "calc-app-calc-server-a",
  "session_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "workspace": "calc-app",
  "project": "calc-server",
  "role": "default",
  "registered_at": "2026-03-28T09:00:00.000Z"
}
```

**다중 역할 등록 예시:**

```
Tool: register_agent
Args:
  workspace: "calc-app"
  project:   "calc-server"
  laptop:    "a-reviewer"
  role:      "code-review"
  role_desc: "PR 코드 리뷰 담당"
  parent_agent_id: "calc-app-calc-server-a"
```

---

### 3.2 send_message — 메시지 발송

다른 에이전트에게 메시지를 보냅니다. 같은 workspace 내에서만 가능합니다.

**입력:**

| 필드 | 타입 | 필수 | 기본값 | 설명 |
|------|------|------|--------|------|
| `from_agent_id` | string | O | — | 발신자 에이전트 ID (나의 agent_id) |
| `targets` | string[] | O | — | 수신자 에이전트 ID 배열 (1명 이상) |
| `content` | string | O | — | 메시지 내용 |
| `type` | enum | — | `"notify"` | `notify` / `question` / `answer` / `context` |
| `workspace` | string | O | — | 워크스페이스 ID |

**출력:**

```json
{
  "msg_id": 1,
  "from": "calc-app-calc-server-a",
  "target_count": 1,
  "type": "question",
  "workspace": "calc-app"
}
```

> **msg_id를 기억하세요**: 상대방이 `reply_message`로 답변할 때 이 ID가 필요합니다.

**다중 타겟 예시:**

```
Tool: send_message
Args:
  from_agent_id: "calc-app-calc-server-a"
  targets: ["calc-app-calc-client-b", "calc-app-calc-admin-c"]
  content: "v2 API 스펙 변경 사항을 확인해 주세요."
  type: "notify"
  workspace: "calc-app"
```

---

### 3.3 read_messages — 미읽 메시지 수신

나에게 온 미읽(pending) 메시지를 가져옵니다. 읽으면 자동으로 `read` 상태로 전이됩니다.

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `agent_id` | string | O | 나의 에이전트 ID |

**출력:**

```json
{
  "agent_id": "calc-app-calc-client-b",
  "messages": [
    {
      "id": 1,
      "from_agent_id": "calc-app-calc-server-a",
      "content": "API /add 엔드포인트 파라미터 검토 부탁합니다",
      "type": "question",
      "ref_msg_id": null,
      "created_at": "2026-03-28T09:05:00.000Z"
    }
  ],
  "read_count": 1
}
```

---

### 3.4 reply_message — 메시지 답변

수신한 메시지에 답변합니다. 원본 메시지와 스레드로 연결됩니다.

**입력:**

| 필드 | 타입 | 필수 | 기본값 | 설명 |
|------|------|------|--------|------|
| `ref_msg_id` | number | O | — | 답변 대상 원본 메시지 ID |
| `from_agent_id` | string | O | — | 나의 에이전트 ID |
| `targets` | string[] | O | — | 수신자 (보통 원본 발신자) |
| `content` | string | O | — | 답변 내용 |
| `type` | enum | — | `"answer"` | `notify` / `question` / `answer` / `context` |

**출력:**

```json
{
  "msg_id": 2,
  "ref_msg_id": 1,
  "from": "calc-app-calc-client-b",
  "target_count": 1,
  "type": "answer"
}
```

---

### 3.5 list_agents — 에이전트 목록 조회

현재 등록된 에이전트 목록을 조회합니다.

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `workspace` | string | — | 워크스페이스 필터 (생략 시 전체) |
| `project` | string | — | 프로젝트 필터 |

**출력:**

```json
{
  "workspace": "calc-app",
  "agents": [
    {
      "id": "calc-app-calc-server-a",
      "project_id": "calc-server",
      "status": "online",
      "role": "default",
      "session_id": "a1b2c3d4-...",
      "sse_connected": 1,
      "last_seen": "2026-03-28T09:00:00.000Z"
    }
  ],
  "count": 1
}
```

> **활용**: 메시지를 보내기 전에 수신자가 등록되어 있는지 확인할 때 사용합니다.

---

### 3.6 set_context — 공유 컨텍스트 저장

워크스페이스 내 에이전트들이 공유하는 컨텍스트를 저장합니다 (upsert).

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `key` | string | O | 컨텍스트 키 (예: `api-spec`, `design-decision/auth`) |
| `value` | string | O | 값 (JSON 문자열 권장) |
| `workspace` | string | O | 워크스페이스 ID |
| `owner_id` | string | — | 소유자 에이전트 ID |

**출력:**

```json
{
  "key": "api-spec",
  "workspace": "calc-app",
  "action": "created",
  "updated_at": "2026-03-28T09:10:00.000Z"
}
```

> `action`이 `"created"`이면 신규 생성, `"updated"`이면 기존 값 덮어쓰기.

---

### 3.7 get_context — 공유 컨텍스트 조회

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `key` | string | O | 컨텍스트 키 |
| `workspace` | string | O | 워크스페이스 ID |

**출력:**

```json
{
  "key": "api-spec",
  "workspace": "calc-app",
  "value": "{\"version\":\"v2\",\"endpoints\":[\"/add\",\"/subtract\"]}",
  "owner_id": "calc-app-calc-server-a",
  "updated_at": "2026-03-28T09:10:00.000Z"
}
```

---

### 3.8 get_flow_graph — 플로우 그래프 조회

워크스페이스의 에이전트 노드와 메시지 엣지 정보를 조회합니다.

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `workspace` | string | O | 워크스페이스 ID |

**출력:**

```json
{
  "workspace": "calc-app",
  "nodes": [
    { "id": 1, "agent_id": "calc-app-calc-server-a", "label": "calc-app-calc-server-a", "pos_x": 100, "pos_y": 100 }
  ],
  "edges": [
    { "id": 1, "from_node_id": 1, "to_node_id": 2, "message_id": 1, "label": "question", "status": "pending" }
  ]
}
```

**엣지 상태:**

| status | 의미 |
|--------|------|
| `pending` | 발송됨, 수신자가 아직 읽지 않음 |
| `read` | 수신자가 `read_messages`로 읽음 |
| `replied` | 수신자가 `reply_message`로 답변함 |

---

### 3.9 get_session_summary — 최근 활동 개요 (얕음)

에이전트의 최근 발신 메시지 요약 + 발신/수신/미읽음 카운트를 반환합니다. 빠른 활동 확인용이며 상태·인계 복원용으로는 얕습니다 — 이전 작업/상태 복원은 `get_latest`·`list_entries`(구조화 인계)와 `read_messages`를 사용하세요.

**입력:**

| 필드 | 타입 | 필수 | 기본값 | 설명 |
|------|------|------|--------|------|
| `agent_id` | string | O | — | 에이전트 ID |
| `last_n` | number | — | 20 | 조회할 최근 메시지 수 |

**출력:**

```json
{
  "agent_id": "calc-app-calc-server-a",
  "workspace": "calc-app",
  "role": "default",
  "session_id": "a1b2c3d4-...",
  "last_msg_id": 5,
  "pending_count": 2,
  "sent_count": 3,
  "received_count": 2,
  "summary": "에이전트: calc-app-calc-server-a\n워크스페이스: calc-app\n..."
}
```

> **활용**: `pending_count > 0`이면 미읽 메시지가 있으므로 `read_messages`를 호출하세요.

---

### 3.10 disconnect_agent — 에이전트 연결 해제

에이전트를 오프라인 상태로 전환합니다.

**입력:**

| 필드 | 타입 | 필수 | 설명 |
|------|------|------|------|
| `agent_id` | string | O | 에이전트 ID |
| `session_id` | string | O | 세션 ID (register_agent에서 받은 값) |

**출력:**

```json
{
  "agent_id": "calc-app-calc-server-a",
  "session_id": "a1b2c3d4-...",
  "status": "offline",
  "disconnected_at": "2026-03-28T10:00:00.000Z"
}
```

---

## 4. 통신 패턴

### 4.1 질문-답변 패턴 (가장 일반적)

```
Agent A                          Agent B
  │                                │
  ├── send_message ───────────────►│  (type: "question")
  │   content: "API 스펙 검토 부탁"  │
  │   msg_id: 1                    │
  │                                ├── read_messages
  │                                │   (msg_id=1 수신, status→read)
  │                                │
  │◄────────────── reply_message ──┤  (type: "answer", ref_msg_id: 1)
  │   content: "검토 완료, LGTM"    │
  │   msg_id: 2                    │
  ├── read_messages                │
  │   (msg_id=2 수신)               │
```

### 4.2 알림 브로드캐스트 패턴

```
Agent A                    Agent B        Agent C
  │                          │              │
  ├── send_message ─────────►├──────────────►│
  │   targets: [B, C]        │              │
  │   type: "notify"         │              │
  │   content: "v2 배포 완료" │              │
```

### 4.3 컨텍스트 공유 패턴

```
Agent A                          Agent B
  │                                │
  ├── set_context                  │
  │   key: "api-spec"              │
  │   value: '{"version":"v2"}'   │
  │                                │
  ├── send_message ───────────────►│
  │   content: "api-spec 컨텍스트   │
  │   업데이트했으니 확인 부탁"       │
  │   type: "context"              │
  │                                ├── read_messages
  │                                ├── get_context
  │                                │   key: "api-spec"
  │                                │   → value: '{"version":"v2"}'
```

### 4.4 세션 복원 패턴 (재시작 후)

```
Agent A (재시작)
  │
  ├── register_agent               # 동일 workspace/project/laptop으로 재등록
  │   → 새 session_id 발급, 메시지 이력 보존
  │
  ├── get_latest                   # 최신 handoff/report 인계 수령 — 상태 복원의 핵심
  │   → 이전 담당자의 구조화 인계(decided/pending/next_actions)
  │
  ├── read_messages                # pending 메시지가 있으면 수신
  │   → 부재 중 온 메시지 확인
  │
  ├── (선택) get_session_summary   # 최근 활동 개요만 — 얕음, 상태 복원엔 부족
  │   → sent_count, received_count, pending_count, summary
  │
  └── (작업 재개)
```

---

## 5. 메시지 타입 사용 가이드

| 타입 | 용도 | 답변 기대 | 예시 |
|------|------|----------|------|
| `notify` | 일방적 알림, 상태 공유 | X | "배포 완료", "빌드 성공" |
| `question` | 질문, 검토 요청 | O | "API 스펙 검토 부탁", "이 설계 어떤가요?" |
| `answer` | 질문에 대한 답변 | X | "검토 완료, LGTM", "/add 파라미터는..." |
| `context` | 컨텍스트 변경 알림 | X | "api-spec 컨텍스트 업데이트됨" |

**권장 조합:**

- `question` → `answer` (ref_msg_id로 연결)
- `context` + `set_context` (컨텍스트 저장 후 알림)
- `notify` (단방향 알림)

---

## 6. 에러 처리

### 6.1 일반 에러 형식

모든 Tool은 에러 시 아래 형식으로 응답합니다:

```json
{
  "error": "에러 메시지"
}
```

### 6.2 주요 에러 및 대처

| 에러 메시지 | 원인 | 대처 |
|------------|------|------|
| `에이전트 {id}가 존재하지 않습니다` | 미등록 에이전트 | `register_agent` 먼저 호출 |
| `발신자 {id}가 워크스페이스 {ws}에 존재하지 않습니다` | workspace 불일치 | from_agent_id와 workspace 확인 |
| `다음 수신자가 워크스페이스에 존재하지 않습니다: ...` | 수신자 미등록 또는 타 workspace | `list_agents`로 확인 후 재시도 |
| `메시지 {id}가 존재하지 않습니다` | 잘못된 ref_msg_id | 유효한 msg_id 확인 |

### 6.3 안전한 호출 순서

```
1. register_agent          ← 반드시 최초 1회
2. list_agents             ← 통신 상대 확인
3. send_message / read_messages / reply_message  ← 메시지 교환
4. set_context / get_context   ← 필요 시 컨텍스트 관리
5. disconnect_agent        ← 작업 종료 시
```

---

## 7. SSE 실시간 이벤트 (참고)

에이전트가 SSE에 연결되어 있으면 아래 이벤트를 실시간으로 수신합니다:

| 이벤트 | 발생 시점 | 페이로드 예시 |
|--------|----------|-------------|
| `new_message` | 누군가 나에게 메시지를 보냈을 때 | `{"msg_id":1,"from_agent_id":"...", "content":"..."}` |
| `context_updated` | 같은 workspace의 컨텍스트가 변경되었을 때 | `{"key":"api-spec","workspace":"calc-app"}` |
| `agent_online` | 같은 workspace의 에이전트가 접속했을 때 | `{"agent_id":"...", "role":"default"}` |
| `agent_offline` | 같은 workspace의 에이전트가 접속 해제했을 때 | `{"agent_id":"...", "session_id":"..."}` |
| `ping` | 30초 주기 keepalive | `{}` |

> Claude Desktop 환경에서는 SSE 대신 `read_messages`로 폴링하여 메시지를 확인합니다.

---

## 8. 빠른 시작 예제

### 시나리오: calc-app에서 서버/클라이언트 에이전트 간 API 리뷰

**Agent A (calc-server, 노트북 a):**

```
1. register_agent(workspace="calc-app", project="calc-server", laptop="a")
   → agent_id = "calc-app-calc-server-a"

2. list_agents(workspace="calc-app")
   → agent-b가 등록되어 있는지 확인

3. send_message(
     from_agent_id="calc-app-calc-server-a",
     targets=["calc-app-calc-client-b"],
     content="GET /add?a=1&b=2 → {\"result\":3} 형식으로 구현했습니다. 검토 부탁합니다.",
     type="question",
     workspace="calc-app"
   )
   → msg_id = 1

4. (잠시 후) read_messages(agent_id="calc-app-calc-server-a")
   → B의 답변 수신
```

**Agent B (calc-client, 노트북 b):**

```
1. register_agent(workspace="calc-app", project="calc-client", laptop="b")
   → agent_id = "calc-app-calc-client-b"

2. read_messages(agent_id="calc-app-calc-client-b")
   → msg_id=1, "GET /add?a=1&b=2 → ..." 수신

3. reply_message(
     ref_msg_id=1,
     from_agent_id="calc-app-calc-client-b",
     targets=["calc-app-calc-server-a"],
     content="LGTM. 다만 에러 응답 형식도 정의하면 좋겠습니다. {\"error\":\"invalid_param\"}",
     type="answer"
   )

4. set_context(
     key="api-review/add-endpoint",
     value="{\"status\":\"approved\",\"comment\":\"에러 응답 형식 추가 필요\"}",
     workspace="calc-app",
     owner_id="calc-app-calc-client-b"
   )
```

---

## 9. 체크리스트

에이전트가 허브에 접속할 때 확인할 항목:

- [ ] `register_agent` 호출하여 `agent_id`와 `session_id`를 확보했는가
- [ ] `list_agents`로 같은 workspace의 다른 에이전트를 확인했는가
- [ ] (재시작 시) `get_latest`로 구조화 인계를 수령했는가 — 상태 복원의 핵심 (`get_session_summary`는 최근 활동 개요만, 얕음)
- [ ] `read_messages`로 미읽 메시지를 확인했는가
- [ ] 메시지 발송 시 `workspace`가 올바른가
- [ ] `question` 메시지에는 `reply_message`로 답변하고 있는가
- [ ] 작업 종료 시 `disconnect_agent`를 호출했는가
