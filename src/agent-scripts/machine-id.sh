#!/usr/bin/env bash
# machine-id.sh — 이 컴퓨터의 지문(머신 잠금 join_machine 의 fingerprint)을 낸다. MCP Agent Hub 가 권하는 스크립트다.
#   받기: curl -fsS __HUB_REST_BASE__/scripts/machine-id.sh -o machine-id.sh
#
# 하는 일: OS 머신 ID 를 읽어 sha256("mcp-agent-hub machine v1:" + ID) 를 64자 16진 한 줄로 낸다(표준 출력).
#   macOS = ioreg 의 IOPlatformUUID · Linux = /etc/machine-id(없으면 /var/lib/dbus/machine-id) · Windows(Git Bash) = MachineGuid
#   ⛔ 원본 ID 는 출력하지 않는다 — 해시만 기계 밖으로 나간다(systemd machine-id(5) 도 원본은 기밀로, 앱 고유 키로 해시해
#      쓰라고 권한다). 같은 기계에서는 늘 같은 값이고, 해시로 원본을 되돌릴 수 없다.
#
# 사용: bash machine-id.sh            → 지문 한 줄
#       표시할 때는 앞 12자만 쓴다(허브도 그렇게 보여 준다).
#
# 종료 코드 — 다음에 할 일:
#   0  성공 — 출력을 join_machine(fingerprint=…) 에 그대로 넣는다
#   5  ID 를 못 읽었다 · 형식이 틀렸다 → 해시를 내지 않는다. 샌드박스(ioreg 차단)·컨테이너(machine-id 없음)에서 돌고 있을 수
#      있다 — 그 기계의 셸에서 직접 돌린다
#   1  사용법 오류 · 지원하지 않는 OS · 해시 도구(sha256sum·shasum) 없음
#
# 글 언어(다국어 3단계): 사람이 읽는 알림은 한국어 · 영어 둘 — 허브가 내줄 때 고른다(받는 주소의 ?lang=ko|en › 허브 언어) ·
#   HUB_SCRIPT_LANG=ko|en 이 이긴다 · 허브에서 안 받은 사본(플러그인 사본 등 — 자리표 그대로)은 영어. 종료 코드 · 출력(지문)은 같다.
#
# ⚠️ 왜 실패하나(크로스 체크 #6302 C6): ID 를 못 읽은 채 빈 값을 해시하면 sha256("mcp-agent-hub machine v1:") = f2bcf483d288…
#    이 정상 값처럼 나가고, 서로 다른 기계들이 **한 머신으로 묶여** 엉뚱한 기계끼리 잠금이 걸린다. 그래서 빈 값·형식 오류에서는
#    멈춘다(허브도 그 상수를 거절한다).
# 정본은 허브 저장소의 src/agent-scripts/ 다 — 고칠 일이 생기면 거기를 고치고 다시 받는다(사본은 갈라진다).
# ⛔ 잘림 방지(#1117 ⑦): 본문 전체를 main 으로 감싸 맨 끝 줄에서만 부른다 — 받다가 끊긴 파일은 main 이 닫히지 않거나
#    불리지 않아 아무것도 실행하지 않는다(test/agent-scripts.test.ts ⑤). 부르는 줄은 { …; } 묶음이다 — `main` 까지만 받아져도
#    인자 없이 돌지 않게(닫는 } 까지 읽어야 실행된다). 본문은 들여쓰지 않았다(heredoc 내용이 바뀌지 않게).
main() {
set -u
LC_ALL=C
export LC_ALL

# 사람이 읽는 글의 언어(머리 주석 "글 언어") — 허브가 내줄 때 아래 자리를 ko · en 으로 바꾼다 · 안 바뀐 사본은 영어
MSG_LANG='__HUB_LANG__'
case "${HUB_SCRIPT_LANG:-}" in ko | KO) MSG_LANG=ko ;; en | EN) MSG_LANG=en ;; esac
[ "$MSG_LANG" = ko ] || MSG_LANG=en
# note '<한국어>' '<영어>' — 고른 언어로 한 줄(표준 오류)
note() { if [ "$MSG_LANG" = ko ]; then echo "$1" >&2; else echo "$2" >&2; fi; }

