# MCP Agent Hub — 사용자 테스트 시나리오 및 Web UI 사용법

> **기록(그때 기준 · 2026-03-28)** — 첫 판의 손 시험 시나리오와 화면 안내다. 지금과 다른 것: 평문 http 와 로그인 없는 허브를 전제한다 · 화면이 바뀌었다 · ⛔ 여기 나오는 `drizzle-kit generate` 로 DB 를 다시 만들지 마라 — 허브가 기대는 트리거가 빠진다(지금은 `init.sh` ③ 이 `drizzle/*.sql` 을 차례로 돌린다). 지금 쓰는 법은 루트 `README.md`, 지금 설계는 `docs/README.md` 의 목록을 본다.
>
> **Historical record (as of 2026-03-28).** Manual test scenarios and a dashboard walkthrough for the first version. It assumes plain HTTP and no sign-in, and the screens have changed. ⛔ Do not recreate a database with the `drizzle-kit generate` steps shown here — that skips the triggers the hub relies on (today `init.sh` step ③ runs `drizzle/*.sql` in order). For how the hub works today, read the root `README.md`; `docs/README.md` indexes the current design notes.

| 항목 | 내용 |
|------|------|
| 작성일 | 2026-03-28 |
| 대상 | 시스템 운영자 / 개발자 |
| 전제 | Windows 11, Node.js 20+, pm2 설치 완료 |

---

## 목차

