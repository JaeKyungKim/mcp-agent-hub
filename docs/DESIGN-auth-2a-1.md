# DESIGN — 2a-1: OAuth 서버 · 새 머신 승인 · 짝짓기 + 기기 토큰 (프리뷰 · 2026-11-04)

> 상태: **구현 커밋 ① ~ ⑧(11-04 ~ 05 · dev · push · 배포 전) — 실제가 이 글과 다른 곳 = 15 절**(코드가 정본) · 남은 것 = 실행 시험(11 절) · 배포(12 절). 정할 것 P1 ~ P9 는 11-04 모두 정함(소유자 11-04 "2a-1 프리뷰 진행해 주세요" → "권장대로 진행" — 14 절). 바탕 = `docs/DESIGN-auth-2a.md`(무엇을 · 왜 — 2 · 3 · 5 · 7 · 9-2 절은 11-04 모두 정함).
> 이 글은 **어떻게 짜나**다 — 자리(파일 · 표 · 경로) · 흐름 · 시험 · 커밋 순서 · 배포 · 정할 것(14 절). 승인되면 12 절 순서로 짜고, 단계마다 격리 허브 실행 시험 → 보고 → 병합 · push · 배포는 따로 승인.
> 허브 판 = 리포트 `hub-auth-2a1-plan`(#2036 · 11-04 소유자 "기획서 허브 리포트에 등록") — 이 글을 고치면 그 리포트도 새 판으로.
> 같이 읽기: `docs/DESIGN-hub-auth.md`(F1 ~ F10 · 0-3 1단계) · `src/auth/CLAUDE.md`(1단계 규칙) · 리포트 `hub-auth-login-plan` 14판 §08b. 이 글과 그것들이 다르면 이 글이 새것이다 — 다른 곳은 그 자리에 "설계와 다름"으로 적었다.

## 0. 한 줄 · 끝 기준
4000 `/mcp` 앞에 **고르는 문**을 단다 — 머리 `X-Hub-Auth: oauth` 를 넣은 머신만 OAuth 로그인 · 짝지은 머신은 기기 토큰 · 나머지는 지금과 같다(골라 들어옴 · 2a 5 절 ①).

끝 기준(2a 3 절 그대로): ① 새 머신은 로그인 + 번호 맞추기 없이 못 들어온다 ② 같은 머신의 두 번째 세션은 로그인 없이 ③ 동시 갱신에 안 끊긴다 ④ 쓰인 refresh 가 유예 뒤 오면 가족 폐기 + 경고 ⑤ **머리 없는 머신은 지금과 같다** ⑥ 화면 없는 서버는 명령 한 줄 + 대시보드 [허용] 한 번으로 붙고 매일 손이 안 간다.
더한 것: ⑦ 허브 기동 · 재기동 중 401 0(I3) ⑧ 토큰 원문이 로그에 0(I13) ⑨ 회수하면 그 가족 · 기기의 MCP 세션 · 스트림이 바로 닫힌다(I8 · 원칙 ①).

## 1. 범위
| 넣는다(2a-1) | 안 넣는다(뒤로) |
|---|---|
| OAuth 인가 서버(메타 · DCR · authorize · token · revoke) · 승인 화면(로그인 양식 · 새 머신 번호 맞추기 · 허용) · `/mcp` 고르는 문 · 세션 ↔ 가족 묶기 · 회수가 세션을 닫음 · 스트림 수명 ≤ access | 스크립트 토큰 툴(`issue_script_token`) · 셸 REST 쓰기 기록 · 파일 주소를 가족에 묶기 · 에이전트 ID ↔ 가족 기록(S1) · `register_agent` 속도 제한 → **2a-2** |
| 짝짓기 + 기기 토큰(2-7) · 설정 스크립트 `--pair` · `--oauth` · `--trust-browser` · `--check` 보강 | 강제(머리 없으면 401) · 재접속 시험대 기준표 다시 → **2a-3** |
| 운영 토큰 파일을 `/mcp` Bearer 로(⑥ · 루프백 + 프록시 표시 없음) | 폰 QR 승인(⑦) |
| 대시보드: 접속 기기 탭에 로그인 · 기기 토큰 · 승인된 브라우저 · 기다리는 요청 · 인증 없는 세션 · 알림 ① 띠 · 배지 ② 브라우저 알림 | 알림 ③ 에이전트 경유 파이프라인(14 절 P4 — 권장 2a-2) |
| 로그인 안내 페이지 `GET /help/login` · 서버 안내문 한 줄 | F2 규칙 바꾸기(2a-3 전 · 칸만 지금 만든다 — 9-2) |

## 2. 흐름 한눈에
```
[OAuth — 브라우저가 있는 머신 · 머리 X-Hub-Auth: oauth]
Code 탭/CLI ─POST /mcp(머리)→ 401 + WWW-Authenticate(resource_metadata)
  → GET /.well-known/oauth-protected-resource/mcp → GET /.well-known/oauth-authorization-server → POST /register(public · 한 번)
  → 그 머신 브라우저: GET /authorize?…S256…resource=… → 넘김 화면 → GET /approve?id=…(15 절 ①)
       ├ 세션 쿠키 없음 → 로그인 양식(ID · 비밀번호 · 6자리 — 1단계 코어 · 같은 쿠키)
       ├ 기기 쿠키 없음(처음 보는 브라우저) → 두 자리 번호 대기 ⇄ 승인된 기기의 대시보드 [번호 입력 · 허용 + TOTP]
       │                                    (승인된 기기 0 = 허브 PC 키 폴더의 일회용 코드 — P3)
       └ 허용 화면 "M 의 Claude Code(mcp-agent-hub) 를 허용할까요?" [허용] [거절]
  → 302 claude://… 또는 http://localhost:<포트>/callback?code=…
  → POST /token(code + PKCE) → access 1시간 + refresh · 가족 1(절대 24시간)
  → POST /mcp Authorization: Bearer <access> … 55분쯤 refresh(회전)

[짝짓기 — 화면 없는 머신]
그 머신: bash setup-hub-tls.sh --pair → POST 4001 /pair → 번호 "47" · 기다림(최대 10분 · 3초마다 GET /pair/:id)
대시보드(승인된 기기 · 폰 포함): 기다리는 짝짓기 "47 · <IP> · <이름>" → 번호 입력 · [허용] + TOTP
그 머신: 기기 토큰 한 번 받음 → user 범위 MCP 항목 headersHelper(토큰 파일을 읽는 도우미 — P9 = K9 · 15 절 ⑦) → claude mcp list "연결됨"
```

## 3. 데이터 — drizzle `0039_auth_2a1.sql` (배포 종료 2 길 · 백업 → apply-sql → `--migrated`)
토큰 · 쿠키 · 코드는 **sha256 만** 둔다(1단계 `hub_sessions` 와 같다). 시각은 ISO+Z. ⛔ 토큰 · 클라이언트 표는 지우지 않는다(만료 · 회수 표시만 — I2 · I14).

| 표 | 칸 | 쓰는 곳 |
|---|---|---|
| `oauth_clients` | `client_id`(pk · 무작위) · `client_name` · `redirect_uris`(JSON) · `kind`(`app` = `claude://` · `cli` = `http://localhost` · `other`) · `created_at` · `created_ip` · `last_used_at` | DCR · authorize · 대시보드(종류 → 안내 문구 · 2a 2-6) |
| `oauth_families` | `id` · `user_id` · `client_id` · `approved_by_device`(브라우저 기기) · `started_at` · `absolute_at` · `last_refresh_at` · `last_call_at` · `last_ip` · `ended_at` · `end_reason`(revoked · expired · reuse · logout) | 로그인 하나 = 가족 하나 · **F2 칸 넷(9-2 "바꿀 수 있게") + 끝 계산 함수 하나 `familyEndsAt()`** |
| `oauth_tokens` | `hash`(pk) · `family_id` · `kind`(access · refresh) · `issued_at` · `expires_at` · `used_at`(refresh 가 쓰인 때) | access 검증(요청마다 색인 1회 · 캐시 0 — I8) · refresh 회전 · 재사용 감지 |
| `hub_devices` | `id`(쿠키 sha256) · `user_id` · `label`(UA 요약) · `approved_at` · `approved_via`(number · code) · `approved_by_session` · `ip` · `last_seen_at` · `revoked_at` | 승인된 브라우저(쿠키 `__Host-hub_device` · 1년 · Path=/) |
| `device_tokens` | `id` · `hash` · `name` · `owner_label`(`사용자@호스트` — 머신이 밝힌 값) · `bound_ip` · `created_at` · `expires_at` · `extended_at` · `last_used_at` · `last_ip` · `revoked_at` · `approved_by_session` | 짝지은 머신(2-7) · 30일 · 7일 전 알림 · 연장 = `expires_at` 만 |
| `mcp_auth_daily` | `day` · `kind`(none · oauth · device · ops) · `ip` · `client` · `sessions` | "인증 없는 세션 사흘 0"(2a-3 끝 기준)을 숫자로 · 세션 시작마다 한 줄 upsert |

메모리에만(표 없음 — P2): 인가 코드(60초 · 한 번) · 번호 맞추기 요청 · 짝짓기 요청(10분 · 상한 · 재기동이면 다시) · refresh 유예 캐시(10초 — P5). 결과(허용 · 거절 · 회수 · 재사용 · 다른 IP)는 모두 `auth_events`(1단계 · append-only 트리거).
- 1단계 표는 그대로 · `auth_events.kind` 에 새 값만(`oauth_login` · `oauth_refresh_reuse` · `device_approved` · `device_paired` · `device_token_other_ip` …).
- 감시 표(`WATCHED_TABLES`)는 늘리지 않는다 — 대시보드의 이 목록은 메모리(열린 세션 · 기다리는 요청)와 섞여 변경 토큰을 걸 수 없다(`/devices` 와 같은 결) → 대신 `/sse/monitor` 에 `changed` 라벨 `auth`(요청이 생기거나 풀릴 때 · 회수 · 짝짓기) + 탭이 열려 있을 때 15초.

## 4. 4000 — OAuth 길 (`src/auth/oauth/` 새 폴더)
- **SDK `mcpAuthRouter` + 우리 provider**(P1 · 권장) — `app.use(mcpAuthRouter({ provider, issuerUrl: https://<허브 LAN 주소>:4000, resourceServerUrl: …/mcp, resourceName: 'MCP Agent Hub' }))` 를 Host 검사 다음 · `/mcp` 앞에. 앱 루트에만 붙는다(SDK 가정 — 우리 4000 은 루트라 맞다).
  SDK 가 하는 것 = 메타 둘(AS · PRM) · 경로 넷(`/authorize` GET·POST · `/token` · `/register` · `/revoke`) · 매개변수 해석 · S256 비교 · redirect_uri 일치(루프백끼리는 포트를 푼다 — CLI 의 무작위 포트) · IP 단위 속도 제한(authorize 15분 100 · token 15분 50 · register 1시간 20).
- **provider(`provider.ts` · SQLite) 가 할 것**(SDK 가 안 한다 — 조사):
  - 코드 = 한 번 · 60초 · 그 클라이언트 · 그 redirect_uri · 그 resource 와 묶음(token 때 다시 대조 — SDK token 핸들러는 redirect_uri 를 다시 안 본다).
  - `resource` 검증(I7) = 호스트가 Host 검사 정책이 받는 이름(`src/util/host-check.ts` 같은 함수) · 경로 `/mcp` · 끝 슬래시 하나 무시 — authorize · token · refresh 셋 다.
  - 가족: code 교환 = 새 가족(`absolute_at = familyEndsAt(started)` = 지금 규칙 A: 로그인 + 24시간) · access 만료 = `min(발급 + 1시간, absolute_at)`(9-1 의 "살아 있는 access 까지 지움"이 낮에 덜 생기게).
  - refresh 회전: 쓰인 것 → `used_at` · 새 쌍. 같은 refresh 가 **10초 안**에 다시 오면 같은 새 쌍(메모리 캐시 — C4 안전망 · Claude Code 는 프로세스 사이 잠금이 있다 · 2a 6 절 ②). 그 뒤면 **재사용 = 가족 끝(reuse) + 경고 + 그 가족 세션 닫기**.
  - `verifyAccessToken` = 해시 조회 → 만료 · 가족 끝 · 클라이언트 → `AuthInfo{ expiresAt: 숫자 }`(SDK 가 숫자 아니면 거절한다).
- **DCR** = public(`token_endpoint_auth_method: none`)만(P6) · 그 밖이면 `invalid_client_metadata` · redirect_uri 는 `claude://` · `http://localhost` · `http://127.0.0.1` 꼴만(그 밖은 거절 — 피싱 콜백 막기).
- **모르는 client_id**(I14 · 11-04 정함): SDK authorize 핸들러는 provider 전에 400 JSON 으로 끝낸다 → 그 앞에 우리 미들웨어 하나 — 모르는 ID 면 **안내 HTML**("이 머신의 낡은 등록입니다: 서버 이름을 바꾸거나 `~/.claude/.credentials.json` 의 그 칸을 지우세요 · 안내 페이지") · 그 자리 등록은 안 한다.
- SDK 와 다른 점(안다): AS 메타에 `client_secret_post` 가 고정으로 실린다(해롭지 않음 — DCR 이 none 만 받는다) · `openid-configuration` 은 없다(11-03 K1 실험 기록 = `oauth-authorization-server` 9 · PRM 8 · openid 0 — Claude Code 2.1.309 는 RFC 8414 경로로 끝냈다 · 진짜 허브로 실행 시험 ⑧) · 속도 제한이 IP 단위(.115 NAT 뒤 둘이 나눠 쓴다 — I12 · 기본값으로 충분).

## 5. 승인 화면 (4000 · `src/auth/oauth/approve.ts` · 정적 HTML · 스크립트 0)
- 머리 = 1단계 `/setup` 과 같다: CSP(스크립트 0 · `form-action 'self'`(*실제*: 허용 화면만 redirect 원점을 더한다 — 15 절 ②) · `frame-ancestors 'none'`) · `Referrer-Policy: same-origin`(1단계 사고 — 실제 브라우저 칸 필수 · 8 절) · `Cache-Control: no-store` · POST 는 Origin + 양식 토큰.
- 단계(한 화면이 상태를 보고 다음을 그린다 · 요청은 서버 메모리의 "승인 진행" 한 건에 묶인다 · 10분 · *실제*: 번호 요청은 진행 + 세션마다 — 15 절 ③):
  1. **로그인** — `__Host-hub_session` 이 살아 있으면 건너뜀(같은 호스트 이름이면 대시보드 쿠키를 본다 — 2a F-e) · 없으면 ID · 비밀번호 · 6자리(`login.ts` `loginRequest` 그대로 — 늦추기 · 같은 칸 두 번 거절 · 어느 것이 틀렸는지 안 말함) → 세션 쿠키.
  2. **새 브라우저** — `__Host-hub_device` 가 승인된 기기가 아니면 두 자리 번호(00 ~ 99 · 그때 열린 요청끼리 겹치지 않게) + "승인된 기기의 대시보드 → 접속 기기에서 이 번호를 넣고 허용" · 화면은 5초마다 새로 그린다(`<meta http-equiv=refresh>` — 스크립트 0 유지) · 허용되면 기기 쿠키를 심고 3 으로.
     승인된 기기가 0 이면(배포 직후 · 모두 회수한 뒤) **허브 PC 키 폴더의 일회용 코드** `device-code.txt`(1단계 `setup-code.txt` 와 같은 결 · 기동 때 · 쓰면 새로 · 틀린 5번이면 새로 · 쓴 뒤 지우지 않고 새로 쓴다 — 15 절 ④) 를 넣는 칸(P3).
  3. **허용** — "**<클라이언트 이름>(종류 앱 · CLI)** 를 <주소> 에서 허용할까요? · 이 허용으로 그 머신의 Claude Code 가 허브 툴을 씁니다(24시간)" [허용] [거절] · 처음 보는 client_id 면 크게 표시.
  4. 허용 → 코드 → `redirect_uri` 로 302(앱 프로토콜이면 브라우저가 "앱 열기"를 묻는다 — K1).
- 대시보드 쪽 승인(번호 · 짝짓기 모두): 세션 + **승인된 기기** + TOTP 다시(`step_up` 5분) — 새 브라우저가 제 요청을 스스로 허용하지 못하게(그 브라우저는 아직 기기가 아니다).
- 거절 · 시간 초과 · 허브 재기동 = 그 화면에 "처음부터 다시"(클라이언트의 `/mcp` 다시) · 기록.

## 6. `/mcp` 문 (`src/auth/mcp-gate.ts` · 판정 한 곳 = `principal.ts` 에 이어 붙임)
| 요청 | 판정 | 응답 |
|---|---|---|
| `Authorization: Bearer` 있음 | OAuth access · 기기 토큰(접두사 `hubdev_` — 로그 · 비밀 탐지 겸) · 운영 토큰(루프백 + 프록시 표시 없음 · ⑥) 중 하나로 해석 | 맞으면 통과 · **틀리면 401**(⛔ 틀린 키를 무인증으로 내리지 않는다 — `principal.ts` 머리 규칙) |
| Bearer 없음 + `X-Hub-Auth: oauth` | 로그인 시작 신호 | **401** + `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`(토큰이 없을 땐 error 코드를 안 싣는다 — RFC 6750 · SDK 미들웨어와 다른 점) |
| 둘 다 없음 | 지금처럼 | 통과 + `mcp_auth_daily`(none) |

- POST · GET · DELETE 셋 다 같은 문 · SDK `requireBearerAuth` 는 안 쓴다(고르는 문 · 기기 · 운영 토큰이 그 꼴에 안 맞는다) — 머리 문구 꼴만 같게.
- **확실할 때만 401**(I2 · I3): DB 예외 · 해석 중 오류 = **503**(클라이언트가 다시 시도) · 기동은 DB 를 연 뒤에 listen 하므로(`src/index.ts` 가 `./db` 를 모듈 머리에서 싣는다 — 동기) "아직 준비 안 됨 401" 길이 없다(시험으로 박는다).
- **세션 묶기**: initialize 때의 신원을 `sessionMeta[sid].auth = { kind, familyId | deviceId }` 에 · 그 뒤 요청은 매번 다시 해석(*실제*: 다른 신원 = 404 — 15 절 ⑧)(회수가 다음 요청에 듣는다 · 1분 캐시 0) · 접속 기기 탭 카드에 배지(OAuth · 기기 토큰 · 운영 · 인증 없음).
- **회수 · 가족 끝 → 세션 닫기**(I8 · 원칙 ①): `closeSessionsOf({ familyId | deviceId })` = 그 세션들의 transport 닫기 + 열린 GET 스트림 끊기(`cleanupSession` 같은 길 · 이유 `auth_revoked`).
- **스트림 수명 ≤ access**(원칙 ①): OAuth 로 연 GET 스트림은 그 access 만료 때 허브가 닫는다(unref 타이머) → Claude Code 가 새 토큰으로 다시 연다(그때 다시 검사). 기기 · 운영 토큰 스트림은 회수 때만.
- **원칙 ② 실제 호출만**: `last_call_at` = `tools/call` 만(분에 한 번 쓰기) · initialize · 스트림 · refresh · `tools/list` 는 안 센다 · 머신 잠금 생존 신호(`noteOpenStreams`)는 끝난 가족 · 기기의 세션을 안 센다(이미 닫혔으니 저절로).

## 7. 짝짓기 + 기기 토큰 (4001 · 실제 `src/auth/oauth/pairing.ts` · `pair-api.ts`)
- `POST /pair`(열린 줄 · 로그인 없음) `{ name, owner }` → `{ id, number, secret, expiresAt, pollMs: 3000 }` · 상한 = 열린 요청 20 · 한 주소 3 · 1시간 20(초과 429 · 경고 · *실제*: 열린 = 기다림 · 허용됨 · 1시간 20 은 한 주소 — 15 절 ⑤) · `owner` · `name` 은 머신이 밝힌 값이라 화면에 "자기신고"로.
- `GET /pair/:id`(`Authorization: Bearer <secret>`) → `pending` · `denied` · `expired` · **`approved` + 기기 토큰(한 번만 — 두 번째부터 `delivered`)** · 같은 주소에서만(요청 낸 IP).
- 대시보드 `POST /auth/pairings/:id/approve`(세션 + 승인된 기기 + `step_up` + 번호 입력이 같아야) → `device_tokens` 한 줄(30일 · `bound_ip` = 요청 IP) · 거절 = 기록만. *실제*: `POST /auth/pairings/:id` `{ number, decision }` · 토큰은 그 머신이 받아 갈 때 만든다 — 15 절 ⑥.
- `/mcp` 에서 기기 토큰: 해시 · 끝 · 회수 · **다른 IP = 401 + 경고 + `auth_events`**(⚠️ 같은 NAT 뒤 머신은 IP 로 안 갈린다 — .115) · `last_used_at` 은 분에 한 번.
- 연장 = 대시보드 단추(`step_up`) — `expires_at` 만 +30일(토큰 그대로 · 클라이언트 무변화 · K8 "되살리면 곧바로") · 7일 전부터 띠 · 배지 · 회수 = 그 기기 세션 · 스트림 닫기.
- 거절은 401 하나(K8 — 꼴이 달라도 클라이언트 화면은 같다) · 사람에게는 대시보드 알림(I15).

## 8. 대시보드 (hub-ui · 접속 기기 탭)
- 맨 위 **기다리는 요청**(새 브라우저 · 짝짓기): 번호 칸 · 주소 · 이름(자기신고) · 시각 · [허용](번호 입력 + TOTP 다시) [거절] — 머리 띠 · 탭 배지(①) · 브라우저 알림(② · 권한 한 번 · 탭이 열려 있을 때) · `/sse/monitor` `changed: auth` 로 바로.
- **MCP 로그인**(OAuth 가족): 클라이언트 이름 · 종류(앱 · CLI) · 마지막 주소 · 시작 · **끝나는 시각** · 마지막 툴 호출 · 열린 세션 수 · [회수](TOTP 다시) · 끝 1시간 전 띠.
- **짝지은 머신**(기기 토큰): 이름 · 묶인 IP · 끝(남은 날) · 마지막 사용 · [연장 30일] [회수].
- **승인된 브라우저**(`hub_devices`): 이름 · 승인 방식 · 마지막 · [회수] — 지금 보는 브라우저는 "(이 브라우저)".
- **인증 없는 세션**: 오늘 · 어제 · 그제 주소 · 클라이언트별(2a-3 으로 넘어가는 숫자).
- 기존 카드(1판)는 그대로 + 세션마다 인증 배지 · 아래 대시보드 로그인 목록(1단계)은 그대로.
- 새 REST(모두 세션 줄 · 쓰기 = CSRF · 영향 큰 것 = `step_up`): `GET /auth/overview`(위 다섯을 한 번에 · 변경 토큰 없음) · `POST /auth/families/:ref/revoke` · `POST /auth/device-tokens/:ref/extend` · `…/revoke` · `POST /auth/devices/:ref/revoke` · `POST /auth/approvals/:id`(`{ number, decision }`) · `POST /auth/pairings/:id`(같은 꼴).

## 9. 설정 스크립트 · 안내
- `setup-hub-tls.sh` · `.ps1` 에 셋(지금 4 단계 `claude mcp add-json` 자리 · 다른 칸 그대로 옮기는 길 재사용):
  - `--oauth` — user 범위 MCP 항목에 머리 `X-Hub-Auth: oauth` · 끝에 "Claude Code 에서 `/mcp` → 로그인(브라우저)" · 되돌리기 = `--oauth-off`.
  - `--pair` — 7 절 흐름 · 번호를 크게 · 10분 기다림 · 받은 토큰을 설정에(P9) · `claude mcp list` 로 붙기 확인 · 종료 코드 새 둘(거절 · 시간 초과). 맥 · 리눅스 먼저(sh) · ps1 은 같은 커밋에 같은 꼴.
  - `--trust-browser` — 운영체제 신뢰 저장소에 허브 CA(Windows `certutil -user -addstore Root` · 맥 `security add-trusted-cert` 로그인 키체인 · 리눅스 Chrome 은 `certutil`(NSS) 이 있으면 · 없으면 안내만 — 외부 도구 설치는 보류 원칙) · 넣기 전에 ⚠️ "이 CA 는 IP 주소를 묶지 않는다"(2a 5 절 ②).
  - `--check` 가 더 본다: 머리(`X-Hub-Auth` · `Authorization` 유무만 — 값은 안 찍는다) · 브라우저 CA 신뢰(되는 운영체제만) · *실제*: + `headersHelper` — 15 절 ⑩.
- **로그인 안내 페이지** `GET /help/login`(4001 열린 줄 · 정적 HTML) — 2a 2-6 의 ① ~ ④ + 짝짓기 · 붙여 넣기 대안 · CA 신뢰 · 지문 대조 · `invalid_client`(I14) 일 때.
- **서버 안내문** 한 줄 — "허브 툴이 '로그인 필요' 또는 failed 로 사라지면 사람에게 알려라 · 에이전트는 로그인하지 못한다"(I9 · I15).

## 10. 표 · 로그 · 비밀
- `src/auth/access.ts` 새 줄(게이트 시험이 등록된 경로와 대조): 4000 = `GET /.well-known/oauth-protected-resource/mcp` · `GET /.well-known/oauth-authorization-server` · `GET|POST /authorize` · `POST /token` · `POST /register` · `POST /revoke` · 승인 화면 POST 셋(로그인 · 기기 코드 · 허용) · `/mcp` 셋의 `today` 에 새 검사 이름 `mcp_auth`(골라 들어옴) / 4001 = `POST /pair` · `GET /pair/:id` · `GET /help/login`(열린 줄) · 8 절 REST(세션 · step_up).
- 로그 사건(`src/util/log-events.ts`): 정보 = `auth.oauth_client_registered` · `auth.oauth_login` · `auth.oauth_refreshed`(세지 않음 · 5분 요약만) · `auth.device_paired` · `auth.device_approved` / 경고 = `auth.mcp_rejected`(이유 · IP 로 묶음) · `auth.oauth_refresh_reuse` · `auth.device_token_other_ip` · `auth.pair_limited`. *실제* 목록 = `src/util/log-events.ts` 의 `auth.*` — 15 절 ⑨.
- 비밀: 토큰 · 코드 · 쿠키 · 일회용 코드는 **sha256 만** 저장 · 로그는 지문 앞 8자만 · 응답에 한 번(token · 짝짓기 전달) · 시험 하나가 "모든 새 사건 문구에 `Authorization` · `Bearer ` · 토큰 원문 꼴이 없다"를 본다(I13) · 기기 토큰 접두사 `hubdev_` · OAuth access `hubat_` · refresh `hubrt_`(유출 탐지기 · 사람이 알아보게).

## 11. 시험 · 돌연변이 · 실행 시험
- 단위(새 파일 `test/auth-oauth.test.ts` · `auth-mcp-gate.test.ts` · `auth-pairing.test.ts` · `auth-approve.test.ts`): 코드 한 번 · 60초 · redirect_uri · resource 재대조 · PKCE · DCR 꼴 거절 · 회전 · 10초 유예 · 재사용 → 가족 끝 + 세션 닫힘 · 절대 24시간 · access = min(1시간, 절대) · 모르는 client_id 안내 · 고르는 문 표(Bearer 맞음 · 틀림 × 머리 × 없음 × POST · GET · DELETE) · DB 예외 503 · 기동 401 0 · 스트림 수명 · 기기 토큰(IP · 끝 · 연장 · 회수) · 짝짓기(상한 · 비밀 · 한 번 전달 · 같은 IP · 번호 불일치 거절) · 승인 화면 머리 · 양식 토큰 · 새 브라우저 번호 · 첫 기기 코드 · 로그 위생(I13).
- 화면(hub-ui): 접속 기기 탭 새 칸 · 번호 입력 · 배지 · 알림 권한 · 띠.
- 돌연변이 묶음 넷: `oauth-core` · `mcp-gate` · `pairing` · `approve-page` — 판별 못 하면 시험 보강(`test/mutations/CLAUDE.md`). *실제*: 시험 파일 · 묶음 여섯 — 15 절 ⑪.
- **실행 시험**(격리 허브 4150 · 빈 DB · 허브 인증서 · 라이브 무관 · 하네스 자식 = 따로 둔 `CLAUDE_CONFIG_DIR`): ① Code 탭 첫 로그인 · 두 번째 세션 · 회수 뒤 화면(K1 꼴 · 소유자 클릭) ② CLI(`oauth-multi.ts` 를 진짜 허브로 · 동시 갱신 · 하루 끝 흉내) ③ `mcp-remote`(K6) ④ .200 브라우저 CA(K4 남음) ⑤ 짝짓기 — 우분투에서 `--pair` → 대시보드 허용 → 붙기 · **열린 세션 중 회수**(K8 남음) · 설정 토큰을 바꾼 뒤 돌던 세션(K8 남음) ⑥ 머리 없는 머신 = 지금과 같다(재접속 시험대 짧은 칸) ⑦ 허브 재기동 중 · 뒤 401 0 ⑧ `openid-configuration` 없이 Claude Code 가 붙나.
- 1단계 교훈(`docs/DESIGN-auth-2a.md` 8 절): 실제 브라우저 칸은 단위 시험이 대신 못 한다(Referrer-Policy) · 요청 길에 동기 자식 프로세스 0.

## 12. 커밋 순서 · 크기 · 배포 · 되돌리기
| # | 커밋 | 끝나면 |
|---|---|---|
| 1 | 표 `0039` · 저장소 함수(`src/auth/oauth/store.ts` · `familyEndsAt`) · 시험 | 표 · 함수만(경로 0) |
| 2 | provider + SDK 라우터 · 메타 · DCR · token · revoke · 모르는 ID 안내 | `/mcp` 는 아직 안 막음 — 로그인은 되지만 토큰을 아무도 안 본다 |
| 3 | 승인 화면(로그인 · 새 브라우저 번호 · 첫 기기 코드 · 허용) · 기기 쿠키 | 브라우저로 끝까지(격리 허브) |
| 4 | `/mcp` 고르는 문 · 세션 묶기 · 회수 → 세션 닫기 · 스트림 수명 · 503 · 운영 토큰 Bearer · `mcp_auth_daily` · 접근 표 | 끝 기준 ① ~ ⑤ · ⑦ ⑨ |
| 5 | 대시보드 REST · 접속 기기 탭 · 알림 ① ② · `changed: auth` | 사람이 보고 누른다 |
| 6 | 짝짓기 · 기기 토큰 · 설정 스크립트 `--pair` | 끝 기준 ⑥ |
| 7 | `--oauth` · `--trust-browser` · `--check` · `/help/login` · 서버 안내문 | 머신을 하나씩 옮길 준비 |
| 8 | 문서(`src/auth/CLAUDE.md` · `DESIGN-hub-auth.md` 0-5 · `docs/REST.md` · `commands.md` 로그 줄 · README) · 돌연변이 넷 | 게이트 · 판별력 |

- 크기 = 커밋 여덟(2a 3 절 어림 "2a-1 약 7 + 짝짓기 2 ~ 3" 안) · 재기동 배포 한 번(drizzle 0039 · UI 빌드 · hub-ui 다시 띄우기 — `docs/claude/deploy.md`).
- 배포 뒤: **머리 없는 머신은 그대로** → 허브 PC 부터 `--oauth`(하루) → 소유자가 고른 머신 · 화면 없는 서버는 `--pair`.
- 되돌리기 = 옛 커밋으로 같은 배포 명령 — 옛 허브는 `X-Hub-Auth` · `Authorization` 을 안 읽으므로 **머리를 넣은 머신도 지금처럼 붙는다**(인증 없이) · 새 표는 남아도 해가 없다.

## 13. 이슈 대응 (2a 7 절 · 9-2 구멍)
| # | 2a-1 에서 |
|---|---|
| I1 하루 끝 = 머신 전체 | 대시보드 끝나는 시각 · 1시간 전 띠 · 그 머신 할 일 문구(종류 = `oauth_clients.kind`) · F2 칸 넷(9-2 — 2a-3 전 다시) |
| I2 잘못된 거절 | 확실할 때만 401 · DB 예외 503 · 표 안 지움 · 백업 복원 절차에 "모든 OAuth 머신 다시 로그인 · 짝지은 머신 다시 짝짓기"를 적는다(`docs/claude/deploy.md`) |
| I3 기동 중 401 | DB 연 뒤 listen · 시험으로 |
| I5 브라우저 CA | `--trust-browser` · 안내 페이지 지문 대조 |
| I6 브라우저 없는 머신 | 짝짓기(7 절) · 붙여 넣기 대안(안내 페이지) |
| I7 resource 표기 | Host 검사 정책과 같은 이름 집합 · 끝 슬래시 |
| I8 · H1 회수 · 스트림 | 6 절 세션 닫기 · 스트림 수명 ≤ access |
| I9 · I15 아무도 못 봄 | 알림 ① ② · 서버 안내문 · (③ = P4) |
| I10 mcp-remote 따로 | 실행 시험 ③ · 안내 페이지 ③ |
| I12 속도 제한 IP 단위 | SDK 기본값 · 초과는 경고 |
| I13 토큰 로그 | 10 절 · 시험 |
| I14 낡은 등록 | 4 절 안내 HTML |
| H2 재연결이 유휴를 민다 | 원칙 ② — `last_call_at` 은 `tools/call` 만 |

## 14. 정할 것 (권장 먼저) — **11-04 모두 정함**
> **11-04 소유자 "권장대로 진행"** — P1 SDK `mcpAuthRouter` + SQLite provider · P2 기다리는 요청은 메모리 · P3 첫 기기 = 허브 PC 키 폴더 일회용 코드 · P4 알림 ③ 은 2a-2 · P5 유예 = 메모리 10초 · P6 DCR public 만 · P7 access = 무작위 + 해시 표 · P8 번호 입력 · P9 = 실행 시험 K9 로(ⓐ `headersHelper` → 안 되면 ⓑ `claude mcp add-json`). 아래 각 줄은 고를 때의 글 그대로 둔다.
- **P1 OAuth 경로** — 권장: **SDK `mcpAuthRouter` + 우리 SQLite provider**(메타 · S256 · 매개변수 · 속도 제한을 거저 · 2a F-d 가 이미 이 길) · 다른 안 = 손으로(실험 앞단 `oauth-front.mjs` 꼴 · 경로 넷 · 메타 둘 — SDK 판 올림에 안 묶이지만 사양 맞춤을 우리가 진다).
- **P2 기다리는 요청(번호 맞추기 · 짝짓기)** — 권장: **메모리**(10분 · 상한 · 재기동이면 "처음부터 다시") — 로그인 없는 요청이 DB 에 쓰지 않는다 · 결과는 `auth_events` · *설계와 다름*: 2-7 은 "짝짓기 요청" 표를 적었다 · 다른 안 = 표(재기동을 넘긴다 · 쓰기 상한을 따로).
- **P3 첫 기기(승인된 브라우저 0 일 때)** — 권장: **허브 PC 키 폴더의 일회용 코드**(1단계 `/setup` 과 같은 결 · C1 "루프백만으로 사람이라 믿지 않는다") · 다른 안 = 허브 PC 루프백으로 연 승인 화면을 믿기(쿠키가 호스트 이름별이라 `localhost` 와 LAN 주소가 갈린다 — 번거롭다) · 첫 로그인한 브라우저를 그냥 믿기(번호 맞추기가 첫 칸에서 무너진다).
- **P4 알림 ③ 에이전트 경유 파이프라인** — 권장: **2a-2 로**(툴 응답마다 싣는 칸 · 응답 예산 · 세션당 한 번 — 툴 전부를 건드린다 · 2a-1 동안 OAuth 를 쓰는 머신은 소유자가 고른 몇 대) · 다른 안 = 2a-1 의 9 번 커밋.
- **P5 refresh 유예(C4)** — 권장: **메모리 10초**(새 쌍 원문을 그 10초만 메모리에 · 재기동 10초 안이면 재사용으로 보일 수 있다 — 아주 드묾 · 결과는 그 머신 다시 로그인) · 다른 안 = 비밀 상자로 암호화해 표에(재기동을 넘긴다 · 원문을 디스크에).
- **P6 DCR** — 권장: **public(none)만**(Claude Code · mcp-remote 모두 public · secret 을 줄 까닭이 없다) · 다른 안 = SDK 기본(secret 클라이언트도 · 30일).
- **P7 access 토큰 꼴** — 권장: **무작위 + 해시 표**(요청마다 색인 1회 · 회수가 다음 요청에 듣는다 · I8) · 다른 안 = 서명 토큰(JWT · 표 조회 0 · 회수가 만료까지 늦다).
- **P8 번호 맞추기 모양** — 권장: **대시보드에 번호를 입력**(두 자리 · 틀리면 그 요청 끝) · 다른 안 = 후보 셋 중 고르기(누르기 쉽지만 셋 중 하나 맞을 확률 1/3).
- **P9 기기 토큰을 설정에 넣는 법** — 권장: **실행 시험 K9 로 고른다** — ⓐ `headersHelper`(파일에서 머리를 읽는 명령 · 토큰이 `~/.claude.json` · 명령 인자에 안 남는다 · 2.1.309 실행 파일에 그 칸이 있다(정책 문구 · 플러그인 설치 경고 "the local command it runs (headersHelper)") — user 범위 MCP 항목에서 도는지 · 출력 꼴 · 판마다 재 본다) → 안 되면 ⓑ `claude mcp add-json`(명령 인자로 잠깐 보인다 — 리눅스 `/proc` 은 다른 사용자도 읽는다 · 한 사람 서버면 받아들일 만) · 다른 안 = ⓒ 스크립트가 `~/.claude.json` 을 직접 합치기(Claude Code 가 같은 파일을 자주 쓴다 — 덮어쓰기 경쟁).

## 15. 구현 — 실제가 이 글과 다른 곳 (11-04 ~ 05 · 커밋 ① `4ef3d4e` ~ ⑧ · 코드가 정본)
> 위 절들은 고를 때의 글을 그대로 두고 그 자리에 "*실제* — 15 절 ○"만 달았다. 커밋마다 시험 + 그 돌연변이 묶음을 같은 커밋에 넣었다(게이트는 저장소에). 실제 브라우저 칸(① ② — 넘김 뒤 쿠키 · 허용 302)은 단위 시험이 대신 못 한다 → 실행 시험(11 절)에서 본다.

| # | 이 글 | 실제 | 왜 |
|---|---|---|---|
| ① 넘김 화면 | authorize 가 승인 화면을 그린다(5 절) | authorize = **넘김 화면**(200 · `<meta http-equiv=refresh content="0;url=/approve?id=…">` · 스크립트 0 · `approve.ts` `approvalBounce`) → 그 뒤 화면은 모두 `/approve` | 앱 · CLI 가 연 첫 이동은 바깥에서 온 최상위 이동이라 `SameSite=Strict` 세션 쿠키(`__Host-hub_session`)가 안 실린다 — 우리 화면이 스스로 한 번 더 넘기면 같은 사이트 이동이라 실린다(대시보드에 로그인한 브라우저는 다시 안 묻는다) |
| ② form-action | 승인 화면 CSP `form-action 'self'`(5 절) | **허용 화면만** `'self'` + 그 진행의 redirect_uri 원점(루프백 http 원점 · `claude:` 스킴 · `[::1]` 은 CSP 가 못 적어 `http:`) · 다른 화면은 `'self'`(`formActionFor`) | 크롬은 양식 제출 뒤 302 의 목적지에도 form-action 을 건다 — `'self'` 만이면 코드를 들고 앱 · CLI 로 못 간다 |
| ③ 번호 요청 단위 | 요청 = 승인 진행 한 건(5 절) | **진행 + 세션마다 하나**(`new-browser.ts`) · 허용된 요청은 **그 세션의 그 브라우저만** 받아 간다 · 틀린 번호 = 그 요청 끝(P8) · 대시보드 목록엔 번호가 없다 | 진행 id 는 주소에 실린다 — id 를 본 다른 브라우저가 허용을 가로채지 못하게 |
| ④ 첫 기기 코드 | 기동 때 · 쓰면 새로 · 틀린 5번이면 새로(5 절) | 같다 + 일회용 코드 공장 하나를 첫 등록과 나눠 쓴다(`src/auth/one-time-code.ts`) · 쓴 뒤 **지우지 않고 새로 쓴다**(첫 등록 코드와 다른 점) · 로그인 모드 `session` 일 때만 · 루프백 허브(시험 · 격리)는 키 폴더를 안 건드린다 | 기기를 모두 회수한 뒤에도 허브를 다시 띄우지 않고 다시 쓸 수 있게(승인된 기기가 있는 동안은 화면에 그 칸이 없다) |
| ⑤ 짝짓기 상한 | 열린 20 · 한 주소 3 · 1시간 20(7 절) | 열린(**기다림 · 허용됨**만) 20 · 한 주소 열린 3 · **한 주소** 1시간 20 · 쥐는 요청 200(끝난 것도 10분 — 그 머신이 마지막 상태를 읽게 · 넘으면 새 요청 거절) | 1시간 20 이 허브 전체면 열린 20 이 닿을 수 없는 칸이 되고, 한 머신의 도는 스크립트가 다른 머신의 짝짓기까지 막는다(설계 글 "1시간 20"을 한 주소로 읽음 · 11-05) |
| ⑥ 기기 토큰 만드는 때 | 대시보드 허용 → `device_tokens` 한 줄(7 절) | 허용은 메모리 요청에 표시만 → 그 머신이 **받아 갈 때**(`GET /pair/:id` · 비밀 + 요청한 주소) 만든다(30일 · 그 주소에 묶음) · 안 받아 간 허용은 표에 아무것도 안 남긴다 · 두 번째 = `delivered` | 토큰 원문을 메모리에 쥐지 않는다(P2 — 만들어 바로 준다) |
| ⑦ P9 | 머리 `Authorization: Bearer <기기 토큰>`(2 절 그림) | **`headersHelper`** = `"<sh 절대 경로>" "<~/.claude/mcphub-auth-header.sh>"` · `"<powershell.exe>" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "<…\mcphub-auth-header.ps1>"` — 도우미가 `~/.claude/mcphub-device-token`(나만 읽게)을 읽어 머리 JSON 한 줄 · 옛 `Authorization` · `X-Hub-Auth` 머리는 뺀다 | K9(`test/auth-client/headers-helper-probe.ts`): 2.1.284 · 2.1.310 user 범위 · 믿음 없는 폴더에서 `mcp list` · `-p` 세션 모두 붙음 → ⓐ — 토큰이 `~/.claude.json` · 명령 인자에 없다 · 셸을 안 가리는 꼴(절대 경로 + 따옴표 — 기본 셸이 cmd 여도) |
| ⑧ 세션 묶기가 어긋날 때 | 매번 다시 해석(6 절) | + initialize 때와 **다른 신원**으로 온 요청 = 모르는 세션과 같은 거절(POST · GET 404 · DELETE 400 — `bindingMismatch`) → 클라이언트가 새로 initialize | 세션 id 를 들고 다른 토큰으로 이어 쓰지 못하게 · 401 이면 클라이언트가 로그인을 다시 띄운다 |
| ⑨ 이름 · 자리 | `src/auth/pairing.ts` · `POST /auth/pairings/:id/approve` · `closeSessionsOf` · `auth.oauth_refreshed`(10 절) | `src/auth/oauth/{pairing,pair-api}.ts` · `POST /auth/pairings/:id` `{ number, decision }`(8 절 줄과 같다) · `closeAuthSessions`(`src/index.ts` 가 `setAuthSessionCloser` 로 건다) · 갱신 성공 줄은 없다(경고 = `oauth_grant_rejected` · `oauth_refresh_reuse`) · 사건 전체 = `src/util/log-events.ts` `auth.*` · 읽는 법 `docs/claude/commands.md` | — |
| ⑩ `--check` | 머리 유무만(9 절) | 인증 칸 이름 셋(`X-Hub-Auth` · `Authorization` · `headersHelper` — 값 0) + 브라우저 CA 신뢰 · 정보 줄이라 종료 코드에 안 센다 · 함께 못 쓰는 인자(`--pair` · `--oauth` · `--oauth-off` 중 둘 · `--check` + 다른 것) = 1 | 짝지은 머신은 머리가 아니라 `headersHelper` 다(⑦) |
| ⑪ 시험 · 돌연변이 | 새 시험 넷 · 묶음 넷(11 절) | 시험 `test/auth-{oauth-store,oauth-router,approve,mcp-gate,dashboard,pairing}.test.ts` · `help-login` · `setup-hub-tls-pair`(진짜 REST · 가짜 claude · 신뢰 저장소는 `HUB_TRUST_CMD` · `HUB_TRUST_CHECK_CMD` 흉내) · hub-ui `auth-view` · `auth-panels` / 묶음 여섯 = `oauth-core` 19 · `approve-page` 17 · `mcp-gate` 15 · `auth-overview` 14 · `pairing` 16 · `login-setup` 12 — 모두 잡음 | 커밋마다 그 묶음을 같은 커밋에 |
| ⑫ 늦은 승인 안내(11-10) | 번호 대기 화면 = 번호 · 5초 · 10분(5 절) | 번호 대기 화면이 **시작한 지 몇 분**(진행 = authorize 를 받은 때) · 돌아갈 곳(redirect_uri 원점) · "늦어져 돌아갈 곳이 안 열려도 번호 허용은 끝내고 그 머신에서 `/mcp` 다시"를 늘 말한다(`LATE_LOGIN_MS` 3분부터 경고 꼴) · 허용 화면은 3분이 지났을 때만 경고 한 줄 · `/help/login` 6 절 한 줄 | 11-10 .115 첫 로그인: 시작 12:50:56 → 대시보드 주소 혼동으로 번호 허용이 늦어 12:57:53 [허용] → 그 머신의 `localhost:49162` 연결 오류(Claude Code 가 이미 기다리기를 멈춤 · 그 코드는 안 쓰임 — 60초 · S256) → 13:00 다시 `/mcp` 로 끝. 허브 진행은 10분인데 Claude Code 는 더 짧게 기다린다(정확한 값은 클라이언트 쪽 · mcp-remote 0.16.5 는 프로세스가 사는 동안) |
| ⑬ 끝난 로그인의 GET 스트림(11-14) | 틀린 자격 = 401(6 절 · 무인증으로 안 내린다) | **끝난 로그인(가족 끝 — 쉬어서 · 상한 · 회수 · 재사용 · 다시 정하기)의 access 로 온 GET = 403** + `login_ended` 글(`mcp-gate.ts` `ENDED_STREAM` · WWW-Authenticate 없음 · 거절 줄 `MCP 거절 403 … GET`) · POST · DELETE · access 만 끝(가족 산) · 토큰 없음(login_required) · 모르는 토큰은 그대로 401 · 시험 `auth-mcp-gate` · 묶음 `mcp-gate` MG16 ~ MG19 · 실행 시험 `test/auth-client/e2e-k6.ts` ⑨ | 11-13 06:18 · 11-14 08:55 허브 PC 데스크톱 앱(mcp-remote 0.16.5): 툴 호출 없이 쉬어서 끝나는 순간 허브가 그 access 끝에 GET 스트림을 닫자(원칙 ①) SDK 가 저절로 다시 붙어 401 → auth() 가 브라우저 승인을 열었다. mcp-remote 는 돌아올 자리(127.0.0.1:<포트>)를 기동 때와 POST 401(툴 호출 → reauthorize) 때만 연다 → [허용] 뒤 연결 거부 · 새 로그인 0(격리 재현 ⑨ — 같은 꼴). 403 이면 SDK 는 스트림만 접는다(두 번 해 보고 멈춤 · 브라우저 0) → 다음 툴 호출이 POST 401 → 돌아올 자리와 함께 승인 탭(그 탭으로 허용) |
| ⑭ MCP 로그인 줄 종류 칸(11-14 후속 ① · 백로그 #2415 §08) | 종류(앱 · CLI)(8 절) | 사전 라벨 앱(Code 탭) · **로컬 앱**(cli · 툴팁 = 터미널 claude · 데스크톱 앱의 mcp-remote 다리 등 — 돌아갈 곳이 그 머신(루프백 http)이라 허브가 둘을 가르지 못한다) · 그 밖 · en Local app · 라벨 = 허용 화면(`approve.ts`) cli 글의 머리(`hub-ui/test/auth-view.test.ts` 가 대조) · 저장 값 `kind` 는 그대로 | 옛 글 'CLI' 는 사전 밖이었고 데스크톱 앱의 mcp-remote 다리("MCP CLI Proxy" · 돌아갈 곳 `http://127.0.0.1:<포트>/oauth/callback`)도 cli 라 터미널로만 읽혔다 · 칸이 좁아(md 5.5rem) 괄호 안은 툴팁 |
