# REST 조회 — 상태 · 버전 · 리포트 · 엔트리 · 검색 · inbox

> 2026-10-29 소유자 요청("조회용 REST 엔드포인트 목록을 문서화 · 상태 확인(/health)과 버전 확인 수단"). 응답 모양은 같은 날 새 DB 로 띄운
> 허브(`init.sh` ③ · 평문)에서 실제로 받은 것이다. ⛔ 개수 · 실측 수는 적지 않는다 — `/health` 가 말한다.
> 경로의 정본 = `src/auth/access.ts` 의 `REST_ACCESS`(4001) · `MCP_HTTP_ACCESS`(4000) — **`test/rest-doc.test.ts` 가 그 표의 GET 경로가
> 여기 모두 있고, 여기 적힌 GET 경로가 그 표에 모두 있는지 본다**(경로를 더하거나 걷으면 이 문서도 같이).

## 공통

- **주소**: REST = `<허브>:4001` · MCP = `<허브>:4000`(`/mcp` · `/health` · `/`). 허브 옆(또는 `HUB_TLS_DIR` · `HUB_DATA_DIR/tls`)에
  인증서가 있으면 **같은 포트가 HTTPS** 다 — 그때 평문(http)으로 오면 데이터 없이 안내 · CA · 폐기 목록 · 설정 스크립트만 준다(스크립트 글 언어 = `?lang=ko|en` › 허브 언어).
  인증서가 없거나 `HUB_TLS=off` 면 평문 http. 포트 = `PORT_MCP` · `PORT_API`(기본 4000 · 4001). 받는 주소 = `HUB_HOST`(기본 127.0.0.1 =
  이 PC 안에서만 · 다른 PC 에서 부르려면 허브가 `HUB_HOST=0.0.0.0` 이어야 한다 · `src/util/bind-host.ts`).
- **응답**: JSON · 칸 이름 camelCase(예외: `/health` 의 `started_at` · `tls_expiry` · `tls_san`) · 시각은 ISO + `Z`(UTC).
- **조건부 GET**: GET 200 에 강한 `ETag` + `cache-control: no-cache` — `If-None-Match` 를 보내면 바뀌지 않았을 때 **304(본문 0)**.
  몇몇 목록은 DB 쓰기 세대로 본문을 만들기 전에 304 를 준다(`src/api/change-token.ts`). 폴링은 이것을 쓴다.
- **잘림**: 목록이 잘리면 잘렸다고 말한다 — `count`(돌려준 수)와 `total`(자르기 전)을 함께 싣는 목록이 있다.
- **접근**(2026-11-02 사람 로그인 1단계 · `docs/DESIGN-hub-auth.md` 0-3 · 접근 표 `src/auth/access.ts`): **LAN + HTTPS 허브에 계정이 생기면**
  아래 표의 "세션 없이" 줄 밖은 **로그인 세션**(대시보드 쿠키 `__Host-hub_session` · 쓰기는 `X-CSRF-Token`)이 있어야 한다 — 없으면
  **401** `{"error":"login_required"}`(LAN 평문 허브는 `https_required`) · 영향 큰 동작(파일 · 판 삭제 · 로그인 회수)은 TOTP 를 다시 받은
  세션(5분)만 — 아니면 403 `step_up_required`. 계정이 0개이거나 루프백 전용 허브(`HUB_HOST` 기본)면 지금처럼 열려 있다.
  허브 PC 운영 스크립트 = 루프백 직접 + 키 폴더의 운영 토큰 머리(`x-hub-ops-token` · `src/auth/ops-token.ts`). 그 밖의 검사:
  `lan_socket`(소켓 주소가 사설망일 때만) · 옛 `hub_token`(`HUB_TOKEN` Bearer)은 2026-11-23 사람 로그인 3단계 ② B 에서 걷었다(허브는 HUB_TOKEN 을 읽지 않는다).
  - **세션 없이 여는 줄(열린 목록)** = 아래 표에서 `열림` 표시 · 그 밖에 쓰기 = 1회용 올리기 주소 · 머신 셸(잡기 · 연장 · 풀기) ·
    `POST /images` · 로그인 경로(`/setup` · `/auth/login`). 에이전트 셸 · 1회용 주소 · inbox 는 1단계에서 그대로다.
  - LAN 에서 `/health`(4000 · 4001 둘 다 · 11-14 리포트 #2211 인증-1 — 그 전엔 4001 만)는 관문이 켜지면 `{"status":"ok","tls":true}` 만(허브 PC 직접 ·
    로그인 세션이면 전부 · 판정 한 곳 = `src/auth/health-view.ts`). 아래 "상태 · 버전" 표는 전부 보일 때의 칸이다.
