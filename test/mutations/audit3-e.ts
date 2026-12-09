// 3차 코드 점검 묶음 E "운영 스크립트"(리포트 #2211 13 절 · 11-12) — 고친 자리를 하나씩 되돌린다.
//   D = scripts/deploy-live.sh(중-4 진행 표 · 멈춘 허브 · /health · 잠금 / 03 절 실행 폴더 설정 · 원장 / 중-6 HUB_TOKEN · pm2 자리 · ecosystem 대조 /
//       11-26 DU = 대시보드 운영 서버가 뜰 때만 읽는 파일이 바뀌면 경고 한 줄 — ADR-005 D8 · 시험 ⑬ · `--only DU1,DU2,DU3,DU4,DU5` 로 따로 돌릴 수 있다)
//       — test/deploy-live.test.ts(임시 폴더의 가짜 저장소 · 실행 폴더 · pm2 · 허브로 진짜 돈다 · 한 번에 약 2분)
//   H = scripts/hub-env.cjs(pm2 가 허브에 줄 설정 · data-dir.ts 와 같은 규칙) · G = ecosystem.config.js 머리의 실행 폴더 가드 — test/hub-env.test.ts
//   I = init.sh(중-7 DB 자리 = .env › 셸 · 셸과 다르면 3 · pm2 포트도 본다 · --create) — test/init-sh.test.ts
//   A = scripts/apply-sql.ts(--create 때만 새 DB) — test/apply-sql-create.test.ts · B = scripts/backup-db.ts(원본 = DB_PATH …) — test/backup-db.test.ts
//   W = scripts/hub-base.ts(https 먼저) · bench-endpoints(2xx) · verify 둘(기본 주소) — test/hub-base.test.ts
// 돌리기 = npm run mutate -- audit3-e (D 묶음이 길다 — 배경으로 · 도는 동안 그 파일을 고치지 않는다)
import type { MutationBundle } from './types';

const DEPLOY = 'scripts/deploy-live.sh';
const HENV = 'scripts/hub-env.cjs';
const ECO = 'ecosystem.config.js';
const INIT = 'init.sh';
const APPLY = 'scripts/apply-sql.ts';
const BACKUP = 'scripts/backup-db.ts';
const HBASE = 'scripts/hub-base.ts';
const BENCH = 'scripts/bench-endpoints.ts';

const T_DEPLOY = ['test/deploy-live.test.ts'];
const T_HENV = ['test/hub-env.test.ts'];
const T_INIT = ['test/init-sh.test.ts'];
const T_APPLY = ['test/apply-sql-create.test.ts'];
const T_BACKUP = ['test/backup-db.test.ts'];
const T_HBASE = ['test/hub-base.test.ts'];

