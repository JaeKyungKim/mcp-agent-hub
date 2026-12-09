// 3차 코드 점검 묶음 I — 대시보드-4 기능 가이드 동기화 실패 사유를 화면에(리포트 #2211 · 11-14).
//   서버는 동기화 실패를 502 { ok:false, error } 로 준다 → axios 가 던진다 → 옛 두 화면(Guides 머리 [동기화] · repo 관리 [sync])은 catch 에서
//   "동기화 요청 실패"만 그려 사유를 버렸고, try 의 data.ok === false 갈래는 닿지 않았다.
//   시험 = hub-ui/test/guide-sync.test.ts(사유 읽기 + 두 화면 배선 — JSX 없이).
//   이 커밋을 빼면 이 묶음 파일도 뺀다.
// 돌리기 = npm run mutate -- audit3-i-sync
import type { MutationBundle } from './types';

const SYNC = 'hub-ui/src/components/guides/guideSync.ts';

export default {
  about: '3차 점검 묶음 I 대시보드-4 — 가이드 동기화 실패(502)의 사유를 그린다 · 사유 없으면 "요청 실패"',
  tests: ['hub-ui/test/guide-sync.test.ts'],
  mutations: [
    {
      id: 'Y1',
      name: '사유 읽기가 error 칸을 안 본다(동기화 실패의 git 사유를 버린다)',
      edits: [{ file: SYNC, from: '  for (const v of [message, error]) if', to: '  for (const v of [message]) if' }],
      expect: [/동기화 실패 = 502/],
    },
    {
      id: 'Y2',
      name: '글이 아닌 값 · 빈 글도 사유로(숫자 · 객체가 "실패: 42" 로)',
      edits: [{ file: SYNC, from: "if (typeof v === 'string' && v.trim()) return v.trim();", to: 'if (v) return String(v);' }],
      expect: [/사유가 없으면 null/],
    },
    {
      id: 'Y3',
      name: '사람 글(message)보다 코드(error)를 먼저',
      edits: [{ file: SYNC, from: '  for (const v of [message, error]) if', to: '  for (const v of [error, message]) if' }],
      expect: [/사람 글을 먼저/],
    },
    {
      id: 'Y4',
      name: 'Guides 머리 [동기화] 가 사유를 버린다(옛 catch)',
      edits: [
        {
          file: 'hub-ui/src/components/guides/GuidesPage.tsx',
          from: "      setSync({ loading: false, msg: why ? L.failed(why) : L.syncRequestFailed, tone: 'err' });",
          to: "      setSync({ loading: false, msg: L.syncRequestFailed, tone: 'err' });",
        },
      ],
      expect: [/배선 — 두 \[동기화\]/],
    },
    {
      id: 'Y5',
      name: 'repo 관리 [sync] 가 사유를 버린다(옛 catch)',
      edits: [
        {
          file: 'hub-ui/src/components/guides/RepoManager.tsx',
          from: "      setMsg({ text: why ? L.syncFailed(why) : L.syncRequestFailed, tone: 'err' });",
          to: "      setMsg({ text: L.syncRequestFailed, tone: 'err' });",
        },
      ],
      expect: [/배선 — 두 \[동기화\]/],
    },
  ],
} satisfies MutationBundle;