1. [서버 기동](#1-서버-기동)
2. [기동 확인 (Health Check)](#2-기동-확인)
3. [테스트 시나리오 A: 에이전트 등록](#3-테스트-시나리오-a-에이전트-등록)
4. [테스트 시나리오 B: 메시지 발송 및 수신](#4-테스트-시나리오-b-메시지-발송-및-수신)
5. [테스트 시나리오 C: 답변 스레드](#5-테스트-시나리오-c-답변-스레드)
6. [테스트 시나리오 D: 공유 컨텍스트](#6-테스트-시나리오-d-공유-컨텍스트)
7. [테스트 시나리오 E: SSE 실시간 이벤트](#7-테스트-시나리오-e-sse-실시간-이벤트)
8. [테스트 시나리오 F: 워크스페이스 격리](#8-테스트-시나리오-f-워크스페이스-격리)
9. [테스트 시나리오 G: 세션 관리 및 연결 해제](#9-테스트-시나리오-g-세션-관리-및-연결-해제)
10. [Web UI 모니터링 사용법](#10-web-ui-모니터링-사용법)
11. [Claude Desktop 연동](#11-claude-desktop-연동)
12. [문제 해결 (Troubleshooting)](#12-문제-해결)

---

## 1. 서버 기동

### 방법 1: pm2 (운영 환경)

```bash
cd <repo>

# 기동
pm2 start ecosystem.config.js

# 상태 확인
pm2 list
```

정상 기동 시 출력:

```
┌────┬────────────┬────────┬──────┬───────────┐
│ id │ name       │ uptime │ ↺    │ status    │
├────┼────────────┼────────┼──────┼───────────┤
│ 0  │ mcp-hub    │ 10s    │ 0    │ online    │
│ 1  │ hub-ui     │ 10s    │ 0    │ online    │
└────┴────────────┴────────┴──────┴───────────┘
```

### 방법 2: 개발 모드 (직접 실행)

터미널 1 — 백엔드 (MCP + REST API):
```bash
cd <repo>
npx tsx src/index.ts
```

터미널 2 — 프론트엔드 (Web UI):
```bash
cd <repo>\hub-ui
npm run dev
```

### 기동 포트 요약

| 서비스 | 포트 | URL |
|--------|------|-----|
| MCP Server | 4000 | `http://localhost:4000/mcp` |
| SSE 엔드포인트 | 4000 | `http://localhost:4000/sse?agent_id=X&session_id=Y` |
| REST API | 4001 | `http://localhost:4001/` |
| Web UI | 5173 | `http://localhost:5173/` |

---

## 2. 기동 확인

서버 기동 후 아래 3개 URL을 브라우저 또는 curl로 확인합니다.

### 2.1 REST API Health Check

```bash
curl http://localhost:4001/health
```

기대 응답:
```json
{"status":"ok","port":4001}
```

### 2.2 MCP Server 확인

```bash
curl -X POST http://localhost:4000/mcp ^
  -H "Content-Type: application/json" ^
  -H "Accept: application/json, text/event-stream" ^
  -d "{\"jsonrpc\":\"2.0\",\"id\":0,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2024-11-05\",\"capabilities\":{},\"clientInfo\":{\"name\":\"test\",\"version\":\"1\"}}}"
```

기대 응답 (SSE 형식):
```
event: message
data: {"result":{"serverInfo":{"name":"mcp-agent-hub","version":"1.0.0"},...}}
```

### 2.3 Web UI 접속

브라우저에서 **http://localhost:5173** 을 엽니다.

> 처음 접속 시 데이터가 없으면 "워크스페이스를 선택하면 플로우차트가 표시됩니다." 메시지가 나타납니다. 이것이 정상입니다.

---

## 3. 테스트 시나리오 A: 에이전트 등록

### 목적
워크스페이스/프로젝트/에이전트 3계층이 자동으로 생성되는지 확인합니다.

### 사전 준비

아래의 모든 MCP Tool 호출은 **Python 테스트 스크립트** 또는 **Claude Desktop**에서 수행합니다.

#### Python 테스트 헬퍼 (전 시나리오 공통)

아래 코드를 `test-helper.py`로 저장하고 사용합니다:

```python
import json, urllib.request

BASE = "http://localhost:4000"
session_id = None

def mcp_post(payload):
    global session_id
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream"
    }
    if session_id:
        headers["mcp-session-id"] = session_id
    req = urllib.request.Request(
        f"{BASE}/mcp",
        json.dumps(payload).encode(),
        headers,
        method="POST"
    )
    with urllib.request.urlopen(req) as r:
        if not session_id and "mcp-session-id" in r.headers:
            session_id = r.headers["mcp-session-id"]
        body = r.read().decode()
    for line in body.splitlines():
        if line.startswith("data: "):
            return json.loads(line[6:])
    return {}

def init():
    mcp_post({
        "jsonrpc": "2.0", "id": 0,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "test", "version": "1"}
        }
    })
    print(f"MCP Session: {session_id}")

def call(tool, args, rid=1):
    resp = mcp_post({
        "jsonrpc": "2.0", "id": rid,
        "method": "tools/call",
        "params": {"name": tool, "arguments": args}
    })
    text = resp.get("result", {}).get("content", [{}])[0].get("text", "{}")
    data = json.loads(text)
    print(json.dumps(data, indent=2, ensure_ascii=False))
    return data
```

### 실행 단계

```python
# test_a_register.py
exec(open("test-helper.py").read())

init()

# 1. 에이전트 A 등록 (calc-app / calc-server / 노트북 a)
print("=== 에이전트 A 등록 ===")
result_a = call("register_agent", {
    "workspace": "calc-app",
    "project": "calc-server",
    "laptop": "a",
    "name": "Server Agent A",
    "role": "default"
}, rid=1)

# 2. 에이전트 B 등록 (calc-app / calc-client / 노트북 b)
print("\n=== 에이전트 B 등록 ===")
result_b = call("register_agent", {
    "workspace": "calc-app",
    "project": "calc-client",
    "laptop": "b",
    "name": "Client Agent B",
    "role": "default"
}, rid=2)

# 3. 에이전트 목록 조회
print("\n=== 에이전트 목록 ===")
call("list_agents", {"workspace": "calc-app"}, rid=3)
```

### 기대 결과

```json
{
  "agent_id": "calc-app-calc-server-a",
  "session_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
  "workspace": "calc-app",
  "project": "calc-server",
  "role": "default",
  "registered_at": "2026-03-28T..."
}
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| A-1 | agent_id가 `{workspace}-{project}-{laptop}` 형식인가 | 응답 확인 |
| A-2 | session_id가 UUID 형식으로 자동 발급되었는가 | 응답 확인 |
| A-3 | Web UI에 워크스페이스 `calc-app`이 셀렉터에 나타나는가 | 브라우저 확인 |
| A-4 | list_agents에 2개 에이전트가 표시되는가 | 응답 확인 |

### Web UI 확인

1. 브라우저에서 `http://localhost:5173` 새로고침
2. 상단 **Workspace** 드롭다운에서 `calc-app` 선택
3. 좌측 **Agents** 패널에 2개 에이전트가 표시되는지 확인
4. 중앙 캔버스에 파란색 노드 2개가 표시되는지 확인

---

## 4. 테스트 시나리오 B: 메시지 발송 및 수신

### 목적
에이전트 간 메시지 전달과 수신 상태 전이를 확인합니다.

### 실행 단계

```python
# test_b_messaging.py
exec(open("test-helper.py").read())
init()

# 1. A → B 질문 메시지 발송
print("=== A → B 질문 발송 ===")
send_result = call("send_message", {
    "from_agent_id": "calc-app-calc-server-a",
    "targets": ["calc-app-calc-client-b"],
    "content": "API /add 엔드포인트의 파라미터 형식을 검토해 주세요.",
    "type": "question",
    "workspace": "calc-app"
}, rid=1)

msg_id = send_result.get("msg_id")
print(f"\n발송된 메시지 ID: {msg_id}")

# 2. B가 미읽 메시지 확인
print("\n=== B 미읽 메시지 확인 ===")
call("read_messages", {
    "agent_id": "calc-app-calc-client-b",
    "workspace": "calc-app"
}, rid=2)

# 3. 플로우 그래프 확인 (엣지 상태)
print("\n=== 플로우 그래프 ===")
call("get_flow_graph", {"workspace": "calc-app"}, rid=3)
```

### 기대 결과

**send_message 응답:**
```json
{
  "msg_id": 1,
  "from": "calc-app-calc-server-a",
  "target_count": 1,
  "type": "question",
  "workspace": "calc-app"
}
```

**read_messages 후:**
- 메시지 content에 "API /add 엔드포인트..." 내용 포함
- 상태가 `pending` → `read`로 전이됨

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| B-1 | msg_id가 정수로 반환되는가 | 응답 확인 |
| B-2 | read_messages에서 메시지 내용이 정확한가 | 응답 확인 |
| B-3 | Web UI 우측 Messages 패널에 메시지가 나타나는가 | 브라우저 확인 |
| B-4 | Web UI 캔버스에 A→B 방향 화살표 엣지가 나타나는가 | 브라우저 확인 |
| B-5 | 엣지 라벨에 "question"이 표시되는가 | 브라우저 확인 |

### Web UI 확인

1. 중앙 캔버스에서 A노드 → B노드 사이 **점선 화살표** 확인 (pending 상태)
2. `read_messages` 호출 후 **새로고침** 버튼 클릭 → 점선이 **파란 실선**으로 변경 (read 상태)
3. 우측 **Messages** 패널에 노란 `question` 태그가 붙은 메시지 확인

---

## 5. 테스트 시나리오 C: 답변 스레드

### 목적
reply_message로 메시지 스레드가 형성되고, 엣지 상태가 `replied`로 전이되는지 확인합니다.

### 실행 단계

```python
# test_c_reply.py
exec(open("test-helper.py").read())
init()

# 1. B → A 답변 발송 (ref_msg_id = 위에서 받은 msg_id)
# 이전 시나리오의 msg_id를 사용하세요
MSG_ID = 1  # ← send_message에서 받은 msg_id로 교체

print("=== B → A 답변 ===")
call("reply_message", {
    "ref_msg_id": MSG_ID,
    "from_agent_id": "calc-app-calc-client-b",
    "targets": ["calc-app-calc-server-a"],
    "content": "/add는 JSON body {a: number, b: number} 형식입니다. 검토 완료.",
    "type": "answer"
}, rid=1)

# 2. 플로우 그래프에서 상태 확인
print("\n=== 플로우 그래프 (replied 확인) ===")
graph = call("get_flow_graph", {"workspace": "calc-app"}, rid=2)

# 엣지 상태 출력
for edge in graph.get("edges", []):
    print(f"  Edge #{edge['id']}: {edge['label']} → status={edge['status']}")
```

### 기대 결과

```
Edge #1: question → status=replied    ← 원본이 replied로 전이
Edge #2: answer  → status=pending     ← 새 답변 엣지
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| C-1 | 원본 메시지의 flow_edge가 `replied` 상태인가 | get_flow_graph 응답 |
| C-2 | 새 답변 엣지가 B→A 방향으로 생성되었는가 | get_flow_graph 응답 |
| C-3 | Web UI에서 원본 엣지가 **굵은 녹색 실선**으로 변경되었는가 | 브라우저 확인 |
| C-4 | Messages 패널에 `↩ #1` 형태로 스레드 참조가 표시되는가 | 브라우저 확인 |

### Web UI 확인

1. **새로고침** 클릭
2. A→B 엣지: **굵은 녹색 실선** (replied)
3. B→A 엣지: **회색 점선 애니메이션** (pending — 아직 A가 읽지 않음)
4. 우측 Messages 패널에서 녹색 `answer` 태그 + `↩ #1` 참조 확인

---

## 6. 테스트 시나리오 D: 공유 컨텍스트

### 목적
에이전트 간 공유 컨텍스트(예: API 스펙)를 저장하고 조회할 수 있는지 확인합니다.

### 실행 단계

```python
# test_d_context.py
exec(open("test-helper.py").read())
init()

# 1. 컨텍스트 저장
print("=== API 스펙 저장 ===")
call("set_context", {
    "key": "api-spec",
    "value": "{\"version\":\"v2\",\"endpoints\":[\"/add\",\"/subtract\",\"/multiply\"]}",
    "workspace": "calc-app",
    "owner_id": "calc-app-calc-server-a"
}, rid=1)

# 2. 컨텍스트 조회
print("\n=== API 스펙 조회 ===")
call("get_context", {
    "key": "api-spec",
    "workspace": "calc-app"
}, rid=2)

# 3. 컨텍스트 업데이트 (upsert)
print("\n=== API 스펙 업데이트 ===")
call("set_context", {
    "key": "api-spec",
    "value": "{\"version\":\"v3\",\"endpoints\":[\"/add\",\"/subtract\",\"/multiply\",\"/divide\"]}",
    "workspace": "calc-app",
    "owner_id": "calc-app-calc-server-a"
}, rid=3)

# 4. 업데이트 확인
print("\n=== 업데이트 확인 ===")
call("get_context", {
    "key": "api-spec",
    "workspace": "calc-app"
}, rid=4)
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| D-1 | set_context 응답에 `action: "created"` 표시 | 응답 확인 |
| D-2 | get_context로 저장된 값이 정확히 반환되는가 | 응답 확인 |
| D-3 | 두 번째 set_context 응답에 `action: "updated"` 표시 | 응답 확인 |
| D-4 | 업데이트 후 version이 v3으로 변경되었는가 | 응답 확인 |

---

## 7. 테스트 시나리오 E: SSE 실시간 이벤트

### 목적
SSE 연결을 통해 실시간 이벤트(new_message, ping)가 수신되는지 확인합니다.

### 실행 단계

**터미널 1** — SSE 수신 대기:

```bash
curl -N "http://localhost:4000/sse?agent_id=calc-app-calc-client-b&session_id=테스트용-세션-ID"
```

> `session_id`는 시나리오 A에서 agent B 등록 시 발급된 session_id를 사용합니다.

기대 출력 (30초 이내):
```
data: {"event":"ping"}
```

**터미널 2** — 메시지 발송 (시나리오 B의 Python 스크립트 또는 아래):

```python
exec(open("test-helper.py").read())
init()
call("send_message", {
    "from_agent_id": "calc-app-calc-server-a",
    "targets": ["calc-app-calc-client-b"],
    "content": "SSE 테스트: 이 메시지가 실시간으로 보이나요?",
    "type": "notify",
    "workspace": "calc-app"
})
```

**터미널 1 기대 출력:**
```
event: new_message
data: {"msg_id":3,"from_agent_id":"calc-app-calc-server-a","content":"SSE 테스트: 이 메시지가 실시간으로 보이나요?","type":"notify","workspace":"calc-app"}
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| E-1 | SSE 연결 시 30초 이내 ping 이벤트 수신 | 터미널 1 출력 |
| E-2 | send_message 호출 즉시 new_message 이벤트 수신 | 터미널 1 출력 |
| E-3 | 이벤트에 msg_id, from_agent_id, content 포함 | 이벤트 데이터 확인 |
| E-4 | Web UI 좌측 Agents 패널에서 agent B의 상태 점이 초록색인가 | 브라우저 확인 |

### SSE 연결 종료

터미널 1에서 `Ctrl+C`로 SSE 연결을 종료합니다.

---

## 8. 테스트 시나리오 F: 워크스페이스 격리

### 목적
서로 다른 워크스페이스의 에이전트 간 메시지가 차단되는지 확인합니다.

### 실행 단계

```python
# test_f_isolation.py
exec(open("test-helper.py").read())
init()

# 1. 다른 워크스페이스에 에이전트 등록
print("=== 다른 워크스페이스 에이전트 등록 ===")
call("register_agent", {
    "workspace": "video-app",
    "project": "video-encoder",
    "laptop": "c",
    "role": "default"
}, rid=1)

# 2. 크로스 워크스페이스 메시지 시도 (차단되어야 함)
print("\n=== 크로스 워크스페이스 메시지 시도 ===")
result = call("send_message", {
    "from_agent_id": "calc-app-calc-server-a",
    "targets": ["video-app-video-encoder-c"],
    "content": "이 메시지는 차단되어야 합니다",
    "type": "notify",
    "workspace": "calc-app"
}, rid=2)

# 3. 격리 확인
if "error" in result:
    print("\n✓ 격리 성공: 크로스 워크스페이스 메시지가 차단되었습니다.")
else:
    print("\n✗ 격리 실패: 메시지가 전송되었습니다!")
```

### 기대 결과

```json
{
  "error": "다음 수신자가 워크스페이스 calc-app에 존재하지 않습니다: video-app-video-encoder-c"
}
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| F-1 | 에러 메시지에 차단 사유가 명시되는가 | 응답 확인 |
| F-2 | 다른 워크스페이스 선택 시 해당 에이전트만 표시되는가 | Web UI 셀렉터 변경 |

---

## 9. 테스트 시나리오 G: 세션 관리 및 연결 해제

### 목적
세션 요약 조회와 에이전트 강제 연결 해제 기능을 확인합니다.

### 실행 단계

```python
# test_g_session.py
exec(open("test-helper.py").read())
init()

# 1. 세션 요약 조회
print("=== Agent A 세션 요약 ===")
call("get_session_summary", {
    "agent_id": "calc-app-calc-server-a",
    "last_n": 10
}, rid=1)

# 2. REST API로 세션 정보 조회
import urllib.request, json
with urllib.request.urlopen("http://localhost:4001/agents/calc-app-calc-server-a/sessions") as r:
    session_info = json.loads(r.read())
    print("\n=== REST API 세션 정보 ===")
    print(json.dumps(session_info, indent=2))

agent_session_id = session_info.get("session_id")

# 3. 에이전트 강제 연결 해제
print("\n=== 에이전트 연결 해제 ===")
call("disconnect_agent", {
    "agent_id": "calc-app-calc-server-a",
    "session_id": agent_session_id
}, rid=2)

# 4. 해제 후 상태 확인
print("\n=== 해제 후 에이전트 목록 ===")
call("list_agents", {"workspace": "calc-app"}, rid=3)
```

### 기대 결과

**세션 요약:**
```json
{
  "agent_id": "calc-app-calc-server-a",
  "workspace": "calc-app",
  "sent_count": 2,
  "received_count": 1,
  "pending_count": 1,
  "summary": "에이전트: calc-app-calc-server-a\n워크스페이스: calc-app\n..."
}
```

**연결 해제 후:**
```json
{
  "agent_id": "calc-app-calc-server-a",
  "status": "offline",
  "disconnected_at": "2026-03-28T..."
}
```

### 확인 포인트

| # | 확인 항목 | 확인 방법 |
|---|----------|----------|
| G-1 | sent_count, received_count가 이전 시나리오와 일치하는가 | 응답 확인 |
| G-2 | disconnect 후 status가 "offline"인가 | 응답 확인 |
| G-3 | Web UI에서 에이전트 상태 점이 회색으로 변경되는가 | 브라우저 확인 |

---

## 10. Web UI 모니터링 사용법

### 10.1 접속

브라우저에서 **http://localhost:5173** 을 엽니다.

> LAN 내 다른 PC에서 접속하려면 `http://허브서버IP:5173` 을 사용합니다 (예: `http://192.168.1.200:5173`).

### 10.2 화면 구성

```
┌─────────────────────────────────────────────────────────┐
│ MCP Agent Hub    [Workspace ▼ calc-app]  [새로고침]     │  ← 헤더
├──────────┬──────────────────────────┬───────────────────┤
│ AGENTS   │                          │ MESSAGES          │
│ ────── ● │    ┌──────────┐          │ ────── 5 rows     │
│          │    │ Server A │          │                   │
│ ● agent-a│    │ agent-id │───────►  │ [question] #1     │
│   default│    └──────────┘          │ from: agent-a     │
│   online │          │               │ "API /add 엔드..." │
│   18:30  │          ▼               │                   │
│          │    ┌──────────┐          │ [answer] #2 ↩ #1  │
│ ● agent-b│    │ Client B │          │ from: agent-b     │
│   default│    │ agent-id │          │ "/add는 JSON..."  │
│   online │    └──────────┘          │                   │
│   18:31  │                          │ [notify] #3       │
│          │   [Controls] [MiniMap]   │ from: agent-a     │
│          │                          │ "SSE 테스트..."    │
└──────────┴──────────────────────────┴───────────────────┘
```

### 10.3 헤더 영역

| 요소 | 설명 |
|------|------|
| **MCP Agent Hub** | 시스템 제목 |
| **Workspace 드롭다운** | 모니터링할 워크스페이스 선택. 변경 시 전체 데이터 갱신 |
| **새로고침 버튼** | 수동 데이터 갱신 (자동 갱신: 5초 주기) |
| **에러 표시** | REST API 연결 실패 시 빨간 배경으로 에러 메시지 표시 |

### 10.4 좌측 패널: Agents (에이전트 목록)

| 요소 | 의미 |
|------|------|
| **SSE 상태 점** (패널 헤더 우측) | 🟢 녹색: SSE 연결 중 / 🟡 노란색: 연결 시도 중 / ⚪ 회색: 미연결 |
| **에이전트별 상태 점** | 🟢 녹색: SSE 연결 활성 (`sse_connected=1`) / ⚪ 회색: 오프라인 |
| **에이전트 ID** | `{workspace}-{project}-{laptop}` 형식 |
| **역할 표시** | `default`가 아닌 경우 보라색으로 역할명 표시 |
| **상태 + 시간** | `online · 18:30:45` 형식으로 마지막 활동 시각 표시 |

### 10.5 중앙 패널: FlowChart (플로우차트)

ReactFlow 기반 인터랙티브 플로우차트입니다.

#### 노드 (에이전트)

| 요소 | 설명 |
|------|------|
| **파란 박스** | 에이전트 1개를 나타냄 (기본 색상 `#3B8BD4`) |
| **굵은 글씨** | 에이전트 표시명 또는 ID |
| **작은 글씨** | 에이전트 전체 ID |
| **드래그** | 노드를 마우스로 드래그하여 위치 조정 가능 |

#### 엣지 (메시지 경로)

| 엣지 스타일 | 상태 | 의미 |
|------------|------|------|
| **회색 점선 + 애니메이션** | `pending` | 발송됨, 아직 읽지 않음 |
| **파란 실선** | `read` | 수신자가 메시지를 읽음 |
| **굵은 녹색 실선** | `replied` | 수신자가 답변함 |

#### 컨트롤

| 컨트롤 | 위치 | 기능 |
|--------|------|------|
| **+/- 버튼** | 좌측 하단 | 줌 인/아웃 |
| **Fit View** | 좌측 하단 | 전체 노드가 보이도록 자동 조정 |
| **MiniMap** | 우측 하단 | 전체 그래프 축소 미리보기 |
| **마우스 휠** | 캔버스 위 | 줌 인/아웃 |
| **마우스 드래그** | 빈 공간 | 캔버스 이동 |

### 10.6 우측 패널: Messages (메시지 이력)

| 요소 | 설명 |
|------|------|
| **메시지 수** | 헤더에 `N rows`로 전체 건수 표시 |
| **SSE 이벤트** | 마지막으로 수신된 SSE 이벤트 타입 (녹색 `[SSE]` 태그) |
| **타입 태그** | 메시지 유형별 색상 구분 |
| **스레드 참조** | `↩ #N` 형태로 원본 메시지 ID 참조 |
| **발신자** | `from: agent-id` 형태 |
| **내용** | 메시지 본문 (긴 경우 한 줄로 말줄임) |
| **시간** | 발송 시각 |

#### 메시지 타입 색상

| 타입 | 색상 | 용도 |
|------|------|------|
| `notify` | 🔵 파란색 배경 | 일반 알림 |
| `question` | 🟡 노란색 배경 | 질문/요청 |
| `answer` | 🟢 녹색 배경 | 답변/응답 |
| `context` | 🟣 보라색 배경 | 컨텍스트 공유 |

### 10.7 자동 갱신

Web UI는 **5초 간격**으로 REST API를 폴링하여 데이터를 자동 갱신합니다.

- 워크스페이스 변경 시 즉시 갱신
- **새로고침** 버튼으로 수동 갱신
- 에이전트가 메시지를 보내면 최대 5초 후 UI 반영

### 10.8 REST API 직접 조회

Web UI 외에도 REST API를 직접 호출하여 데이터를 확인할 수 있습니다:

```bash
# 워크스페이스 목록
curl http://localhost:4001/workspaces

# 에이전트 목록 (워크스페이스별)
curl "http://localhost:4001/agents?workspace=calc-app"

# 메시지 이력
curl "http://localhost:4001/messages?workspace=calc-app&limit=20"

# 플로우 그래프 데이터
curl "http://localhost:4001/flow-graph?workspace=calc-app"

# 에이전트 세션 정보
curl http://localhost:4001/agents/calc-app-calc-server-a/sessions

# 서버 상태
curl http://localhost:4001/health
```

---

## 11. Claude Desktop 연동

### 11.1 설정 파일 위치

```
%APPDATA%\Claude\claude_desktop_config.json
```

### 11.2 설정 내용

```json
{
  "mcpServers": {
    "mcp-agent-hub": {
      "url": "http://192.168.1.200:4000/mcp"
    }
  }
}
```

> `192.168.1.200`을 허브 서버의 실제 IP 주소로 변경하세요.

### 11.3 Claude Desktop에서 사용하기

1. Claude Desktop 재시작
2. 새 대화에서 MCP Tool 목록 확인 (10개 Tool 표시)
3. Claude에게 에이전트 등록 요청:

```
register_agent를 호출하여 workspace=calc-app, project=calc-server, laptop=a로 등록해 주세요.
```

4. 등록 후 메시지 발송:

```
send_message로 calc-app-calc-client-b에게 "API 리뷰 부탁합니다" 메시지를 보내 주세요.
type은 question으로, workspace는 calc-app으로 설정하세요.
```

---

## 12. 문제 해결

### 12.1 서버가 기동되지 않음

| 증상 | 원인 | 해결 |
|------|------|------|
| `EADDRINUSE` | 포트 이미 사용 중 | `taskkill /F /IM node.exe` 후 재기동 |
| pm2 `waiting...` | 프로세스 반복 크래시 | `pm2 logs mcp-hub` 로 에러 확인 |
| `MODULE_NOT_FOUND` | 의존성 미설치 | `npm install` 실행 |

### 12.2 Web UI가 표시되지 않음

| 증상 | 원인 | 해결 |
|------|------|------|
| 빈 화면 | REST API 미기동 | `curl http://localhost:4001/health` 확인 |
| "워크스페이스를 선택하면..." | 데이터 없음 | 시나리오 A(에이전트 등록)부터 실행 |
| 노드 없음, 엣지 없음 | 다른 워크스페이스 선택됨 | 워크스페이스 드롭다운 변경 |

### 12.3 메시지가 전달되지 않음

| 증상 | 원인 | 해결 |
|------|------|------|
| "워크스페이스에 존재하지 않습니다" | 발신자/수신자 미등록 | `register_agent` 먼저 실행 |
| "워크스페이스에 존재하지 않습니다" | 워크스페이스 불일치 | workspace 파라미터 확인 |
| SSE 이벤트 미수신 | SSE 미연결 | `GET /sse?agent_id=&session_id=` 확인 |

### 12.4 pm2 로그 확인

```bash
# MCP 서버 로그
pm2 logs mcp-hub --lines 50

# Web UI 로그
pm2 logs hub-ui --lines 20

# 에러만 보기
pm2 logs mcp-hub --err --lines 30
```

### 12.5 DB 초기화 (전체 리셋)

> **주의**: 모든 데이터가 삭제됩니다.

```bash
pm2 stop all
del <repo>\hub.db
del <repo>\hub.db-shm
del <repo>\hub.db-wal
npx drizzle-kit generate
npx drizzle-kit migrate
pm2 restart all
```

---

## 부록: 전체 테스트 순서 요약

모든 시나리오를 순서대로 실행하여 전체 기능을 검증합니다:

| 순서 | 시나리오 | 핵심 확인 사항 | 소요 시간 |
|------|---------|---------------|----------|
| 0 | 서버 기동 | pm2 online, health OK | 1분 |
| A | 에이전트 등록 | 3계층 생성, UUID 발급, 노드 표시 | 2분 |
| B | 메시지 발송/수신 | 엣지 생성, pending→read 전이 | 2분 |
| C | 답변 스레드 | ref_msg_id 연결, replied 전이, 녹색 엣지 | 2분 |
| D | 공유 컨텍스트 | upsert, 격리, updated_at | 2분 |
| E | SSE 실시간 | ping, new_message 이벤트 수신 | 3분 |
| F | 워크스페이스 격리 | 크로스 워크스페이스 차단 | 1분 |
| G | 세션 관리 | 요약 조회, disconnect, offline | 2분 |
| — | **합계** | | **약 15분** |
