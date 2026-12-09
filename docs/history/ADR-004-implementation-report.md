# ADR-004 | MCP Agent Hub — 최종 구현 결과 보고서

> **기록(그때 기준 · 2026-03-28)** — 첫 판의 구현 결과 보고다. 지금과 다른 것: 에이전트용 SSE 푸시(`/sse`)는 닫혔다 · 대시보드 구성 · 서버(vite 가 아니라 `hub-ui/ui-server.ts`) · 툴 목록 · 디렉터리 구조가 바뀌었다 · HTTPS 와 로그인이 생겼다. 지금 쓰는 법은 루트 `README.md`, 지금 설계는 `docs/README.md` 의 목록을 본다.
>
> **Historical record (as of 2026-03-28).** The implementation report of the first version. Since then the agent SSE push (`/sse`) was closed, the dashboard, its server (`hub-ui/ui-server.ts`, not Vite), the tool list and the folder layout changed, and HTTPS and sign-in were added. For how the hub works today, read the root `README.md`; `docs/README.md` indexes the current design notes.

| 항목 | 내용 |
|------|------|
| ADR 번호 | ADR-004 |
| 제목 | MCP Agent Hub — 최종 구현 결과 보고서 |
| 이전 ADR | ADR-001 (LAN 양방향 MCP), ADR-002 (멀티 워크스페이스 에이전트 허브), ADR-003 (기능분해 개발계획서), DEV-001 (SSE 푸시 + 다중 역할) |
| 작성일 | 2026-03-28 |
| 상태 | 구현 완료 (Implemented) |

---

## 1. 개요

본 문서는 ADR-003 기능분해 개발계획서에서 수립한 7단계(Phase 1~6) 개발 계획에 대한 **최종 구현 결과**를 보고한다. 모든 Phase가 수락 기준을 충족하여 완료되었으며, pm2 기반 운영 환경이 구성되었다.

### 1.1 시스템 요약

LAN 기반 멀티 워크스페이스 에이전트 허브. 서로 다른 노트북의 Claude 에이전트들이 MCP 프로토콜로 허브에 연결하여 타겟 지정 메시지를 주고받고, 공유 컨텍스트를 관리하며, Web UI 플로우차트로 통신 흐름을 시각화한다.

### 1.2 실행 서비스 현황

| 서비스 | pm2 프로세스 | 포트 | 역할 |
|--------|-------------|------|------|
| MCP Server + REST API | `mcp-hub` | 4000 (MCP) + 4001 (REST) | Claude Desktop 연결, Tool 제공, SSE 푸시, Web UI API |
| Web UI | `hub-ui` | 5173 | ReactFlow 기반 플로우차트 대시보드 |

---

## 2. Phase별 구현 결과