- **Host 검사**(10-30 · `src/util/host-check.ts`): **평문(http) 허브**는 Host 헤더가 IP · `localhost`(`*.localhost`) · 허브 PC 이름 ·
  `HUB_ALLOWED_HOSTS` 일 때만 받는다 — 그 밖의 이름은 **403** `{"error":"host_not_allowed"}`(4000 은 JSON-RPC `-32000`). 브라우저의 DNS
  rebinding(남의 페이지가 자기 이름을 127.0.0.1 로 풀어 허브를 읽는 것)을 막는다. HTTPS 허브는 보지 않는다(인증서 이름이 막는다).
- **오류**: HTTP 상태 + `{ "error": "…" }`(400 = 인자 · 403 = Host · 404 = 없음 · 503 = 지금 답할 수 없음).

## 상태 · 버전 — `/health` 가 둘이다(서로 대체할 수 없다)

```bash
curl http://127.0.0.1:4000/health      # 인증서가 있으면 https:// + --cacert <ca.pem>
curl http://127.0.0.1:4001/health
```

| 칸 | :4000 (MCP) | :4001 (REST) | 뜻 |
|---|---|---|---|
| `status` | `ok` · 실패 시 503 `degraded`(+ `version` · 줄인 꼴이면 `tls`) | `ok` | 4000 은 **DB 를 읽는다**(에이전트 수) — 읽기 실패면 503 · 원문 오류는 응답에 없다(로그 `mcp.health_degraded`) |
| `version` | ✓ | ✓ | `package.json` 의 version(모르면 null) — **판을 가르는 것은 `commit`** |
| `commit` · `dirty` | ✓ | ✓ | 기동 때 한 번 잰 짧은 커밋 · 커밋 안 된 변경 유무(모르면 null — 추측하지 않는다) |
| `started_at` | ✓ | ✓ | 프로세스 기동 시각 — "언제 다시 떴나" |
| `boot` | ✓ | ✓ | `bundle`(실행 폴더의 묶은 판) · `tsx` · `package`(설치 꾸러미 — `version` · `commit` · `dirty` 는 꾸러미 도장 `stamp.json` · git 안 부름 · `src/util/build-info.ts`) |
| `uptime` | 초 | — | |
| `tools` | 툴 **이름 목록** | 툴 **수** | 4000 은 `toolCount` 도 준다 — `toolCount === tools.length` 로 자기정합성만 본다 |
| `tls` | ✓ | ✓ | 그 포트가 HTTPS 로 떴나 |
| `agentCount` | ✓ | — | |
| `port` | — | ✓ | |
| `tls_expiry` | — | HTTPS 일 때 | 가장 가까운 만료(서버 인증서 · CA · 폐기 목록) `{what, file, at, days_left}` |
| `tls_san` | — | HTTPS · LAN 일 때 | 다른 PC 가 붙을 이 PC 의 주소가 서버 인증서 SAN 에 있나 `{address, in_san}` — 기동 · 10분마다 잰 값(받는 주소가 IP 면 그것 · 0.0.0.0 이면 기본 경로의 주소) · 루프백 받기 · 주소를 못 잼 = 칸 없음 · `in_san: false` = 주소가 바뀌었다(DHCP) → `--renew-server` |

⚠️ **4001 이 초록이어도 에이전트가 툴을 부를 수 있다는 증거가 아니다** — 4001 은 DB 를 안 건드리고, 둘은 한 프로세스라 한쪽이 동기 작업으로
막히면 둘 다 멈춘다. 배포 확인은 둘 다 본다. `GET /` 는 두 포트 모두 같은 루트 색인(어디부터 보면 되나)을 준다.

## 메시지 확인 — `GET /agents/:id/inbox`

기다리는 루프는 `read_messages`(부를 때마다 쓰고 읽음 처리한다)가 아니라 이것을 부른다 — **쓰기 · 락 · 활동 기록이 없다**.

```json
{ "agentId": "demo-p-b", "pending": 0, "latestMsgId": null }
```

