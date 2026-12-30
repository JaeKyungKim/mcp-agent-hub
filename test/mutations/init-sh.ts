// init.sh — 새로 받은 소스 준비(10-29 소유자 "단계마다 (Y/n) · DB 는 복사하지 말고 표를 새로 만든다")
// 지키는 것: n 이면 그 단계를 안 한다 · 엔터 = Y · drizzle/*.sql 전부(apply-sql 이 여러 파일을 다) · 있는 DB 는 기본 그대로 ·
//   허브가 떠 있으면 초기화 거절 · 초기화는 옮기기지 지우기가 아니다 · 다시 돌려도 매끄럽게(10-30 — 된 단계는 기본 n ·
//   떠 있는 이 폴더의 앱은 건드리지 않음 · 새 drizzle 파일만 백업 뒤 · 다른 폴더의 앱은 덮지 않음)
// 돌리기 = npm run mutate -- init-sh
import type { MutationBundle } from './types';

export default {
  about: 'init.sh — 단계마다 묻기 · DB 표 만들기(복사 아님) · 있는 DB 지키기',
  tests: ['test/init-sh.test.ts'],
  mutations: [
    {
      id: 'I1',
      name: '처음 설치에서 n 이라고 해도 npm ci 를 돈다',
      edits: [{ file: 'init.sh', from: '    ask "$(T "$num $what 설치($how)" "$num $what — install ($how)")" Y || return 0', to: '    true' }],
      expect: [/^① 단계마다/],
    },
    {
      id: 'I2',
      name: '엔터(입력 끝)의 기본값이 뒤집힘',
      edits: [{ file: 'init.sh', from: '        [ "$2" = Y ]\n', to: '        [ "$2" = N ]\n' }],
      expect: [/^① 엔터/],
    },
    {
      id: 'I3',
      name: 'drizzle/*.sql 일부만',
      edits: [{ file: 'init.sh', from: 'SQLS=(drizzle/0*.sql)', to: 'SQLS=(drizzle/00[0-2]*.sql)' }],
      expect: [/^② /],
    },
    {
      id: 'I4',
      name: 'apply-sql 이 여러 파일 중 첫 파일만',
      edits: [{ file: 'scripts/apply-sql.ts', from: 'for (const sqlPath of sqlPaths) {', to: 'for (const sqlPath of sqlPaths.slice(0, 1)) {' }],
      expect: [/^② /],
    },
    {
      id: 'I5',
      name: '이미 표가 있어도 초기화 기본값이 Y',
      edits: [
        {
          file: 'init.sh',
          from: 'moved to $DB.before-init-<time>, not deleted")" N; then',
          to: 'moved to $DB.before-init-<time>, not deleted")" Y; then',
        },
      ],
      expect: [/^③ /],
    },
    {
      id: 'I6',
      name: '포트 확인 없이 옮김(떠 있는 허브의 DB)',
      edits: [{ file: 'init.sh', from: '        if port_busy "$p"; then', to: '        if false; then' }],
      expect: [/^④ /],
    },
    {
      id: 'I7',
      name: '옮기지 않고 지움',
      edits: [{ file: 'init.sh', from: '      mv "$DB" "$old" || fail', to: '      rm -f "$DB" || fail' }],
      expect: [/^⑤ /],
    },
    {
      id: 'I8',
      name: 'pm2 순서가 대시보드 먼저',
      edits: [{ file: 'init.sh', from: '  start_app mcp-hub "$S_HUB" "$P_API"', to: '  start_app hub-ui "$S_UI" "$P_UI"' }],
      expect: [/^① 엔터/],
    },
    {
      id: 'I9',
      name: '.env 의 HUB_LIVE_DATA 를 안 봄(라이브 자료가 있는 폴더에서 pm2 start)',
      edits: [{ file: 'init.sh', from: 'live_data() { [ -f "$ENV_FILE" ] && grep -qE', to: 'live_data() { false && grep -qE' }],
      expect: [/^⑦ \.env/],
    },
    {
      id: 'I10',
      name: 'pm2 목록을 못 읽었을 때 이미 있는 앱을 안 봄(덮어씀)',
      edits: [{ file: 'init.sh', from: '      if $PM2 describe "$app" > /dev/null 2>&1; then', to: '      if false; then' }],
      expect: [/^⑦ pm2 목록을 못 읽었는데/],
    },
    {
      id: 'I11',
      name: 'pm2 앞 포트 확인 없음',
      edits: [{ file: 'init.sh', from: '  if [ ${#want[@]} -gt 0 ] && any_busy "${want[@]}"; then', to: '  if false; then' }],
      expect: [/^⑦ 허브 포트/],
    },
    {
      id: 'I12',
      name: 'HUB_DATA_DIR 를 DB 자리에 안 씀',
      // 11-12(리포트 #2211 중-7): init.sh 의 DB 자리는 scripts/hub-env.cjs(pm2 가 허브에 줄 값)가 정한다 — 같은 뜻의 자리로 옮겼다
      edits: [
        {
          file: 'scripts/hub-env.cjs',
          from: "return d ? { db: path.join(d, 'hub.db'), from: 'HUB_DATA_DIR' } : { db: path.join(cwd, 'hub.db'), from: '기본' };",
          to: "return { db: path.join(cwd, 'hub.db'), from: '기본' };",
        },
      ],
      expect: [/^⑥ /],
    },
    {
      id: 'I13',
      name: '인증서 기본값이 Y',
      edits: [{ file: 'init.sh', from: 'without them the hub runs plain http")" N; then', to: 'without them the hub runs plain http")" Y; then' }],
      expect: [/^① 엔터/],
    },
    {
      id: 'I15',
      name: '포트 확인이 127.0.0.1 만(::1 로 연 대시보드를 놓침)',
      edits: [{ file: 'init.sh', from: 'const busy = async (port) => (await one(port, "127.0.0.1")) || (await one(port, "::1"));', to: 'const busy = async (port) => await one(port, "127.0.0.1");' }],
      expect: [/^⑦ ::1/],
    },
    {
      id: 'I14',
      name: '로컬 CA 에 LAN 주소까지(--loopback-only 빠짐)',
      edits: [{ file: 'init.sh', from: "  tls_args='--loopback-only'", to: "  tls_args=''" }],
      expect: [/^⑧ /],
    },

    // ─── 다시 돌리기(10-30 소유자 "설치된 상태에서 다시 실행하면 오류 같은 것 — 매끄럽게") ───
    {
      id: 'I16',
      name: '깔린 의존성을 lock 과 안 견줌(늘 다르다고 봄 · 엔터 = 다시 npm ci)',
      edits: [{ file: 'init.sh', from: 'if (!want || !have) process.exit(1);', to: 'process.exit(1);' }],
      expect: [/^⑨ ① ② 깔린 것이/],
    },
    {
      id: 'I17',
      name: '이 폴더의 앱이 pm2 로 떠 있어도 npm ci(Windows EPERM)',
      edits: [{ file: 'init.sh', from: '    if [ "$state" = here:online ]; then', to: '    if false; then' }],
      expect: [/^⑨ 이 폴더의 앱이/],
    },
    {
      id: 'I18',
      name: '이 폴더의 허브 · 대시보드가 이미 떠 있는 것을 못 알아봄',
      edits: [{ file: 'init.sh', from: '  if [ "$S_HUB" = here:online ] && [ "$S_UI" = here:online ]; then', to: '  if false; then' }],
      expect: [/^⑨ 이 폴더의 앱이/],
    },
    {
      id: 'I19',
      name: '다른 폴더의 pm2 앱을 덮음',
      edits: [{ file: 'init.sh', from: '      other:*)', to: '      other-x:*)' }],
      expect: [/^⑦ pm2 의 mcp-hub/],
    },
    {
      id: 'I20',
      name: '표가 있는 DB 에 새 drizzle 파일을 안 넣음',
      edits: [{ file: 'init.sh', from: '      db_done=kept\n      pending_sql\n', to: '      db_done=kept\n' }],
      expect: [/^⑨ ③ 표가 있으면/],
    },
    {
      id: 'I21',
      name: '허브가 떠 있어도 새 drizzle 파일을 넣음',
      edits: [{ file: 'init.sh', from: '  if any_busy "$PORT_MCP" "$PORT_API" "$P_MCP" "$P_API"; then', to: '  if false; then' }],
      expect: [/^⑨ ③ 허브가 떠 있거나/],
    },
    {
      id: 'I22',
      name: '새 drizzle 파일을 넣기 전에 백업을 안 함',
      edits: [{ file: 'init.sh', from: 'db.prepare("VACUUM INTO ?").run(process.env.INIT_BAK);', to: '' }],
      expect: [/^⑨ ③ 표가 있으면/],
    },
    {
      id: 'I23',
      name: '라이브 자료가 있는 폴더(라이브 DB)에 새 drizzle 파일을 넣음',
      edits: [{ file: 'init.sh', from: '  if live_data; then\n    M "  라이브 자료가 있는 폴더입니다', to: '  if false; then\n    M "  라이브 자료가 있는 폴더입니다' }],
      expect: [/^⑨ ③ 허브가 떠 있거나/],
    },
    {
      id: 'I24',
      name: '최신 빌드가 있어도 엔터 = 다시 빌드',
      edits: [{ file: 'init.sh', from: 'if ui_built; then', to: 'if false; then' }],
      expect: [/^⑨ ⑤ /],
    },
    {
      id: 'I25',
      name: '다시 띄우기(y)에서 delete 없이 start(옛 env 그대로)',
      edits: [{ file: 'init.sh', from: '    $PM2 delete mcp-hub > /dev/null 2>&1', to: '    :' }],
      expect: [/^⑨ ⑥ /],
    },
    {
      id: 'I26',
      name: '멈춘 앱을 이름 대신 ecosystem 으로 띄움',
      edits: [{ file: 'init.sh', from: '    here:*) $PM2 start "$1" || fail "$(T "pm2 로 $1 다시 띄우기" "restarting $1 with pm2")" ;;', to: '    here:*) $PM2 start "$ECOSYSTEM" --only "$1" || fail "x" ;;' }],
      expect: [/^⑨ ⑥ /],
    },
    {
      id: 'I27',
      name: '대시보드 빌드가 vite 설정 로더 안내를 다시 띄움',
      edits: [{ file: 'init.sh', from: 'VITE_CONFIG_NATIVE_IGNORE_WARNING=true $NPM run build', to: '$NPM run build' }],
      expect: [/^① 엔터/],
    },
    {
      id: 'I28',
      name: 'a newer scenario engine does not make the build stale — the hub and the dashboard play by different rules',
      edits: [{ file: 'init.sh', from: 'hub-ui/package-lock.json src/scenarios/engine src/scenarios/samples', to: 'hub-ui/package-lock.json src/scenarios/samples' }],
      expect: [/what the dashboard shares with the hub counts as a source of it/],
    },
    {
      id: 'I29',
      name: 'newer samples, or a newer contract with the dashboard, do not make the build stale',
      edits: [{ file: 'init.sh', from: 'src/scenarios/engine src/scenarios/samples src/scenarios/wire.ts -newer', to: 'src/scenarios/engine -newer' }],
      expect: [/what the dashboard shares with the hub counts as a source of it/],
    },
  ],
} satisfies MutationBundle;