### Phase 1: DB 스키마 + 초기화

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`, `tsconfig.json` |
| 테이블 수 | 9개 (workspaces, projects, agents, messages, message_targets, shared_context, flow_nodes, flow_edges, sse_connections) |

**검증 결과:**
- `PRAGMA journal_mode` → `wal` 확인
- `PRAGMA foreign_keys` → `1` 확인
- agents 테이블 12컬럼 (DEV-001 확장: session_id, role, role_desc, parent_agent_id, sse_connected, sse_connected_at)
- shared_context 복합 PK (key, workspace_id) 정상
- FK 무결성 위반 시 에러 발생 확인

### Phase 2: MCP 서버 코어 (3 Tools)

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `src/index.ts`, `src/tools/register-agent.ts`, `src/tools/send-message.ts`, `src/tools/list-agents.ts` |
| Tools | `register_agent`, `send_message`, `list_agents` |

**검증 결과:**
- MCP 서버 포트 4000 기동 (`McpServer` + `StreamableHTTPServerTransport` + `createMcpExpressApp`)
- `register_agent` → workspace/project/agent/flow_node 4계층 자동 생성, session_id UUID 자동 발급
- `send_message` → messages + message_targets (status=pending) + flow_edges (status=pending) 생성
- `list_agents` → workspace/project 필터링, role·session_id·sse_connected 포함 반환
- 워크스페이스 격리: 타 workspace 타겟 send_message 시 에러 반환 확인

### Phase 3: 고급 메시징 + 공유 컨텍스트 (5 Tools)

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `src/tools/read-messages.ts`, `src/tools/reply-message.ts`, `src/tools/set-context.ts`, `src/tools/get-context.ts`, `src/tools/get-flow-graph.ts` |
| Tools | `read_messages`, `reply_message`, `set_context`, `get_context`, `get_flow_graph` |

**검증 결과 (8/8 PASS):**

| Tool | 검증 항목 | 결과 |
|------|----------|------|
| `read_messages` | pending→read 상태 전이 + flow_edges→read | PASS |
| `reply_message` | ref_msg_id 스레드 연결 + 원본 flow_edge→replied | PASS |
| `set_context` | workspace+key upsert (created/updated) | PASS |
| `get_context` | workspace 격리 조회 | PASS |
| `get_flow_graph` | {nodes[], edges[]} 반환 | PASS |
| workspace 격리 | 타 workspace send_message 거부 | PASS |
| edge 상태 | pending→read→replied 3단계 전이 | PASS |
| context 격리 | 타 workspace context 접근 불가 | PASS |

### Phase 3.5: SSE 실시간 푸시 + 세션 관리 (DEV-001)

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `src/sse/connection-manager.ts`, `src/sse/events.ts`, `src/tools/get-session-summary.ts`, `src/tools/disconnect-agent.ts` |
| Tools | `get_session_summary`, `disconnect_agent` |

**SSE 인프라:**

| 구성 요소 | 구현 내용 |
|----------|----------|
| 연결 관리 | `Map<agentId:sessionId, Response>` 인메모리 맵 |
| 엔드포인트 | `GET /sse?agent_id=X&session_id=Y` (port 4000) |
| 이벤트 | `new_message`, `context_updated`, `agent_online`, `agent_offline`, `ping` |
| Keepalive | 30초 주기 ping |
| DB 동기화 | `sse_connected` 플래그 + `sse_connections` 테이블 |
| 서버 재시작 | `sseResetAll()` — 모든 연결 상태 초기화 |

**검증 결과:**
- SSE 연결 수립 → DB `sse_connected=1` + `sse_connections` 레코드 생성
- `send_message` 시 타겟에 `new_message` SSE 이벤트 즉시 전달
- `set_context` 시 워크스페이스 내 `context_updated` 브로드캐스트
- `register_agent` 시 `agent_online` 브로드캐스트
- `disconnect_agent` → SSE 강제 종료 + DB offline + `agent_offline` 브로드캐스트
- `get_session_summary` → sent/received/pending 카운트 및 메시지 요약 정상 반환

### Phase 4: REST API (Fastify)

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `src/api/index.ts` |
| 포트 | 4001 |

**엔드포인트 검증:**

| 엔드포인트 | 메서드 | 결과 |
|-----------|--------|------|
| `/health` | GET | PASS — `{"status":"ok","port":4001}` |
| `/workspaces` | GET | PASS — 워크스페이스 배열 반환 |
| `/agents?workspace=` | GET | PASS — workspace/project 필터 동작 |
| `/agents/:id/sessions` | GET | PASS — session_id, sse_connected, active_sessions 포함 |
| `/agents/:id/sessions/:sid` | DELETE | PASS — SSE 강제 종료 + `agent_offline` 이벤트 |
| `/messages?workspace=&agent_id=&limit=` | GET | PASS — 발신+수신 메시지 통합 조회 |
| `/flow-graph?workspace=` | GET | PASS — `{workspace, nodes[], edges[]}` 반환 |

### Phase 5: Web UI (React + ReactFlow)

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `hub-ui/` 디렉토리 전체 |
| 빌드 | TypeScript 오류 0건, 228 modules, 409 KB gzip:132 KB |

**UI 구성:**

| 파일 | 역할 |
|------|------|
| `src/store/useFlowStore.ts` | Zustand 스토어 — nodes, edges, agents, messages, SSE status |
| `src/components/FlowChart.tsx` | ReactFlow 캔버스 — 노드 색상/엣지 상태별 스타일 (pending=점선 회색, read=실선 파랑, replied=굵은 녹색) |
| `src/components/AgentList.tsx` | 좌측 사이드바 — 에이전트 목록, SSE 연결 상태 표시 |
| `src/components/MessagePanel.tsx` | 우측 사이드바 — 메시지 이력, 타입별 색상 태그, ref_msg_id 스레드 표시 |
| `src/App.tsx` | 메인 레이아웃 — 워크스페이스 셀렉터, 5초 폴링, 새로고침 버튼 |
| `vite.config.ts` | Vite + Tailwind v4 + `/api`→4001 프록시 |

**기술 스택:**

| 계층 | 라이브러리 | 버전 |
|------|----------|------|
| UI 프레임워크 | React | 19.2.x |
| 플로우차트 | @xyflow/react | 12.10.x |
| 상태관리 | Zustand | 5.0.x |
| 스타일 | Tailwind CSS | 4.2.x |
| 빌드 | Vite | 8.0.x |
| HTTP | axios | 1.14.x |

### Phase 6: 통합 테스트 + pm2 배포

| 항목 | 결과 |
|------|------|
| 상태 | **PASS** |
| 산출물 | `ecosystem.config.js`, `start-server.js`, `hub-ui/start-ui.cjs` |

---

## 3. 통합 테스트 결과

### 3.1 전체 에이전트 라이프사이클 테스트

테스트 시나리오: `calc-app` 워크스페이스에 agent-A(calc-server/a)와 agent-B(calc-client/b)를 등록하고, 메시지 교환 전체 흐름을 검증.

```
[1] MCP Session 초기화                      PASS
[2] Agent Registration
    register agent-A (calc-server/a)        PASS
    register agent-B (calc-client/b)        PASS