- `pending` ≥ 1 일 때만 MCP `read_messages` 를 부른다. 없는 id · 지운 id(delete_agent · 11-14 리포트 #2211 메시지-4) = **404** `{"error":"Agent nobody not found"}` — 0 으로 읽지 말고 멈춘다
  (지운 id 에 `read_messages` = `agent_deleted`).
- 그대로 쓰는 대기 스크립트 = `GET /scripts/:file` 의 `wait-inbox.sh`(목록 · sha256 = `GET /scripts`).
- **토큰**(사람 로그인 3단계 ② · 2026-11-23): LAN + HTTPS 허브에 계정이 있으면 이것과 머신 상태 읽기 둘(`GET /machines` · `/machines/:name`)은
  로그인한 기기의 토큰(`Authorization: Bearer` — 스크립트 토큰 · 짝지은 기기 토큰)이나 대시보드 세션이 있어야 한다 — 없으면 **401**
  `{"error":"login_required"}`(본문에 할 일) · 틀린 토큰 = 401 `invalid_token` · 확인 실패 = 503 + `Retry-After`. 머신 읽기 둘만 허브 PC 직접(루프백)은 그대로.
  `wait-inbox.sh` 는 401 이면 종료 코드 5 `LOGIN_REQUIRED`.

## 리포트

| 경로 | 인자 | 돌려주는 것 |
|---|---|---|
| `GET /workspaces/:ws/reports` | `limit`(기본 100 · 최대 500) · `hidden=only\|include`(옛 이름 `closed`) · `status=a,b`(`active` = 상태 없음) · `category=a,b`(대분류 — 모르는 이름 400) | `{ data: [...], total, limit, truncated }` — **이름마다 최신 판 한 줄**(`id` · `name` · `title` · `template` · `category`(대분류 · 11-23) · `categoryChosen`(1 = 사람이 고른 값 · 0 = 템플릿 기본값) · `agentId` · `project` · `createdAt` · `versions`(판 수) · `favorite` · `status*` · `hidden` · `stalled` · `reviewOverdue` …). `category` = report · plan · design · ops · general — 문서에 고른 값(drizzle/0049) › 최신 판 템플릿의 기본값(목록 밖 템플릿 = general). 숨기는 상태(종료 · 이관 · 대체 · 폐기 · 철회)는 기본 숨김 · **잘리면 잘렸다고 말한다**(11-12) — `total` = 같은 거르개의 자르기 전 수 · `limit` = 적용된 값 · `truncated` 는 늘 싣는다(false 여도) · 더 오래된 것은 거르개(`status` · `hidden`)로 좁힌다 |
| `GET /workspaces/:ws/reports/latest` | `name`(필수) · `version`(1 = 첫 판) | 그 이름의 최신(또는 그 판) 리포트 전문 — `/reports/:id` 와 같은 모양 |
| `GET /workspaces/:ws/reports/versions` | `name`(필수) · `detail=full\|summary`(기본 full) | `{ workspace, name, detail, latestId, count, versions: [{ id, version, title, createdAt, agentId, tag, blocks, size, deltaPct }] }` — ⚠️ 판 수에 비례 · 폴링 금지 |
| `GET /workspaces/:ws/reports/status` | `name`(필수) | `{ workspace, name, latestId, status, lapsedStatus, events }` — 지금 상태 · 새 판으로 풀린 상태 · 바뀐 기록 |
| `GET /reports/:id` | — | `{ id, workspaceId, agentId, template, name, title, meta, blocks, createdAt, status, lapsedStatus, reportLinks? }` — **영구 고정 주소**(append-only — 고치면 같은 name 의 새 판) · `reportLinks` = 본문이 리포트라고 적은 번호 가운데 같은 워크스페이스에 있는 것 `[{ id, title }]`(대시보드가 링크로 그린다 · 없으면 칸 자체가 없다) |
| `GET /reports/status-states` | — | 상태 표(이름 · 한글 · 숨김 · 누가 정하나 · 필수 칸) — 화면은 이것을 받아 그린다 |
| `GET /reports/templates` | — | `{ categories: [{ id, label }], templates: [{ id, category, title, description }], clear }` — 대분류 표 · 템플릿 목록 · `clear` = 고른 대분류 지우기 값(대시보드 쓰기 `PUT /workspaces/:ws/reports/category` · 사람만)(글 = 요청 언어 · MCP `list_report_templates` 의 목록과 같은 함수 · 뼈대는 MCP `list_report_templates(template=…)`) |

## 엔트리(인계 · 보고)

| 경로 | 인자 | 돌려주는 것 |
|---|---|---|
| `GET /agents/:id/entries` | `status` · `kind`(`handoff`\|`report`) · `days`(0 ~ 365 · 기본 14) · `month=YYYY-MM` · `all=1` | 그 에이전트의 **role 앞으로 온** 엔트리 **요약 목록** — `{ agentId, role, view, count, total, bodyVia, folded, entries: [{ id, kind, fromAgentId, toRole, summary, status, supersedesId, createdAt, ackedAt, ackedBy }] }`. 기본은 **접어서**(진행 중 + 최근 `days`일 + 최근 몇 건 · 나머지는 `folded.months` 달별 색인) — 서랍은 `month` · 전부는 `all=1` |
| `GET /entries/:id` | `workspace`(필수) | 한 건 **본문** — `summary` · `decided` · `pending` · `nextActions`(JSON 글 그대로) · `pointers` · `status` · `supersedesId` · `ackedAt` … (MCP `get_entry` 와 같은 조회) · 항목 번호를 쓴 엔트리면 `items: { decided, pending, nextActions }`(번호 · 글 전체 · `now` · `turn` · `ask` · `closes` · `from` = 글이 있는 엔트리) 와 `changes`(바로 앞 엔트리와 견준 수 · `missing`)가 더 실린다 |

엔트리는 지울 수 없고 본문은 바뀌지 않는다(DB 트리거). 인수 확인(ack)은 MCP `ack_entry` 로만.

## 메인 화면(Flow 탭) — 기다림 · 줄기 · 히스토리 · 누른 한 건 (2026-11-07 · `src/flow/`)

| 경로 | 인자 | 돌려주는 것 |
|---|---|---|
| `GET /workspaces/:ws/now` | — | `{ workspace, since, questionAfterMinutes, questions, handoffs, handoffsFolded, offline: { agents, messages, top }, reports }` — 답 없는 질문(7일 · "N분째" · 30분 거르기는 화면) · 역할마다 가장 새 인계가 안 받힌 것(7일 넘은 것은 수만) · 꺼진 에이전트에 쌓인 7일 메시지 · 결정 대기 리포트. **본문 없음** · 변경 토큰(7일 경계는 시 단위) |
| `GET /waiting` | — | `{ reports: [{ workspace, name, title, reportId, setAt, setBy, reason }], cards: [{ workspace, cardId, title, holder, laneAt, dropFrom }] }` — **모든 워크스페이스**에서 사용자가 정할 것: 정할 쪽이 `user` 인 결정 대기 리포트(지금 판에 살아 있는 상태만 · 오래된 것부터 · 제목 · 이유는 앞 160자)와 결정 대기 칸의 칸반 카드(오래된 것부터 · 멈춘 카드는 시계를 읽어 여기 없다 — Kanban 탭). **본문 없음** · 변경 토큰 |
| `GET /workspaces/:ws/threads` | `date=YYYY-MM-DD`(허브 현지 · 기본 오늘) | `{ workspace, date, prevDate, nextDate, today, messages, threads: [{ id, messageIds, people, count, open, openQuestions, firstAt, lastAt, firstReplyAt, before, cross, types }] }` — 답 대상으로 이어진 메시지 · 같은 사람들 사이 30분 안의 새 메시지를 한 줄기로. **본문 없음** |
| `GET /workspaces/:ws/history` | `date`(같다) | `{ workspace, date, prevDate, nextDate, today, lines: [{ kind, at, … }], counts, truncated, skipped }` — 새것부터 · `kind` = message · notice(허브 알림 묶음) · report · report_status · entry · entry_ack · machine(잠금 한 건에 한 줄 · 연장 수) · file · agent · context · hub_boot · migration. **본문 없음** · 오류 · 경고 없음 · 변경 토큰 없음(감시 표 밖을 읽는다 — 본문 ETag) |
| `GET /messages/:id` | `workspace`(필수) | 한 건 **본문** — `{ id, from, fromWorkspace, isDirect, system, type, refMsgId, createdAt, targets, content, contentSize, threadId }` (MCP `get_message` 와 같은 조회 · 읽음 처리 없음 · 다른 워크스페이스 = 403) |
| `GET /threads/:id` | `workspace`(필수) | 줄기 하나의 **본문** — `{ workspace, date, thread, truncated, before, messages }` (`:id` = 줄기 안 아무 번호 · `before` = 앞 날 답 대상 몇 단계) |

## 관리 탭 — 허브 전체 (2026-11-18 · 기획 #2411 1단계 · 11-21 2단계 · 3단계 · `src/admin/`)

응답에 경로 · 값 · 토큰은 없다(이름 · 수 · 있음/없음만 · 주소는 끝자리만) · 판정(`tone` = ok · warn · bad · unknown)은 서버가 정한다 · 운영 · 저장 공간 · 히스토리는 변경 토큰 없음(디스크 · 시계 · env · 감시 표 밖을 읽는다 — 본문 ETag) · 이용 · 오류는 싼 변경 토큰(감시 표 하나씩 + 날짜) · 세션 목록은 새 경로 없이 `GET /devices`.

| 경로 | 인자 | 돌려주는 것 |
|---|---|---|
| `GET /admin/ops` | — | `{ mode, build: { commit, dirty, startedAt, boot, version, node, tone }, package, toolCount, tls: { on, expiry: { what, at, daysLeft }, warnDays, tone }, boots: { recent, inWindow, windowDays, current, skipped }, env: { file, rows: [{ key, want, present, tone }], places, tone }, deps: [{ dir, state, missing, mismatched, extra, sample, tone }], tone }` — `/health` 와 같은 값(같은 함수) · 실행 폴더 `.env` 는 **키가 있나만** · `node_modules/.package-lock.json` ↔ `package-lock.json` · `mode` = `run` \| `package`(설치 꾸러미 — 꾸러미 `.env` 규칙 · `env.places` 자리 규칙 · `deps` = `[{ dir: 'package' }]` 꾸러미 파일 ↔ 도장 sha256 · `package` = `{ stamp, commitDate, os, node, abi, machine }` · 실행 폴더면 `package` · `places` = null) |
| `GET /admin/storage` | `images=scan`(고아 셈 — 모든 판을 훑어 무겁다 · 리포트 · 그림이 그대로면 지난 결과) | `{ db: { bytes, walBytes, shmBytes }, backups: { count, bytes, oldestAt, newestAt }, disk: { freeBytes, totalBytes, tone }, files: { hubUsed, hubLimit, maxFile, workspaces: [{ workspace, used, limit, remaining, tone }], tone }, images: { images, totalBytes, limitBytes, tone, scan }, logs, tone }` — 보이기만(백업 지우기는 아래 `GET /admin/backups` · prune) |
| `GET /admin/history` | `date=YYYY-MM-DD`(허브 현지 · 기본 오늘) | `{ scope: 'hub', date, prevDate, nextDate, today, workspaces, lines: [{ kind, at, workspace, … }], counts, truncated, skipped }` — Flow 히스토리(`GET /workspaces/:ws/history`)와 같은 서비스 · 워크스페이스 칸만 넓힘(`workspace` = null 이면 허브 알림 · 기동 · DB 이동) · **본문 없음** |
| `GET /admin/usage` | `days=1 · 7 · 30 · 90`(오늘 포함 · 기본 7 · 그 밖 400) | `{ date, days, since, today: { mcp, rest }, series: [{ date, mcp, rest }], tools: [{ name, n }], agents: [{ agent, n }], routes: [{ name, n }], clients: [{ tail, loopback, mcp, rest }], more: { tools, agents, routes, clients }, top, retentionDays }` — 하루 집계(`[MCP] Calls(5m)` · `[HTTP] Reqs(5m)` · `Clients(5m)` 와 같은 셈 · 5분 창마다 DB 에 · 아직 안 쓴 수는 없다) · `agent` = null 이면 모름 · `tail` = 주소 끝자리(`*.12`) · 90일 보관 |
| `GET /admin/issues` | `days=1 · 7 · 30`(기본 7) | `{ date, days, since, today: { warn, error, critical, tone }, series: [{ date, warn, error, critical }], keys: [{ key, level, n, lastAt }], more, top, retentionDays }` — `[Log] Issues(5m)` 와 같은 창 · 수준 × 사건 키 × 수만(주소 · 경로 묶음 없음) · 30일 보관 |
| `GET /admin/backups` | — | `{ keepRecent, kept: [{ label, bytes, at, kind, why }], targets: [{ label, bytes, at, kind }], count, bytes, keptBytes, targetBytes, unreadable }` — 백업 정리 미리 보기(3단계 · 판정은 서버 한 곳 `src/admin/backups.ts`) · 남길 것 = 최근 `keepRecent` + 마이그레이션 앞(`00NN-`) · `targets` = 지울 후보(오래된 것부터) · `label` = 백업 이름의 DB 이름 뒤 꼬리(DB 이름 · 경로 없음) · `at` = 파일 시각 둘 중 늦은 쪽 · 디스크를 읽어 변경 토큰 없음 |

지우기 = `POST /admin/backups/prune { labels }`(LAN 소켓 + 세션 + CSRF + 6자리 다시 — 파일 지우기와 같은 문 · 누르는 순간 다시 판정해 (요청 ∩ 지금 후보)만 · 응답 `{ deleted, skipped, failed, deletedBytes, after }`) — 쓰기 경로라 아래 표엔 없다.

## 검색 — `GET /search`

| 인자 | |
|---|---|
| `q` | 필수 — 비면 **400**. 한국어 낱말은 그대로 · 기호가 든 식별자는 큰따옴표 |
| `workspace` | 그 워크스페이스만 — 안 주면 전체(`scope` 가 `all` 로 넓어진다) |
| `scope` | `workspace`(기본) · `all` |
| `limit` | 기본 10 · 최대 50 |

```json
{ "query": "무지개", "scope": "workspace", "total": 3, "searched": ["context", "reports", "messages", "entries", "…"],
  "notIndexed": ["feature_guides", "tech", "…"], "queryUsed": "무지개 OR 무지개*", "otherWorkspaces": [],
  "hits": [{ "kind": "context", "workspace": "demo", "ref": "note", "item": "", "docId": null,
             "snippet": "«무지개» 값", "open": "get_context(workspace=\"demo\", key=\"note\"…" }] }
```

- `scope` 는 **실제로 적용된** 값이다 · `notIndexed` 는 늘 싣는다(0건일 때 "없다"와 "안 찾았다"를 가르는 근거) · `queryUsed` = 기호를 구절로
  고쳐 다시 찾았을 때 그 식 · `open` = 그 자료를 여는 MCP 호출.
- 색인이 없으면(옛 DB) 0건이 아니라 **503**. MCP `search_hub` 와 같은 서비스(`src/search/store.ts`)다.

## 모든 GET 경로

| 경로 | 무엇 | 지금 검사 |
|---|---|---|
| `GET /` | 루트 색인(4000 · 4001 같은 내용) | 열림 |
| `GET /health` | 위 "상태 · 버전"(4000 · 4001 둘 다) || 열림 |
| `GET /mcp` | (4000) MCP 서버 → 클라이언트 스트림 — 세션 id 가 있어야 한다 | |
| `GET /.well-known/oauth-authorization-server` | (4000 · LAN + HTTPS 일 때만) MCP 로그인(OAuth) 인가 서버 메타 — issuer = 요청이 온 원점 | 열림 |
| `GET /.well-known/oauth-protected-resource` | (4000 · 같은 조건) 보호 자원 메타 — resource = `<원점>/mcp` | 열림 |
| `GET /.well-known/oauth-protected-resource/mcp` | (4000 · 같은 조건) 같은 문서 — RFC 9728 경로 끼우기 꼴 | 열림 |
| `GET /authorize` | (4000 · 같은 조건) MCP 로그인 승인 화면 입구(브라우저 · 사람) — 모르는 client_id 면 안내 | 열림 |
| `GET /approve` | (4000 · 같은 조건) 승인 화면(`?id=` 진행) — 로그인 · 첫 기기 코드 · 새 브라우저 번호 · 허용(사람용 HTML · 스크립트 0) | 열림(화면이 세션 · 기기를 본다) |
| `GET /tools` | MCP 툴 매니페스트 || 열림 |
| `GET /scripts` | 허브가 권하는 스크립트 목록(쓰는 법 · 종료 코드 · sha256 — 글 · 본문 언어 = `?lang=ko\|en` › Accept-Language › 허브 언어 · `lang` 칸) || 열림 |
| `GET /scripts/:file` | 그 스크립트 본문(찍는 글 = `?lang=ko\|en` › 허브 언어) || 열림 |
| `GET /tls/ca.pem` | 허브 CA(공개 — 클라이언트가 믿는 것) || 열림 |
| `GET /tls/ca.crl` | CA 폐기 목록(DER) || 열림 |
| `GET /sse/monitor` | 대시보드 이벤트 스트림(`changed` — 본문 없이 표 이름만) | |
| `GET /sse/monitor/status` | 구독자 수 · 감시 여부 || 열림 |
| `GET /workspaces` | 워크스페이스 목록 | |
| `GET /workspaces/summary` | 워크스페이스별 에이전트 · 온라인 수 · 마지막 활동 | |
| `GET /workspaces/:ws/projects` | 그 워크스페이스의 project | |
| `GET /workspaces/:ws/showcase-projects` | 쇼케이스 프로젝트(외부 사이트용 · 공개 읽기) | 열림 |
| `GET /workspaces/:ws/showcase-projects/:projectKey` | 쇼케이스 프로젝트 한 건(공개 읽기) | 열림 |
| `GET /workspaces/:ws/reports` | 위 "리포트" | |
| `GET /workspaces/:ws/reports/latest` | 위 "리포트" | |
| `GET /workspaces/:ws/reports/versions` | 위 "리포트" | |
| `GET /workspaces/:ws/reports/status` | 위 "리포트" | |
| `GET /reports/status-states` | 위 "리포트" || 열림 |
| `GET /reports/templates` | 위 "리포트" || 열림 |
| `GET /reports/:id` | 위 "리포트" | |
| `GET /images/:id` | 리포트 image 블록 · 칸반 카드 이미지의 바이트(sha256 주소) | |
| `GET /images/:id/thumb` | 위 그림의 작은 판(WebP · 480×360 안쪽) — 칸반 카드의 썸네일 | |
| `GET /workspaces/:ws/feature-guides` | 기능 가이드(코드맵) 목록 + freshness | |
| `GET /workspaces/:ws/feature-guides/*` | 기능 가이드 한 건 + related · children | |
| `GET /workspaces/:ws/feature-guide-repo` | 가이드 저장소 등록 상태(bucket 별) | |
| `GET /workspaces/:ws/feature-guide-repo/branches` | 미러의 브랜치 | |
| `GET /agents` | 에이전트 목록(`workspace` · `project`) | |
| `GET /agents/:id/inbox` | 위 "메시지 확인" || 열림 · 토큰 |
| `GET /agents/:id/conversations` | 대화 이력(송수신 · `limit` 기본 200 · 최대 500 · `count` · `total` · `truncated`) | |
| `GET /agents/:id/entries` | 위 "엔트리" | |
| `GET /entries/:id` | 위 "엔트리" | |
| `GET /messages` | 메시지(`agent_id` · `workspace` · `limit`) | |
| `GET /messages/:id` | 위 "메인 화면" | |
| `GET /workspaces/:ws/now` | 위 "메인 화면" | |
| `GET /waiting` | 위 "메인 화면" | |
| `GET /workspaces/:ws/threads` | 위 "메인 화면" | |
| `GET /workspaces/:ws/history` | 위 "메인 화면" | |
| `GET /threads/:id` | 위 "메인 화면" | |
| `GET /context` | 공유 컨텍스트 키 목록(`workspace` — 값 없이 메타 · 크기) | |
| `GET /context/:key` | 그 키의 값(`workspace`) | |
| `GET /flow-graph` | 흐름도 노드 · 엣지(`workspace`) — MCP `get_flow_graph` 와 같은 서비스 | |
| `GET /tech` | 기술 레지스트리(조직 전역 · `category` · `workspace` · `project` · `status` · `limit`) · 상한에서 잘리면 `truncated` · `total` | |
| `GET /tech/search` | 기술 검색(`q`) | |
| `GET /tech/categories` | 카테고리 나무 | |
| `GET /tech/:key` | 기술 한 건(+ 쓰는 곳) | |
| `GET /tech/:key/usage` | 그 기술을 쓰는 워크스페이스 · project | |
| `GET /search` | 위 "검색" | |
| `GET /files` | 파일 보관소 사용자 화면(`workspace` — 자신만 파일까지 · 메타만 · `tag` = 그 꼬리표가 달린 파일만(상한 자르기 전) · 응답 `tag` · `tags`(워크스페이스 꼬리표 · 수) · 파일마다 `tags` — 꼬리표는 사람만 대시보드 `PATCH /files/:id/tags` · 에이전트 툴엔 없다) | `lan_socket` |
| `GET /files/:id/versions` | 파일 판 이력(지운 판 포함) | `lan_socket` |
| `GET /files/download/:token` | 1회용 받기 주소(MCP `request_file_download` 가 준다 · Range 이어받기) | 열림 · `lan_socket` · 토큰 |
| `GET /workspaces/:ws/kanban` | 칸반 보드 하나(`board` = 보드 번호) 또는 워크스페이스의 모든 보드(`board` 없음) — `board`(보드 정보 · 모든 보드면 `null`) · 칸별 수 · 진행률 · WIP 경고(실행 중은 에이전트마다 모든 보드를 합쳐서 · 결정 대기는 그 보드) · 멈춘 카드 수 · 카드 목록(`lane` · `holder` · `limit` · 카드마다 `boardId`) — 변경 토큰 없음(멈춤 표시가 시계를 읽는다) | |
| `GET /kanban/boards` | **모든 워크스페이스**의 칸반 보드 — 위와 같은 꼴에 보드마다 `workspace`(대시보드의 워크스페이스 고르기 창이 보드 수 · 결정 대기 수를 여기서 센다 · 칸반 탭 보드 목록) · `archived=1` · `limit`(기본 500 · 최대 2000) — 변경 토큰 없음 | |
| `GET /workspaces/:ws/kanban/boards` | 칸반 보드 목록 — 보드마다 이름 · 목적 · 주인(에이전트 ID 또는 `user`) · 참여자 · 기본 보드인지 · 칸별 수 · 진행률 · 멈춘 카드 수(결정 대기 · 멈춘 카드가 있는 보드가 먼저 · 보관한 보드는 `archived=1` 일 때만 맨 뒤 · `limit`) · `archivedCount` — 변경 토큰 없음 | |
| `GET /workspaces/:ws/kanban/cards/:id` | 칸반 카드 한 장과 기록(최근 100건) | |
| `GET /kanban/cards/:id` | 번호로 찾은 칸반 카드 — **모든 워크스페이스**에서(카드 번호는 허브 전체에서 하나) · `{ workspace, card, board }`(카드 요약 · 올라간 보드) · 없으면 404 `card_not_found` — 칸반 탭의 카드 번호 찾기가 쓴다 | |
| `GET /workspaces/:ws/kanban/cards/:id/images/:image` | 그 카드에 붙은 이미지의 바이트 — 에이전트가 사람이 붙인 화면을 볼 때(MCP `get_kanban_card` 가 이 주소를 `path` 로 준다) · 그 카드에 없는 이미지는 404 `image_not_on_card` || 열림 · 토큰 |
| `GET /scenarios` | **모든 워크스페이스**의 시나리오 목록 — 아래와 같은 꼴에 시나리오마다 `workspace`(대시보드의 워크스페이스 고르기 창이 편 수를 여기서 센다 · 시나리오 탭 목록) · `archived=1` | |
| `GET /workspaces/:ws/scenarios` | 시나리오 목록 — 이름 · 종류(`game` · `app`) · 제목 · 묶음(`series` = 여러 편으로 나눈 이야기의 이름과 몇째 편 · 없으면 칸이 없다) · 지금 판과 쓴 에이전트 · 장면 수 · 오브젝트 수 · 시연 결과(마지막에 저장한 것부터 · 보관한 것은 `archived=1` 일 때만 맨 뒤) · `archived`(보관한 수) | |
| `GET /workspaces/:ws/scenarios/:name` | 시나리오 한 판(`version` · 없으면 지금 판) — 자료 · 그때의 오브젝트 · 오브젝트마다 올린 에이전트와 그림의 출처(`origins`) · 아직 없는 오브젝트의 이름 · 웹앱이 보이는 그림의 원래 크기(`pictures` = 이미지 번호 → [가로, 세로]) · 시연 결과 · 판 목록 | |
| `GET /workspaces/:ws/kanban/boards/:board/report` | 칸반 리포트(보드 하나 · 보관한 보드도) — 그 보드에서 그때 만든 리포트 블록(`title` · `at` · `board` · `data.meta` · `data.blocks` · 숫자 · 진행 막대 · 흐름 · 에이전트 막대 차트 · 최근 14일 선 차트 · 기다리는 카드 표) — 저장하지 않는다(리포트 툴이 닿지 않는다) · 변경 토큰 없음 | |
| `GET /machines` | 머신 잠금 — 머신 목록(허브 전역) || 열림 · 토큰 |
| `GET /machines/:name` | 머신 한 대(잠금 · 줄 · 서버가 판정한 끝 `holders[].effectiveExpiresAt` · `queue[].timesOutAt` — 화면은 이것으로만) || 열림 · 토큰 |
| `GET /machines/:name/history` | 기간 이력(`since` · `until` · `events=1`) | |
| `GET /machines/:name/wait` | 긴 폴링(최대 300초 · 줄의 생존 신호 — 쓰기다) | 열림 · `lan_socket` |
| `GET /devices` | 접속 기기 — 허브 메모리의 MCP 세션을 주소 × 클라이언트로(기동 뒤부터 · 에이전트 ID · 노트북 이름은 자기신고 · 보기 전용 · `docs/DESIGN-devices-page.md`) | |
| `GET /admin/ops` | 위 "관리 탭" | |
| `GET /admin/storage` | 위 "관리 탭" | |
| `GET /admin/history` | 위 "관리 탭" | |
| `GET /admin/usage` | 위 "관리 탭" | |
| `GET /admin/issues` | 위 "관리 탭" | |
| `GET /admin/backups` | 위 "관리 탭" | |
| `GET /setup` | 첫 등록 · 다시 정하기 화면(HTML) — 허브 PC 의 브라우저에서 `https://localhost:4001/setup` 으로 연 것만 양식 · 그 밖은 안내 | 열림(허브 PC 직접 + 일회용 코드) |
| `GET /auth/me` | 로그인 상태(`mode` · `required` · `authenticated` · 세션이면 `login` · `csrf`) | 열림 |
| `GET /auth/sessions` | 내 살아 있는 로그인(세션) 목록 — 대시보드 회수 화면 | 세션 |
| `GET /help/login` | 로그인 안내(사람용 HTML · 2a-1 ⑦) — 머신 종류마다 첫 로그인 · `--oauth` · 짝짓기 `--pair` · 브라우저 CA 신뢰 · 지문 · 문제가 생기면 | 열림 |
| `GET /pair/:id` | 짝짓기 확인(화면 없는 머신 · `setup-hub-tls.sh --pair`) — `Authorization: Bearer <POST /pair 가 준 비밀>` · 요청한 주소에서만 · `pending` · `denied` · `delivered` · 허용됐으면 `approved` + 기기 토큰 한 번 · 410 시간 초과 · 404 모름 | 열림(비밀) |
| `GET /auth/overview` | 접속 기기 탭의 MCP 로그인 칸 — 경고판(`notices` · 열린 것 + 지난 하루에 닫힌 것 · 2a-2) · 기다리는 새 브라우저 요청(번호 없음) · MCP 로그인(가족 · 끝 · 열린 세션 · 그 로그인의 스크립트 토큰 · 클라이언트 이름 `clientName` = 등록한 그대로 · `clientNameMatch` = 그 이름이 알려진 다리 이름일 때만 그 키 `mcp-remote`(아니면 칸 없음) — 이름이 같을 뿐 허브가 확인한 것은 아니다 · 11-14) · 기기 토큰 · 승인된 브라우저 · 인증 갈래별 하루 세션 수 · 셸 쓰기 머리 갈래별 수(`shellDaily` · 오늘 · 어제 · 그제) | 세션 |
| `GET /auth/attention` | 머리 띠 · 탭 배지의 수 둘 — `{waiting, notices}`(기다리는 요청 · 열린 high 알림 · overview 와 같은 셈 · 주소 · 이름 · 글 없음 · 11-14 #2211 인증-6) | 세션 |

표의 "지금 검사" 칸이 빈 줄 = 관문이 켜지면 **세션**(위 "접근"). 쓰기 경로(PUT · POST · PATCH · DELETE)는 대시보드 · 스크립트용이라 여기 적지 않는다 — 정본은 `src/auth/access.ts`(`today` 의 `session` · `step_up`).
