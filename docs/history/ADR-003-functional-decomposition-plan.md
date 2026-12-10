# ADR-003 | 기능 분해(Functional Decomposition) 기반 개발 계획서

> **기록(그때 기준 · 2026-03-28)** — 첫 판(기능 F1 ~ F12)의 개발 계획이다. 지금과 다른 것: 에이전트용 SSE 푸시(`/sse`)는 2026-10-26 에 닫혔다 · 플로우차트는 ReactFlow 가 아니다 · 툴 · 표 · 인증(HTTPS · 로그인)이 크게 늘었다. 4 절의 SQL 시나리오 파일과 테스트 결과 문서는 공개 저장소에 옮기지 않았다(지금 시험 = `test/` · `npm test`). 지금 쓰는 법은 루트 `README.md`, 지금 설계는 `docs/README.md` 의 목록을 본다.
>
> **Historical record (as of 2026-03-28).** The first development plan (features F1–F12). Since then the agent SSE push (`/sse`) was closed (2026-10-26), the dashboard no longer uses ReactFlow, and tools, tables and authentication (HTTPS, sign-in) grew a lot. The SQL scenario files of section 4 and the test results document were not carried into the public repository (today's tests: `test/`, `npm test`). For how the hub works today, read the root `README.md`; `docs/README.md` indexes the current design notes.

| 항목 | 내용 |
|------|------|
| ADR 번호 | ADR-003 |
| 제목 | MCP Agent Hub — Functional Decomposition 기반 개발 계획서 |
| 이전 ADR | ADR-001 (LAN 양방향 MCP), ADR-002 (멀티 워크스페이스 에이전트 허브), DEV-001 (SSE 푸시 + 다중 역할) |
| 작성일 | 2026-03-28 |
| 상태 | 채택됨 (Accepted) |

---

## 1. 개요

본 문서는 ADR-002에서 정의한 MCP Agent Hub 시스템과 DEV-001에서 추가된 SSE 실시간 푸시(FEAT-001) 및 다중 역할 에이전트 등록(FEAT-002) 기능을 **Functional Decomposition(기능 분해)** 기법으로 계층적으로 분해하고, 각 기능 단위의 **테스트·검증 방법론**, **SQL 시나리오별 입력 테스트**, 그리고 **7단계 Phase 개발 계획**을 수립한다.

### Functional Decomposition 이란?

시스템을 **최상위 기능**에서 출발하여 점진적으로 **하위 기능 단위**로 분해하는 설계 기법이다. 각 기능 단위는 독립적으로 구현·테스트할 수 있으며, 분해 결과는 개발 Phase와 테스트 범위의 근거가 된다.

```
Level 0: 시스템 전체
Level 1: 대분류 (레이어)
Level 2: 중분류 (모듈)
Level 3: 소분류 (함수/기능 단위)
```

---

## 2. 기능 분해 트리 (Functional Decomposition Tree)

```
MCP Agent Hub [L0]
│
├── 1. 데이터 계층 (Data Layer) [L1]
│   ├── 1.1 DB 초기화
│   │   ├── 1.1.1 SQLite 파일 생성 (hub.db)
│   │   ├── 1.1.2 WAL 모드 활성화 (PRAGMA journal_mode=WAL)
│   │   ├── 1.1.3 외래키 활성화 (PRAGMA foreign_keys=ON)
│   │   └── 1.1.4 Drizzle ORM 연결 (drizzle(sqlite))
│   ├── 1.2 스키마 정의 (9 테이블)
│   │   ├── 1.2.1 workspaces — 최상위 격리 단위
│   │   ├── 1.2.2 projects — 워크스페이스 내 역할 분류
│   │   ├── 1.2.3 agents — Claude 인스턴스 신원 (session_id, role, role_desc, parent_agent_id, sse_connected, sse_connected_at 추가)
│   │   ├── 1.2.4 messages — 에이전트 간 메시지 원본
│   │   ├── 1.2.5 message_targets — 타겟 지정 수신자 (1:N)
│   │   ├── 1.2.6 shared_context — 공유 컨텍스트 저장소
│   │   ├── 1.2.7 flow_nodes — 플로우차트 노드
│   │   ├── 1.2.8 flow_edges — 플로우차트 엣지
│   │   └── 1.2.9 sse_connections — SSE 연결 풀 (런타임, 서버 재시작 시 초기화)
│   └── 1.3 마이그레이션
│       ├── 1.3.1 drizzle-kit generate (스키마 → SQL)
│       └── 1.3.2 drizzle-kit migrate (SQL → DB 적용)
│
├── 2. MCP 서버 계층 (MCP Server Layer) [L1]
│   ├── 2.1 서버 초기화
│   │   ├── 2.1.1 McpServer 인스턴스 생성
│   │   ├── 2.1.2 SSE Transport 설정 (포트 4000)
│   │   └── 2.1.3 Tool 8개 등록
│   ├── 2.2 에이전트 관리 Tools
│   │   ├── 2.2.1 register_agent
│   │   │   ├── 2.2.1.1 workspace upsert (없으면 생성)
│   │   │   ├── 2.2.1.2 project upsert (없으면 생성)
│   │   │   ├── 2.2.1.3 agent upsert (id = {workspace}-{project}-{laptop})
│   │   │   ├── 2.2.1.4 flow_node 자동 생성
│   │   │   └── 2.2.1.5 등록 결과 반환
│   │   └── 2.2.2 list_agents
│   │       ├── 2.2.2.1 workspace 필터 (선택)
│   │       ├── 2.2.2.2 project 필터 (선택)
│   │       └── 2.2.2.3 활성 에이전트 목록 반환 (role, session_id, sse_connected 포함)
│   ├── 2.3 메시징 Tools
│   │   ├── 2.3.1 send_message
│   │   │   ├── 2.3.1.1 입력 검증 (targets[], content, type, workspace)
│   │   │   ├── 2.3.1.2 워크스페이스 격리 검증 (발신자 + 수신자 동일 workspace)
│   │   │   ├── 2.3.1.3 messages INSERT
│   │   │   ├── 2.3.1.4 message_targets INSERT (타겟 수만큼)
│   │   │   ├── 2.3.1.5 flow_edges INSERT (타겟 수만큼)
│   │   │   └── 2.3.1.6 결과 반환 (msg_id, target_count)
│   │   ├── 2.3.2 reply_message
│   │   │   ├── 2.3.2.1 ref_msg_id 유효성 검증
│   │   │   ├── 2.3.2.2 messages INSERT (ref_msg_id 연결)
│   │   │   ├── 2.3.2.3 message_targets INSERT
│   │   │   ├── 2.3.2.4 flow_edges INSERT (답변 엣지)
│   │   │   ├── 2.3.2.5 원본 메시지 flow_edge status → replied
│   │   │   └── 2.3.2.6 스레드 결과 반환
│   │   └── 2.3.3 read_messages
│   │       ├── 2.3.3.1 pending 상태 message_targets 조회
│   │       ├── 2.3.3.2 status → read + read_at 갱신
│   │       ├── 2.3.3.3 flow_edges.status → read 갱신
│   │       └── 2.3.3.4 메시지 목록 반환
│   ├── 2.4 공유 컨텍스트 Tools
│   │   ├── 2.4.1 set_context — workspace+key 기준 upsert + SSE context_updated 푸시
│   │   └── 2.4.2 get_context — workspace+key 기준 조회
│   ├── 2.5 플로우 그래프 Tool
│   │   └── 2.5.1 get_flow_graph
│   ├── 2.6 세션 관리 Tools (DEV-001)
│   │   ├── 2.6.1 get_session_summary — 최근 N건 메시지 기반 작업 요약 반환
│   │   └── 2.6.2 disconnect_agent — session_id 기준 SSE 연결 해제 + offline 처리
│   └── 2.7 SSE 실시간 푸시 (DEV-001 FEAT-001)
│       ├── 2.7.1 SSE 연결 수립 (GET /sse?agent_id=&session_id=)
│       ├── 2.7.2 연결 맵 관리 (agent_id:session_id → SSE 연결)
│       ├── 2.7.3 이벤트 푸시 (new_message, context_updated, agent_online, agent_offline)
│       └── 2.7.4 Ping keepalive (30초 주기)
│           ├── 2.5.1.1 flow_nodes 조회 (workspace 필터)
│           ├── 2.5.1.2 flow_edges 조회 (workspace 필터)
│           └── 2.5.1.3 { nodes[], edges[] } 반환
│
├── 3. REST API 계층 (Fastify, 포트 4001) [L1]
│   ├── 3.1 서버 초기화 (Fastify + CORS + WebSocket)
│   ├── 3.2 엔드포인트
│   │   ├── 3.2.1 GET /workspaces — 워크스페이스 목록
│   │   ├── 3.2.2 GET /agents?workspace= — 에이전트 목록 (role, sse_connected 포함)
│   │   ├── 3.2.3 GET /agents/:id/sessions — 에이전트 활성 세션 목록 (DEV-001)
│   │   ├── 3.2.4 DELETE /agents/:id/sessions/:sid — 세션 강제 종료 (DEV-001)
│   │   ├── 3.2.5 GET /messages?agent_id= — 메시지 이력
│   │   ├── 3.2.6 GET /flow-graph?workspace= — 플로우차트 데이터 (sse_connected 상태 반영)
│   │   └── 3.2.7 GET /sse?agent_id=&session_id= — SSE 연결 수립 (DEV-001 FEAT-001)
│   └── 3.3 SSE 이벤트 브로드캐스트
│       ├── 3.3.1 new_message — 메시지 발생 시 타겟 에이전트에 푸시
│       ├── 3.3.2 context_updated — 컨텍스트 변경 시 워크스페이스 에이전트에 푸시
│       ├── 3.3.3 agent_online / agent_offline — 에이전트 상태 변경 시 브로드캐스트
│       └── 3.3.4 ping — 30초 주기 keepalive
│
├── 4. Web UI 계층 (React + ReactFlow) [L1]
│   ├── 4.1 상태 관리 (Zustand)
│   │   ├── 4.1.1 flowStore (nodes, edges, selectedWorkspace)
│   │   ├── 4.1.2 API 액션 (fetchFlowGraph, fetchWorkspaces)
│   │   └── 4.1.3 실시간 업데이트 핸들러
│   ├── 4.2 컴포넌트
│   │   ├── 4.2.1 App — 레이아웃, 워크스페이스 셀렉터
│   │   ├── 4.2.2 FlowChart — ReactFlow 캔버스
│   │   │   ├── 4.2.2.1 노드 렌더링 (에이전트 카드)
│   │   │   ├── 4.2.2.2 엣지 렌더링 (상태 기반 스타일)
│   │   │   └── 4.2.2.3 자동 레이아웃 (선택)
│   │   ├── 4.2.3 AgentNode — 커스텀 노드 컴포넌트
│   │   └── 4.2.4 MessagePanel — 메시지 상세 패널 (선택)
│   └── 4.3 스타일링
│       ├── 4.3.1 Tailwind CSS 구성
│       ├── 4.3.2 엣지 상태 CSS (pending=점선, read=실선, replied=굵은실선)
│       └── 4.3.3 엣지 색상 (notify=파랑, question=주황, answer=초록, context=회색)
│
└── 5. 배포 & 운영 계층 [L1]
    ├── 5.1 pm2 프로세스 설정 (ecosystem.config.js)
    ├── 5.2 네트워크 설정 (방화벽 4000, 4001)
    └── 5.3 통합 테스트 (2노트북 LAN 검증)
```

---

## 3. 테스트 & 검증 방법론

### 3.1 테스트 유형 체계

| 테스트 유형 | 대상 | 도구 | 적용 시점 |
|------------|------|------|----------|
| **SQL 시나리오** | DB 스키마, 데이터 무결성, 상태 전이 | SQLite CLI 직접 실행 | Phase 1~ |
| **단위 테스트** | 각 MCP Tool 핸들러 로직 | Node.js + DB 직접 검증 | Phase 2~3 |
| **통합 테스트** | MCP Tool → DB → 결과 체인 | MCP SDK 클라이언트 / Claude Desktop | Phase 2~3 |
| **API 테스트** | REST 응답 코드 및 구조 | curl / httpie / Postman | Phase 4 |
| **E2E 테스트** | 전체 흐름 (등록→메시지→읽기→UI 렌더링) | 2노트북 수동 + 스크립트 | Phase 6 |

### 3.2 검증 기준 포맷 (Verification Criteria Format)

모든 기능 단위는 아래 4항목 포맷으로 검증한다:

```
[기능 ID] 기능명
├── 전제조건 (Precondition): 테스트 전 필요한 상태
├── 실행 (Action): 수행할 작업
├── 기대결과 (Expected): 성공 판정 기준
└── 실패조건 (Failure): 실패로 판정하는 조건
```

### 3.3 기능별 검증 기준

#### [F1] DB 초기화

| 항목 | 내용 |
|------|------|
| 전제조건 | hub.db 파일 없음 |
| 실행 | `npx drizzle-kit generate && npx drizzle-kit migrate` |
| 기대결과 | hub.db 생성, 7개 테이블 존재, `PRAGMA journal_mode` → `wal`, `PRAGMA foreign_keys` → `1` |
| 실패조건 | 테이블 누락, WAL 미설정, 외래키 비활성화 |

#### [F2] register_agent

| 항목 | 내용 |
|------|------|
| 전제조건 | DB 초기화 완료 |
| 실행 | `register_agent(workspace='calc-app', project='calc-server', laptop='a', name='Claude Server A')` |
| 기대결과 | workspaces에 'calc-app' 행 존재, projects에 'calc-server' 행 존재, agents에 'calc-app-calc-server-a' 행 존재 (session_id UUID 자동 발급, role='default'), flow_nodes에 해당 에이전트 노드 존재 |
| 실패조건 | 계층 불완전 생성, flow_node 미생성, session_id 미발급, 중복 등록 시 에러 (upsert 실패) |

#### [F3] send_message

| 항목 | 내용 |
|------|------|
| 전제조건 | 발신자와 수신자가 동일 워크스페이스에 등록됨 |
| 실행 | `send_message(targets=['calc-app-calc-client-b'], content='test', type='notify', workspace='calc-app')` |
| 기대결과 | messages 1행 INSERT, message_targets 1행 (status=pending), flow_edges 1행 (status=pending), 온라인 타겟에 SSE `new_message` 이벤트 전달 |
| 실패조건 | 타 워크스페이스 타겟 수락, message_targets 누락, flow_edges 미생성, SSE 이벤트 미전달 |

#### [F4] read_messages

| 항목 | 내용 |
|------|------|
| 전제조건 | 미읽 메시지 존재 (message_targets.status=pending) |
| 실행 | `read_messages(agent_id='calc-app-calc-client-b')` |
| 기대결과 | pending 메시지 반환, status → read 전이, flow_edges.status → read 전이 |
| 실패조건 | 상태 미갱신, 이미 읽은 메시지 재반환 |

#### [F5] reply_message

| 항목 | 내용 |
|------|------|
| 전제조건 | 원본 메시지 존재 (msg_id 알려짐) |
| 실행 | `reply_message(ref_msg_id=1, targets=[...], content='...', type='answer')` |
| 기대결과 | 새 messages 행 (ref_msg_id=1), 원본 flow_edge status → replied, 새 flow_edge 생성 |
| 실패조건 | ref_msg_id 체인 단절, 원본 엣지 상태 미갱신 |

#### [F6] set_context / get_context

| 항목 | 내용 |
|------|------|
| 전제조건 | 워크스페이스 존재 |
| 실행 | set_context 후 동일 key+workspace로 get_context |
| 기대결과 | upsert 성공, get 시 동일 값 반환, 재설정 시 updated_at 갱신 |
| 실패조건 | 타 워크스페이스 컨텍스트 접근 가능, upsert 실패 |

#### [F7] 워크스페이스 격리

| 항목 | 내용 |
|------|------|
| 전제조건 | 2개 워크스페이스에 각각 에이전트 존재 |
| 실행 | calc-app 에이전트가 android-video 에이전트에게 send_message 시도 |
| 기대결과 | 에러 반환 또는 메시지 차단 |
| 실패조건 | 워크스페이스 간 메시지 전송 성공 |

> **중요**: 워크스페이스 격리는 DB FK 수준에서 강제되지 않는다. Tool 로직에서 WHERE 절 필터링으로 반드시 구현해야 한다.

#### [F8] REST API

| 항목 | 내용 |
|------|------|
| 전제조건 | DB에 데이터 존재, Fastify 서버 실행 |
| 실행 | `curl http://localhost:4001/workspaces` 등 4개 엔드포인트 |
| 기대결과 | 200 + 올바른 JSON 구조 반환 |
| 실패조건 | 500 에러, 데이터 존재 시 빈 결과, 잘못된 구조 |

#### [F9] Web UI 플로우차트

| 항목 | 내용 |
|------|------|
| 전제조건 | REST API 정상 동작, 에이전트 및 메시지 데이터 존재 |
| 실행 | `http://localhost:5173` 접속 |
| 기대결과 | ReactFlow 캔버스 렌더링, 노드=에이전트 (sse_connected 상태별 색상), 엣지=메시지 경로, 상태별 스타일 차이 |
| 실패조건 | 빈 캔버스, 노드/엣지 누락, 스타일 미분화, SSE 상태 미반영 |

#### [F10] SSE 실시간 푸시 (DEV-001 FEAT-001)

| 항목 | 내용 |
|------|------|
| 전제조건 | MCP 서버 실행 중, 에이전트 등록 완료 |
| 실행 | `GET /sse?agent_id=X&session_id=Y`로 SSE 연결 후 다른 에이전트가 send_message 호출 |
| 기대결과 | SSE 연결 수립, 30초 ping 수신, send_message 시 new_message 이벤트 즉시 수신, agent_online/offline 이벤트 정상 발생 |
| 실패조건 | SSE 연결 실패, 이벤트 미수신, ping 없음, 연결 끊김 후 재연결 불가 |

#### [F11] 다중 역할 에이전트 등록 (DEV-001 FEAT-002)

| 항목 | 내용 |
|------|------|
| 전제조건 | 기존 에이전트 등록 완료 (calc-app-calc-server-a) |
| 실행 | `register_agent(id='calc-app-calc-server-a-reviewer', role='code-review', parent_agent_id='calc-app-calc-server-a', ...)` |
| 기대결과 | role suffix 에이전트 생성, parent_agent_id 참조 정상, 독립 session_id 발급, role/role_desc 저장, list_agents에 role/sse_connected 포함 |
| 실패조건 | parent_agent_id FK 오류, session_id 미발급, role 미저장, 기존 에이전트 메시지 기록 손상 |

#### [F12] 세션 관리 (DEV-001)

| 항목 | 내용 |
|------|------|
| 전제조건 | 에이전트 등록 + 메시지 이력 존재 |
| 실행 | `get_session_summary(agent_id, last_n=20)` + `disconnect_agent(session_id)` |
| 기대결과 | 최근 메시지 요약 정상 반환, disconnect 후 agents.status='offline' + sse_connected=0 + SSE 연결 해제 |
| 실패조건 | 요약 반환 실패, disconnect 후 상태 미갱신 |

---

## 4. SQL 시나리오별 입력 테스트

> 시나리오마다 SQL 파일 하나를 첫 판 저장소의 시나리오 폴더에 두고 `sqlite3` 로 돌렸다 — **그 파일들은 공개 저장소에 없다**(머리의 기록 안내).

### 시나리오 목록

| # | 파일명 | 시나리오 | 검증 목적 |
|---|--------|---------|----------|
| 0 | `00-reset.sql` | 환경 초기화 | 모든 테이블 데이터 삭제 |
| 1 | `01-hierarchy.sql` | 계층 등록 및 검증 | Workspace→Project→Agent 관계, FK 무결성 |
| 2 | `02-send-message.sql` | 메시지 발송 (단일/다중 타겟) | messages + message_targets INSERT |
| 3 | `03-read-messages.sql` | 메시지 읽기 상태 전이 | pending → read 전이, 재조회 시 0건 |
| 4 | `04-reply-thread.sql` | 답변 스레드 추적 | ref_msg_id 체인, 재귀 CTE 검증 |
| 5 | `05-workspace-isolation.sql` | 워크스페이스 격리 | 크로스 워크스페이스 차단 검증 |
| 6 | `06-flow-nodes.sql` | 플로우 노드 자동 생성 | 에이전트-노드 1:1 매핑, 고아 노드 검출 |
| 7 | `07-flow-edges.sql` | 플로우 엣지 생성 | 메시지당 엣지 생성, 다중 타겟 엣지 |
| 8 | `08-edge-status.sql` | 엣지 상태 전이 | pending → read → replied |
| 9 | `09-shared-context.sql` | 공유 컨텍스트 CRUD | CREATE/UPDATE/READ/DELETE + 격리 |
| 10 | `10-concurrent.sql` | 동시 메시지 처리 | 다중 발신, 배치 읽기 독립성, WAL 모드 |

### 검증 결과 판정 기준

각 SQL 시나리오는 `-- Expected:` 주석으로 기대 결과를 명시한다. 판정 기준:

| 판정 | 조건 |
|------|------|
| **PASS** | 실행 결과가 Expected 주석과 정확히 일치 |
| **FAIL** | 결과 불일치 또는 에러 발생 |
| **ERROR** | SQL 구문 오류 또는 DB 연결 실패 |

### 시나리오 상세

각 시나리오의 상세 SQL 은 시나리오 폴더의 개별 `.sql` 파일에 있었다(공개 저장소에 없다).

#### 시나리오 1: 계층 등록 및 FK 무결성 검증

- 2개 워크스페이스 (calc-app, android-video) 등록
- 3개 프로젝트 (calc-server, calc-client, video-encoder) 등록
- 3개 에이전트 등록 후 계층 JOIN 검증
- 존재하지 않는 project_id로 에이전트 등록 시 FK 오류 확인

#### 시나리오 2: 메시지 발송

- 단일 타겟 메시지 발송 → message_targets 1건 생성 확인
- 다중 타겟 메시지 발송 → message_targets N건 생성 확인
- 모든 message_targets의 초기 status = pending 확인

#### 시나리오 3: 메시지 읽기 상태 전이

- pending 상태 메시지 조회 → 정확한 건수 확인
- read 상태로 UPDATE → status=read, read_at NOT NULL 확인
- 재조회 시 pending 0건 확인 (이중 읽기 방지)

#### 시나리오 4: 답변 스레드 추적

- question 메시지 (ref_msg_id=원본) 생성
- answer 메시지 (ref_msg_id=질문) 생성
- 재귀 CTE로 스레드 체인 검증: depth 0(원본) → depth 1(질문) → depth 2(답변)

#### 시나리오 5: 워크스페이스 격리

- calc-app 에이전트 → android-video 에이전트로 메시지 발송
- workspace_id 필터 포함 조회 시 0건 (격리 확인)
- workspace_id 필터 없이 조회 시 1건 (DB 수준 비격리 증명 → **앱 레벨 격리 필수**)

#### 시나리오 6~8: 플로우차트 데이터

- 에이전트 등록 시 flow_nodes 자동 생성 + 1:1 매핑 검증
- 메시지 발송 시 flow_edges 생성 + 다중 타겟 엣지 검증
- 엣지 상태 전이 (pending→read→replied) + 상태별 분포 집계

#### 시나리오 9: 공유 컨텍스트 CRUD

- CREATE → 값 저장 확인
- UPDATE → 값 변경 + updated_at 갱신 확인
- READ → 존재하지 않는 키 0건 확인
- 워크스페이스 격리 → 타 워크스페이스에서 접근 불가 확인
- DELETE → 삭제 후 0건 확인

#### 시나리오 10: 동시 메시지 처리

- 다수 에이전트가 동일 타겟에 동시 메시지 발송
- 배치 읽기(read) 시 타 에이전트의 pending에 영향 없음 확인
- WAL 모드 활성화 확인 (`PRAGMA journal_mode`)

---

## 5. 개발 Phase 계획

### Phase 의존성 다이어그램

```
Phase 1 ──► Phase 2 ──► Phase 3 ──► Phase 3.5 ──► Phase 4 ──► Phase 5 ──► Phase 6
 (DB)       (MCP코어)    (고급도구)    (SSE+세션)     (REST API)   (Web UI)    (통합테스트)
```

각 Phase의 수락 기준이 100% 충족되어야 다음 Phase로 진행한다.

---

### Phase 1: DB 스키마 + 초기화

| 항목 | 내용 |
|------|------|
| **목표** | Drizzle ORM 기반 DB 스키마 정의 및 마이그레이션 (DEV-001 컬럼 포함) |
| **기능 분해 매핑** | 1.1 DB 초기화, 1.2 스키마 정의 (9 테이블), 1.3 마이그레이션 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `tsconfig.json` | TypeScript 설정 |
| `drizzle.config.ts` | Drizzle Kit 설정 |
| `src/db/schema.ts` | 9개 테이블 Drizzle 정의 (agents 확장 컬럼 + sse_connections 포함) |
| `src/db/index.ts` | DB 연결, WAL 모드, FK 활성화 |

#### 수락 기준

- [ ] `npx drizzle-kit generate` → 마이그레이션 SQL 생성 성공
- [ ] `npx drizzle-kit migrate` → hub.db 생성, 9개 테이블 존재 (agents에 session_id/role/role_desc/parent_agent_id/sse_connected/sse_connected_at 컬럼 + sse_connections 테이블)
- [ ] `PRAGMA journal_mode` → wal
- [ ] `PRAGMA foreign_keys` → 1
- [ ] SQL 시나리오 1 (01-hierarchy.sql) 전수 PASS
- [ ] FK 무결성 위반 시 에러 발생 확인

---

### Phase 2: MCP 서버 코어 + 에이전트 등록 + 기본 메시징

| 항목 | 내용 |
|------|------|
| **목표** | MCP 서버 기동 및 핵심 3개 Tool 구현 |
| **기능 분해 매핑** | 2.1 서버 초기화, 2.2 에이전트 관리, 2.3.1 send_message |
| **의존성** | Phase 1 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `src/index.ts` | MCP 서버 진입점 (SSE, 포트 4000) |
| `src/tools/register-agent.ts` | register_agent Tool (role, role_desc, parent_agent_id, session_id 자동발급) |
| `src/tools/send-message.ts` | send_message Tool |
| `src/tools/list-agents.ts` | list_agents Tool |

#### 수락 기준

- [ ] `npx tsx src/index.ts` → MCP 서버 포트 4000 기동 성공
- [ ] Claude Desktop 재시작 후 agent-hub 도구 목록 표시
- [ ] register_agent 호출 → workspaces/projects/agents/flow_nodes 전계층 생성 + session_id UUID 자동 발급 + role 저장
- [ ] register_agent 다중 역할 → role suffix 에이전트 생성, parent_agent_id FK 정상
- [ ] send_message 호출 → messages + message_targets + flow_edges 생성
- [ ] list_agents 호출 → workspace/project 필터 정상 동작 (role, session_id, sse_connected 포함)
- [ ] SQL 시나리오 2 (02-send-message.sql) PASS
- [ ] SQL 시나리오 6 (06-flow-nodes.sql) PASS
- [ ] SQL 시나리오 7 (07-flow-edges.sql) PASS

---

### Phase 3: 고급 메시징 + 공유 컨텍스트

| 항목 | 내용 |
|------|------|
| **목표** | 나머지 5개 Tool 구현 (reply, read, set/get context, flow graph) |
| **기능 분해 매핑** | 2.3.2 reply_message, 2.3.3 read_messages, 2.4 공유 컨텍스트, 2.5 플로우 그래프 |
| **의존성** | Phase 2 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `src/tools/reply-message.ts` | reply_message Tool |
| `src/tools/read-messages.ts` | read_messages Tool |
| `src/tools/set-context.ts` | set_context Tool |
| `src/tools/get-context.ts` | get_context Tool |
| `src/tools/get-flow-graph.ts` | get_flow_graph Tool |

#### 수락 기준

- [ ] reply_message → ref_msg_id 연결, 원본 flow_edge status=replied
- [ ] read_messages → pending 메시지 반환, status=read 전이
- [ ] set_context/get_context → upsert 및 워크스페이스 격리 동작
- [ ] get_flow_graph → { nodes[], edges[] } 정확한 구조 반환
- [ ] **워크스페이스 격리**: 타 워크스페이스 send_message 거부
- [ ] SQL 시나리오 3 (03-read-messages.sql) PASS
- [ ] SQL 시나리오 4 (04-reply-thread.sql) PASS
- [ ] SQL 시나리오 5 (05-workspace-isolation.sql) PASS
- [ ] SQL 시나리오 8 (08-edge-status.sql) PASS
- [ ] SQL 시나리오 9 (09-shared-context.sql) PASS

---

### Phase 3.5: SSE 실시간 푸시 + 세션 관리 (DEV-001)

| 항목 | 내용 |
|------|------|
| **목표** | SSE 이벤트 푸시 시스템 + get_session_summary / disconnect_agent Tool 구현 |
| **기능 분해 매핑** | 2.6 세션 관리 Tools, 2.7 SSE 실시간 푸시 |
| **의존성** | Phase 3 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `src/sse/connection-manager.ts` | SSE 연결 맵 관리 (agent_id:session_id → Reply 객체) |
| `src/sse/events.ts` | 이벤트 푸시 로직 (new_message, context_updated, agent_online/offline, ping) |
| `src/tools/get-session-summary.ts` | get_session_summary Tool |
| `src/tools/disconnect-agent.ts` | disconnect_agent Tool |
| `src/tools/send-message.ts` (수정) | SSE new_message 이벤트 푸시 연동 |
| `src/tools/set-context.ts` (수정) | SSE context_updated 이벤트 푸시 연동 |
| `src/tools/register-agent.ts` (수정) | SSE agent_online 이벤트 + sse_connections 테이블 연동 |

#### 수락 기준

- [ ] SSE 연결 수립 (`GET /sse?agent_id=X&session_id=Y`) 성공
- [ ] 30초 주기 ping 이벤트 수신 확인
- [ ] send_message 후 타겟 에이전트에 new_message SSE 이벤트 즉시 수신
- [ ] set_context 후 workspace 에이전트에 context_updated SSE 이벤트 수신
- [ ] register_agent 시 agent_online 이벤트 브로드캐스트
- [ ] SSE 연결 끊김 시 agent_offline 이벤트 발생 + agents.sse_connected=0
- [ ] get_session_summary → 최근 N건 메시지 요약 정상 반환
- [ ] disconnect_agent → SSE 연결 해제 + agents.status='offline' + sse_connected=0
- [ ] SQL 시나리오 11 (11-multi-role.sql) PASS
- [ ] SQL 시나리오 12 (12-sse-connections.sql) PASS

---

### Phase 4: REST API (Fastify)

| 항목 | 내용 |
|------|------|
| **목표** | Web UI용 REST 엔드포인트 + SSE 엔드포인트 구현 |
| **기능 분해 매핑** | 3.1 서버 초기화, 3.2 엔드포인트, 3.3 SSE 이벤트 |
| **의존성** | Phase 3.5 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `src/api/server.ts` | Fastify 서버 (포트 4001, CORS) |
| `src/api/routes.ts` | REST 라우트 (workspaces, agents, messages, flow-graph, sessions) |
| `src/api/sse-route.ts` | SSE 연결 엔드포인트 (`GET /sse`) |
| `src/index.ts` (수정) | MCP(4000) + API(4001) 동시 기동 |

#### 수락 기준

- [ ] `GET /workspaces` → 200 + 워크스페이스 배열
- [ ] `GET /agents?workspace=calc-app` → 200 + 에이전트 (role, sse_connected 포함)
- [ ] `GET /agents/:id/sessions` → 200 + 활성 세션 목록
- [ ] `DELETE /agents/:id/sessions/:sid` → 200 + 세션 강제 종료
- [ ] `GET /messages?agent_id=xxx` → 200 + 메시지 이력
- [ ] `GET /flow-graph?workspace=calc-app` → 200 + `{ nodes: [...], edges: [...] }` (sse_connected 상태 반영)
- [ ] `GET /sse?agent_id=X&session_id=Y` → SSE 스트림 연결 성공
- [ ] 누락/잘못된 파라미터 → 400 에러
- [ ] CORS 헤더에 `http://localhost:5173` 허용

#### 검증 명령어

```bash
curl http://localhost:4001/workspaces
curl "http://localhost:4001/agents?workspace=calc-app"
curl "http://localhost:4001/agents/calc-app-calc-server-a/sessions"
curl "http://localhost:4001/messages?agent_id=calc-app-calc-server-a"
curl "http://localhost:4001/flow-graph?workspace=calc-app"
curl -N "http://localhost:4001/sse?agent_id=calc-app-calc-server-a&session_id=test-001"
```

---

### Phase 5: Web UI (ReactFlow + Zustand + Tailwind)

| 항목 | 내용 |
|------|------|
| **목표** | 플로우차트 기반 에이전트 교신 시각화 UI |
| **기능 분해 매핑** | 4.1 상태 관리, 4.2 컴포넌트, 4.3 스타일링 |
| **의존성** | Phase 4 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `hub-ui/src/store/flowStore.ts` | Zustand 상태 관리 |
| `hub-ui/src/components/FlowChart.tsx` | ReactFlow 캔버스 |
| `hub-ui/src/components/AgentNode.tsx` | 커스텀 노드 컴포넌트 |
| `hub-ui/src/components/WorkspaceSelector.tsx` | 워크스페이스 선택기 |
| `hub-ui/src/App.tsx` (재작성) | 메인 레이아웃 |
| `hub-ui/src/index.css` (수정) | Tailwind 임포트 |

#### 수락 기준

- [ ] `http://localhost:5173` 로딩 + 워크스페이스 셀렉터 표시
- [ ] 워크스페이스 선택 → ReactFlow 캔버스에 에이전트 노드 렌더링
- [ ] 메시지 교환 이력이 엣지로 표시
- [ ] 엣지 스타일: pending=점선/애니메이션, read=실선, replied=굵은실선
- [ ] 엣지 색상: notify=파랑, question=주황, answer=초록, context=회색
- [ ] 5초 간격 폴링 또는 WebSocket으로 실시간 업데이트
- [ ] 노드 드래그 동작

---

### Phase 6: 통합 테스트 + pm2 배포 + LAN 검증

| 항목 | 내용 |
|------|------|
| **목표** | 프로덕션 배포 및 2노트북 LAN 환경 E2E 검증 |
| **기능 분해 매핑** | 5.1 pm2, 5.2 네트워크, 5.3 통합 테스트 |
| **의존성** | Phase 5 완료 |

#### 산출물

| 파일 | 설명 |
|------|------|
| `ecosystem.config.js` | pm2 프로세스 설정 |
| `hub-ui/dist/` | Vite 프로덕션 빌드 |
| 테스트 결과 문서 | 공개 저장소에 없다 |

#### 수락 기준

- [ ] `pm2 start ecosystem.config.js` → MCP + API 서버 무에러 기동
- [ ] `pm2 logs` → 에러 없음
- [ ] 노트북 A: register_agent → 노트북 B: list_agents에 A 에이전트 표시
- [ ] A→B send_message 후 B read_messages 정상 수신
- [ ] Web UI 플로우차트 실시간 업데이트 확인
- [ ] SQL 시나리오 1~10 전수 순차 실행 PASS
- [ ] SQL 시나리오 10 (10-concurrent.sql) 동시성 검증 PASS

#### LAN 검증 프로토콜

```
1. 허브 서버: pm2 기동, 포트 4000/4001 접근 가능 확인
2. 노트북 A: Claude Desktop 설정 → register_agent → send_message (→ B)
3. 노트북 B: Claude Desktop 설정 → register_agent → read_messages → reply_message
4. Web UI: 플로우차트에 모든 노드·엣지 + 올바른 상태 스타일 확인
5. 동시 테스트: A·B 상호 동시 메시지 발송 → 충돌 없이 수신 확인
```

---

## 6. 전체 일정 요약

| Phase | 내용 | 소요 기간 | 누적 |
|-------|------|----------|------|
| 1 | DB 스키마 + 초기화 (9 테이블) | 1일 | 1일 |
| 2 | MCP 서버 코어 + 에이전트 등록 (다중 역할) + 기본 메시징 | 2일 | 3일 |
| 3 | 고급 메시징 + 공유 컨텍스트 | 2일 | 5일 |
| 3.5 | SSE 실시간 푸시 + 세션 관리 (DEV-001) | 2일 | 7일 |
| 4 | REST API + SSE 엔드포인트 | 1~2일 | 8~9일 |
| 5 | Web UI (SSE 상태 반영) | 2~3일 | 10~12일 |
| 6 | 통합 테스트 + 배포 | 1~2일 | 11~14일 |

---

## 7. 참고 자료

- ADR-001: LAN 기반 양방향 MCP 에이전트 통신 구성
- ADR-002: 멀티 워크스페이스 DB 기반 에이전트 허브
- TSD-001: MCP 에이전트 허브 기술 스택 정의서
- DEV-001: MCP 허브 추가 개발 내역서 (FEAT-001 SSE 푸시 + FEAT-002 다중 역할)
- SSE 표준: https://html.spec.whatwg.org/multipage/server-sent-events.html
- Functional Decomposition: IEEE 1220-2005 시스템 엔지니어링 표준