[3] SSE Connection (agent-A)                PASS
[4] Messaging
    send_message A→B (question)             PASS
    set_context (api-spec)                  PASS
    read_messages (agent-B)                 PASS
    reply_message B→A (answer)              PASS
    get_context (api-spec)                  PASS
    get_flow_graph                          PASS (2 nodes, 3 edges)
    get_session_summary (agent-A)           PASS (sent=2, recv=1, pending=1)
[5] Workspace Isolation                     PASS (격리 강제)
[6] REST API
    GET /workspaces                         PASS (4 workspaces)
    GET /agents?workspace=calc-app          PASS (2 agents)
    GET /flow-graph                         PASS (2 nodes, 3 edges)
    GET /messages                           PASS (3 messages)
[7] SSE Events collected                    2건 (new_message, answer)
[8] Disconnect agent-A                      PASS (sse_connected=0)
```

**총 17/17 항목 PASS, 실패 0건.**

### 3.2 상태 전이 검증

```
message_targets.status:  pending → read → replied
flow_edges.status:       pending → read → replied
agents.sse_connected:    0 → 1 (SSE 연결) → 0 (disconnect)
agents.status:           online → offline (disconnect)
```

### 3.3 워크스페이스 격리 검증

| 시나리오 | 결과 |
|---------|------|
| 동일 workspace 내 메시지 | 정상 전달 |
| 타 workspace 타겟 send_message | 에러: "발신자가 워크스페이스에 존재하지 않습니다" |
| 타 workspace context 접근 | 빈 결과 반환 |

---

## 4. 최종 아키텍처

### 4.1 시스템 구성도

```
┌─────────────────────────────────────────────────┐
│              MCP Agent Hub (허브 서버)             │
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │  MCP Server (port 4000)                    │  │
│  │  ├── POST /mcp   — StreamableHTTP         │  │
│  │  ├── GET  /mcp   — SSE 스트림              │  │
│  │  ├── DELETE /mcp  — 세션 종료              │  │
│  │  └── GET  /sse    — 에이전트 SSE 연결       │  │
│  │                                            │  │
│  │  MCP Tools (10):                           │  │
│  │  register_agent    send_message            │  │
│  │  list_agents       read_messages           │  │
│  │  reply_message     set_context             │  │
│  │  get_context       get_flow_graph          │  │
│  │  get_session_summary  disconnect_agent     │  │
│  └────────────────────────────────────────────┘  │
│                                                  │
│  ┌────────────────────────────────────────────┐  │
│  │  REST API (port 4001, Fastify)             │  │
│  │  GET /workspaces                           │  │
│  │  GET /agents?workspace=                    │  │
│  │  GET /agents/:id/sessions                  │  │
│  │  DELETE /agents/:id/sessions/:sid          │  │
│  │  GET /messages?workspace=&agent_id=        │  │
│  │  GET /flow-graph?workspace=                │  │
│  │  GET /health                               │  │
│  └────────────────────────────────────────────┘  │
│                                                  │
│  ┌──────────────┐                                │
│  │  SQLite (WAL) │  hub.db — 9 테이블            │
│  └──────────────┘                                │
└─────────────────────────────────────────────────┘
        │                           │
        │ MCP/SSE (port 4000)       │ HTTP (port 4001)
        ▼                           ▼