export default {
  about:
    '3차 점검 묶음 E — 배포 다시 돌리기(진행 표 · 멈춘 허브 · /health · 잠금) · 실행 폴더 설정(포트 · 인증서 · DB · HUB_TOKEN · pm2 자리 · ecosystem 대조 · 원장) · init.sh DB 자리 · apply-sql --create · 백업 원본 · https 먼저 · bench 2xx',
  tests: T_DEPLOY,
  mutations: [
    // ── D: deploy-live.sh — 다시 돌리기(중-4) ──
    {
      id: 'D1',
      name: '진행 표를 안 쓴다 — 실패한 배포를 다시 돌리면 바뀐 것 없음(UI 빌드 · 진행 표 없음)',
      edits: [
        {
          file: DEPLOY,
          from: 'mark_state # 여기서부터 실패하면 진행 표가 남는다',
          to: ': # 여기서부터 실패하면 진행 표가 남는다',
        },
      ],
      expect: [/^① 재기동이 실패/],
    },
    {
      id: 'D2',
      name: '진행 표를 읽지 않는다 — 바탕이 늘 실행 폴더 HEAD(옛 동작)',
      edits: [{ file: DEPLOY, from: '    BASE="$S_FULL"\n', to: '    :\n' }],
      expect: [/^① 재기동이 실패/, /^② UI 빌드만/],
    },
    {
      id: 'D3',
      name: '끝까지 가도 진행 표를 안 지운다',
      edits: [{ file: DEPLOY, from: 'rm -f "$STATE" # 끝까지 왔다', to: ': # 끝까지 왔다' }],
      expect: [/^① 재기동이 실패/],
    },
    {
      id: 'D4',
      name: '예행 기동 실패로 되돌려도 진행 표를 시작 때로 안 돌린다',
      edits: [
        {
          file: DEPLOY,
          from: '  restore_state # 이번 배포는 아무것도 안 바꿨다',
          to: '  : # 이번 배포는 아무것도 안 바꿨다',
        },
      ],
      expect: [/^⑫ /],
    },
    {
      id: 'D5',
      name: '멈춘 허브(pm2 stopped · errored)를 재기동이 필요한 것으로 안 본다',
      edits: [
        {
          file: DEPLOY,
          from: '    case "$PM2_STATUS" in online | launching) ;; *) HUB_STOPPED=1 ;; esac',
          to: '    :',
        },
      ],
      expect: [/^③ 멈춘 허브\(pm2/],
    },
    {
      id: 'D6',
      name: 'pid 0 을 멈춘 허브로 안 다룬다 — 끌 것을 찾다 4(옛 동작)',
      edits: [{ file: DEPLOY, from: '  if [ "$OLD_PID" = 0 ]; then', to: '  if false; then' }],
      expect: [/^③ 멈춘 허브\(pm2/],
    },
    {
      id: 'D7',
      name: '/health 의 commit 을 안 본다 — 실행 폴더 HEAD 가 목표면 옛 코드가 돌아도 완료',
      edits: [
        {
          file: DEPLOY,
          from: '  RUNNING=$(health 2 | grep -o \'"commit":"[0-9a-f]*"\' | head -n 1 | cut -d\'"\' -f4)',
          to: "  RUNNING=''",
        },
      ],
      expect: [/^④ \/health/, /^② UI 빌드만/],
    },
    {
      id: 'D8',
      name: '/health 가 목표가 아니면 코드가 같아도 재기동(문서만 바뀐 배포마다 세션이 끊긴다)',
      edits: [
        {
          file: DEPLOY,
          from: '    elif [ "$RUNNING_FULL" != "$FULL" ] && ! git diff --quiet "$RUNNING_FULL" "$FULL" -- src start-server.js package.json package-lock.json "$NOT_CODE"; then',
          to: '    elif [ "$RUNNING_FULL" != "$FULL" ]; then',
        },
      ],
      expect: [/^⑤ 문서만/],
    },
    {
      id: 'D9',
      name: '허브가 이미 목표를 돌려도 진행 표 때문에 다시 재기동',
      edits: [{ file: DEPLOY, from: '      NEED_RESTART=0\n', to: '' }],
      expect: [/^② UI 빌드만/],
    },
    {
      id: 'D10',
      name: '배포 잠금 없음 — 다른 배포가 돌아도 겹쳐 돈다',
      edits: [
        { file: DEPLOY, from: 'if ! mkdir "$LOCK" 2> /dev/null; then', to: 'if false; then' },
      ],
      expect: [/^⑥ 살아 있는/],
    },
    {
      id: 'D11',
      name: '살아 있는 pid 의 잠금도 넘겨받는다',
      edits: [
        {
          file: DEPLOY,
          from: '  if [ -n "$LOCK_PID" ] && kill -0 "$LOCK_PID" 2> /dev/null; then',
          to: '  if false; then',
        },
      ],
      expect: [/^⑥ 살아 있는/],
    },
    {
      id: 'D12',
      name: '끝나도 잠금을 안 지운다',
      edits: [{ file: DEPLOY, from: 'trap \'rm -rf "$LOCK"\' EXIT', to: "trap ':' EXIT" }],
      expect: [/^⑥ 살아 있는/],
    },
    {
      id: 'D13',
      name: '--migrated 인데 라이브 DB 원장을 안 본다(옛 동작)',
      edits: [{ file: DEPLOY, from: 'if [ -n "$NEWSQL" ]; then\n', to: 'if false; then\n' }],
      expect: [/^⑦ --migrated/],
    },
    {
      id: 'D14',
      name: '실행 폴더 .env 의 HUB_TOKEN 값을 안 본다',
      edits: [
        {
          file: DEPLOY,
          from: 'if [ "$(live_env HUB_TOKEN)" != unset ]; then',
          to: 'if false; then',
        },
      ],
      expect: [/^⑧ 실행 폴더/],
    },
    {
      id: 'D15',
      name: 'pm2 의 mcp-hub 가 실행 폴더가 아닌 곳을 띄워도 잇는다',
      edits: [
        { file: DEPLOY, from: '    if [ "$PM2_WHERE" != here ]; then', to: '    if false; then' },
      ],
      expect: [/^⑨ pm2/],
    },
    {
      id: 'D16',
      name: 'pm2 의 mcp-hub env 에 HUB_TOKEN 이 실려도 잇는다',
      edits: [
        {
          file: DEPLOY,
          from: '    if [ "$PM2_TOKEN" != notoken ]; then',
          to: '    if false; then',
        },
      ],
      expect: [/^⑨ pm2/],
    },
    {
      id: 'D17',
      name: 'ecosystem 이 바뀌면 늘 3(옛 동작 — 주석 · 가드만 바뀐 판도 손 절차)',
      edits: [{ file: DEPLOY, from: '  if eco_same; then', to: '  if false; then' }],
      expect: [/^⑩ ecosystem/],
    },
    {
      id: 'D18',
      name: 'ecosystem 대조가 늘 같다고 본다 — pm2 값이 바뀌어도 잇는다',
      edits: [
        { file: DEPLOY, from: '  [ "$rc" = 0 ] && [ -n "$a" ] && [ "$a" = "$b" ]', to: '  true' },
      ],
      expect: [/^⑩ ecosystem/],
    },
    {
      id: 'D19',
      name: 'REST 포트를 실행 폴더 설정에서 안 읽는다(MCP 포트를 씀)',
      edits: [
        {
          file: DEPLOY,
          from: 'PORT_API=$(live_env PORT_API)',
          to: 'PORT_API=$(live_env PORT_MCP)',
        },
      ],
      expect: [/^⑪ /],
    },
    {
      id: 'D20',
      name: '백업에 실행 폴더 DB 를 안 준다(./hub.db 를 백업)',
      edits: [
        {
          file: DEPLOY,
          from: '  DB_PATH="$LIVE_DB" npx tsx scripts/backup-db.ts',
          to: '  npx tsx scripts/backup-db.ts',
        },
      ],
      expect: [/^⑪ /],
    },
    {
      id: 'D21',
      name: '백업 이름이 이미 있어도 그대로 — 실패한 배포를 다시 돌리면 백업에서 멈춘다',
      edits: [{ file: DEPLOY, from: 'if [ -e "$REPO/$BACKUP" ]; then', to: 'if false; then' }],
      expect: [/^① 재기동이 실패/],
    },
    {
      id: 'D22',
      name: '쥔 잠금 확인에 실행 폴더 설정의 인증서 자리를 안 준다',
      edits: [
        {
          file: DEPLOY,
          from: 'HELD_LOCKS_PORT="$PORT_API" HUB_TLS_DIR="$TLS_DIR" bash',
          to: 'HELD_LOCKS_PORT="$PORT_API" bash',
        },
      ],
      expect: [/^⑪ /],
    },
    // ── H: scripts/hub-env.cjs ──
    {
      id: 'H1',
      name: '--shell 이 셸 env 를 안 깐다',
      edits: [
        {
          file: HENV,
          from: 'const env = shell ? { ...process.env, ...own } : { ...own };',
          to: 'const env = { ...own };',
        },
      ],
      tests: T_HENV,
      expect: [/^② --shell/],
    },
    {
      id: 'H2',
      name: '셸 env 가 .env(앱 env)를 이긴다 — pm2 와 거꾸로',
      edits: [
        {
          file: HENV,
          from: 'const env = shell ? { ...process.env, ...own } : { ...own };',
          to: 'const env = shell ? { ...own, ...process.env } : { ...own };',
        },
      ],
      tests: T_HENV,
      expect: [/^② --shell/],
    },
    {
      id: 'H3',
      name: 'HUB_DATA_DIR 가 있으면 DB_PATH 를 안 본다',
      edits: [
        {
          file: HENV,
          from: '  if (e.DB_PATH) return',
          to: '  if (e.DB_PATH && !dataOf(e)) return',
        },
      ],
      tests: T_HENV,
      expect: [/^① 자리 규칙/],
    },
    {
      id: 'H4',
      name: 'HUB_DATA_DIR 를 다듬지 않는다(공백만이어도 자리로 봄)',
      edits: [
        {
          file: HENV,
          from: "  const d = String(e.HUB_DATA_DIR || '').trim();",
          to: "  const d = String(e.HUB_DATA_DIR || '');",
        },
      ],
      tests: T_HENV,
      expect: [/^① 자리 규칙/],
    },
    {
      id: 'H5',
      name: '인증서 옛 자리가 허브 폴더 옆이 아니라 안',
      edits: [
        {
          file: HENV,
          from: "path.join(path.dirname(cwd), 'mcphub-tls')",
          to: "path.join(cwd, 'mcphub-tls')",
        },
      ],
      tests: T_HENV,
      expect: [/^① 자리 규칙/, /^⑥ 이 저장소/],
    },
    {
      id: 'H6',
      name: 'HUB_TLS_DIR 덮기를 안 본다',
      edits: [
        {
          file: HENV,
          from: 'const tls = tlsOver ? path.resolve(tlsOver) : data ?',
          to: 'const tls = data ?',
        },
      ],
      tests: T_HENV,
      expect: [/^① 자리 규칙/],
    },
    {
      id: 'H7',
      name: 'HUB_TOKEN 공백만이어도 set',
      edits: [
        {
          file: HENV,
          from: "String(env.HUB_TOKEN || '').trim() || tokenInDotEnv() ? 'set' : 'unset'",
          to: "String(env.HUB_TOKEN || '') || tokenInDotEnv() ? 'set' : 'unset'",
        },
      ],
      tests: T_HENV,
      expect: [/^③ HUB_TOKEN/],
    },
    {
      id: 'H8',
      name: '--apps 가 앱 설정을 그대로 낸다(비밀 값이 출력에)',
      edits: [
        {
          file: HENV,
          from: "console.log(crypto.createHash('sha256').update(JSON.stringify(conf)).digest('hex'));",
          to: 'console.log(JSON.stringify(conf));',
        },
      ],
      tests: T_HENV,
      expect: [/^③ HUB_TOKEN/],
    },
    {
      id: 'H9',
      name: '포트를 셸이 .env 보다 먼저 정한다',
      edits: [
        {
          file: HENV,
          from: 'String(own[k] || (shell && process.env[k]) || dflt)',
          to: 'String((shell && process.env[k]) || own[k] || dflt)',
        },
      ],
      tests: T_HENV,
      expect: [/^② --shell/],
    },
    {
      id: 'H10',
      name: '허브 cwd 를 ecosystem 파일 자리로 본다(앱 cwd · 부른 자리를 무시)',
      edits: [
        {
          file: HENV,
          from: "const cwd = path.resolve(process.cwd(), hub.cwd || '.');",
          to: 'const cwd = path.dirname(eco);',
        },
      ],
      tests: T_HENV,
      expect: [/^② --shell/],
    },
    // ── G: ecosystem.config.js 실행 폴더 가드(중-6) ──
    {
      id: 'G1',
      name: 'pm2 가 아닌 읽기(init.sh · 예행 기동 · 배포)도 던진다',
      edits: [
        {
          file: ECO,
          from: '  if (!/[\\\\/]pm2[\\\\/](bin|lib)[\\\\/]/i.test(loader)) return; // pm2 가 읽는 때만\n',
          to: '',
        },
      ],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    {
      id: 'G2',
      name: '가드가 던지지 않는다 — 개발 폴더 ecosystem 으로 pm2 start 가 라이브를 다시 띄운다',
      edits: [{ file: ECO, from: '  throw new Error(\n', to: '  void (\n' }],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    {
      id: 'G3',
      name: '실행 폴더 자신도 던진다(손 절차의 pm2 start 가 막힌다)',
      edits: [
        { file: ECO, from: ' || same(live, __dirname)) return;', to: ') return;' },
      ],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    {
      id: 'G3b',
      name: '견주기 전에 실제 자리로 안 푼다 — 8.3 짧은 이름으로 읽힌 본체를 다른 폴더로 본다(12-02 CI 러너)',
      edits: [{ file: ECO, from: '      return fs.realpathSync.native(p);', to: '      return path.resolve(p);' }],
      tests: T_HENV,
      expect: [/^⑤-c 8\.3/],
    },
    {
      id: 'G4',
      name: '옆 mcphub-live 가 이 저장소의 worktree 가 아니어도 배포 구조로 본다',
      edits: [
        {
          file: ECO,
          from: 'if (!liveCommon || !same(liveCommon, common) ||',
          to: 'if (!liveCommon ||',
        },
      ],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    {
      id: 'G5',
      name: 'MCPHUB_LIVE_DIR 를 안 따른다(배포 스크립트와 갈린다)',
      edits: [
        {
          file: ECO,
          from: 'path.resolve(process.env.MCPHUB_LIVE_DIR || path.join(',
          to: 'path.resolve(path.join(',
        },
      ],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    {
      id: 'G6',
      name: 'worktree 의 .git 파일을 못 읽는다 — 실행 폴더를 못 알아봐 가드가 안 선다',
      edits: [
        {
          file: ECO,
          from: "      return wt && path.basename(path.dirname(wt)) === 'worktrees' ? path.dirname(path.dirname(wt)) : null;",
          to: '      return null;',
        },
      ],
      tests: T_HENV,
      expect: [/^⑤ pm2 가 읽으면/],
    },
    // ── I: init.sh(중-7) ──
    {
      id: 'I1',
      name: 'DB 자리를 셸 env 만으로(옛 동작) — .env 의 HUB_DATA_DIR · DB_PATH 를 모른다',
      edits: [{ file: INIT, from: 'DB=$(hub_env DB)\n', to: 'DB=$(hub_env DB_SHELL)\n' }],
      tests: T_INIT,
      expect: [/^⑩-a /, /^⑩-e /],
    },
    {
      id: 'I2',
      name: '셸과 .env 의 DB 자리가 달라도 멈추지 않는다',
      edits: [
        {
          file: INIT,
          from: 'if [ -n "$(hub_env SHELL_DB_SET)" ] && ! same_place "$(hub_env DB_SHELL)" "$DB"; then',
          to: 'if false; then',
        },
      ],
      tests: T_INIT,
      expect: [/^⑩-b /],
    },
    {
      id: 'I3',
      name: '③ 초기화의 "허브가 떠 있나"가 셸 포트만 본다(pm2 포트 빠짐)',
      edits: [
        {
          file: INIT,
          from: '      for p in "$PORT_MCP" "$PORT_API" "$P_MCP" "$P_API"; do',
          to: '      for p in "$PORT_MCP" "$PORT_API"; do',
        },
      ],
      tests: T_INIT,
      expect: [/^⑩-d /],
    },
    {
      id: 'I4',
      name: '빠진 drizzle 넣기의 "허브가 떠 있나"가 셸 포트만 본다',
      edits: [
        {
          file: INIT,
          from: '  if any_busy "$PORT_MCP" "$PORT_API" "$P_MCP" "$P_API"; then',
          to: '  if any_busy "$PORT_MCP" "$PORT_API"; then',
        },
      ],
      tests: T_INIT,
      expect: [/^⑨ ③ 허브가 떠 있거나/],
    },
    {
      id: 'I5',
      name: '③ 이 새 DB 에 --create 를 안 준다(apply-sql 이 거절)',
      edits: [
        {
          file: INIT,
          from: 'scripts/apply-sql.ts --create "${SQLS[@]}"',
          to: 'scripts/apply-sql.ts "${SQLS[@]}"',
        },
      ],
      tests: T_INIT,
      expect: [/^② 만든 DB 의 스키마/],
    },
    {
      id: 'I6',
      name: '앞에서 띄우는 명령에 .env 의 DB_PATH 를 안 싣는다(허브는 .env 를 안 읽는다)',
      edits: [{ file: INIT, from: '  [ "$DB_FROM" = DB_PATH ] && pre="DB_PATH=$DB "', to: '  :' }],
      tests: T_INIT,
      expect: [/^⑩-e /],
    },
    // ── A: apply-sql.ts ──
    {
      id: 'A1',
      name: '없는 DB 를 새로 만든다(옛 동작)',
      edits: [
        { file: APPLY, from: 'if (!create && !existsSync(dbPath)) {', to: 'if (false) {' },
        {
          file: APPLY,
          from: 'const db = openSqlite(dbPath, { fileMustExist: !create });',
          to: 'const db = openSqlite(dbPath);',
        },
      ],
      tests: T_APPLY,
      expect: [/^① 없는 DB/],
    },
    {
      id: 'A2',
      name: '--create 를 안 읽는다(init.sh 가 새 DB 를 못 만든다)',
      edits: [
        {
          file: APPLY,
          from: "const create = args.includes('--create');",
          to: 'const create = false;',
        },
      ],
      tests: T_APPLY,
      expect: [/^② --create/],
    },
    // ── B: backup-db.ts ──
    {
      id: 'B1',
      name: '원본을 ./hub.db 글자로(DB_PATH · HUB_DATA_DIR 무시 — 옛 동작)',
      edits: [{ file: BACKUP, from: 'const SRC = hubDbPath();', to: "const SRC = 'hub.db';" }],
      tests: T_BACKUP,
      expect: [/^⑤ 원본 = DB_PATH/],
    },
    {
      id: 'B2',
      name: '원본이 없을 때 까닭 없이 예외로 끝난다',
      edits: [{ file: BACKUP, from: 'if (!existsSync(SRC)) {', to: 'if (false) {' }],
      tests: T_BACKUP,
      expect: [/^⑤ 원본 = DB_PATH/],
    },
    // ── W: https 먼저 · bench 2xx ──
    {
      id: 'W1',
      name: 'https 가 안 되면 무엇이든 http 로 내려간다(인증서 실패 · 연결 거부도 — 426 을 잰다)',
      edits: [{ file: HBASE, from: '    if (NOT_TLS.has(code)) return', to: '    return' }],
      tests: T_HBASE,
      expect: [/^③ CA 가 허브 인증서와/],
    },
    {
      id: 'W2',
      name: '허브 CA 를 믿게 하지 않는다',
      edits: [
        {
          file: HBASE,
          from: "    tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(pem, 'utf8')]);",
          to: '    void readFileSync;',
        },
      ],
      tests: T_HBASE,
      expect: [/^① HTTPS 이중 포트 허브/],
    },
    {
      id: 'W3',
      name: 'CA 가 있어도 http(옛 기본)',
      edits: [
        {
          file: HBASE,
          from: "  if (!ca) return { scheme: 'http', why: '허브 CA 없음(평문 허브)' };",
          to: "  return { scheme: 'http', why: '허브 CA 없음(평문 허브)' };",
        },
      ],
      tests: T_HBASE,
      expect: [/^① HTTPS 이중 포트 허브/],
    },
    {
      id: 'W4',
      name: 'bench 가 상태를 안 본다 — 426 의 지연을 잰다(옛 동작)',
      edits: [{ file: BENCH, from: '    if (!accept(r.status)) {', to: '    if (false) {' }],
      tests: T_HBASE,
      expect: [/^⑦ 426 만/, /^⑦-b /],
    },
    {
      id: 'W5',
      name: 'bench 가 2xx 아닌 응답이 있어도 0 으로 끝난다',
      edits: [{ file: BENCH, from: '  if (notOk.size) {', to: '  if (false) {' }],
      tests: T_HBASE,
      expect: [/^⑦-b /],
    },
    {
      id: 'W6',
      name: 'bench 가 조건부 GET 의 304 를 실패로 센다',
      edits: [{ file: BENCH, from: '(st) => st === 304 || is2xx(st)', to: 'is2xx' }],
      tests: T_HBASE,
      expect: [/^⑦-c /],
    },
    {
      id: 'W7',
      name: 'verify-live-reports 기본 주소를 글자 http 로(옛 동작)',
      edits: [
        {
          file: 'scripts/verify-live-reports.ts',
          from: '    REST = await hubBase(DEFAULT_PORT_API, process.env.REST_URL);',
          to: "    REST = process.env.REST_URL ?? 'http://localhost:4001';",
        },
      ],
      tests: T_HBASE,
      expect: [/^⑧ 운영 검증 스크립트/],
    },
    // ── DU — 대시보드 운영 서버 파일 경고(11-26 · ADR-005 D8 · 시험 ⑬) ──
    {
      id: 'DU1',
      name: '서버 파일이 바뀌어도 경고하지 않는다(줄을 지움)',
      edits: [
        {
          file: DEPLOY,
          from: '      echo "⚠️ hub-ui 가 뜰 때만 읽는 파일 ${UI_N}개가 바뀌었다($UI_NAMES) — 배포는 UI 만 빌드하고',
          to: '      : "⚠️ hub-ui 가 뜰 때만 읽는 파일 ${UI_N}개가 바뀌었다($UI_NAMES) — 배포는 UI 만 빌드하고',
        },
      ],
      expect: [/^⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄/],
    },
    {
      id: 'DU2',
      name: '바탕의 목록만 본다(목록이 처음 생긴 배포 · 새로 더한 파일을 놓친다)',
      edits: [{ file: DEPLOY, from: '{ git show "$FULL:$UI_FILES_LIST" 2> /dev/null || git show "$BASE:$UI_FILES_LIST" 2> /dev/null; }', to: '{ git show "$BASE:$UI_FILES_LIST" 2> /dev/null; }' }],
      expect: [/^⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄/],
    },
    {
      id: 'DU3',
      name: '목표의 목록만 본다(목표에 목록이 없으면 — 되돌리기 — 조용)',
      edits: [{ file: DEPLOY, from: '{ git show "$FULL:$UI_FILES_LIST" 2> /dev/null || git show "$BASE:$UI_FILES_LIST" 2> /dev/null; }', to: '{ git show "$FULL:$UI_FILES_LIST" 2> /dev/null; }' }],
      expect: [/^⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄/],
    },
    {
      id: 'DU4',
      name: 'hub-ui 의존성 배포(배포가 hub-ui 를 다시 띄운다)에도 손 절차 경고',
      edits: [{ file: DEPLOY, from: '    if [ "$UI_DEPS" = 1 ]; then\n      echo "hub-ui 가 뜰 때만', to: '    if [ "$UI_DEPS" = 9 ]; then\n      echo "hub-ui 가 뜰 때만' }],
      expect: [/^⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄/],
    },
    {
      id: 'DU5',
      name: '바뀐 파일을 모두 늘어놓는다(셋 + 외 N 을 잃음 — 줄이 끝없이 길어진다)',
      edits: [{ file: DEPLOY, from: '    UI_NAMES=$(printf \'%s\\n\' "$UI_CHANGED" | head -n 3 |', to: '    UI_NAMES=$(printf \'%s\\n\' "$UI_CHANGED" | head -n 99 |' }],
      expect: [/^⑬ 뜰 때만 읽는 파일이 바뀌면 경고 한 줄/],
    },
    // ─── 12-07 배포 게이트(백로그 §07) — pm2 데몬이 없으면 pm2 를 부르기 전에 멈춘다 · `--only DP1,DP2` ───
    {
      id: 'DP1',
      name: 'pm2 데몬을 안 본다(없어도 pm2 jlist 가 이 셸에 데몬을 새로 띄운다 — 12-05 약 2시간)',
      edits: [{ file: DEPLOY, from: '    PM2_DAEMONS=$(pm2_daemon_count)', to: '    PM2_DAEMONS=1' }],
      expect: [/^⑭ pm2 데몬이 없으면/],
    },
    {
      id: 'DP2',
      name: '데몬을 확인하지 못하면(PowerShell 없음 · 오류) 배포를 막는다',
      edits: [{ file: DEPLOY, from: '      \'\' | *[!0-9]*) echo "⚠️ pm2 데몬을 확인하지 못했다(PowerShell) — 잇는다" ;;', to: "      '' | *[!0-9]*) exit 1 ;;" }],
      expect: [/^⑭ pm2 데몬이 없으면/],
    },
    {
      id: 'W8',
      name: 'verify-search-deployed 의 MCP 기본 주소를 글자 http 로(옛 동작)',
      edits: [
        {
          file: 'scripts/verify-search-deployed.ts',
          from: "    MCP = await hubBase(DEFAULT_PORT_MCP, process.env.PROBE_MCP || undefined, '/mcp');",
          to: "    MCP = process.env.PROBE_MCP || 'http://127.0.0.1:4000/mcp';",
        },
      ],
      tests: T_HBASE,
      expect: [/^⑧ 운영 검증 스크립트/],
    },
    {
      id: 'W9',
      name: 'bench 의 REST 기본 주소를 글자 http 로(옛 동작)',
      edits: [
        {
          file: BENCH,
          from: '    REST = await hubBase(DEFAULT_PORT_API, process.env.BENCH_REST);',
          to: "    REST = process.env.BENCH_REST || 'http://127.0.0.1:4001';",
        },
      ],
      tests: T_HBASE,
      expect: [/^⑧ 운영 검증 스크립트/],
    },
  ],
} satisfies MutationBundle;
