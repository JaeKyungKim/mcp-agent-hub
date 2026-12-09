// Linux 설치 내비게이터(scripts/package/install-hub.sh · 공개 계획 #3452 2단계 · P8 · scripts/build-package.ts navigatorShBytes · writeNavigatorSh)
// 지키는 것: (H) 단계 판정 — sha256 · OS · 다른 도장 폴더 · 다른 폴더의 허브 · 받은 Node 의 sha256 · libatomic · 부팅 띄우기(pm2 startup) · --check 는 로그를 안 쓴다 ·
//   ~/.bashrc 한 줄 · 12-05 실기기(깐 자리의 Node 찾기 · 9 = n 의 sudo 줄 · PATH 중복) · 12-07 실기기(깐 자리를 PATH 의 node 보다 먼저)
//   (U) 판 올리기 (C) 첫 계정 코드 · SSH 터널 글 (G) 지워진 옛 폴더 (L) 글 언어 — 12-07 남은 갈래
//   (D) 두 내비게이터의 검사 코드가 같은 글자 (B) 만들 때 BOM 거절 · 실행 비트 (R) 빈 pm2 목록 + 저장된 목록(dump)의 옛 꾸러미 = 판 올리기(12-08 리뷰 I4)
// ⚠️ Linux 만(시험이 bash · tar · systemd 흉내 — Windows 에선 ⓪ 말고 건너뛴다 → 돌연변이가 "놓침"): WSL 에서 돌린다 — docs/claude/package-linux.md
// ⚠️ 시험은 진짜 pm2 · sudo · apt · nodejs.org · ~/.bashrc · 브라우저를 부르지 않는다(test/package-navigator-sh.test.ts 머리).
// 돌리기 = (WSL) npm run mutate -- package-nav-sh
import type { MutationBundle } from './types';

const SH = 'scripts/package/install-hub.sh';
const T = ['test/package-navigator-sh.test.ts'];