┌───────────────┐           ┌───────────────┐
│ Claude Desktop │           │   Web UI      │
│ (노트북 A/B)   │           │  (port 5173)  │
│  register_agent│           │  ReactFlow    │
│  send_message  │           │  플로우차트     │
│  SSE 수신       │           │  대시보드      │
└───────────────┘           └───────────────┘
```

### 4.2 디렉토리 구조

```
<repo>\
├── src/
│   ├── index.ts                    # MCP 서버 진입점 (port 4000 + REST API 기동)
│   ├── db/
│   │   ├── schema.ts               # Drizzle 스키마 (9 테이블)
│   │   └── index.ts                # DB 연결 (WAL + FK)
│   ├── tools/
│   │   ├── register-agent.ts       # 에이전트 등록 (4계층 upsert + flow_node)
│   │   ├── send-message.ts         # 메시지 발송 (workspace 격리 + SSE push)
│   │   ├── list-agents.ts          # 에이전트 목록 조회
│   │   ├── read-messages.ts        # 메시지 읽기 (pending→read 전이)
│   │   ├── reply-message.ts        # 답변 (ref_msg_id 스레드 + edge→replied)
│   │   ├── set-context.ts          # 공유 컨텍스트 upsert + SSE push
│   │   ├── get-context.ts          # 공유 컨텍스트 조회
│   │   ├── get-flow-graph.ts       # 플로우차트 데이터 조회
│   │   ├── get-session-summary.ts  # 세션 작업 요약
│   │   └── disconnect-agent.ts     # 에이전트 강제 연결 해제
│   ├── sse/
│   │   ├── connection-manager.ts   # SSE 인메모리 맵 + ping + reset
│   │   └── events.ts               # SSE 이벤트 푸시 헬퍼
│   └── api/
│       └── index.ts                # Fastify REST API (port 4001)
├── hub-ui/
│   ├── src/
│   │   ├── App.tsx                 # 메인 레이아웃 + 워크스페이스 셀렉터
│   │   ├── main.tsx                # React 진입점
│   │   ├── index.css               # Tailwind v4 import
│   │   ├── store/
│   │   │   └── useFlowStore.ts     # Zustand 스토어
│   │   └── components/
│   │       ├── FlowChart.tsx       # ReactFlow 캔버스
│   │       ├── AgentList.tsx       # 에이전트 사이드바
│   │       └── MessagePanel.tsx    # 메시지 패널
│   ├── vite.config.ts              # Vite + Tailwind + API proxy
│   ├── start-ui.cjs                # pm2 Windows 런처
│   └── package.json                # React 19, @xyflow/react 12, Zustand 5, Tailwind 4
├── ecosystem.config.js             # pm2 구성 (mcp-hub + hub-ui)
├── start-server.js                 # pm2 Windows tsx 런처
├── hub.db                          # SQLite 데이터베이스
├── package.json                    # 백엔드 의존성
├── drizzle.config.ts               # Drizzle Kit 설정
└── docs/
    ├── ADR-003-기능분해-개발계획서.md
    └── ADR-004-최종구현-결과보고서.md   # 본 문서