PREFIX='mcp-agent-hub machine v1:'
[ "$#" -eq 0 ] || {
  note "사용: bash machine-id.sh   (인자 없음 — 지문 한 줄을 낸다)" \
    "Usage: bash machine-id.sh   (no arguments — prints one fingerprint line)"
  exit 1
}

# 시험·특수 환경용 덮어쓰기(평소엔 비워 둔다): MACHINE_ID_OS · MACHINE_ID_IOREG · MACHINE_ID_REG · MACHINE_ID_FILES
OS="${MACHINE_ID_OS:-$(uname -s 2>/dev/null || echo unknown)}"
raw=''
shape=''
case "$OS" in
  Darwin)
    shape=uuid
    raw=$(${MACHINE_ID_IOREG:-ioreg} -rd1 -c IOPlatformExpertDevice 2>/dev/null |
      awk -F'"' '/IOPlatformUUID/ { print $4; exit }')
    ;;
  Linux)
    shape=hex32
    for f in ${MACHINE_ID_FILES:-/etc/machine-id /var/lib/dbus/machine-id}; do
      if [ -r "$f" ]; then
        raw=$(tr -d ' \t\r\n' <"$f")
        [ -n "$raw" ] && break
      fi
    done
    ;;
  MINGW* | MSYS* | CYGWIN*)
    shape=uuid
    raw=$(MSYS2_ARG_CONV_EXCL='*' ${MACHINE_ID_REG:-reg} query 'HKLM\SOFTWARE\Microsoft\Cryptography' /v MachineGuid 2>/dev/null |
      awk '/MachineGuid/ { print $NF; exit }' | tr -d '\r')
    ;;
  *)
    note "지원하지 않는 OS: $OS (macOS · Linux · Windows Git Bash)" \
      "Unsupported OS: $OS (macOS · Linux · Windows Git Bash)"
    exit 1
    ;;
esac

# bad_id '<까닭 한국어>' '<까닭 영어>'
bad_id() {
  note "머신 ID 를 못 읽었다($1) — 해시를 내지 않는다. 빈 값의 해시는 다른 기계와 한 머신으로 묶인다." \
    "Could not read the machine ID ($2) — no hash is printed. A hash of an empty value would group different computers into one machine."
  note "샌드박스(ioreg 차단)·컨테이너(/etc/machine-id 없음)에서 돌고 있을 수 있다 — 그 기계의 셸에서 직접 돌린다." \
    "This may be running in a sandbox (ioreg blocked) or a container (no /etc/machine-id) — run it directly in that computer's shell."
  exit 5
}
[ -n "$raw" ] || bad_id "비었음" "empty"
case "$shape" in
  uuid)
    printf '%s' "$raw" | grep -Eq '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' ||
      bad_id "UUID 모양이 아님" "not a UUID"
    ;;
  hex32)
    printf '%s' "$raw" | grep -Eq '^[0-9a-f]{32}$' || bad_id "32자 16진이 아님" "not 32 hex digits"
    ;;
esac

if command -v sha256sum >/dev/null 2>&1; then
  out=$(printf '%s' "$PREFIX$raw" | sha256sum)
elif command -v shasum >/dev/null 2>&1; then
  out=$(printf '%s' "$PREFIX$raw" | shasum -a 256)
else
  note "해시 도구가 없다 — sha256sum 또는 shasum 이 필요하다" \
    "No hash tool — sha256sum or shasum is needed"
  exit 1
fi
hash=${out%% *}
printf '%s' "$hash" | grep -Eq '^[0-9a-f]{64}$' || {
  note "해시 결과가 이상하다: $hash" "Unexpected hash result: $hash"
  exit 1
}
echo "$hash"
}
{ main "$@"; }
