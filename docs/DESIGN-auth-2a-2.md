# DESIGN — 2a-2: 스크립트 토큰 · 셸 쓰기 기록 · 파일 주소 묶기 · 에이전트 ID ↔ 기기(S1) · 등록 속도 제한 · 에이전트 경유 알림 (프리뷰 · 2026-11-06)

> 상태: **프리뷰 — 코드 0 · 정할 것 Q1 ~ Q8 은 11-06 모두 정함(소유자 "권장대로" — 1 절)**(소유자 11-06 "컨텍스트 확보후에 2a-2 진행" · 인계 #1110). 바탕 = `docs/DESIGN-auth-2a.md`(무엇을 · 왜 — 2-3 · 3 · 5 ④ ⑥ · 7 I4 · 9-2) · `docs/DESIGN-auth-2a-1.md`(2a-1 의 모양 — 실제는 그 글 15 절 · 코드가 정본).
> 이 글은 **어떻게 짜나**다 — 자리(파일 · 표 · 경로) · 흐름 · 시험 · 커밋 순서 · 배포 · 정할 것. 정해지면 14 절 순서로 짜고, 커밋마다 소유자 "N 진행" · 격리 허브 실행 시험 → 보고 → 병합 · push · 배포는 따로 승인.
> 같이 읽기: 기획 `hub-auth-login-plan` #1964 §05(S1) · §08b(2a 범위) · 남은 과정 #2101 §04 · 실측 #2099(11-06 첫 가족 교대) · F2 #2109. 이 글과 그것들이 다르면 이 글이 새것이다 — 다른 곳은 그 자리에 "설계와 다름"으로 적었다. 근거로 읽은 코드 = `c72d2b6`.
> 허브 판 = 리포트 `hub-auth-2a2-plan`(2a-1 의 #2036 처럼 — 등록은 소유자 승인 뒤) · 이 글을 고치면 그 리포트도 새 판으로.

## 0. 한 줄 · 끝 기준
2a-1 은 **사람이 앉은 Claude Code** 를 로그인에 묶었다. 2a-2 는 **사람이 없는 쪽** — MCP 를 직접 부르는 스크립트와 셸 쓰기(머신 잠금 감싸기 · 이미지 올리기) — 을 같은 로그인에 묶는다: 로그인한 세션의 에이전트가 툴로 **스크립트 토큰**을 받아 파일에 두고, 스크립트는 부를 때마다 그 파일을 읽어 같은 머리를 싣는다. 아직 막지 않는다 — `/mcp` 는 골라 들어옴 그대로 · 셸 쓰기는 기록만. 막기는 2a-3.

끝 기준(2a 3 절): ① 스크립트 세션 실패 0 ② 토큰 없는 스크립트 세션이 줄어든다(2 절 표가 기준선).
더한 것: ③ 토큰 원문이 대화 기록 · 로그 · 명령 인자에 0(Q1 · I4 · I13) ④ 로그인(가족)이 끝나면 그 가족의 스크립트 토큰 · 스크립트 세션 · 1회용 파일 주소가 같이 끝난다(원칙 ①) ⑤ 같은 에이전트 ID 를 두 기기가 쓰면 대시보드 경고 — 같은 기기의 다시 로그인은 경고 0(S1 · 11-06 교대로 확인) ⑥ 셸 쓰기는 2a-2 동안 응답이 하나도 안 바뀐다(실패 0) ⑦ 머리 없는 머신 · 스크립트는 지금과 같다.

## 1. 정할 것 (권장 먼저) — **11-06 모두 정함**
> **11-06 소유자 "권장대로"** — Q1 1회용 받는 주소(토큰 원문이 대화 기록에 0) · Q2 가족과 함께 끝(④ 그대로) · Q3 짝지은 머신 · 허브 PC 는 이미 있는 기기 토큰 · 운영 토큰 파일 · Q4 셸 쓰기는 기록 + 경고만(응답 그대로) · Q5 다른 기기가 24시간 안에 쓸 때만 경고 · Q6 기기 · 주소마다 새 ID 시간당 10 · 다시 등록 30 · Q7 인증된 세션에만 · 둘째 덩어리 · 한도 안일 때만 · 세션당 한 번 · Q8 커밋 여섯 · 재기동 배포 한 번. 아래 각 줄은 고를 때의 글 그대로 둔다.
>
> 2a 5 절에서 이미 정한 것은 다시 묻지 않는다 — ④ 수명 = 가족이 끝날 때까지 · 파일 `~/.claude/hub-script-token` · ⑥ 허브 PC 운영 스크립트 = 운영 토큰을 `/mcp` Bearer 로 · P4 알림 ③ = 2a-2. 아래는 그때 안 정한 것과 짜면서 갈리는 것이다.

- **Q1 토큰을 어떻게 건네나** — 권장: **1회용 받는 주소** — 툴은 토큰 대신 받는 명령(10분 · 한 번 · 그 세션 주소에서만)을 주고, 그 명령이 받은 응답을 바로 파일에 쓴다 → 토큰 원문이 대화 기록에 0 · 다른 안 = 툴 응답에 원문(2a 2-3 원안 · 모델이 한 번 본다 — 대화 기록은 그 머신 디스크에 남고 모델 쪽으로도 간다 · I4). 왜: 짝짓기(기기 토큰은 그 머신이 받아 갈 때 만든다 · P9 = 토큰이 설정 파일 · 명령 인자에 0)와 같은 결.
- **Q2 다시 로그인한 날** — 권장: **가족과 함께 끝 그대로**(④) — 다시 로그인한 뒤 스크립트의 첫 401 에 에이전트가 툴을 한 번 더 부른다(사람 손은 다시 로그인 하나 그대로) · 다른 안 = 같은 기기의 다음 가족으로 이어 감(자연 끝일 때만 · 회수 · 재사용이면 끝 · 상한 30일 — 칸 하나 `cap_at`). 왜: 이어 가기는 "토큰이 로그인보다 오래 산다"는 새 규칙이라 F2 를 다시 정할 때(2a-3 전) 같이 본다. 대가: 에이전트 없이 혼자 도는 스크립트는 가족 끝부터 다음 툴 호출까지 멈춘다 → 알림 ③ 이 사람에게(10 절).
- **Q3 짝지은 머신 · 허브 PC** — 권장: **새 토큰 없이 이미 디스크에 있는 비밀** — 짝지은 머신 = `~/.claude/mcphub-device-token`(기기 토큰 · 묶인 주소 그대로) · 허브 PC = 키 폴더 운영 토큰(⑥ · 루프백만) · 툴은 그 안내만 준다 · 다른 안 = 어느 머신이든 스크립트 토큰(기기 토큰 머신은 30일 기기 토큰에 묶음). 왜: 모델이 보는 비밀 0 · 표 · 길이 준다.
- **Q4 셸 쓰기에 틀린 토큰** — 권장: **기록 + 경고 · 그대로 통과**(2a-2 = 기록만 · `invalid` 는 `none` 과 따로 센다 — `principal.ts` 규칙) · 401 은 2a-3 에서 없음과 같이 · 다른 안 = 지금부터 401(`/mcp` 문과 같은 결 · 끝난 토큰을 스크립트가 바로 안다). 왜: 셸 쓰기 = 잠금 · 이미지 — 늘이기(extend)가 4xx 면 `run-on-machine.sh` 가 명령을 죽이고 끝난다(종료 6 `LOCK_LOST`) · 2a-2 는 막지 않는 단계.
- **Q5 S1 경고 기준** — 권장: **같은 에이전트 ID 를 다른 기기(OAuth 클라이언트 · 기기 토큰)가 24시간 안에 쓰면 경고 한 번**(같은 클라이언트의 새 가족 = 다시 로그인 → 경고 아님 — 11-06 교대: 같은 등록 5d4bd112 → 0) · 인증 없는 세션은 세지 않는다(2a-3 뒤 저절로 모두 든다) · 다른 안 = 가족이 다르면 모두(매일 다시 로그인마다 거짓 경고) · 인증 없는 세션도 주소로(맥 · 우분투가 .115 로 같이 보여 못 가른다).
- **Q6 `register_agent` 속도 제한 값** — 권장: **기기(인증된 세션) · 주소(인증 없음)마다 새 에이전트 ID 시간당 10 · 같은 ID 다시 등록 시간당 30 · 넘으면 툴 오류(⛔ 401 아님) + 경고 줄 · 허브 PC 직접은 세기만**. 근거: 10-12 ~ 11-06 로그(`Calls(5m)`) — 허브 전체 최대 5분 2 · 시간 4 · 하루 11 · 다른 안 = 허브 전체 상한 하나(한 머신의 도는 루프가 다른 머신의 등록까지 막는다 — 짝짓기 상한을 한 주소로 바꾼 까닭과 같다 · 2a-1 15 절 ⑤).
- **Q7 에이전트 경유 알림 — 누구에게 · 어떻게** — 권장: **인증된 세션(OAuth · 기기 토큰 = 소유자의 기기)에만 · 스크립트 세션 제외 · 툴 응답의 둘째 글 덩어리로(응답 예산 가드가 다 본 뒤 · 더해도 한도 안일 때만 — 아니면 다음 응답) · 세션당 한 번 · 심각도 높은 다섯(9-2 표) · 풀리면 안 싣는다 · 대시보드 확인으로 끝** · 다른 안 = ⓐ 인증 없는 세션에도(지금은 거의 모두라 닿는 곳은 많지만 다른 팀 에이전트의 일 응답에도 섞이고 소유자 기기인지 모른다) ⓑ 툴 응답 대신 inbox 시스템 메시지(`hub:tools` 와 같은 `deliverSystem` 길 — 툴 응답이 안 바뀌고 기록이 남지만, 풀려도 남고 inbox 를 보는 에이전트만 받는다). 대가: 머신을 옮기기 전까지 실을 세션 = 허브 PC 뿐 — 허브 PC 의 로그인이 끝나면 실을 곳이 없다(대시보드 ① ② 는 그대로).
- **Q8 순서 · 배포** — 권장: **커밋 여섯 · 재기동 배포 한 번**(14 절 — 알림 파이프라인은 마지막 커밋 · P4 그대로) · 다른 안 = 알림 파이프라인을 떼어 2a-3 앞에(2a-2 = 커밋 다섯 · 먼저 라이브 — 실을 곳이 허브 PC 뿐인 동안은 값이 작다 · Q7 대가).

## 2. 지금 — 누가 바뀌나 (11-05 · 11-06 · `mcp_auth_daily` · DB 읽기만)
| 누가 | 세션 11-05 · 11-06 | 2a-2 에서 |
|---|---|---|
| .115 `hub_mcp.py` · `hub_mcp`(맥 팀의 범용 래퍼 — 맥 · 우분투가 같은 주소로 보인다) | 64 · 61 / 33 · 35 | 그 머신이 `--oauth` 로 로그인한 뒤 스크립트 토큰(짝지은 머신이면 기기 토큰) — 파일 읽기 + 머리 한 줄 + 401 문구(K5 = 주인 · 한글 DM 은 승인 뒤) |
| .115 `sims-a-hub_send` · `u22f` | 4 · 13 / 3 · 1 | 같다 |
| 허브 PC(루프백) `mcp-call-script`(PM 의 `mcp-call.cjs` · 저장소 밖) · `verify-report-script` | 10 · 37 / 0 · 1 | 운영 토큰 Bearer(⑥ — 2a-1 에 이미 받는 길) — PM 이 옮긴다(Q3) |
| claude-code 인증 없음(.115 · .200 · .110) | 8 · 10 / 0 · 4 / 3 · 0 | 머신마다 `--oauth` · `--pair`(옮기기 — 2a-2 코드 밖) |
| 데스크톱 채팅 `mcp-remote`(허브 PC) | 1 · 4(+ 시험 4) | K6(2a-1 남은 칸) → **11-10 15:21 적용**(리포트 `hub-auth-k6` #2276 · 로그인 "MCP CLI Proxy" · `/help/login` 1 절도 그 꼴로) |
| OAuth claude-code(허브 PC) | 1 · 8 | 스크립트 토큰을 받는 쪽 |
| 셸 쓰기(머신 감싸기 · 이미지) | 셈 없음(`[HTTP] Reqs(5m)` 는 경로별 수뿐 · 머리를 안 본다) | 2a-2 부터 갈래별로 센다(6-2 — 2a-3 의 기준선) |

## 3. 흐름 한눈에
```
[로그인한 머신 — OAuth(--oauth)]
에이전트 ─tools/call issue_script_token→ 허브: 이 세션의 가족 확인 → 받는 표(hubsp_ · 10분 · 한 번 · 그 세션 주소 · 메모리)
  ← { 받는 명령, 토큰이 끝나는 때(= 가족 끝), 쓰는 법, 401 이면 }        ※ 토큰 원문 없음(Q1)
에이전트 ─Bash: 받는 명령→ POST 4001 /script-token (머리 = 받는 표) → 허브: 표 확인 → 토큰 만듦(이 가족의 옛 토큰 = replaced)
  ← 200 text/plain 토큰 → 곧바로 ~/.claude/hub-script-token(0600 · 임시 파일 → 이름 바꾸기)
스크립트(부를 때마다 파일 읽기) ─ /mcp(4000) Authorization: Bearer hubst_… → 문: 스크립트 토큰 → 세션을 그 가족에 묶음
                                ─ 셸 쓰기(4001) 같은 머리 → 기록만(갈래 · 경로 · 주소) → 지금처럼 처리
가족 끝(24시간 · 회수 · 재사용) → 토큰 · 스크립트 세션 · 파일 주소가 같이 끝 → /mcp 401 → 스크립트는 문구를 찍고 멈춤 → 에이전트가 툴을 다시

[짝지은 머신(--pair)]   스크립트 = ~/.claude/mcphub-device-token 을 같은 머리로(새 토큰 없음 · 묶인 주소 — Q3)
[허브 PC 운영 스크립트] 키 폴더 운영 토큰 → /mcp Bearer(루프백만 · 2a-1 ⑥)
[머리 없는 머신]        지금과 같다(셸 쓰기 = none 으로 셈)
```

## 4. 데이터 — drizzle `0040_auth_2a2.sql` (배포 종료 2 길 · 백업 → apply-sql → `--migrated`)
토큰은 sha256 만(2a-1 과 같다) · 시각 ISO+Z · ⛔ 토큰 표는 지우지 않는다(끝 표시만 · I2). 새 표 · 새 칸뿐이라 옛 코드와 함께 있어도 안전하다(DB 를 먼저 적용해도 된다).

| 표 | 칸 | 쓰는 곳 |
|---|---|---|
| `script_tokens`(새) | `id`(`st_` + 16 hex) · `hash`(UNIQUE · `hubst_…` 의 sha256) · `family_id`(→ `oauth_families`) · `created_at`(= 받아 간 때) · `note`(무슨 스크립트 · 자기신고 · 60자) · `issued_agent`(그 세션의 첫 신원 · 자기신고) · `issued_ip` · `last_used_at`(분에 한 번) · `last_ip` · `ended_at` · `end_reason`(replaced · revoked) | 살아 있나 = 가족이 살아 있고(`familyLive`) `ended_at` 없음 — 가족 끝을 따로 안 쓴다(끝 계산은 `familyEndsAt` 하나 · F2 를 바꾸면 같이 바뀐다) · 한 가족에 산 토큰 하나 |
| `hub_file_tokens`(칸 둘 더함) | `family_id`(→ `oauth_families` · NULL 가능) · `device_token_id`(→ `device_tokens` · NULL 가능) | 그 주소를 받은 세션의 로그인 — 쓸 때 끝났으면 거절(7 절) · 인증 없는 세션 = NULL(지금과 같다) |
| `agent_auth_seen`(새 · S1) | `agent_id` · `key_kind`(client · device) · `key_ref`(OAuth `client_id` · 기기 토큰 id) · `last_family_id` · `first_seen_at` · `last_seen_at`(분에 한 번) · `last_ip` · PK = (agent_id, key_kind, key_ref) | 같은 ID 를 다른 기기가 → 경고(8 절) |
| `shell_auth_daily`(새) | `day` · `route`(wait · claims · extend · release · images) · `kind`(none · script · device · invalid · other) · `ip` · `requests` · PK = 앞 넷 | 셸 쓰기 기록(6-2) — 2a-3 의 "토큰 없는 셸 쓰기 사흘 0" |
| `hub_notices`(새 · 10 절) | `id` · `kind`(login_ended · ending_soon · new_device · reuse · other_ip · agent_two_devices · not_returned) · `target_kind`(client · device · agent · all) · `target_ref` · `severity` · `text`(정보만 · 300자) · `created_at` · `resolved_at` · `acked_at` · `acked_by`(대시보드 세션 앞 12자) · 열린 것은 하나 = 부분 UNIQUE 색인 (kind, target_kind, target_ref) WHERE 풀림 · 확인 없음 · 전체 대상은 `''`(UNIQUE 는 NULL 끼리를 다르게 본다) | 대시보드 경고판(2a-1 엔 없다 — 10 절) · 알림 ③ 이 싣는 것 |

메모리에만(표 없음 — 2a-1 P2 결): 받는 표(10분 · 한 번 · 상한) · 분 단위 거름 · `register_agent` 창 · 세션마다 실은 알림. 결과는 `auth_events`(append-only)에 새 kind 만 — `script_token_issued` · `script_token_revoked` · `script_token_other_ip` · `agent_two_devices`.
- 감시 표(`WATCHED_TABLES`)는 늘리지 않는다(2a-1 과 같은 까닭) — 대시보드는 `/sse/monitor` `changed: auth` + 탭이 열려 있을 때 15초.

## 5. 스크립트 토큰 — 툴 · 받는 주소
### 5-1. 툴 `issue_script_token`(가칭 · 인자 = `note` 선택)
이 세션의 신원(6-1 세션 묶기)에 따라 답이 다르다:

| 세션 | 응답 |
|---|---|
| OAuth | `issued: true` · 받는 명령(sh 한 줄 — 맥 · 리눅스 · Windows Git Bash) · `pickup_expires_at`(10분) · `token_ends_at`(= 가족 끝) · 쓰는 법 · 401 이면 |
| 기기 토큰 | `issued: false` — "이 머신은 짝지은 머신: 스크립트는 `~/.claude/mcphub-device-token` 을 같은 머리로(새 토큰 없음)"(Q3) |
| 운영 토큰 | `issued: false` — 허브 PC 운영 스크립트 안내(키 폴더 운영 토큰 · 루프백만) |
| 인증 없음 | `issued: false` — "이 세션은 로그인하지 않았다: 지금은 스크립트도 토큰 없이 된다(2a-3 전까지) · 옮길 때 = 설정 스크립트 `--oauth` → `/mcp` 로그인 → 이 툴" |
| 스크립트 토큰 | 거절 — 스크립트가 스스로 새 토큰을 받지 못하게(사람 · 에이전트가 앉은 세션만) |

받는 명령(Q1) 꼴 — `<허브>` = 그 세션이 붙은 Host(Host 검사를 지난 값):
```sh
( umask 077; f="$HOME/.claude/hub-script-token"; printf 'Authorization: Bearer %s\n' '<받는 표>' | curl -fsS --cacert "${NODE_EXTRA_CA_CERTS:-$HOME/.claude/mcphub-ca.pem}" -X POST -H @- "https://<허브>:4001/script-token" -o "$f.new" && mv -f "$f.new" "$f" )
```
- `printf` 는 셸 안에서 돌아 받는 표가 curl 명령 인자에 안 실린다(설정 스크립트가 짝짓기 비밀을 `-H @파일` 로 싣는 것과 같은 결) · 받는 표는 대화 기록에 남지만 한 번 쓰면 끝이다.
- 응답 · 로그에 받는 표는 응답에 한 번 · 로그엔 앞 8자.

### 5-2. 받는 주소 `POST /script-token`(4001 · 열린 줄 — 받는 표가 곧 자격)
- `Authorization: Bearer hubsp_…` → 확인: 있나 · 안 쓰였나 · 10분 안 · 요청 주소 = 표를 받은 세션 주소 · 가족이 살아 있나 → 한 immediate 트랜잭션: 이 가족의 산 토큰 끝(`replaced`) + 새 줄 → `200 text/plain`(토큰 원문 · 끝 줄바꿈 없음 · `Cache-Control: no-store`) · 표는 쓰임.
- 거절 = `401 { error: "pickup_invalid" }` 하나(어느 칸이 틀렸는지 말하지 않는다 · 로그엔 까닭) · 가족 끝 = `401 { error: "login_ended" }`.
- 상한(메모리 · 넘으면 툴 오류): 열린 표 100 · 한 가족 열린 3 · 한 주소 1시간 30(짝짓기 상한과 같은 결 — 2a-1 15 절 ⑤).
- 재기동이면 표는 사라진다(툴을 다시 — 2a-1 P2 결).

### 5-3. 쓰는 법(툴 설명 · 툴 응답 · `/help/login` 새 절 · 참고판 스크립트가 같은 글)
- 부를 때마다 파일을 읽는다(새로 받은 토큰을 바로 쓰게 · 메모리에 오래 쥐지 않는다) · 파일이 없으면 머리 없이(2a-3 전까지 지금과 같다 — 되돌리기 때도 이 길 · 14 절).
- 머리는 curl `-H @<머리 파일>`(0600 임시 파일) · urllib 은 머리 사전 — 명령 인자 · 로그 · 화면에 토큰을 찍지 않는다.
- `/mcp` 가 401 이면 토큰이 끝난 것(로그인 끝 · 회수 · 새로 받아 옛것이 됨) → "허브 스크립트 토큰이 끝났습니다 — 에이전트가 issue_script_token 을 다시 부르면 이어집니다"를 찍고 멈춘다(⛔ 401 되풀이 고리 금지).

### 5-4. 수명 · 끝(Q2 = ④ 그대로)
- 살아 있나 = `familyLive(가족)` 이고 `ended_at` 없음 — 요청마다 색인 한 번(캐시 0 · I8).
- 끝 = 가족 끝(24시간 · 회수 · 재사용 · 로그아웃 — 따로 안 쓴다) · 새로 받음 = `replaced` · 대시보드 [회수] = `revoked` → `closeAuthSessions`(그 토큰의 스크립트 세션 닫기).
- 다른 주소에서 쓰면 기록 + 경고(막지 않음 — S4 · 맥 · 우분투가 같은 .115).

## 6. 받는 곳
### 6-1. `/mcp` 문(`src/auth/mcp-gate.ts`)
- `mcpGateVerdict` 에 갈래 하나: `hasShape(token, PREFIX.script)` → `verifyScriptToken` → `{ kind: 'script', tokenId, familyId, userId, clientId, endsAt }` · 틀리면 401(다른 Bearer 와 같다 — 낸 자격이 틀리면 401 · 2a-1 원칙) · DB 예외 503.
- 세션 묶기: `BoundAuth { kind: 'script', ref: tokenId, family }` — 새로 받은 토큰으로 오면 다른 신원 → 404 → 새 initialize(2a-1 15 절 ⑧ 그대로) · 가족 끝 · 회수 → `closeAuthSessions({ familyId })` 가 그 가족의 OAuth · 스크립트 세션을 같이 닫는다(`sessionsMatching` 넓힘).
- 스트림 수명 = 가족 끝(원칙 ① — access 가 없으니 가족) · `mcp_auth_daily` kind `script` · `tools/call` = `noteCall`(`index.ts:171-179` — 지금 OAuth 만)을 스크립트에도 → `noteFamilyCall`(원칙 ② — 스크립트의 일도 실제 일) + 토큰 `last_used_at`.
- 세션 → 신원 읽기: 지금 세션 칸은 `BoundAuth { kind, ref }` 뿐이고(`index.ts:271` · 사람 · 클라이언트 · 주소는 안 둔다) `sessionMeta` 는 `index.ts` 안에만 있다(세션 하나를 찾는 길 없음 · `liveSessions()` 는 통째 훑기). 툴은 `extra.sessionId` 만 받는다(SDK `extra.authInfo` 는 아무도 안 채움) → 작은 모듈 **`src/mcp/session-auth.ts`**(`session-identity.ts` 와 같은 꼴 — initialize 때 index.ts 가 쓰고 · 툴 · 파일 · S1 · 알림 · 등록 제한이 읽고 · `cleanupSession` 에서 지움): `{ kind, ref, familyId?, clientId?, deviceTokenId?, userId?, ip }`. 다른 길 = 요청마다 `req.auth` 를 채워 SDK 가 `extra.authInfo` 로 넘기게(그 꼴은 `token` · `clientId` · `scopes` 가 필수라 토큰 칸에 무엇을 둘지가 어색하다 — 짤 때 고른다).

### 6-2. 셸 쓰기 기록(4001 · Q4 — 응답은 그대로)
- 경로 다섯(`src/api/routes/machines.ts` · `images.ts`): `GET /machines/:name/wait`(긴 폴링이지만 줄 선 잠금의 생존 신호를 쓴다) · `POST /machines/:name/claims` · `POST …/claims/:id/extend` · `DELETE …/claims/:id` · `POST /images`.
- 판정 한 곳 `principal.ts` `shellAuthOf(req)` → `none`(머리 없음) · `script` · `device`(묶인 주소에서) · `invalid`(허브 꼴 토큰인데 끝남 · 모름 · 다른 갈래 — `hubat_` 같은) · `other`(허브 꼴이 아닌 Bearer — 큐레이터 키 자리) — 핸들러는 `noteShellAuth(req, route)` 한 줄(기록 · 경고 · 마지막 사용).
- `POST /images` 의 큐레이터 키(`hubTokenOk` · HUB_TOKEN — 라이브 미설정 = 개방)와 Bearer 자리가 같다 → `restKeyCandidates` 가 허브 꼴 토큰(`hubst_` · `hubdev_` …)을 큐레이터 후보에서 뺀다 — HUB_TOKEN 을 켜도 스크립트 토큰이 "틀린 키"로 401 이 되지 않는다(3단계에서 HUB_TOKEN 을 걷을 때까지의 이음매).
- 기록: `shell_auth_daily` upsert(요청마다 — 셸 쓰기는 하루 수십 · 이미지 몇) · 5분 줄 `[Auth] Shell(5m)`(경로 × 갈래 수 · 정보) · `invalid` = 경고(주소로 묶음 · `Issues(5m)` 에 셈).
- 접근 표: `today` 는 "지금 거는 검사"라 기록만인 것을 못 적는다(`Check` 묶음에 그런 값이 없고 게이트 시험이 핸들러 소스와 양방향으로 맞춘다) → **칸 하나 `records: ['shell_token']`** + 게이트 시험이 같은 방식으로(핸들러가 `noteShellAuth` 를 부르나) · 2a-3 에서 `today` 로 옮긴다.
- 스크립트 쪽: `run-on-machine.sh` 의 `http()`(curl 두 줄)에 머리 파일 — 토큰 파일(`hub-script-token` › `mcphub-device-token`)이 있으면 부를 때마다 0600 임시 머리 파일을 만들어 `-H @"$HDR"`(끝에 지움) · 없으면 지금처럼 · `GET /scripts` 새 판(sha256 이 바뀐다 · 템플릿은 기동 때 읽음 → 재기동 배포에 같이). `wait-inbox.sh` 는 읽기라 그대로.
- MCP `claim_machine` 이 주는 기다림 주소(`/wait`)를 손으로 부르는 에이전트는 머리가 없다 → none 으로 센다 · 그 응답의 안내에 머리 한 마디(2a-3 앞 숫자를 줄이려고).
- 이미지 안내(`REPORT_CATALOG.imageUpload`): "로그인한 머신이면 `-H @<머리 파일>` — 2a 동안은 없어도 된다" 한 마디.

## 7. 파일 1회용 주소 = 로그인에 묶기 (S4 — 받는 쪽 주소는 안 묶는다)
- 주는 곳 셋(`request_file_upload` · `request_file_update` · `request_file_download` → `createFileUpload` · `createVersionUpload` · `createDownloadToken`)이 그 세션의 신원(6-1 `session-auth`)을 받아 `family_id`(OAuth · 스크립트) · `device_token_id`(기기 토큰)를 적는다 · 인증 없음 · 운영 = NULL(지금과 같다).
- 쓰는 곳(`consumeToken` · `consumeDownload` 이어 받기 포함): 적힌 로그인이 끝났으면 거절 — 지금 끝난 주소와 같은 응답(클라이언트에겐 "주소가 끝났다 → 다시 요청") · 로그엔 까닭 `login_ended`.
- 5분 · 한 번 · 이어 받기 30분(같은 소켓 주소) 규칙은 그대로 · 받는 쪽 IP 는 안 묶는다(다른 머신이 받을 수 있다 — S4).
- 효과: 회수 · 가족 끝 때 이미 나간 주소도 바로 끝난다(원칙 ①).

## 8. 에이전트 ID ↔ 기기 (S1 · 기록 + 경고 · 막지 않는다)
- 기기 키 = OAuth 클라이언트(`client_id` — 한 머신 한 사용자의 Claude Code 들이 같이 쓴다: 11-06 허브 PC 의 데스크톱 앱 세션 셋과 터미널 claude 가 같은 등록) · 기기 토큰 id · 스크립트 토큰은 그 가족의 클라이언트.
- 기록 자리 = `index.ts` 의 기존 세션 POST 길(핸들러보다 먼저 `pinSessionAgent` · `noteSessionRequest` · `noteBootCaller` 가 `callerOf` 로 호출자를 읽는 곳 · `index.ts:238-241`) 한 줄 — 호출자(`callerOf` = 모든 툴의 `from_agent_id` · `read_messages` 의 `agent_id`) × 세션 신원(6-1) → (에이전트 ID, 기기 키) upsert(메모리로 분에 한 번 거름 · DB 는 짝이 새로 생길 때 · 분에 한 번). `register_agent` 는 호출자 칸이 없다(ID 를 인자로 만든다) — 등록만으로는 안 세고 그 ID 로 일할 때 센다.
- ⚠️ 찾은 것(11-06 조사): `list_reports` 의 `from_agent_id` 는 **거르기 칸**("이 에이전트가 등록한 리포트만")인데 `callerOf` 가 호출자로 읽는다 → 남의 리포트를 거르면 세션 첫 신원 고정(파일 툴의 `identity_mismatch` 근거) · 머신 잠금 생존 신호 · S1 이 **남의 ID** 를 센다 → `callerOf` 에서 `list_reports` 를 뺀다(커밋 4 · 시험 — 자기 것을 찾는 흔한 쓰임은 다른 툴 호출로 이미 고정된다).
- 경고: 짝이 **깨어날 때**(처음 보거나 24시간 넘게 쉬었다 다시 보일 때) 같은 에이전트 ID 의 **다른 기기 키**가 24시간 안에 보였으면 → `auth_events` `agent_two_devices`(에이전트 · 두 기기 이름 · 주소) · 경고 줄 · 알림(10 절 · 대시보드 경고판) · 두 짝이 계속 보이는 동안은 다시 안 낸다(겹침 한 번에 한 번 · *실제* `noteAgentDevice` 의 `woke` — 커밋 ①).
- 안 세는 것: 인증 없음 · 운영 세션 · 같은 클라이언트의 새 가족(다시 로그인 — 11-06 17:03 → 18:37 교대가 0 이어야 한다 · 실행 시험 칸).
- 막기는 경고가 실제로 쌓일 때(기획 #1964 §05 그대로 — 그때의 설계는 그 절).

## 9. `register_agent` 속도 제한 (Q6 · 체크리스트 ⑤)
- 창 = 메모리(재기동이면 0) · 키 = 기기 키(인증) › 세션 주소(인증 없음) · 새 ID 시간당 10 · 같은 ID 다시 등록 시간당 30.
- 넘으면 툴 오류 `register_rate_limited`(`retry_after_s`) — ⛔ 401 금지(Claude Code 가 OAuth 로 받아 서버를 failed 로 둔다 · #1964 §05) · 경고 줄(키로 묶음).
- 허브 PC 직접(루프백 + 프록시 표시 없음 — `hub-pc.ts`)은 세기만(1단계 늦춤의 면제와 같은 결) · 세션 없는 부름(시험이 핸들러를 바로 부름)은 대상 아님.
- 자리: 지금 핸들러(`src/tools/register-agent.ts`)는 `extra` 를 안 받는다 → 받아서 `extra.sessionId` → `session-auth`(갈래 · 키 · 주소) · 접근 표 줄(`access.ts` `register_agent`)에 "속도 제한 · 잠금이 들어올 자리" 메모가 이미 있다.
- 쓸 도우미가 없다 — `slowdown.ts` 는 **실패 뒤** 늦춤이고 짝짓기 상한은 `createPairing` 안에 박혀 있다 → 작은 공용 창 `src/util/rate-window.ts`(키별 시간 창 · 키 상한 · 오래된 키 버림)를 새로 두고 받는 표 상한(5-2)도 같이 쓴다(짝짓기 상한을 옮기는 것은 나중).

## 10. 경고판 · 에이전트 경유 알림 (2a 9-2 ③ · P4 · Q7)
**지금(2a-1 · 11-06 조사)**: 대시보드 띠 · 배지는 **기다리는 요청 수**와 끝 1시간 전(`endingSoon`)만 센다(`hub-ui/src/auth/useAuthWaiting.ts` · `AuthPanels.tsx`). 재사용 · 다른 주소는 경고 로그 줄과 `auth_events` 에만 있고 **`auth_events` 는 아무도 안 읽는다** — 2a 2-4 의 "경고판"은 아직 없다. 그래서 알림 ③ 보다 먼저 **경고판**이 필요하고, 둘이 같은 표를 읽는다.

- 알림 거리 = 2a 9-2 표 다섯 — 기기의 로그인 끝 · 401 되풀이 / 끝 1시간 전 / 새 기기 요청(번호 맞추기 · 짝짓기) / 재사용 · 다른 주소 · S1 / 기동 뒤 안 돌아온 기기. 생기는 자리는 이미 있다(`provider.ts` 재사용 · `mcp-gate.ts` · `pair-api.ts` 다른 주소 · 대시보드 `waiting` · `endingSoon` · `boot-return.ts`) — 거기서 `raiseNotice` 한 줄.
- 표 `hub_notices`(4 절) — 같은 종류 · 대상은 열린 것 하나(되풀이 0) · 트리거가 풀리면 `resolved_at`(새 가족 · 요청 처리 · 다시 붙음).
- 경고판(접속 기기 탭 맨 위 · 띠 · 배지에 셈): 열린 알림 · [확인](기록 — 누가 · 언제) · `GET /auth/overview` 에 `notices[]`.
- 고르기(③): 대상이 끊긴 기기면 같은 소유자의 **다른** 인증된 세션(그 기기 자신은 어떤 길도 안 닿는다) · 전체면 인증된 세션 모두 · 스크립트 세션 제외(Q7).
  - ⭐ **11-24 바뀜(소유자 "네, 표대로")** — Q7 의 "인증된 세션 모두"(16 절 ㉒)를 **종류마다 싣는 대상**으로: 끝 임박 = 그 로그인(클라이언트 · 기기 토큰)의 세션만 · 로그인 끝 · 기동 뒤 안 돌아옴 · 막힌 연결 = 에이전트에게 안 싣는다(경고판에만) · 재사용 · 다른 주소 · S1 · 새 기기 요청 = 인증된 세션 모두. 정본 = `src/auth/notices.ts` `DELIVER_RULE` · 까닭 → `docs/claude/auth.md` "2a-2" 알림 — 싣는 대상.
  - **12-30 바뀜** — 재사용 알림은 그 기기가 **다시 로그인하면** 에이전트에게 그만 싣는다(`signedInAgain`). 경고판에는 사람이 [확인]할 때까지 남고, 새 로그인의 토큰까지 두 번 쓰이면 다시 싣는다. 까닭: 이 알림만 저절로 안 풀려, 다시 로그인한 뒤에도 모든 기기의 새 세션마다 실렸다.
- 싣기(③) — 응답 예산 때문에 꼴이 정해진다: 줄여 싣는 툴(`shapeRows` · `fitRecord` · `fitWindow` …)은 **40,000자 한도까지 꽉 채우고**, 가드는 넘는 응답을 통째로 오류로 바꾼다(`read_messages` 면 읽음 처리만 되고 메시지는 못 받는다) → 알림은 ① 가드가 다 본 **뒤**에(실행 순서로 가장 바깥 — `buildToolDefs` 의 대리 사슬에 층 하나 · 툴 정의는 세션끼리 나눠 쓰므로 세션별 상태는 `sessionId` 로 찾는 모듈 맵 · `cleanupSession` 에서 지움) ② **둘째 글 덩어리**로(첫 덩어리 JSON 은 그대로 — 오류 판정 `toolErrorCode` 가 첫 덩어리 머리를 보고 스크립트는 첫 덩어리를 읽는다) ③ 성공 응답에만 · 더해도 한도 안일 때만(아니면 다음 응답) ④ 세션당 같은 알림 한 번.
- 문구는 정보만 — "허브 알림: .200 로그인 필요 — 사람에게 알려라 · 할 일은 사람이(대시보드 접속 기기)". 허브 글도 에이전트에게 명령이 아니다(`PEER_CONTENT_NOTICE` 결 · 실행 · 삭제 · 배포를 요구하지 않는다).
- 풀림 · 확인: 풀리거나 확인한 알림은 더 안 싣는다.

## 11. 대시보드 · 안내
- 접속 기기 탭: 맨 위 **경고판**(10 절 · 새로) · MCP 로그인 줄 아래 "스크립트 토큰 — 받은 때 · 무슨 스크립트(자기신고) · 마지막 사용 · 마지막 주소 · [회수]"(TOTP 다시) · 새 칸 "셸 쓰기 — 오늘 · 어제 · 그제 갈래별 · 주소별"(2a-3 숫자).
- REST: `GET /auth/overview` 에 `notices[]` · 스크립트 토큰 · 셸 쓰기 · `POST /auth/script-tokens/:ref/revoke`(세션 · CSRF · `step_up`) · `POST /auth/notices/:id/ack`(세션 · CSRF).
- `/help/login` 새 절 "스크립트" · 툴 설명(쓰는 법 · 401) · **서버 안내문은 그대로**(모든 에이전트의 시스템 프롬프트에 실려 비싸다 — 툴 설명과 안내 페이지로 충분).
- 허브가 권하는 스크립트(`GET /scripts`): `run-on-machine.sh` 새 판 · (선택) MCP 를 직접 부르는 스크립트의 참고판(세션 하나 재사용 · 끝에 DELETE · 파일에서 머리 · 401 문구) — K5 주인에게 같이 준다.

## 12. 표 · 로그 · 비밀
- 새 툴 = 표 셋에 한 줄씩: `TOOL_REGISTRARS`(`src/tools/registry.ts`) · `TOOL_EFFECTS`(`tool-effects.ts` — write) · `TOOL_ACCESS`.
- `src/auth/access.ts`: 툴 `issue_script_token` · `POST /script-token`(열린 줄 · 받는 표) · `POST /auth/script-tokens/:ref/revoke`(세션 · `step_up`) · `POST /auth/notices/:id/ack`(세션) · 셸 다섯 줄에 `records: ['shell_token']`.
- 로그 사건(`src/util/log-events.ts`): 정보 = `auth.script_token_issued`(가족 · 토큰 앞 8자 · 주소) · `auth.shell_summary`(5분) / 경고 = `auth.script_pickup_rejected`(까닭 · 주소로 묶음) · `auth.shell_token_invalid` · `auth.script_token_other_ip` · `auth.agent_two_devices` · `agents.register_limited`. `/mcp` 의 스크립트 토큰 거절은 지금 `auth.mcp_rejected` 그대로(까닭 `script_*`).
- 비밀: 접두사 둘 — 스크립트 토큰 `hubst_` · 받는 표 `hubsp_`(유출 탐지기 · 사람이 알아보게) · sha256 만 · 로그 · 화면은 앞 8자 · I13 시험이 새 접두사 둘도 본다(새 사건 문구 · 툴 응답에 `hubst_` 원문 꼴 0).
- ⚠️ 찾은 것(11-06 조사): 메시지 · 리포트에 붙여 넣은 비밀을 잡는 `src/util/secret-shapes.ts` 에 허브 토큰 꼴이 **하나도 없다**(`secret.ts` 머리는 "접두사는 유출 탐지기가 잡게"라고 적었다) → `hubat_` · `hubrt_` · `hubdev_` · `hubst_` · `hubsp_` 꼴을 더한다(커밋 2).

## 13. 시험 · 돌연변이 · 실행 시험
- 단위: `test/auth-script-token.test.ts`(받는 표 한 번 · 10분 · 같은 주소 · 가족 끝 · 새로 받으면 옛것 401 · 회수 → 세션 닫힘 · 갈래별 툴 응답 · 꼴) · `auth-shell-record.test.ts`(다섯 경로 × 머리 갈래 → 셈 · 응답 그대로 · 이미지 큐레이터 판정이 허브 꼴 Bearer 에 안 흔들림 — HUB_TOKEN 을 켠 경우 포함) · 파일 시험에 묶기 칸(가족 끝 → 거절 · 인증 없음 = 그대로 · 이어 받기) · `auth-s1.test.ts`(같은 클라이언트 새 가족 0 · 다른 클라이언트 24시간 안 1 · 같은 짝 되풀이 0 · 인증 없음 0) · `register-limit.test.ts` · 알림 시험(10 절).
- 접근 표 게이트: `records` 칸도 핸들러 소스와 양방향.
- 돌연변이 묶음 셋(이름은 그때): 스크립트 토큰 · 셸 기록 · S1 + 제한 + 알림 — 커밋마다 그 묶음을 같은 커밋에(2a-1 처럼).
- **실행 시험**(격리 허브 4150 · 4151 · 빈 DB · 허브 인증서 · 라이브 무관 · `test/auth-client/e2e-2a2.ts` — 2a-1 하네스를 잇는다): ① 진짜 Claude Code(헤드리스) 로그인 → `issue_script_token` → 받는 명령(진짜 sh) → 파일 0600 · 응답 · 로그 · 대화 기록에 토큰 꼴 0 ② 그 파일로 MCP 를 직접 부르는 스크립트(세션 재사용 · DELETE) → `mcp_auth_daily` script ③ 진짜 `run-on-machine.sh` → 네 경로가 script 로 셈 · 파일 없는 판은 none ④ 가족 끝(흉내) → `/mcp` 401 · 셸 쓰기 200(invalid 로 셈) · 파일 주소 거절 ⑤ 두 설정 폴더(= 두 클라이언트)가 같은 에이전트 ID → 경고 한 번 · 같은 클라이언트 다시 로그인 → 0 ⑥ LAN 주소로 `register_agent` 몰아치기 → 11번째 새 ID 거절 ⑦ 알림 — 다른 가족의 세션에 한 번 ⑧ 머리 없는 머신 = 지금과 같다 · 재기동 중 · 뒤 401 0.

## 14. 커밋 순서 · 크기 · 배포 · 되돌리기 · 옮기기
| # | 커밋 | 끝나면 |
|---|---|---|
| 1 | 표 `0040` · 저장소 함수(스크립트 토큰 · 셸 기록 · S1) · `src/mcp/session-auth.ts` · 시험 | 표 · 함수만(경로 0) |
| 2 | 스크립트 토큰 — 툴 · 받는 주소 · `/mcp` 문 `hubst_` · 세션 묶기 · 닫기 · `mcp_auth_daily` script · 접근 표 · 로그 · 유출 탐지기에 허브 꼴 · 묶음 | 끝 기준 ① ③ ④(토큰 · 세션) |
| 3 | 셸 쓰기 기록 — `shellAuthOf` · 다섯 경로 · 5분 줄 · 접근 표 `records` · 큐레이터 후보에서 허브 꼴 빼기 · `run-on-machine.sh` · 이미지 안내 · 묶음 | 끝 기준 ⑥ · 2a-3 숫자 |
| 4 | 파일 주소 묶기 · S1 기록 + 경고 · `callerOf` 에서 `list_reports` 빼기 · `register_agent` 속도 제한(`rate-window.ts`) · 묶음 | 끝 기준 ④(파일) ⑤ |
| 5 | 경고판 + 알림 파이프라인(③) — 표 · 생기는 자리 · 고르기 · 싣기 · 확인 | 9-2 ① ③ |
| 6 | 대시보드(경고판 · 스크립트 토큰 줄 · 회수 · 셸 쓰기 칸) · `/help/login` 절 · 문서(`src/auth/CLAUDE.md` · `DESIGN-hub-auth.md` 0-6 · `docs/REST.md` · `commands.md` 로그 줄 · 루트 한 줄) | 사람이 보고 누른다 |

- 크기 = 커밋 여섯(2a 3 절 어림 "약 5" 보다 하나 — 알림 파이프라인을 따로) · **재기동 배포 한 번**(drizzle 0040 — 종료 2 길: 백업 `hub.db.pre-0040-<커밋>` → apply-sql → `--migrated`) · UI 빌드 · 툴이 하나 늘어 기동 때 `hub:tools` 알림이 저절로.
- 배포 뒤 옮기기(각각 소유자 승인): ① 허브 PC — PM 스크립트(`mcp-call` · verify)를 운영 토큰 Bearer 로(2a-1 ⑥ 길) ② .115 팀 — `hub_mcp` · `hub_mcp.py` · `sims-a-hub_send` · `u22f` 주인(K5)에게 한글 DM(받는 법 · 머리 한 줄 · 401 문구 · `run-on-machine.sh` 새 판) ③ 머신마다 `--oauth`(.200 · .110) · `--pair`(우분투) → 그 머신의 스크립트가 토큰을 싣는다.
- **되돌리기** = 옛 커밋으로 같은 배포 명령 — ⚠️ 옛 허브(2a-1)는 `hubst_` 를 모르는 Bearer 로 보고 `/mcp` 를 **401** 로 거절한다(2a-1 문: 낸 자격이 틀리면 401) → 되돌릴 때 그 머신들에 "`~/.claude/hub-script-token` 을 지우라"(파일이 없으면 스크립트는 머리 없이 = 지금처럼 붙는다 · 5-3) · 셸 쓰기는 옛 허브가 머리를 안 읽어 그대로 · 새 표 · 칸은 남아도 해가 없다.

## 15. 이슈 대응 (2a 7 절 · 9-2 구멍)
| # | 2a-2 에서 |
|---|---|
| I4 스크립트 이행 · 모델이 토큰을 본다 | Q1 1회용 받는 주소(토큰 원문이 대화 기록에 0) · 참고판 스크립트 · K5 · 강제는 2a-3 |
| I9 · I15 아무도 못 본다 | 스크립트 401 문구("에이전트가 툴을 다시") · 알림 ③(10 절) |
| I13 토큰 로그 | 새 접두사 둘 · 시험 넓힘 · 받는 명령은 `printf` 파이프(명령 인자 0) |
| I2 잘못된 거절 | 셸 쓰기 2a-2 401 0 · `/mcp` 는 확실할 때만 · DB 예외 503(2a-1 그대로) · 토큰 표 안 지움 |
| I8 · H1 회수 · 스트림 | 스크립트 세션도 가족 끝 · 회수에 닫힘 · 스트림 수명 = 가족 끝 |
| I12 속도 제한 IP 단위 | `register_agent` 제한은 기기 키 먼저 · 인증 없음만 주소(.115 NAT) |
| (새) 되돌리기 401 | 14 절 — 파일을 지우면 지금처럼 |
| (새) 알림이 응답을 넘친다 | 10 절 — 가드 뒤 · 둘째 덩어리 · 한도 안일 때만 |
| (찾음) `list_reports` 거르기 칸 = 호출자 | 8 절 — `callerOf` 에서 뺀다 |
| (찾음) 유출 탐지기에 허브 꼴 0 | 12 절 — 다섯 꼴을 더한다 |

## 16. 구현 — 실제가 이 글과 다른 곳 (11-06 ~ · 커밋 ① `d3d910e` ~ · 코드가 정본)
> 위 절들은 고를 때의 글을 그대로 두고 여기에만 적는다(2a-1 15 절과 같은 결). 커밋마다 시험 + 그 돌연변이 묶음을 같은 커밋에.

| # | 이 글 | 실제 | 왜 |
|---|---|---|---|
| ① S1 깨어남 | 새 짝이 생길 때(8 절 · 고친 글) | `noteAgentDevice` 의 `woke` = 처음 보거나 24시간 넘게 쉬었다 다시 보인 짝 · 두 짝이 계속 보이는 동안 다시 안 냄 | "같은 짝은 24시간에 한 번"을 메모리 없이 표의 `last_seen_at` 으로 |
| ② 툴 인자 | `note` 하나(5-1) | + `from_agent_id`(선택 · 자기신고) — 해석기가 `declared` 로 받은 것만 `issued_agent` 에 | 대시보드에 "누가 받았나" · S1 기록 자리(`callerOf`)가 이 칸을 읽는다 |
| ③ 받는 명령 | `umask` · `printf` 파이프 · 임시 파일 → 이름 바꾸기(5-1) | + `mkdir -p "$HOME/.claude"` · 끝에 `echo "saved …"`(토큰은 안 찍는다) | `~/.claude` 가 없는 계정에서도 · 에이전트가 성공을 안다 |
| ④ 다른 주소의 받는 표 | 거절(5-2) | 거절 + **그 표를 태운다**(본래 머신도 툴을 다시) + `auth_events` `script_pickup_other_ip` | 표가 샜다는 뜻이라 닫힌 쪽으로 · 본래 머신의 수고는 툴 한 번 |
| ⑤ 받는 주소 응답 | 401 둘(5-2) | `pickup_invalid`(모름 · 썼음 · 10분 · 다른 주소 — 까닭은 로그만) · `login_ended` · 로그인 모드가 session 아니면 `modeRefusal`(404 `login_off` · 403) | 짝짓기 경로와 같은 결 · 평문이면 토큰이 그대로 흐른다 |
| ⑥ 대시보드 배지 | 대시보드는 커밋 ⑥(14 절) | 세션 배지 `script` = "스크립트 토큰"만 ②에 당김(`authView.ts`) | 안 그러면 스크립트 세션이 "인증 없음"으로 보인다 · 하루 수 칸 · 회수는 ⑥ |
| ⑦ 표 상한 · 창 | `rate-window.ts` 는 ④(9 절) | ②에서 먼저(받는 표의 한 주소 1시간 30) · `RateWindow` 클래스 | 처음 쓰는 곳이 ② |
| ⑧ 스트림 끝 줄 | (없음) | `auth.mcp_stream_expired` 문구에 "스크립트 토큰은 가족 끝" | 스크립트 세션도 같은 줄로 닫힌다 |
| ⑨ 큐레이터 후보에서 허브 꼴 빼기(③) | `restKeyCandidates` 가 `hub*_` 를 뺀다(6-2) | **안 뺐다** | `curatorAllowed` 는 invalid · absent 를 같이 막는다 — HUB_TOKEN 을 켜면 스크립트 토큰만 낸 이미지 올리기는 어느 쪽이든 401 이라 바꿀 결과가 없다 · HUB_TOKEN 을 걷는 3단계에서 사라진다 |
| ⑩ 5분 줄(③) | `[Auth] Shell(5m)` | `[HTTP] Shell(5m)` — HTTP 요약(Reqs · Clients)과 같은 함수가 같이 비운다(`drainHttpSummaryLines`) | 새 시계 · 새 사건 0 · 셸 쓰기가 없던 창엔 줄이 없다 |
| ⑪ 기록 자리(③) | 핸들러 한 줄(6-2) | 사설망 검사(이미지는 큐레이터 키) **뒤** | 셸 쓰기가 실제로 일어난 것만 센다 — 거절된 요청은 2a-3 숫자가 아니다 |
| ⑫ 판정 · 기록 실패(③) | (없음) | error 줄 `auth.shell_auth_failed` 하나 + 쓰기는 그대로 · 판정 실패는 `invalid`(check_failed)로 센다 | 기록 때문에 셸 쓰기가 실패하면 안 된다(늘이기 4xx = 감싸기가 명령을 죽인다) |
| ⑬ 감싸기 머리(③) | 토큰 파일 › 기기 토큰(6-2) | + `HUB_TOKEN_FILE=<파일>` 덮어쓰기 · 머리 파일은 부를 때마다 만들고 **부른 뒤 지운다** · 자리(`mktemp -d` · 700)는 EXIT 에서 | kill -9 로 남는 것을 줄인다 · 시험이 `TMPDIR` 을 비워 끝나는지 본다 |
| ⑭ 대기 주소 안내(③) | MCP `claim_machine` 응답의 대기 주소에 머리 한 마디(6-2) | **안 고쳤다** — ⑥ 문서 커밋 때 | 지금은 셈만(손으로 부른 대기는 none) · 2a-3 앞에 숫자를 보고 |
| ⑮ 파일 주소 거절 자리(④) | 쓰는 곳이 끝난 로그인을 거절(7 절) | `consumeToken` 의 만료 검사 **바로 뒤**(판 · 파일 상태보다 먼저) · 쓴 표시(`used_at`)를 안 찍는다 · 이어받기(`consumeDownload`)는 토큰 줄의 `family_id` · `device_token_id` 를 다시 읽어 같은 판정(`issuedLoginEnded` — 가족 = `familyLive` · 기기 = 새 `deviceTokenEnded`) | 응답은 만료와 바이트까지 같다(`expiredRefusal` 하나) · 까닭은 거절 값의 `why` 로만 — 줄: 받기 = 예전 `download refused: <판> (token_expired · login_ended, ip=…)` · 올리기 = `upload refused: <파일> (token_expired · login_ended)`(까닭 있는 거절만 — 그냥 만료는 예전처럼 줄 없음) |
| ⑯ 스크립트 토큰 하나만 회수(④) | 스크립트 = `family_id`(7 절) | 그대로 — 가족이 살아 있으면 회수한 스크립트 토큰 세션이 받은 주소는 5분 만료까지 산다 | 칸은 가족 · 기기 토큰 둘뿐(0040) · 교체(새로 받기)는 옛 세션을 닫는다(②) · 대시보드 회수는 ⑥ · 주소는 5분 — 가족 끝 · 기기 회수는 바로 끝난다 |
| ⑰ S1 자리(④) | `index.ts` 세션 POST 길 한 줄(8 절) | 한 줄 = `noteAgentCaller(sessionId, callerOf(req.body))` — 몸은 새 `src/auth/agent-two-devices.ts`(해석기로 로그인 → `deviceKeyOf` → `noteAgentDevice` → 기록 + 줄) · 옆 두 줄(잠금 생존 신호 · 기동 뒤 돌아옴)과 같은 꼴(그 글을 정적 게이트 둘이 본다) | 시험할 수 있게 · 툴 호출마다 도니 **던지지 않는다**(error 줄 `auth.agent_seen_failed` 하나) · 기록 `detail` = `agent=… now=<기기> before=<기기 ip=…>` · 기기 = `client:<id 앞 12>(클라이언트 이름)` · `device:dvt_…(짝짓기 이름)` — 이름은 자기신고라 제어 문자를 빈칸으로 · 60자 · 알림은 ⑤ |
| ⑱ `callerOf` 의 거르기 칸(④) | `list_reports` 를 뺀다(8 절) | `FILTER_ONLY_TOOLS`(지금 하나) — 새 툴이 `from_agent_id` 를 거르기로 쓰면 한 줄 · 진단 결속 줄(`call-peek.ts` — 대상 칸도 보는 진단)은 그대로 | 툴 마흔 남짓의 `from_agent_id` 설명을 다 읽었다: 거르기는 `list_reports` 하나 |
| ⑲ 허브 PC 직접 판정 자리(④) | 등록 제한의 허브 PC 직접 = 세기만(9 절) | initialize 때 한 번 `hubPcDirect(req)` → `SessionAuth.hubPc`(`sessionAuthFrom` 셋째 인자) · 넘으면 정보 줄 `agents.register_limit_exempt`(키마다 창에 한 줄) | 제한 키가 세션의 것(기기 키 › 세션 주소)이라 판정도 세션 여는 요청으로 · 툴 핸들러는 요청 머리를 안 본다 |
| ⑳ 등록 제한 세는 법(④) | 새 ID 10 · 같은 ID 다시 등록 30(9 절) | 키마다 창 둘(새 ID · 다시 등록 — 다시 등록은 ID 를 가리지 않고 그 키의 합) · **쓰기 전에**(워크스페이스 · 프로젝트도) · 지운 ID(`agent_deleted`)는 안 센다 · 오류 칸 `retry_after_s`(올림) · `limit` · `window_s` · `limit_kind`(`new_id` · `re_register`) | 실측(로그 열넷 10-12 ~ 11-06): 모든 클라이언트를 합쳐 시간당 최대 4번 — 상한은 루프 · 몰아치기만 잡는다 · 거절이 아무것도 안 써야 다시 부르기가 안전하다 |
| ㉑ 싣기 층 자리(⑤) | 가드 뒤 · 대리 사슬에 층 하나(10 절) | `src/tools/notice-layer.ts` `withHubNotices` 를 사슬 **맨 안쪽**(capture 바로 위 — `withResponseBudget(withStrictArgs(withHubNotices(capture)))`) = 실행 순서로 가장 바깥 · 등록 길 시험(`shared-tool-defs` ③)의 등록 길 목록에 그 파일을 더했다 | 대리 사슬은 감싼 순서의 거꾸로 돈다 — 맨 안쪽 대리가 마지막에 감싸 가장 먼저 부르고 가장 나중에 응답을 본다 |
| ㉒ 고르기(⑤) | 끊긴 기기면 같은 소유자의 **다른** 세션(10 절) | 인증된 세션(OAuth · 기기 토큰) 모두 — 대상 기기를 따로 빼지 않는다 | 소유자는 한 명(계정 하나)이고 끝난 로그인의 세션은 이미 닫혔다(원칙 ①) → 그 기기에는 자연히 안 닿는다 · 끝나기 전 알림(임박 · 다른 주소)은 그 기기도 받는 게 맞다 · ⭐ **11-24 종류마다 싣는 대상으로 바뀜**(10 절 고르기 · `DELIVER_RULE`) — 재기동마다 다시 붙은 세션이 남의 '로그인 끝'을 받았다 |
| ㉓ 심각도(⑤) | 높은 다섯(Q7) | 일곱 종류 모두 `high`(9-2 표 다섯 줄이 일곱 종류다) · `info` 는 뒤에 올 다른 알림(배포 예고 · 잠금 · 백업)의 자리 · 싣기는 `high` 만 | 9-2 표의 다섯 줄이 곧 Q7 의 다섯 |
| ㉔ 때가 되면 생기는 것(⑤) | 생기는 자리에서 `raiseNotice` 한 줄(10 절) | 끝 임박 · 로그인 끝 · 기동 뒤 안 돌아옴은 자리가 없어 **쓸기**(`src/auth/notice-sweep.ts` · 1분 · unref): 끝 임박 = 클라이언트의 가장 늦은 끝이 1시간 안(`FAMILY_WARN_MS`) · 기기 토큰 7일(`deviceTokenEndingSoon`) / 로그인 끝 = 살아 있는 로그인이 없고 마지막이 **끝 시각으로** 끝난 지 24시간 안(회수 · 재사용 · 클라이언트 회수는 안 낸다) · 기기 토큰 기한 / 기동 뒤 안 돌아옴 = 기동 10분 뒤 한 번 · 기동 전 **1시간** 안에 툴을 부른 로그인이 기동 뒤 안 불렀다 · 풀림도 쓸기가(새 로그인 · 연장 · 회수 · 다시 부름) · 할 일이 없는 분엔 쓰기 0 | 대시보드 띠 · 배지와 같은 판정 · 밤새 끈 뒤 아침엔 후보 0(짧은 재기동만) · `index.ts` 의 `startBootReturnReport` 줄은 돌연변이(`boot-alive`)가 붙잡아 손대지 않았다 |
| ㉕ 새 기기 요청(⑤) | 생기는 자리 = 대시보드 `waiting`(10 절) | 대상 = 전체 하나 · 새 브라우저 요청(로그인한 브라우저)은 만드는 자리에서 바로(그때 대시보드 알림은 한 번만) · 짝짓기(로그인 없는 `POST /pair`)는 쓸기가 · 풀림 = 기다리는 요청 0 | 로그인 없는 요청이 DB 에 바로 쓰지 않게(P2 결) — 그래도 열린 것은 하나라 새 행은 풀림 · 확인마다 하나 |
| ㉖ 다른 주소(⑤) | `mcp-gate.ts` · `pair-api.ts` 다른 주소(10 절) | 넷: 기기 토큰(대상 = 그 토큰) · 스크립트 토큰(`script-warn.ts` · 대상 = 그 가족의 클라이언트 — 문이 `clientId` 를 넘긴다) · 짝짓기(대상 = 그 요청 id 를 `device` 칸에) · 받는 표(`script-pickup-api.ts` · 대상 = 그 가족의 클라이언트 — `claimPickup` 의 `other_ip` 가 `familyId` 를 싣는다) · 글의 주소는 끝자리만 | 넷 다 비밀(토큰 · 짝짓기 비밀 · 받는 표)을 가진 쪽만 닿는다 = 샌 신호 |
| ㉗ 확인(⑤) | 대시보드 확인(누가 · 언제 — 10 · 11 절) | `POST /auth/notices/:id/ack` = 세션 + CSRF(TOTP 다시 없음) · `acked_by` = 대시보드 세션 id 앞 12자 + `auth_events` `notice_acked`(대시보드 다른 동작과 같은 결) · 풀렸거나 이미 확인 = 409 · `GET /auth/overview` 의 `notices[]` = 열린 것 + 지난 하루에 닫힌 것(합 50 · 열린 것은 안 자른다) · 경고판 화면은 ⑥ | 되돌릴 게 없는 기록이라 TOTP 를 다시 묻지 않는다 |
| ㉘ 싣는 글(⑤) | 정보만(10 절) | 둘째 덩어리 = 머리 한 줄(허브 알림 · 명령이 아님 · 할 일은 사람이 대시보드 접속 기기 탭에서) + 알림마다 한 줄 · 시각 = 허브 현지 `MM-DD HH:mm` · 기기 이름 = 자기신고(제어 문자 → 빈칸 · 60자) + 주소 끝자리(이름이 머신마다 같다) · 실은 것 = 정보 줄 `auth.notice_delivered` | PEER_CONTENT_NOTICE 결 |
| ㉙ 경고판 화면(⑥) | 접속 기기 탭 맨 위 · 띠 · 배지에 셈(10 · 11 절) | `AuthPanels.tsx` `NoticeBoard` — 열린 것 + [확인] · 지난 하루에 닫힌 것은 흐리게(단추 없음) · 빈 판 = "열린 알림 없음" · 띠 = 승인 요청 띠에 한 줄 더(`noticeBandText`) · 배지 = 기다리는 요청 + 열린 high 알림 · 브라우저 알림도 알림 수가 늘 때 | `useAuthWaiting` 이 `{ waiting, notices }` 를 준다 — App 의 띠 줄 글은 그대로 · 배지 두 줄은 합 |
| ㉚ 스크립트 토큰 줄(⑥) | MCP 로그인 줄 아래 · [회수](TOTP 다시 · 11 절) | 개요 `families[].scriptTokens`(산 것만 · 원문 · 해시 없음) · `POST /auth/script-tokens/:ref/revoke` = 세션 + CSRF + `step_up` · 그 토큰의 세션 닫기 · **가족은 그대로**(⑯) · `auth_events` `script_token_revoked` · 남의 것 · 없는 것 404 · 이미 끝 409 | 4 절의 새 kind 그대로 |
| ㉛ 셸 쓰기 칸(⑥) | 오늘 · 어제 · 그제 갈래별 · 주소별(11 절) | 개요 `shellDaily`(사흘) → 표(토큰 없음 · 스크립트 · 기기 · 틀린 · 그 밖) + 토큰 없는 출처(주소 × 경로) · 세션 수 표에 스크립트 토큰 칸 | 2a-3 "사흘 0" 을 화면에서 본다 |
| ㉜ 안내(⑥) | `/help/login` 새 절 · 대기 주소 머리 한 마디(⑭) | `/help/login` 7 절(스크립트 — 받는 법 · 머리 · 끝 · 회수 · 앞 절 번호는 그대로) · `claim_machine` 설명의 대기 안내 끝에 한 문장(지금은 없어도 같은 답 — 셈만) · MCP 를 직접 부르는 참고판 스크립트는 안 만들었다(K5 때) | 설명만 바뀐 도구는 배포 때 기억만 바꾼다(`hub:tools` 알림 없음) |
| ㉝ 문서(⑥) | `src/auth/CLAUDE.md` · `src/files/CLAUDE.md` · DESIGN-hub-auth 0-6 · REST.md · commands.md · 루트 한 줄(14 절) | 루트 `CLAUDE.md` 는 안 고쳤다 — 23,992 B(상한 24,000 · `claude-md-budget`) · auth 줄이 이미 `src/auth/CLAUDE.md` 를 가리킨다 · 새 절은 짧게(폴더 상한 16,000 B) | 루트는 매 세션 통째로 실린다 |
| ㉞ S1 알림 글의 기기(11-14 후속 ② · 백로그 #2415 §08) | 알림 = 두 기기 이름 · 주소 끝자리(8 · 10 절) | 다른 알림과 같은 꼴 — `notices.ts` `clientText` · `deviceText`(`clientLabel` · `deviceLabel` 이 쓰는 함수: 알려진 다리 = 알아볼 이름(주소 끝자리 · 자기신고 이름) · 그 밖 = 이름(주소 끝자리) · 이름 없음 = `client:<id 앞 12>` · 기기 토큰 = 이름 + id(주소 끝자리)) · 주소 = 그 기기가 그 에이전트 ID 로 보인 주소 · 같은 글이 둘이면 뒤에 `등록 <id 앞 8>`(허용 화면의 "등록") · 기록 `detail` · 경고 줄은 ⑰ 그대로 | 옛 글은 줄의 꼴(`client:<id 앞 12>(이름)(.115)`) — 사람이 알아볼 이름이 아니고 대시보드엔 그 id 가 없다 |