```

### 4.3 기술 스택 최종 현황

| 계층 | 기술 | 버전 |
|------|-----|------|
| Runtime | Node.js | 24.14.x |
| Language | TypeScript | 6.0.x (백엔드), 5.9.x (프론트) |
| MCP SDK | @modelcontextprotocol/sdk | 1.28.x |
| DB ORM | drizzle-orm + better-sqlite3 | 0.45.x + 12.8.x |
| REST API | fastify + @fastify/cors | 5.8.x + 11.2.x |
| Web Framework | React + @xyflow/react | 19.2.x + 12.10.x |
| State | Zustand | 5.0.x |
| Style | Tailwind CSS | 4.2.x |
| Build | Vite | 8.0.x |
| Validation | Zod | 4.3.x |
| Process | pm2 | 6.0.x |

---

## 5. MCP Tool 사양 일람

### 5.1 에이전트 관리

| Tool | 입력 | 출력 | 비고 |
|------|------|------|------|
| `register_agent` | workspace, project, laptop, name?, role?, role_desc?, parent_agent_id? | agent_id, session_id, workspace, project, role, registered_at | 4계층 upsert, flow_node 자동 생성, SSE agent_online 브로드캐스트 |
| `list_agents` | workspace?, project? | agents[] (id, status, role, session_id, sse_connected 등) | 필터 선택적 |
| `disconnect_agent` | agent_id, session_id | agent_id, session_id, status, disconnected_at | SSE 강제 종료, DB offline, agent_offline 브로드캐스트 |

### 5.2 메시징

| Tool | 입력 | 출력 | 비고 |
|------|------|------|------|
| `send_message` | from_agent_id, targets[], content, type, workspace | msg_id, target_count, type, workspace | workspace 격리, SSE new_message 푸시 |
| `read_messages` | agent_id, workspace, last_n?, type? | messages[], read_count | pending→read 전이, flow_edges→read |
| `reply_message` | ref_msg_id, from_agent_id, targets[], content, type | msg_id, ref_msg_id, target_count | 원본 flow_edge→replied, SSE new_message 푸시 |

### 5.3 공유 컨텍스트

| Tool | 입력 | 출력 | 비고 |
|------|------|------|------|
| `set_context` | key, value, workspace, owner_id? | key, workspace, updated_at, action | upsert, SSE context_updated 브로드캐스트 |
| `get_context` | key, workspace | key, workspace, value, owner_id, updated_at | workspace 격리 |

### 5.4 플로우 & 세션

| Tool | 입력 | 출력 | 비고 |
|------|------|------|------|
| `get_flow_graph` | workspace | nodes[], edges[] | ReactFlow 직접 매핑 |
| `get_session_summary` | agent_id, last_n? | agent_id, workspace, role, session_id, last_msg_id, pending_count, sent_count, received_count, summary | 컨텍스트 복원용 |

---

## 6. 운영 가이드

### 6.1 pm2 명령어

```bash
# 기동
cd <repo>
pm2 start ecosystem.config.js

# 상태 확인
pm2 list

# 로그 확인
pm2 logs mcp-hub          # MCP 서버 + REST API
pm2 logs hub-ui            # Web UI

# 개별 재시작
pm2 restart mcp-hub
pm2 restart hub-ui

# 전체 중지
pm2 stop all

