// 기능 가이드 repo 등록 — 공개 전 남은 위험 셋(test/feature-guide-repo-risks.test.ts · 공개 계획 #3466 1b · 12-01)
// 지키는 것: ① 남의 등록 덮어쓰기(주인만 · 다시 등록이 주인을 안 바꿈 · 세션 신원 대조 · 사람은 REST) ② 공개 기본 = https 만(등록 입구 둘 ·
//   저장된 행 · git 자식 GIT_ALLOW_PROTOCOL · env 는 ssh · git 만 켠다) ③ 크기 상한(env · 0 = 끔 · 나무째 끊기 · 끝난 뒤 재기 · 등록 되돌리기 ·
//   미러 지우기)
// 돌리기 = npm run mutate -- feature-guide-repo-risks
import type { MutationBundle } from './types';

const R = 'src/feature-guides/repo-registry.ts';
const T = 'src/tools/feature-guide-repos.ts';
const API = 'src/api/routes/feature-guides.ts';

export default {
  about: 'repo 등록의 남은 위험 셋 — 남의 등록 덮어쓰기 · 허브 PC ssh 키(공개 기본 https 만) · 미러 크기 상한',
  tests: ['test/feature-guide-repo-risks.test.ts'],
  mutations: [
    // ── ① 덮어쓰기 ──
    {
      id: 'O1',
      name: '덮어쓰기 판정이 늘 통과',
      edits: [{ file: R, from: '  if (!existing || existing.remoteUrl === url) return null;', to: '  return null;' }],
      expect: [/^① 처음 등록한 에이전트가 주인/],
    },
    {
      id: 'O2',
      name: '이름만 밝히면 누구든 주인으로 본다',
      edits: [{ file: R, from: '  if (agentId && existing.registeredBy === agentId) return null;', to: '  if (agentId) return null;' }],
      expect: [/^① 처음 등록한 에이전트가 주인/],
    },
    {
      id: 'O3',
      name: '다시 등록이 주인을 바꾼다(같은 주소로 다시 등록해 주인이 된 뒤 바꾸기)',
      edits: [{ file: R, from: '      .set({ remoteUrl, localPath, updatedAt: now })', to: '      .set({ remoteUrl, localPath, registeredBy: byAgent ?? existing.registeredBy, updatedAt: now })' }],
      expect: [/^① 같은 주소 다시 등록은 되지만 주인이 바뀌지 않는다/],
    },
    {
      id: 'O4',
      name: '툴이 세션 신원 대조를 안 한다(남의 ID 로 주인 행세)',
      edits: [{ file: T, from: '      if (refused) return refused;\n', to: '' }],
      expect: [/^① 남의 ID 를 밝히면/],
    },
    {
      id: 'O5',
      name: '툴이 덮어쓰기 판정을 안 본다',
      edits: [{ file: T, from: '      if (taken) {', to: '      if (taken && false) {' }],
      expect: [/^① 처음 등록한 에이전트가 주인/],
    },
    {
      id: 'O6',
      name: '대시보드(REST)도 에이전트처럼 막힌다(사람이 풀 길이 없다)',
      edits: [
        {
          file: API,
          from: '      const sync = await registerRepo(ws, project, url);',
          to: "      const had = getRegisteredRepo(ws, project);\n      if (had && had.remoteUrl !== url) return reply.status(409).send({ ok: false });\n      const sync = await registerRepo(ws, project, url);",
        },
      ],
      expect: [/^① 사람\(대시보드 REST\)/],
    },
    // ── ② 전송 ──
    {
      id: 'P1',
      name: 'ssh · git 이 기본으로 켜져 있다',
      edits: [{ file: R, from: "  return ['https', ...OPTIONAL_PROTOCOLS.filter((p) => asked.includes(p))];", to: "  return ['https', ...OPTIONAL_PROTOCOLS];" }],
      expect: [/^② 켜진 전송 읽기/, /^② 기본\(env 없음\)/],
    },
    {
      id: 'P2',
      name: 'env 에 적은 아무 전송이나 켠다(file · http)',
      edits: [{ file: R, from: "  return ['https', ...OPTIONAL_PROTOCOLS.filter((p) => asked.includes(p))];", to: "  return ['https', ...(asked.filter((p) => p && p !== 'https') as RemoteProtocol[])];" }],
      expect: [/^② 켜진 전송 읽기/],
    },
    {
      id: 'P3',
      name: 'MCP 등록 입구가 전송을 안 본다',
      edits: [{ file: T, from: "      if (off) return err('remote_protocol_disabled', off);\n", to: '' }],
      expect: [/^② 기본\(env 없음\)/],
    },
    {
      id: 'P4',
      name: 'REST 등록 입구가 전송을 안 본다',
      edits: [{ file: API, from: '      if (off) {\n        reply.status(400);', to: '      if (off && false) {\n        reply.status(400);' }],
      expect: [/^② 기본\(env 없음\)/],
    },
    {
      id: 'P5',
      name: '저장된 행을 git 전에 안 본다',
      edits: [{ file: R, from: "  if (off) return { ok: false, code: 'remote_protocol_disabled'", to: "  if (off && false) return { ok: false, code: 'remote_protocol_disabled'" }],
      expect: [/^② 저장된 ssh 행/],
    },
    {
      id: 'P6',
      name: 'git 자식의 GIT_ALLOW_PROTOCOL 이 env 를 안 따른다(ssh 늘 허용)',
      edits: [{ file: R, from: '  const allowed: string[] = enabledProtocols();', to: "  const allowed: string[] = ['https', 'ssh', 'git'];" }],
      expect: [/^② git 자식도 같은 값/],
    },
    // ── ③ 크기 ──
    {
      id: 'S1',
      name: '감시가 넘쳐도 끊지 않는다',
      edits: [{ file: R, from: '        killTree(child);', to: '        void child;' }],
      expect: [/^③ 감시/],
    },
    {
      id: 'S2',
      name: '부모만 끊는다(손자가 받기를 이어 간다)',
      edits: [
        { file: R, from: "    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});\n    return;", to: "    child.kill('SIGKILL');\n    return;" },
        { file: R, from: "    process.kill(-child.pid, 'SIGKILL');", to: "    child.kill('SIGKILL');" },
      ],
      expect: [/^③ 감시/],
    },
    {
      id: 'S3',
      name: 'clone 뒤에 다시 재지 않는다(감시 간격 사이에 다 받은 것을 놓친다)',
      edits: [
        {
          file: R,
          from: '    const r = await gitAsync(mirrorCloneArgs(row.remoteUrl, dir), watch);\n    if (r.over || tooBig(dir, max)) return dropOversized(dir, setWhere, max);',
          to: '    const r = await gitAsync(mirrorCloneArgs(row.remoteUrl, dir), watch);\n    if (r.over) return dropOversized(dir, setWhere, max);',
        },
      ],
      expect: [/^③ 첫 등록의 복제가 넘으면/],
    },
    {
      id: 'S4',
      name: 'fetch 뒤에 다시 재지 않는다',
      edits: [
        {
          file: R,
          from: "    const r = await gitAsync(['-C', dir, 'fetch', '--prune'], watch); // 네트워크 — 이벤트 루프를 막지 않는다 · 크기 감시(③)\n    if (r.over || tooBig(dir, max)) return dropOversized(dir, setWhere, max);",
          to: "    const r = await gitAsync(['-C', dir, 'fetch', '--prune'], watch); // 네트워크 — 이벤트 루프를 막지 않는다 · 크기 감시(③)\n    if (r.over) return dropOversized(dir, setWhere, max);",
        },
      ],
      expect: [/^③ fetch 로 넘으면/],
    },
    {
      id: 'S5',
      name: '상한 env 를 안 읽는다',
      edits: [{ file: R, from: "  const raw = (env.FEATURE_GUIDE_REPO_MAX_MB ?? '').trim();", to: "  const raw = '';" }],
      expect: [/^③ 상한 읽기/, /^③ 첫 등록의 복제가 넘으면/],
    },
    {
      id: 'S6',
      name: '0 이 끔이 아니다',
      edits: [{ file: R, from: '  return n === 0 ? Infinity : n * MB;', to: '  return n * MB;' }],
      expect: [/^③ 상한 읽기/, /^③ fetch 로 넘으면/],
    },
    {
      id: 'S7',
      name: '첫 등록이 넘쳐도 등록을 되돌리지 않는다',
      edits: [{ file: R, from: "  if (sync.ok || sync.code !== 'repo_too_large') return sync;", to: '  return sync;' }],
      expect: [/^③ 첫 등록의 복제가 넘으면/],
    },
    // ── ④ pm2 길 ──
    {
      id: 'E1',
      name: 'ecosystem 이 FEATURE_GUIDE_REPO_PROTOCOLS 를 안 넘긴다(.env 에 적어도 ssh 등록이 멈춘다)',
      edits: [{ file: 'ecosystem.config.js', from: "'FEATURE_GUIDE_REPO_PROTOCOLS', 'FEATURE_GUIDE_REPO_MAX_MB', 'HUB_DATA_DIR'", to: "'FEATURE_GUIDE_REPO_MAX_MB', 'HUB_DATA_DIR'" }],
      expect: [/^④ /],
    },
    {
      id: 'E2',
      name: 'ecosystem 이 FEATURE_GUIDE_REPO_MAX_MB 를 안 넘긴다',
      edits: [{ file: 'ecosystem.config.js', from: "'FEATURE_GUIDE_REPO_PROTOCOLS', 'FEATURE_GUIDE_REPO_MAX_MB', 'HUB_DATA_DIR'", to: "'FEATURE_GUIDE_REPO_PROTOCOLS', 'HUB_DATA_DIR'" }],
      expect: [/^④ /],
    },
    {
      id: 'S8',
      name: '넘친 미러를 지우지 않는다',
      edits: [{ file: R, from: '    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });', to: '    void dir;' }],
      expect: [/^③ /],
    },
  ],
} satisfies MutationBundle;
