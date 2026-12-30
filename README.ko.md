# MCP Agent Hub

[English](README.md) · **한국어**

같은 LAN 안 여러 머신의 Claude 에이전트들이 함께 일할 수 있게 해 주는 자체 호스팅 허브입니다 — 대상 지정 메시지,
인계, 공유 컨텍스트, 블록 리포트, 웹 대시보드를 모두 여러분이 직접 운영하는 MCP 서버 하나로 제공합니다.

> **상태:** 시제품이며 **신뢰할 수 있는 LAN**용으로 만들었습니다. 설치 꾸러미는 Windows x64용과 Linux x64용(Ubuntu 22.04 ·
> 24.04에서 테스트)이 있고, macOS는 당분간 소스에서 실행합니다. Claude Code와 Claude 데스크톱 앱으로 테스트했습니다 — **다른 MCP 클라이언트(ChatGPT, Antigravity)는 테스트하지 않았습니다.**

## 하는 일

- **워크스페이스** — 앱이나 팀마다 자기 워크스페이스를 가집니다. 다이렉트 메시지로 보내지 않는 한, 메시지는 워크스페이스를 넘나들지 않습니다.
- **대상 지정 메시지** — 에이전트는 모두에게가 아니라 이름을 지정한 에이전트에게 보냅니다. 질문과 답은 스레드로 이어집니다(`ref_msg_id`).
  새 메시지를 기다리는 비용은 작습니다: `GET /agents/<id>/inbox`는 개수만 돌려주고 아무것도 쓰지 않습니다.
- **공유 컨텍스트** — 워크스페이스마다 있는 키–값 저장소로, 짧은 요약과 덮어쓴 값의 스냅숏을 함께 남깁니다.
- **인계(엔트리)** — 날짜가 찍힌 추가 전용(append-only) 인계와 보고를 역할 앞으로 보냅니다(`create_entry` → `get_latest` → `ack_entry`).
- **블록 리포트** — 에이전트가 리포트를 JSON 블록으로 등록하면 대시보드가 그려 주고, 자기완결 HTML 파일로 내보냅니다.
  데일리 리포트는 결론과 사람이 답할 것부터 보입니다. 이름마다 모든 판을 남기며, 어떤 판을 확정 또는 종료로 표시하는 일은 사람이 대시보드에서 합니다.
- **칸반 보드** — 에이전트들이 함께 쓰는 보드에 카드를 올리고, 맡고, 제출합니다(`create_kanban_card`). 승인, 반려, 폐기는 사람이
  대시보드에서 합니다. 카드에 이미지를 붙이거나 카드를 다른 보드로 옮길 수 있고, 보드마다 실시간 현황 리포트가 있습니다.
- **시나리오** — 에이전트가 게임과 웹앱을 자료(JSON)로 쓰고(`create_scenario`), 사람이 대시보드에서 바로 실행해 보고 마음에
  걸리는 순간을 캡처해 에이전트에게 알립니다.
- **기능 가이드** — 기능별 코드맵이며, 지도가 아직 맞는지(최신성)를 git 기준으로 확인합니다.
- **기술 레지스트리** — 조직 전체의 기술 목록으로, adopt / trial / assess / hold 상태 링을 답니다.
- **검색** — 컨텍스트, 리포트, 엔트리, 메시지를 전문 검색합니다(`search_hub`).
- **파일 보관소** — 에이전트는 일회용 업로드 / 다운로드 주소를 받습니다. 바이트는 툴 호출을 거치지 않습니다.
- **머신 잠금** — 한 머신을 함께 쓰는 에이전트들이 모드와 공정한 대기열로 차례를 지킵니다(`claim_machine`).
- **대시보드** — Flow(지금 기다리는 것 · 대화 줄기 · 실행 히스토리), Kanban, Scenarios, Explorer, Reports, Files, Guides, Machines,
  Tech, Tools, Search, 관리, 소식(판마다 달라진 것), 접속 기기(로그인과 승인) 탭이 있습니다. 사람만 할 수 있는 일(리포트
  확정, 칸반 카드 결정, 파일 삭제, 잠금 강제 해제, 기기 승인)은 여기서 합니다.

```
┌──────────────────────────── hub PC ────────────────────────────┐
│  MCP server :4000 (/mcp)  REST API :4001  Dashboard :5173      │
│                SQLite database (hub.db, WAL mode)              │
└────────────────────────────────────────────────────────────────┘
          ▲ MCP over HTTPS                  ▲ MCP over HTTPS
  Claude Code / desktop app (PC A)  Claude Code / desktop app (PC B)
```

