// 3차 점검 묶음 M — 판별력(리포트 #2211 · 11-14): 비동기 로컬 git(src/git/run.ts)에 돌연변이 근거가 0 이었다.
// 지키는 것: 동시 상한과 자리 넘김 · 시간 제한(두 모양 · env 기본) · 로그에 경로 없음 · 출력 trim · 1MB 넘는 출력 · 종료 코드 그대로 · 못 띄우면 1.
// 시험 = test/git-run.test.ts(G5 · G7 · G8 · G11 · G12 는 옛 시험이 놓쳐 11-14 에 더했다 · G3 은 파일 시간 상한으로 빨리 빨갛다).
// 목록에 없는 것: `child.stdin?.end()` 빼기(지금 부르는 명령은 표준 입력을 안 읽는다 — 같은 뜻) · 성공 때 err 를 '' 대신 stderr(성공한 명령의
//   stderr 는 비어 있다 — 같은 뜻).
// 돌리기 = npm run mutate -- audit3-m-git
import type { MutationBundle } from './types';

const NL = String.fromCharCode(10);
const RUN = 'src/git/run.ts';
const RESOLVE = "          resolve({ code: typeof status === 'number' ? status : 1, out, err });";

export default {
  about: '3차 점검 묶음 M 판별력 — 비동기 로컬 git(동시 상한 · 시간 제한 · 로그 · 출력 · 종료 코드 · 리포트 #2211)',
  tests: ['test/git-run.test.ts'],
  mutations: [
    {
      id: 'G1',
      name: '동시 상한을 안 본다(git 수십 개가 한꺼번에 뜬다)',
      edits: [{ file: RUN, from: '  if (active < GIT_CONCURRENCY) {', to: '  if (true) {' }],
      expect: [/^③ 동시 상한/],
    },
    {
      id: 'G2',
      name: '자리를 넘길 때도 센 수를 줄인다(넘긴 자리가 두 번 빠진다)',
      edits: [{ file: RUN, from: '  if (next) next(); // 자리를 그대로 넘긴다', to: '  if (next) { active--; next(); }' }],
      expect: [/^③ 동시 상한/],
    },
    {
      id: 'G3',
      name: '기다리는 쪽이 없을 때 자리를 안 돌려준다(상한만큼 쓰고 나면 영영 기다린다)',
      edits: [{ file: RUN, from: '  else active--;', to: '  else void 0;' }],
      expect: [/^③ 동시 상한/],
    },
    {
      id: 'G4',
      name: '시간 제한을 넘기지 않는다(멈춘 git 에 상한이 없다)',
      edits: [{ file: RUN, from: '          timeout,' + NL, to: '' }],
      expect: [/^② 시간 제한/],
    },
    {
      id: 'G5',
      name: '시간 제한 env 0 을 받아들인다(0 = execFile 의 "제한 없음")',
      edits: [{ file: RUN, from: 'v > 0 ? v : GIT_LOCAL_TIMEOUT_DEFAULT_MS', to: 'v >= 0 ? v : GIT_LOCAL_TIMEOUT_DEFAULT_MS' }],
      expect: [/^⑦ 시간 제한 env/],
    },
    {
      id: 'G6',
      name: '로그의 명령 이름 자리에 -C 뒤 경로를 싣는다',
      edits: [{ file: RUN, from: "args[i - 1] !== '-C'", to: 'true' }],
      expect: [/^② 시간 제한/],
    },
    {
      id: 'G7',
      name: '동기 모양(ETIMEDOUT)을 시간 초과로 안 읽는다',
      edits: [{ file: RUN, from: "  if (x?.code !== 'ETIMEDOUT' && x?.killed !== true) return false;", to: '  if (x?.killed !== true) return false;' }],
      expect: [/^② 시간 제한/],
    },
    {
      id: 'G8',
      name: '출력 상한을 기본 1MB 로(넓은 ls-tree · diff 가 잘린다)',
      edits: [{ file: RUN, from: 'maxBuffer: 64 * 1024 * 1024,', to: 'maxBuffer: 1024 * 1024,' }],
      expect: [/^⑥ 출력이 기본 1MB/],
    },
    {
      id: 'G9',
      name: '출력을 trim 하지 않는다(동기 git 과 다른 답)',
      edits: [{ file: RUN, from: "          const out = (stdout ?? '').trim();", to: "          const out = stdout ?? '';" }],
      expect: [/^① 동기 git 과 같은 답/],
    },
    {
      id: 'G10',
      name: 'stderr 를 버린다',
      edits: [{ file: RUN, from: "          const err = (stderr ?? '').trim();", to: "          const err = '';" }],
      expect: [/^① 동기 git 과 같은 답/],
    },
    {
      id: 'G11',
      name: '실패 code 를 늘 1 로(종료 코드를 잃는다 — merge-base 의 1 과 128 을 못 가른다)',
      edits: [{ file: RUN, from: RESOLVE, to: '          resolve({ code: 1, out, err });' }],
      expect: [/^⑤ 실패 code/],
    },
    {
      id: 'G12',
      name: '못 띄운 git 을 code 0(성공)으로',
      edits: [{ file: RUN, from: RESOLVE, to: "          resolve({ code: typeof status === 'number' ? status : 0, out, err });" }],
      expect: [/^⑧ git 을 띄우지 못하면/],
    },
  ],
} satisfies MutationBundle;
