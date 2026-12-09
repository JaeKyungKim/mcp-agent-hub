// 허브 자료 자리 한곳(src/util/data-dir.ts · 10-29 소유자 "포트와 데이터 폴더를 환경변수로")
// 지키는 것: HUB_DATA_DIR 가 없으면 예전 자리 그대로(라이브 무변화) · 있으면 그 아래 · 개별 변수가 이긴다 · 허브 쪽이 이 규칙을 부른다
// 돌리기 = npm run mutate -- data-dir
import type { MutationBundle } from './types';

export default {
  about: '자료 자리(DB · 파일 · 인증서 · 미러) = src/util/data-dir.ts 한곳',
  tests: ['test/data-dir.test.ts'],
  mutations: [
    {
      id: 'D1',
      name: 'DB 가 HUB_DATA_DIR 를 무시',
      edits: [{ file: 'src/util/data-dir.ts', from: "  return d ? path.join(d, 'hub.db') : path.join(cwd, 'hub.db');", to: "  return d ? path.join(cwd, 'hub.db') : path.join(cwd, 'hub.db');" }],
      expect: [/^② /],
    },
    {
      id: 'D2',
      name: 'HUB_TLS_DIR 가 HUB_DATA_DIR 에 짐',
      edits: [{ file: 'src/util/data-dir.ts', from: "  env.HUB_TLS_DIR || under(env, 'tls', 'mcphub-tls');", to: "  (hubDataDir(env) ? under(env, 'tls', 'mcphub-tls') : env.HUB_TLS_DIR || under(env, 'tls', 'mcphub-tls'));" }],
      expect: [/^③ /],
    },
    {
      id: 'D3',
      name: 'HUB_DATA_DIR 가 없을 때 옛 자리 이름이 바뀜(라이브가 다른 폴더를 본다)',
      edits: [{ file: 'src/util/data-dir.ts', from: '  return d ? path.join(d, sub) : path.join(REPO_PARENT, legacy);', to: '  return d ? path.join(d, sub) : path.join(REPO_PARENT, sub);' }],
      expect: [/^① /],
    },
    {
      id: 'D4',
      name: 'hub-tls 가 자리를 다시 짬(규칙 밖)',
      edits: [{ file: 'src/util/hub-tls.ts', from: '  return hubTlsDir(env);', to: "  return env.HUB_TLS_DIR || path.resolve(__dirname, '..', '..', '..', 'mcphub-tls');" }],
      expect: [/^⑤ /, /^⑥ /],
    },
  ],
} satisfies MutationBundle;