export default {
  about: 'Linux 설치 내비게이터 — sha256 · OS · 다른 폴더 · 받은 Node sha256 · libatomic · 부팅 띄우기 · --check · .bashrc · 판 올리기 · 첫 계정 코드 · 터널 글 · 지워진 옛 폴더 · 글 언어 · 두 내비게이터 같은 검사 코드 · BOM · 실행 비트(Linux 에서)',
  tests: T,
  mutations: [
    // ─── (H) 단계 판정 ───
    {
      id: 'H1',
      name: 'sha256 이 달라도 푼다',
      edits: [{ file: SH, from: 'if [ -z "$SHA_WANT" ] || [ "$SHA_GOT" != "$SHA_WANT" ]; then', to: 'if false; then' }],
      expect: [/^③ /],
    },
    {
      id: 'H2',
      name: '다른 OS 꾸러미도 0 에서 안 막는다',
      edits: [{ file: SH, from: 'if [ "$S_OS" != "linux-$ARCH" ]; then stop 4 0', to: 'if false; then stop 4 0' }],
      expect: [/^③ /],
    },
    {
      id: 'H3',
      name: '같은 이름에 다른 도장 폴더가 있어도 이미 푼 것으로 본다',
      edits: [{ file: SH, from: 'if [ ! -f "$PKG/stamp.json" ] || [ "$(cat "$PKG/stamp.json")" != "$STAMP_TEXT" ]; then', to: 'if false; then' }],
      expect: [/^③ /],
    },
    {
      id: 'H4',
      name: '받은 Node 의 sha256 이 목록과 달라도 푼다',
      edits: [{ file: SH, from: '    if [ "$got" != "$nsha" ]; then rm -rf "$dl"; stop 1 3', to: '    if false; then rm -rf "$dl"; stop 1 3' }],
      expect: [/^② /],
    },
    {
      id: 'H5',
      name: 'libatomic1 을 안 본다(Node 26 공식 판이 안 뜬다)',
      edits: [{ file: SH, from: '  if ! has_libatomic; then', to: '  if false; then' }],
      expect: [/^② /, /^③ /],
    },
    {
      id: 'H6',
      name: '부팅 띄우기를 묻고도 pm2 startup 을 안 돌린다',
      edits: [{ file: SH, from: '    as_root "${STARTUP[@]}"; rc=$?', to: '    rc=0' }],
      expect: [/^① /],
    },
    {
      id: 'H7',
      name: '--check 도 로그를 쓴다',
      edits: [{ file: SH, from: 'if [ "$CHECK" = 0 ]; then LOG="$HERE/install-hub.log";', to: 'if true; then LOG="$HERE/install-hub.log";' }],
      expect: [/^① /],
    },
    {
      id: 'H8',
      name: 'pm2 의 허브가 다른 폴더(꾸러미 아님)여도 판 올리기로 간다',
      edits: [{ file: SH, from: '  if [ "$(jget "$STATE" "owners.$k.sameName")" != true ]; then', to: '  if false; then' }],
      expect: [/^③ /],
    },
    {
      id: 'H9',
      name: '~/.bashrc 에 PATH 한 줄을 묻고도 안 쓴다',
      edits: [{ file: SH, from: '    printf \'\\n%s\\n\' "$rcline" >> "$RC" && say', to: '    true && say' }],
      expect: [/^② /],
    },
    // ─── 12-05 실기기(우분투 22.04 · SSH) ───
    {
      id: 'H10',
      name: '이 스크립트가 깐 자리를 안 본다(SSH 명령 · 에이전트로 다시 돌리면 "Node 가 없다")',
      edits: [{ file: SH, from: 'if [ -n "$OWN_DIR" ] && [ "$OWN_DIR/bin/node" != "$NODE" ]; then node_fits', to: 'if false; then node_fits' }],
      expect: [/^② /],
    },
    // ─── 12-07 실기기(PATH 에 apt Node 24) ───
    {
      id: 'H13',
      name: '길에 node 가 있으면 깐 자리를 안 본다(길의 시스템 Node 를 골라 pm2 를 못 찾는다)',
      edits: [{ file: SH, from: 'if [ -n "$OWN_DIR" ] && [ "$OWN_DIR/bin/node" != "$NODE" ]; then node_fits', to: 'if [ -n "$OWN_DIR" ] && [ -z "$NODE" ]; then node_fits' }],
      expect: [/^② /],
    },
    {
      id: 'H11',
      name: '부팅 띄우기를 안 넣었을 때 남은 일에 sudo 줄이 없다',
      edits: [
        {
          file: SH,
          from: '\'Not added — after a restart run pm2 resurrect by hand\')"; left 9 "$(T "부팅 띄우기 — $startup_line → pm2 save"',
          to: '\'Not added — after a restart run pm2 resurrect by hand\')"; left 9 "$(T "부팅 띄우기"',
        },
      ],
      expect: [/^② /],
    },
    {
      id: 'H12',
      name: 'PATH 맨 앞에 넣을 때 같은 자리를 안 뺀다(부팅 줄 PATH 에 Node 자리가 둘)',
      edits: [{ file: SH, from: '  for d in "${parts[@]}"; do [ "$d" = "$1" ] || out="$out:$d"; done', to: '  for d in "${parts[@]}"; do out="$out:$d"; done' }],
      expect: [/^② /],
    },
    // ─── 12-07 남은 갈래(Windows -guard ⑦ ⑩ · -flow ② ⑫ 와 같은 것) ───
    {
      id: 'U1',
      name: '판 올리기인데 설치기에 --upgrade-from 을 안 넘긴다(설치기가 다른 폴더의 앱으로 거절)',
      edits: [{ file: SH, from: '[ "$MODE" = upgrade ] && IA+=(--upgrade-from "$OLD_DIR")', to: 'true' }],
      expect: [/^① /],
    },
    {
      id: 'U2',
      name: '판 올리기 물음의 기본값이 N(Enter 만 누르면 아무것도 안 하고 5)',
      edits: [{ file: SH, from: 'backup are kept)\')" 1; then', to: 'backup are kept)\')" 0; then' }],
      expect: [/^① /],
    },
    {
      id: 'C1',
      name: '첫 계정 · 첫 기기 코드를 로그 파일에도 쓴다',
      edits: [{ file: SH, from: '  local big; big=$(printf \'%s\' "$2"', to: '  log "$2"; local big; big=$(printf \'%s\' "$2"' }],
      expect: [/^④ /],
    },
    {
      id: 'C2',
      name: '--yes(화면 없음)면 화면 없는 PC 의 SSH 터널 글이 없다',
      edits: [{ file: SH, from: '  say "     $TUNNEL"\n  left 12', to: '  left 12' }],
      expect: [/^④ /],
    },
    {
      id: 'C3',
      name: '브라우저를 못 열어도 SSH 터널 글이 없다',
      edits: [{ file: SH, from: '  if ! open_url "$SETUP_URL"; then say "     $TUNNEL"; fi', to: '  open_url "$SETUP_URL" || true' }],
      expect: [/^④ /],
    },
    {
      id: 'C4',
      name: '터널의 그 PC 쪽 포트 = 허브 포트 그대로(그 PC 에도 허브가 있으면 겹친다 · 12-05 실기기)',
      edits: [{ file: SH, from: 'LP=$(( API < 55536 ? API + 10000 : API - 10000 ))', to: 'LP=$API' }],
      expect: [/^④ /],
    },
    {
      id: 'G1',
      name: '옛 꾸러미 폴더가 지워졌어도 "다른 폴더의 허브" 로 안내한다(옛 앱 내리기 · 다시 돌릴 줄 없음)',
      edits: [{ file: SH, from: '    if [ "$(jget "$STATE" "owners.$k.pkgLike")" = true ] && [ "$(jget "$STATE" "owners.$k.pkg")" != true ]; then', to: '    if false; then' }],
      expect: [/^⑤ /],
    },
    {
      id: 'G2',
      name: '다시 돌릴 줄에 pm2 가 쥔 지난 자리(자료 · 키 · 로그)를 빼먹는다',
      edits: [{ file: SH, from: 'PORT_MCP:--port-mcp PORT_API:--port-api PORT_UI:--port-ui HUB_DATA_DIR:--data HUB_KEYS_DIR:--keys LOG_DIR:--logs; do', to: 'PORT_MCP:--port-mcp PORT_API:--port-api PORT_UI:--port-ui; do' }],
      expect: [/^⑤ /],
    },
    {
      id: 'G3',
      name: '폴더째 없어도 "도장이 없다" 로 안내한다',
      edits: [{ file: SH, from: 'if [ "$(jget "$STATE" "owners.$k.gone")" = true ]; then why=', to: 'if false; then why=' }],
      expect: [/^⑤ /],
    },
    {
      id: 'L1',
      name: '고른 글 언어를 설치기 · 설정 스크립트에 넘기지 않는다(셸의 HUB_SCRIPT_LANG 이 남는다)',
      edits: [{ file: SH, from: 'export HUB_SCRIPT_LANG=$L', to: ': # export HUB_SCRIPT_LANG 빠짐' }],
      expect: [/^⑥ /],
    },
    {
      id: 'L2',
      name: '셸의 HUB_SCRIPT_LANG 이 --lang 보다 먼저',
      edits: [
        {
          file: SH,
          from: 'if [ -n "$LANG_ARG" ]; then L=$(lower "$LANG_ARG")\nelif [ "$envl" = ko ] || [ "$envl" = en ]; then L=$envl',
          to: 'if [ "$envl" = ko ] || [ "$envl" = en ]; then L=$envl\nelif [ -n "$LANG_ARG" ]; then L=$(lower "$LANG_ARG")',
        },
      ],
      expect: [/^⑥ /],
    },
    {
      id: 'L3',
      name: '판 올리기 때 pm2 dump 가 가리키는 옛 꾸러미 .env 의 언어를 안 본다(로케일로 · 12-07 실기기 = 영어로 나왔다)',
      edits: [{ file: SH, from: '  [ -f "$dump" ] || return 0', to: '  return 0' }],
      expect: [/^⑥ /],
    },
    {
      id: 'L4',
      name: '다시 돌리기 때 이 폴더 꾸러미 .env 의 언어를 안 본다',
      edits: [{ file: SH, from: '  if [ -n "$name" ]; then v=$(env_lang "${INTO:-$HERE}/$name"); case "$v" in ko|en) printf \'%s\' "$v"; return 0 ;; esac; fi', to: '  : # 이 폴더 안 봄' }],
      expect: [/^⑥ /],
    },
    // ─── (D) 두 내비게이터의 검사 코드 ───
    {
      id: 'D1',
      name: 'Linux 내비게이터의 검사 코드만 바뀐다(Windows 와 다른 판정)',
      edits: [{ file: SH, from: "const KEEP = I.OURS.concat(['HUB_TLS_DIR', 'DB_PATH']);", to: "const KEEP = I.OURS.concat(['HUB_TLS_DIR']);" }],
      expect: [/^⓪ /],
    },
    // ─── (B) 만들 때 ───
    {
      id: 'B1',
      name: 'BOM 이 붙은 내비게이터를 그대로 낸다(#! 줄이 깨진다)',
      edits: [{ file: 'scripts/build-package.ts', from: '  if (src[0] === 0xef && src[1] === 0xbb && src[2] === 0xbf) throw new Error(`${NAVIGATOR_SH} 에 UTF-8 BOM 이 있다', to: '  if (src.length < 0) throw new Error(`${NAVIGATOR_SH} 에 UTF-8 BOM 이 있다' }],
      expect: [/^⓪ /],
    },
    {
      id: 'B2',
      name: '만든 Linux 내비게이터에 실행 비트가 없다',
      edits: [
        { file: 'scripts/build-package.ts', from: '{ mode: 0o755 });\n  chmodSync(to, 0o755);', to: '{ mode: 0o644 });\n  chmodSync(to, 0o644);' },
      ],
      expect: [/^⓪ /],
    },
    // ─── (R) 12-08 리뷰 I4 ───
    {
      id: 'R1',
      name: '저장된 pm2 목록(dump)을 안 본다(빈 목록 = 새 설치)',
      edits: [{ file: SH, from: '[ "$(jget "$STATE" saved.pkg)" = true ]', to: '[ "$(jget "$STATE" saved.pkg)" = never ]' }],
      expect: [/^⑦ pm2 목록이 비었는데/],
    },
    // ─── (A) 서버 인증서 ↔ 이 PC 의 주소(허브가 잰 /health.tls_san · 12-08 실기기 · Windows package-nav A 와 같은 갈래) ───
    {
      id: 'A1',
      name: '/health 의 tls_san 을 안 읽는다',
      edits: [{ file: SH, from: 'version: j.version, san: j.tls_san || null });', to: 'version: j.version, san: null });' }],
      expect: [/^⑧ /],
    },
    {
      id: 'A2',
      name: 'SAN 에 없어도 14 를 ⚠️ 로 안 둔다(남은 일 없음)',
      edits: [{ file: SH, from: '      left 14 "$(T "인증서에 이 PC 의 주소 $SAN_AT 넣기', to: '      : "$(T "인증서에 이 PC 의 주소 $SAN_AT 넣기' }],
      expect: [/^⑧ /],
    },
    {
      id: 'A3',
      name: '허브가 잰 주소가 SAN 에 없어도 SAN 의 첫 주소로 붙는 줄(12-08 = 옛 주소 줄)',
      edits: [{ file: SH, from: '    elif [ -z "$SAN_AT" ]; then IPS=', to: '    else IPS=' }],
      expect: [/^⑧ /],
    },
    {
      id: 'A4',
      name: '붙는 줄 주소 = SAN 의 첫 주소(허브가 잰 이 PC 의 주소를 안 쓴다)',
      edits: [{ file: SH, from: '    if [ -n "$SAN_AT" ] && [ "$SAN_IN" = true ]; then ip=$SAN_AT\n    elif [ -z "$SAN_AT" ]; then', to: '    if true; then' }],
      expect: [/^⑧ /],
    },
  ],
} satisfies MutationBundle;