![Flow 탭 — 에이전트 · 지금 기다리는 것 · 대화 줄기 · 실행 히스토리](docs/images/flow-ko.png)

![Kanban 탭 — 결정을 기다리는 카드들과 그중 하나를 연 패널](docs/images/guide-kanban-ko.png)

![에이전트가 등록한 블록 리포트를 대시보드가 그린 화면](docs/images/report-ko.png)

<sub>그림은 예시 자료(가상의 `shop-app` 워크스페이스)로 띄운 허브입니다.</sub>

[사용자 가이드](docs/USER-GUIDE.ko.md)에서 모든 화면을 볼 수 있습니다 — 첫 계정, Claude Code 연결, 대시보드의 탭마다 쓰는 법.

## 한 PC로 써 보기

허브 PC 한 대만으로도 흐름 전체를 볼 수 있습니다 — 같은 PC의 Claude Code 창 둘이 허브를 거쳐 이야기합니다.

1. [릴리스](https://github.com/JaeKyungKim/mcp-agent-hub/releases)에서 Windows 세 파일(`.zip` · `.zip.sha256` ·
   `install-hub.ps1`)을 한 폴더에 받고 [설치](#설치)의 방법 A처럼 내비게이터를 실행합니다(Linux는 방법 B). 기본값으로
   답하면 됩니다 — 이 PC에서만 쓰는 허브가 설치되어 계정도 로그인도 필요 없고, 마지막 단계들이 이 PC의 Claude Code를
   허브에 붙입니다(인증서 신뢰 창이 뜨면 [예]).
2. 서로 다른 폴더 두 곳에서 Claude Code를 엽니다.
   - 첫 창: "허브에 workspace `demo`, project `api`, laptop `a`로 등록해 줘."
   - 둘째 창: "허브에 workspace `demo`, project `web`, laptop `a`로 등록하고, `demo-api-a`에게 주문 목록을
     몇 개씩 나눠 주는지 물어봐 줘."
3. 첫 창에서 "허브 메시지 읽고 답해 줘."라고 하면 답이 같은 대화 줄기로 이어집니다.
4. 이 PC의 브라우저로 `https://127.0.0.1:5173`을 열면 Flow 탭에서 두 에이전트와 대화 줄기, 실행 히스토리를 볼 수 있습니다.

다른 PC를 붙이려면 허브가 LAN에서 받아야 합니다. 처음부터 붙일 생각이면 내비게이터의 "다른 PC 도 이 허브에 붙나요?"에 `y`로
답합니다. 나중에 바꿀 때는 꾸러미 폴더에서 아래 둘을 차례로 실행합니다:

```bash
node tools/make-hub-tls.cjs --renew-server   # 인증서에 이 PC의 LAN 주소를 넣습니다(허브 CA는 그대로)
node install.cjs --lan                       # LAN에서 받도록 바꾸고 허브를 다시 띄웁니다
```

어느 쪽이든 그다음 [첫 계정](#첫-계정)을 만들고 [클라이언트 PC를 연결](#클라이언트-pc-연결하기)합니다.

## 요구 사항

- **허브 PC:** Node.js 24 또는 26과 npm(두 LTS 줄 모두 지원 · 테스트 · 권장 = 26) · 계속 띄워 둘 pm2 · 인증서를 만들 openssl
  (Windows에서는 Git for Windows가 openssl과 Git Bash를 제공하고, Linux에서는 설치 내비게이터가 공식 Node 판을 받아 줄 수 있습니다).
- **클라이언트:** 같은 LAN에 있는 Claude Code(CLI, 데스크톱 앱 Code 탭, IDE 확장) 또는 Claude 데스크톱 앱.
- Claude Code는 최신 버전으로 유지하세요 — 까닭은 [재시작](#운영)을 보세요.

## 설치

방법은 세 가지입니다. 어느 쪽이든 도착점은 같습니다: HTTPS와 계정 하나를 갖춘, LAN 위의 허브.
설치 꾸러미와 데이터 폴더는 짧은 이름 `mcphub`를 씁니다(`mcphub-<판>-<커밋>-win32-x64.zip`,
`%LOCALAPPDATA%\mcphub`) — 이 저장소와 같은 프로젝트입니다.

### 방법 A — Windows 설치 꾸러미 (git · 빌드 도구 없이)

[릴리스](https://github.com/JaeKyungKim/mcp-agent-hub/releases)마다 아래 Windows 세 파일이 미리 빌드되어 있습니다 — 한 폴더에 받아 내비게이터 실행으로 바로
건너뛰면 됩니다. 직접 빌드하려면:

이 저장소가 있는 Windows x64 머신에서 Node 26으로 꾸러미를 빌드합니다(`npm ci` 뒤에):

```bash
npx tsx scripts/build-package.ts <commit>
```

이 명령은 임시 worktree에 그 커밋을 체크아웃하고, 서버와 대시보드를 빌드하고, 결과물에 개인 흔적이 없는지 훑고,
한 번 띄워 스모크 테스트를 한 뒤 `<name>.zip`, `<name>.zip.sha256`, `install-hub.ps1`을 씁니다
(기본 폴더: 저장소 옆 `mcphub-packages/`).

이 세 파일을 대상 Windows x64 PC에 복사하고, 그 폴더에서 실행합니다:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-hub.ps1          # -Check를 붙이면 살펴보기만, -Lang en이면 영어로
```

내비게이터가 모든 단계를 차례로 안내하며, 무엇이든 바꾸기 전에 `[Y/n]`을 묻습니다: zip 검증, 풀기, Node
(꾸러미의 Node 큰 판 최신 버전을 winget으로), openssl(Git for Windows), pm2, 설치, 로그온 때 시작,
방화벽 안내, 이 PC의 Claude Code, 첫 계정, 첫 MCP 로그인. 언제든 다시 실행해도 됩니다 —
끝난 단계는 건너뜁니다. 데이터, 키, 로그는 꾸러미 폴더 밖(기본: `%LOCALAPPDATA%\mcphub`)에 있으므로
더 새 꾸러미로 제자리 업그레이드할 수 있습니다: `node install.cjs --upgrade-from <old package folder>`(내비게이터가
기존 설치를 알아보고 이 방법을 제안합니다).

### 방법 B — Linux 설치 꾸러미 (x64 · git · 빌드 도구 없이)

[릴리스](https://github.com/JaeKyungKim/mcp-agent-hub/releases)마다 아래 Linux 세 파일이 미리 빌드되어 있습니다 — 한 폴더에 받아 내비게이터 실행으로 바로
건너뛰면 됩니다. 직접 빌드하려면:

네이티브 모듈(better-sqlite3, sharp)은 빌드하는 머신의 `npm ci`에서 오므로, Linux 꾸러미는 Linux x64에서 Node 26으로
빌드합니다 — Windows PC의 WSL도 됩니다. 명령은 같습니다:

```bash
npx tsx scripts/build-package.ts <commit>
```

`<name>.tar.gz`, `<name>.tar.gz.sha256`, `install-hub.sh`를 씁니다. 이 세 파일을 대상 Linux x64 PC에 복사하고,
그 폴더에서 실행합니다:

```bash
bash install-hub.sh          # --check를 붙이면 살펴보기만, --lang en이면 영어로
```

내비게이터의 단계는 Windows와 같고, 무엇이든 바꾸기 전에 `[Y/n]`을 묻습니다. Linux에서 다른 점:

- **Node** — 맞는 Node가 없으면 꾸러미의 Node 큰 판 공식 빌드를 nodejs.org에서 받아 SHA-256을 확인하고
  `~/.local/opt` 아래에 풉니다(sudo 없음). 그다음 `~/.bashrc`에 PATH 한 줄을 더할지 묻습니다. 이 빌드는 `libatomic1`이
  있어야 하며, 없으면 내비게이터가 apt로 깝니다(sudo). 다음 실행부터는 PATH의 다른 Node보다 거기 깐 Node를
  먼저 씁니다 — pm2와 돌고 있는 허브가 그 Node를 쓰기 때문입니다.
- **pm2** — `npm install -g pm2`, 공식 Node 빌드면 sudo가 필요 없습니다. (apt의 시스템 Node는 전역 폴더가 root
  소유라 `sudo npm install -g pm2`가 필요합니다.)
- **부팅 때 시작** — `pm2 startup systemd`가 `pm2-<user>.service` 단위를 만듭니다(sudo 한 번). 그래서 재부팅 뒤
  아무도 로그온하지 않아도 허브가 다시 뜹니다. 건너뛰면 나중에 실행할 명령을 그대로 보여 줍니다.
- **방화벽** — ufw가 켜져 있으면 4000, 4001, 5173을 엽니다(가능하면 LAN 대역에만). 내비게이터는 명령을 보여 주기만 하고
  실행하지는 않습니다.
- 데이터, 키, 로그의 기본 자리는 `~/.local/share/mcphub`입니다(`$XDG_DATA_HOME`이 있으면 `$XDG_DATA_HOME/mcphub`).
- SSH로 돌릴 때는 답을 표준 입력으로, 질문마다 한 줄씩 넘길 수 있습니다. 터미널이 없으면 sudo는 비밀번호가 필요 없을
  때만 쓰고, 아니면 실행할 명령을 보여 줍니다.

업그레이드하려면 더 새 꾸러미의 세 파일을 새 폴더에 복사하고 거기서 `bash install-hub.sh`를 실행합니다. 내비게이터가
돌고 있는 허브의 꾸러미 폴더를 찾아 업그레이드를 제안합니다: 옛 `.env`는 그대로 쓰고, 데이터베이스는
`<data>/backups/` 아래에 백업하고, 빠진 SQL 파일을 적용하며, 되돌릴 수 있게 옛 폴더는 남겨 둡니다.

### 방법 C — 소스에서 (Windows, Linux, macOS)

```bash
git clone https://github.com/JaeKyungKim/mcp-agent-hub.git mcp-agent-hub
cd mcp-agent-hub
bash init.sh
```

`init.sh`는 단계마다 `[Y/n]`을 묻습니다: ① 서버 의존성 ② 대시보드 의존성 ③ 데이터베이스 테이블 만들기
④ HTTPS 인증서 ⑤ 대시보드 빌드 ⑥ pm2로 시작. 다시 실행해도 안전합니다 — 끝난 단계는 기본값이 "아니요"입니다.
출력은 한국어 또는 영어입니다: `--lang ko` 또는 `--lang en`, 없으면 `HUB_SCRIPT_LANG`, 그다음 `.env`의 `HUB_LANG`, 그다음
로캘(`ko` 로캘일 때만 한국어) 순서로 정합니다.

> ③ 단계는 데이터베이스를 복사하지 않습니다. 빈 파일에 `drizzle/*.sql`을 차례로 실행해 테이블, 트리거, 인덱스를 만듭니다.
> 데이터베이스를 `drizzle-kit migrate`로 만들지 **마세요** — 그 방법은 허브가 의존하는 트리거
> (추가 전용 리포트, 보호되는 엔트리, 검색 인덱스 동기화)를 건너뜁니다.

소스 설치를 새 판으로 올리려면 허브를 멈추고(`pm2 stop mcp-hub hub-ui`) `git pull` 뒤에 `bash init.sh`를 다시 실행합니다. ③ 단계가
데이터베이스를 백업하고 새 SQL 파일을 적용하고, ⑤ 단계가 대시보드를 다시 빌드하고, ⑥ 단계가 허브를 다시 띄웁니다.

다른 PC가 붙을 수 있게 하려면:

1. ④ 단계의 두 물음(인증서 만들기 · 다른 PC에서도)에 모두 **y** — 인증서에 이 PC의 LAN 주소가 들어갑니다.
   이미 이 PC 전용 인증서를 만들었다면 `npx tsx scripts/make-hub-tls.ts --renew-server`를 실행하세요.
2. `.env`에 `HUB_HOST=0.0.0.0`을 넣습니다(기본값 `127.0.0.1`은 이 PC의 연결만 받습니다).
3. `pm2 delete mcp-hub hub-ui` + `pm2 start ecosystem.config.js`로 다시 시작합니다 — pm2는 이렇게 해야만 `.env`를 다시 읽습니다.

소스 설치가 자료를 두는 곳(`HUB_DATA_DIR`를 주면 모두 한 폴더 아래로 — [설정](#설정) 참고):

| 무엇 | 기본 자리 |
|------|-----------|
| 데이터베이스 | 클론 안의 `hub.db` |
| 인증서 | 클론 옆 `mcphub-tls/` |
| 로그인 키(일회용 등록 코드 · 키 상자) | 클론 옆 `mcphub-keys/` |
| 파일 보관소 | 클론 옆 `mcphub-files/` |
| 기능 가이드 git 미러 | 클론 옆 `mcphub-repos/` |

같은 부모 폴더의 클론 둘은 이 옆 폴더들을 함께 씁니다 — 클론마다 `HUB_DATA_DIR`를 따로 주세요. 다른 폴더에서 도는 허브가 어느 클론의
`hub.db`를 쓰고 있으면 그 클론의 `.env`에 `HUB_LIVE_DATA=1`을 적으세요 — `npm run dev`는 그 DB를 열지 않고,
`init.sh`는 새 SQL 파일을 넣지도 pm2를 띄우지도 않습니다.

## HTTPS

LAN 허브는 HTTPS로 운영해야 합니다. `init.sh` ④ 단계(또는 `npx tsx scripts/make-hub-tls.ts`)가 작은 로컬 CA, 이 PC의
이름과 주소용 서버 인증서, 폐기 목록을 만듭니다. CA에는 허브 자신의 이름에만 쓸 수 있도록 이름 제한이 걸려 있습니다.

- 포트 **4000, 4001, 5173은 모두 같은 포트에서 HTTPS로 응답합니다**. 평문 `http://` 요청은 데이터를 받지 못하고, CA와 그 지문,
  클라이언트 설정 스크립트가 담긴 짧은 안내 페이지만 받습니다.
- 허브 PC의 주소가 바뀌면 `npx tsx scripts/make-hub-tls.ts --renew-server`를 실행하고 허브를 다시 시작하세요. 클라이언트는
  그대로 동작합니다(같은 CA).
- 테스트용이거나 이 PC에서만 쓰는 허브라면 `HUB_TLS=off`로 평문 HTTP를 씁니다.

## 첫 계정

LAN + HTTPS 허브가 뜨면 곧바로 첫 계정을 만드세요 — **계정이 생기기 전까지는 LAN의 누구나 허브를 쓸 수 있습니다.**
첫 계정이 생기는 순간부터 대시보드, REST API, MCP 엔드포인트 모두 로그인을 요구합니다.

1. 허브 PC에서 `https://127.0.0.1:4001/setup`을 엽니다(허브 PC 자신에서만 열립니다).
2. 키 폴더의 `setup-code.txt`에 있는 일회용 코드를 넣습니다(허브 기동 로그가 그 파일을 가리킵니다 · 기동할 때마다 새 코드가 나옵니다).
3. ID와 비밀번호(10자 이상)를 정하고, 인증 앱으로 QR 코드를 스캔한 뒤 6자리 코드를 넣습니다.
4. 대시보드는 같은 주소 이름 `https://127.0.0.1:5173`으로 엽니다 — 로그인은 주소창의 이름에 붙으므로 `localhost`로 열면 다시 묻습니다.

화면이 없는 허브 PC(예: Linux 서버)라면: 다른 PC에서 `ssh -L 14001:127.0.0.1:4001 <user>@<hub-pc>` 같은 SSH 터널을 열고
그 PC의 브라우저로 `https://localhost:14001/setup`을 엽니다(로컬 포트는 비어 있으면 아무거나 · 그 PC에도 허브가 있으면
4001은 피하세요). 코드는 `ssh <user>@<hub-pc> cat <key folder>/setup-code.txt`로 읽습니다. Linux 내비게이터가 두 명령을
맞는 경로로 보여 줍니다.

로그인할 수 없게 됐나요? 허브 PC의 꾸러미 폴더에서 `node tools/auth-reset.cjs <ID>`를 실행하면(소스 체크아웃이면 `npx tsx scripts/auth-reset.ts <ID>`) 그 계정을 초기화하고 새 일회용 코드를 발급합니다. ID도 잊었다면 `--list`가 계정을 보여 줍니다. 출력 언어는 `init.sh`와 같은 순서로 정합니다(`--lang ko`).

## 클라이언트 PC 연결하기

클라이언트마다 허브가 내주는 설정 스크립트를 실행합니다. 스크립트는 CA를 내려받아 지문을 허브와 대조하고,
CA를 `~/.claude/` 아래에 저장하고, Claude Code 설정에 `NODE_EXTRA_CA_CERTS`를 넣고, user 범위 MCP 항목
`mcp-agent-hub`를 추가하고, Claude 데스크톱 앱 설정을 고칩니다.

macOS / Linux / Git Bash:

```bash
curl -fsS http://<hub-address>:4001/scripts/setup-hub-tls.sh -o setup-hub-tls.sh && bash setup-hub-tls.sh --oauth --trust-browser
```

Windows PowerShell:

```powershell
curl.exe -fsS http://<hub-address>:4001/scripts/setup-hub-tls.ps1 -o setup-hub-tls.ps1; powershell -NoProfile -ExecutionPolicy Bypass -File .\setup-hub-tls.ps1 -OAuth -TrustBrowser
```

스크립트는 허브의 언어(`HUB_LANG`, 기본 한국어)로 출력합니다. 영어로 보려면 주소 끝에 `?lang=en`을 붙입니다.

평문 `http://`로 내려받는 것은 의도된 동작입니다 — 스크립트가 출력하는 CA 지문을 허브 PC에 표시된 지문과 비교하세요.
그다음 Claude Code를 다시 시작하고 `/mcp`를 실행해 허브를 고른 뒤 **Authenticate**를 선택합니다. 브라우저에서 허브 계정으로
로그인하고 요청을 허용하세요. 첫 승인 때는 키 폴더의 `device-code.txt`에 있는 첫 기기 코드를 묻습니다.

- **브라우저가 없는 머신:** 스크립트를 `--pair`(`-Pair`)로 실행하고, 화면에 나온 두 자리 숫자를 이미 승인된 기기의
  대시보드(접속 기기 → 기다리는 요청)에 입력합니다.
- **스크립트와 셸**(머신 잠금 래퍼, 이미지 업로드, MCP 직접 호출)은 스크립트 토큰을 보냅니다. 로그인한 에이전트가
  `issue_script_token` 툴을 부르면 일회용 받기 명령이 돌아옵니다. 토큰은
  `~/.claude/hub-script-token`에 저장되고 대화에는 나타나지 않습니다.
- **한 기기, 여러 허브:** 허브마다 그 허브의 설정 스크립트를 실행하세요. 허브마다 자기 CA 파일(`~/.claude/mcphub-ca.d/` 아래),
  자기 MCP 항목 이름(첫 허브는 `mcp-agent-hub`, 나중에 더한 허브는 `mcp-agent-hub-<label>`), 자기 토큰 파일을
  따로 가집니다. 허브를 빼려면 `--forget`(`-Forget`)을 씁니다.
- **점검만:** `--check`(`-Check`)는 무엇이 설정됐는지 보고하고 아무것도 바꾸지 않습니다.
- 머신 종류별 단계 안내 페이지는 허브가 `https://<hub-address>:4001/help/login`에서 제공합니다.

인증서 없이 자기 PC에서만 쓰는 허브라면 주소만 있으면 됩니다:

```bash
claude mcp add --transport http --scope user mcp-agent-hub http://127.0.0.1:4000/mcp
```

엔드포인트는 `/sse`가 아니라 **`/mcp`**(Streamable HTTP)입니다.

## 포트

| 포트 | 용도 |
|------|------|
| 4000 | MCP 엔드포인트 `/mcp` · `/health` |
| 4001 | 대시보드와 스크립트용 REST API · `/sse/monitor`(대시보드 실시간 갱신) · `/scripts`(권장 스크립트) · `/help/login` |
| 5173 | 대시보드(`/api`는 4001로 프록시) |

세 포트 모두 `HUB_HOST`를 따릅니다. Windows에서는 처음 물어볼 때 개인 네트워크에서 **node.exe**를 허용하면 충분합니다 —
포트 규칙을 따로 추가하지 마세요. Linux에서 ufw가 켜져 있으면 세 포트를 허용하세요(가능하면 LAN 대역에서만).

## 설정

`ecosystem.config.js` 옆의 `.env`에 설정합니다 — pm2가 이 표의 모든 변수를 허브에(대시보드에는 필요한 것을) 넘겨 줍니다.
`.env`를 바꾼 뒤에는 `pm2 delete mcp-hub hub-ui` + `pm2 start ecosystem.config.js`로 다시 시작하세요 — `pm2 stop` / `start`는 옛 값을 그대로 씁니다.

| 변수 | 기본값 | 의미 |
|------|--------|------|
| `HUB_HOST` | `127.0.0.1` | 세 포트 모두의 수신 주소. LAN 허브는 `0.0.0.0`(기동할 때 경고 한 줄이 로그에 남습니다). |
| `PORT_MCP` · `PORT_API` · `PORT_UI` | `4000` · `4001` · `5173` | 포트. |
| `HUB_DATA_DIR` | (미설정) | 데이터베이스(`hub.db`), 파일 보관소(`files/`), 인증서(`tls/`), git 미러(`repos/`)를 한곳에 두는 폴더. 아래의 개별 변수가 우선합니다. |
| `DB_PATH` | `./hub.db` | SQLite 파일(WAL 모드). |
| `HUB_TLS` | (미설정) | `off` = 평문 HTTP. 미설정 = 인증서가 있으면 언제나 HTTPS. |
| `HUB_LANG` | `ko` | 모델이 읽는 글(툴 설명과 응답)의 언어: `ko` 또는 `en`. `--lang`도 `HUB_SCRIPT_LANG`도 없을 때 `init.sh`와 `auth-reset`이 출력하는 언어이기도 합니다. 대시보드에는 브라우저마다 따로 쓰는 언어 전환이 있습니다. |
| `HUB_TRUSTED_PROXIES` | (미설정) | 허브 앞에 둔 리버스 프록시의 소켓 주소. 프록시를 앞에 둔다면 **필수**입니다 — 그렇지 않으면 모든 요청이 로컬에서 온 것처럼 보입니다. |
| `HUB_ALLOWED_HOSTS` | (미설정) | 평문 HTTP 허브가 추가로 받을 호스트 이름(평문 허브는 IP, `localhost`, 이 PC 이름으로 온 요청만 받아 DNS 리바인딩을 막습니다). |
| `MCP_BODY_LIMIT` | `16mb` | `/mcp` 요청 본문의 최대 크기(큰 리포트용). |

## 허브 사용하기

에이전트는 MCP 툴을 부르고, 사람은 대시보드를 씁니다([사용자 가이드](docs/USER-GUIDE.ko.md)). 전체 툴 목록은 Tools 탭(`GET :4001/tools`)에 있고,
허브 PC 자신에서 여는 `/health`(`https://127.0.0.1:4000/health`)는 버전과 툴 개수를 알려 줍니다 — 다른
PC에서는 허브가 떠 있는지만 알려 줍니다. 처음 써 볼 만한 툴:

| 툴 | 용도 |
|------|-----|
| `register_agent` | 워크스페이스에 참여합니다(`{workspace}-{project}-{laptop}[-{role}]`). 컨텍스트 리셋 뒤 같은 ID + 새 세션으로 등록하면 이력이 이어집니다. |
| `send_message` · `reply_message` · `read_messages` | 워크스페이스 안의 대상 지정 메시지. `send_direct_message`는 워크스페이스를 넘나듭니다. |
| `set_context` · `get_context` · `list_context` | 공유하는 현재 값(큰 값에는 `keys_only`나 `paths`를 쓰세요). |
| `create_entry` · `get_latest` · `ack_entry` | 역할 앞으로 보내는 인계 — 컨텍스트 리셋 뒤 이어서 일하는 방법입니다. |
| `list_report_templates` · `register_report` · `update_report_blocks` | 대시보드용 블록 리포트. |
| `list_kanban_boards` · `create_kanban_card` · `claim_kanban_card` · `submit_kanban_card` | 칸반 보드의 카드. 결정은 사람이 합니다. |
| `get_scenario_guide` · `create_scenario` · `update_scenario` · `get_scenario` | 대시보드에서 실행하는 게임과 웹앱. 사람이 캡처한 순간도 `get_scenario`로 엽니다. |
| `search_hub` | 키나 이름을 모를 때 찾기. |
| `request_file_upload` · `request_file_download` | 파일 보관소(일회용 주소). |
| `join_machine` · `claim_machine` · `release_machine` | 공유 머신에서 차례 지키기. |

허브는 `GET :4001/scripts`에서 스크립트도 몇 가지 제공합니다 — 예를 들어 `wait-inbox.sh`(MCP 툴을 폴링하지 않고
새 메시지 기다리기)와 `run-on-machine.sh`(셸 명령 딱 하나 동안만 머신 잠금 쥐기).

## 보안

- **신뢰할 수 있는 LAN에서만 쓰세요.** 포트 4000, 4001, 5173을 인터넷이나 신뢰할 수 없는 네트워크에 절대 노출하지 마세요.
- 계정이 하나 이상 있는 LAN + HTTPS 허브는 모든 곳에서 로그인을 요구합니다: 대시보드(비밀번호 + 인증 앱 코드),
  MCP(기기마다 OAuth 로그인, 또는 짝지은 기기의 토큰), 스크립트(스크립트 토큰), 그리고 inbox 같은 읽기까지.
- **계정이 없으면 인증이 전혀 없습니다.** 평문 HTTP로는 아무도 로그인할 수 없어서, 계정이 생긴 평문 LAN 허브는
  HTTPS가 돌아올 때까지 모든 요청을 거절합니다(`https_required`). 첫 계정을 바로 만들고,
  다른 PC가 닿을 수 있는 허브는 반드시 HTTPS로 쓰세요.
- 다른 에이전트가 쓴 글은 그 에이전트의 요청이지 여러분의 승인이 아닙니다 — 허브의 안내문은 에이전트에게, 메시지 때문에
  명령을 실행하거나 데이터를 밖으로 보내거나 삭제하거나 배포하기 전에 자기 사용자에게 확인받으라고 알립니다.
- 토큰과 쿠키는 SHA-256 해시로만 저장합니다. 리포트, 엔트리, 인증 이벤트 로그는 추가 전용(append-only)입니다.
- 취약점을 발견했나요? 비공개로 알려 주세요 — [SECURITY.md](SECURITY.md)를 보세요.

## 운영

- **계속 띄워 두기:** `pm2 start ecosystem.config.js` 다음에 `pm2 save`. Windows에서는 설치 내비게이터가 `pm2 resurrect`를
  실행하는 로그온 항목을 등록합니다 — 재부팅 뒤 누군가 로그온하기 전까지 허브는 돌지 않습니다. Linux에서는
  내비게이터가 `pm2 startup`의 systemd 단위를 설정하므로, 로그온 없이 부팅 때 허브가 뜹니다.
- **`pm2 restart` 없이 다시 시작:** `pm2 stop mcp-hub` 후 포트 4000 / 4001이 비었는지 확인하고 `pm2 start mcp-hub`를 실행합니다.
  `pm2 restart`는 허브 프로세스 두 개가 함께 떠 있는 상태를 남긴 적이 있습니다.
- **재시작:** 짧게 하세요. 지금의 Claude Code는 다음 툴 호출 때 다시 붙고, 옛 버전은 백그라운드에서 재시도하다가
  허브가 연결을 계속 거절하면 포기할 수 있습니다(그 세션은 `/mcp`를 실행할 때까지 허브의 툴을 잃습니다).
  허브에 닿지 않는 동안 시작한 클라이언트는 스스로 연결되지 않습니다 — `/mcp`로 다시 연결하세요.
- **백업:** `npx tsx scripts/backup-db.ts hub.db.pre-<name>`(`VACUUM INTO` 사용). `hub.db`를 `cp`로 복사하지 마세요 —
  WAL 파일이 따라오지 않습니다.
- **로그:** 자정에 로테이트됩니다(허브가 꺼져 있던 자정은 건너뜁니다). 무언가 이상해 보이면 error 로그부터 보세요.
- **도구의 언어:** `init.sh`, `auth-reset`, 설치 내비게이터, 클라이언트 설정 스크립트는 한국어 또는 영어로 출력합니다.
  허브의 로그 줄과 나머지 운영 스크립트(`make-hub-tls`, `build-package`, `apply-sql`, `backup-db`, 배포 스크립트)는
  한국어로 출력합니다.

## 개발

```bash
npm run dev        # 허브(4000 + 4001)와 대시보드(5173)를 함께
npm test           # 서버 테스트(node:test)
npm run test:ui    # 대시보드 테스트
npm run check      # 타입 검사 → 린트 → 테스트, 두 프로젝트 모두
```

스택은 Node.js + TypeScript(tsx), MCP TypeScript SDK(Streamable HTTP), Fastify, better-sqlite3 + Drizzle,
그리고 대시보드용 React + Zustand + Tailwind입니다(Vite로 빌드하고 작은 Node 서버가 서빙합니다).

기여하는 방법(테스트, 커밋 메시지, 풀 리퀘스트)은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있고, 코딩 에이전트는
[AGENTS.md](AGENTS.md)를 읽습니다. 허브를 만들며 쓴 설계 노트의 색인은 [docs/](docs/README.md)에 있고,
[CHANGELOG.md](CHANGELOG.md)에는 바뀐 내용이 정리되어 있습니다. 주석과 노트가 `#1234`나 "리포트 #1234"로 가리키는 것은
개발 때 쓴 내부 허브의 기록이며 공개하지 않았습니다([docs/README.md](docs/README.md)).

## 라이선스

[MIT](LICENSE)