# 부팅 시 자동 시작
pm2 save
pm2 startup
```

### 6.2 Claude Desktop 연결 설정

`%APPDATA%\Claude\claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mcp-agent-hub": {
      "url": "http://192.168.1.200:4000/mcp"
    }
  }
}
```

### 6.3 방화벽 규칙

| 포트 | 프로토콜 | 방향 | 용도 |
|------|---------|------|------|
| 4000 | TCP | Inbound | MCP + SSE (Claude Desktop 연결) |
| 4001 | TCP | Inbound | REST API (Web UI 데이터) |
| 5173 | TCP | Inbound | Web UI (브라우저 접속) |

### 6.4 Windows pm2 주의사항

Windows 환경에서 pm2는 `.cmd` shim 파일을 직접 실행할 수 없다 (`spawn EINVAL` 발생). 이를 해결하기 위해 래퍼 스크립트를 사용한다:

- **CommonJS 프로젝트** (`"type": "commonjs"`): `require('tsx/cjs'); require('./src/index.ts');` — `start-server.js`
- **ESM 프로젝트** (`"type": "module"`): `.cjs` 확장자 사용, `spawn('npx', [...], { shell: true })` — `hub-ui/start-ui.cjs`

---

## 7. 제약사항 및 향후 개선 사항

### 7.1 현재 제약사항

| 항목 | 상세 |
|------|------|
| 워크스페이스 격리 | DB FK 수준이 아닌 앱 레벨(WHERE 절) 격리. Tool 로직 누락 시 격리 위반 가능 |
| Web UI 실시간 | SSE 모니터 전용 엔드포인트 미구현. 현재 5초 폴링 기반 |
| 인증 | 없음. LAN 내부 신뢰 기반 운영 전제 |
| DB 확장성 | SQLite 단일 파일. 대규모 확장 시 PostgreSQL 마이그레이션 필요 |
| SSE 연결 상태 | 인메모리 `Map`. 서버 재시작 시 모든 SSE 연결 끊김 (클라이언트 자동 재연결 필요) |

### 7.2 향후 개선 로드맵

| 우선순위 | 항목 | 설명 |
|---------|------|------|
| 1 | SSE 모니터 엔드포인트 | Web UI 전용 `GET /sse-monitor?workspace=` — agent_id 불요, 워크스페이스 전체 이벤트 수신 |
| 2 | 에이전트 노드 드래그 위치 저장 | ReactFlow `onNodeDragStop` → `PUT /flow-nodes/:id/position` → DB 반영 |
| 3 | 메시지 검색 | `GET /messages?q=keyword&workspace=` 전문 검색 |
| 4 | 인증 레이어 | API key 또는 JWT 기반 접근 제어 |
| 5 | PostgreSQL 마이그레이션 | Drizzle 스키마 재사용, dialect 변경만으로 전환 |

---

## 8. ADR-003 수락 기준 충족 현황

### Phase별 수락 기준 체크리스트

#### Phase 1: DB 스키마 + 초기화

- [x] `drizzle-kit generate` → 마이그레이션 SQL 생성 성공
- [x] `drizzle-kit migrate` → hub.db 생성, 9개 테이블 존재
- [x] `PRAGMA journal_mode` → wal
- [x] `PRAGMA foreign_keys` → 1
- [x] agents 테이블 DEV-001 확장 컬럼 존재
- [x] FK 무결성 위반 시 에러 발생

#### Phase 2: MCP 서버 코어

- [x] MCP 서버 포트 4000 기동 성공
- [x] register_agent → 4계층 생성 + session_id UUID + role 저장
- [x] send_message → messages + message_targets + flow_edges 생성
- [x] list_agents → workspace/project 필터 정상

#### Phase 3: 고급 메시징 + 공유 컨텍스트

- [x] reply_message → ref_msg_id 연결, flow_edge→replied
- [x] read_messages → pending 반환, status→read 전이
- [x] set_context/get_context → upsert + 워크스페이스 격리
- [x] get_flow_graph → {nodes[], edges[]} 반환
- [x] 워크스페이스 격리 강제

#### Phase 3.5: SSE + 세션 관리

- [x] SSE 연결 수립 (`GET /sse?agent_id=&session_id=`)
- [x] 30초 ping keepalive
- [x] new_message, context_updated, agent_online, agent_offline 이벤트
- [x] get_session_summary → 작업 요약 반환
- [x] disconnect_agent → offline 처리 + SSE 종료

#### Phase 4: REST API

- [x] Fastify 서버 포트 4001 기동
- [x] 7개 엔드포인트 200 + 올바른 JSON 반환

#### Phase 5: Web UI

- [x] TypeScript 빌드 성공 (오류 0건)
- [x] ReactFlow 캔버스 렌더링
- [x] 노드 = 에이전트, 엣지 = 메시지 경로
- [x] 엣지 상태별 스타일 분화 (pending/read/replied)

#### Phase 6: 통합 테스트 + pm2 배포

- [x] pm2 ecosystem.config.js 구성
- [x] mcp-hub + hub-ui 프로세스 online
- [x] 전체 라이프사이클 통합 테스트 17/17 PASS

---

## 9. 결론

ADR-003에서 계획한 7단계 Phase (1, 2, 3, 3.5, 4, 5, 6) 전체가 수락 기준을 충족하여 완료되었다. MCP Agent Hub는 10개 MCP Tool, SSE 실시간 푸시, REST API, ReactFlow Web UI를 갖추고 pm2 기반으로 운영 가능한 상태이다.

| 지표 | 값 |
|------|-----|
| 총 MCP Tools | 10개 |
| DB 테이블 | 9개 |
| REST API 엔드포인트 | 7개 |
| SSE 이벤트 타입 | 5개 (new_message, context_updated, agent_online, agent_offline, ping) |
| 통합 테스트 항목 | 17/17 PASS |
| pm2 프로세스 | 2개 (mcp-hub, hub-ui) |
| 서비스 포트 | 3개 (4000, 4001, 5173) |
