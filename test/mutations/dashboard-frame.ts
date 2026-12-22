// 대시보드 화면 틀(11-14 기획 "홈 화면 상·하단 UI 개편" · hub-ui/src/frame · docs/claude/frame.md) — 시험 hub-ui/test/frame-status.test.ts · frame-options.test.ts.
// 지키는 것: 연결 판정(결정 ③) · 상태 바 항목 · 숫자 출처(대기 = 같은 함수 · 꺼진 에이전트 · 공지 = 로그인했을 때만) · Flow 자료 없으면 빼기 ·
//   배너 노출(결정 ① = 그날 처음 · Flow 만 · Flow 에 있는 동안 그대로 · 떠나면 방문 끝 · 로컬 날짜 · 그렸을 때만 적기 · 접기 기억 · 막힌 저장소) · 결정 상수 ·
//   대비 4곳(결정 ② — 제안 = AA · 원본 = 기획 실측 · 원본이 덮는 것) · 꺼진 줄 토큰 · 채운 단추 하나 · 위 막대 반응형 · 배너 장식 · 쌓는 순서 · 배선.
// 그려 보기(hub-ui/test/frame-view.test.tsx)는 JSX 라 이 실행기 밖 — 11-14 손으로(docs/claude/frame.md).
// 돌리기 = npm run mutate -- dashboard-frame
import type { MutationBundle } from './types';

const VIEW = 'hub-ui/src/frame/statusView.ts';
const OPT = 'hub-ui/src/frame/frameOptions.ts';
const HOOK = 'hub-ui/src/frame/useBrandBanner.ts';
const BAR = 'hub-ui/src/frame/StatusBar.tsx';
const BANNER = 'hub-ui/src/frame/BrandBanner.tsx';
const STYLE = 'hub-ui/src/frame/frameStyle.ts';
const CSS = 'hub-ui/src/index.css';
const APP = 'hub-ui/src/App.tsx';
const TOP = 'hub-ui/src/nav/TopBar.tsx';
const LIST = 'hub-ui/src/components/AgentList.tsx';
const GATE = 'hub-ui/src/auth/AuthGate.tsx';
const MAIN = 'hub-ui/src/main.tsx';
const T_STATUS = ['hub-ui/test/frame-status.test.ts'];
const T_OPT = ['hub-ui/test/frame-options.test.ts'];

export default {
  about:
    '대시보드 화면 틀 — 연결 판정 · 상태 바 항목 · 숫자 출처 · 배너 노출 · 기억 · 대비 토큰 · 반응형 · 장식 · 쌓는 순서 · 배선',
  tests: [...T_STATUS, ...T_OPT],
  mutations: [
    // ── 연결 판정(결정 ③) ──
    {
      id: 'S1',
      name: 'REST 가 못 닿아도 스트림만 보고 연결됨',
      tests: T_STATUS,
      edits: [{ file: VIEW, from: "  if (rest === 'down') return 'offline';\n", to: '' }],
      expect: [/REST 가 못 닿으면 끊김/],
    },
    {
      id: 'S2',
      name: '처음 열 때 "끊김"으로 번쩍인다',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: "  return rest === 'ok' ? 'offline' : 'connecting';",
          to: "  return 'offline';",
        },
      ],
      expect: [/처음 열 때/],
    },
    {
      id: 'S3',
      name: '워크스페이스를 바꿀 때마다 "연결 중"으로 깜빡인다',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: "  if (sse === 'connecting') return rest === 'ok' ? 'online' : 'connecting';",
          to: "  if (sse === 'connecting') return 'connecting';",
        },
      ],
      expect: [/다시 여는 중/],
    },
    {
      id: 'S4',
      name: '스트림 오류를 못 본다(REST 만 본다)',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: "  return rest === 'ok' ? 'offline' : 'connecting';",
          to: "  return rest === 'ok' ? 'online' : 'connecting';",
        },
      ],
      expect: [/스트림 오류/],
    },
    // ── 숫자 출처 · 항목 ──
    {
      id: 'S5',
      name: '대기 = 질문 수(30분 · 다른 종류를 안 본다)',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: '  return waitingItems(f.now, lockRows(f.machines, ws), ws, nowMs).items.length;',
          to: '  return f.now?.questions.length ?? 0;',
        },
      ],
      expect: [/같은 함수/],
    },
    {
      id: 'S6',
      name: '대기에서 머신 잠금이 빠진다',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: '  return waitingItems(f.now, lockRows(f.machines, ws), ws, nowMs).items.length;',
          to: '  return waitingItems(f.now, [], ws, nowMs).items.length;',
        },
      ],
      expect: [/같은 함수/],
    },
    {
      id: 'S7',
      name: '꺼진 에이전트 = "offline" 글자만(상태 없음을 안 센다)',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: "  return agents.filter((a) => a.status !== 'online').length;",
          to: "  return agents.filter((a) => a.status === 'offline').length;",
        },
      ],
      expect: [/online 이 아닌 것/],
    },
    {
      id: 'S8',
      name: '로그인 안 해도 허브 공지 0건을 보인다(셀 수 없는데)',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: "  if (i.notices !== null) left.push({ key: 'notices', text: L.notices(i.notices) });",
          to: "  left.push({ key: 'notices', text: L.notices(i.notices ?? 0) });",
        },
      ],
      expect: [/항목째 없다/],
    },
    {
      id: 'S9',
      name: '아직 못 받았는데 대기 0건으로 번쩍인다',
      tests: T_STATUS,
      edits: [{ file: VIEW, from: '  if (f?.now) left.push(', to: '  if (f) left.push(' }],
      expect: [/아직 못 받은 자료/],
    },
    {
      id: 'S10',
      name: '기준 날짜에 오늘 표시가 없다',
      tests: T_STATUS,
      edits: [{ file: VIEW, from: "${f.history.today ? t().main.page.todayMark : ''}", to: '' }],
      expect: [/항목 · 순서|글 = 한국어 사전/, /영어/],
    },
    {
      id: 'S11',
      name: '다른 탭에서도 워크스페이스를 보인다(위 막대엔 고르기가 없다)',
      tests: T_STATUS,
      edits: [
        {
          file: VIEW,
          from: '  if (f && i.workspace) right.push(',
          to: '  if (i.workspace) right.push(',
        },
      ],
      expect: [/다른 탭/],
    },
    {
      id: 'B1',
      name: '다른 탭에서도 30초 시계가 돈다',
      tests: T_STATUS,
      edits: [
        {
          file: BAR,
          from: '  const nowMs = useNow(30_000, !!flow);',
          to: '  const nowMs = useNow(30_000);',
        },
      ],
      expect: [/30초마다/],
    },
    // ── App 배선 ──
    {
      id: 'A1',
      name: 'Flow 자료를 모든 탭에 넘긴다(다른 탭에서 낡은 수)',
      tests: T_STATUS,
      edits: [
        {
          file: APP,
          from: "        flow={tab === 'flow' ? main : null}",
          to: '        flow={main}',
        },
      ],
      expect: [/Flow 자료는 Flow 에서만/],
    },
    {
      id: 'A2',
      name: '로그인 안 해도 공지 수를 넘긴다',
      tests: T_STATUS,
      edits: [
        {
          file: APP,
          from: 'notices={auth.authenticated ? authWaiting.waiting + authWaiting.notices : null}',
          to: 'notices={authWaiting.waiting + authWaiting.notices}',
        },
      ],
      expect: [/허브 공지 수는 로그인했을 때만/],
    },
    {
      id: 'A3',
      name: '공지 수에서 승인 요청이 빠진다(배지와 다른 수)',
      tests: T_STATUS,
      edits: [
        {
          file: APP,
          from: 'notices={auth.authenticated ? authWaiting.waiting + authWaiting.notices : null}',
          to: 'notices={auth.authenticated ? authWaiting.notices : null}',
        },
      ],
      expect: [/허브 공지 수는 로그인했을 때만/],
    },
    {
      id: 'A4',
      name: 'REST 못 닿음을 상태 바에 안 알린다',
      tests: T_STATUS,
      edits: [{ file: APP, from: "          setRest('down');\n", to: '' }],
      expect: [/REST 닿음/],
    },
    {
      id: 'A5',
      name: '다시 닿음을 상태 바에 안 알린다(끊김이 남는다)',
      tests: T_STATUS,
      edits: [
        {
          file: APP,
          from: "          setRest('ok');\n          void refreshAuth();",
          to: '          void refreshAuth();',
        },
      ],
      expect: [/REST 닿음/],
    },
    {
      id: 'A6',
      name: '배너를 공지 위에 쌓는다',
      tests: T_OPT,
      edits: [
        {
          file: APP,
          from: "      <AuthWaitingBandView count={authWaiting} onOpen={() => setTab('devices')} />\n      {banner.shown && <BrandBanner />}\n",
          to: "      {banner.shown && <BrandBanner />}\n      <AuthWaitingBandView count={authWaiting} onOpen={() => setTab('devices')} />\n",
        },
      ],
      expect: [/쌓는 순서/],
    },
    {
      id: 'A7',
      name: '접기 단추를 방식과 무관하게 단다',
      tests: T_OPT,
      edits: [
        {
          file: APP,
          from: 'bannerToggle={banner.collapsible ? <BannerToggle collapsed={banner.collapsed} onToggle={banner.toggle} /> : undefined}',
          to: 'bannerToggle={<BannerToggle collapsed={banner.collapsed} onToggle={banner.toggle} />}',
        },
      ],
      expect: [/쌓는 순서/],
    },
    {
      id: 'A8',
      name: 'Workspace 글자를 숨기면 고르기 단추의 이름이 사라진다',
      tests: T_OPT,
      edits: [{ file: 'hub-ui/src/nav/WorkspacePicker.tsx', from: '        aria-label={L.open(current)}\n', to: '' }],
      expect: [/위 막대 반응형/],
    },
    {
      id: 'M1',
      name: '결정 값을 안 단다(<html data-contrast> 없음)',
      tests: T_OPT,
      edits: [{ file: MAIN, from: '\ninitFrameOptions()\n', to: '\n' }],
      expect: [/main\.tsx/],
    },
    // ── 배너 노출(결정 ① = 그날 처음) · 기억 ──
    {
      id: 'O1',
      name: '그날 처음이 판정을 무시한다(늘과 같다)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: "  if (o.mode === 'first') return o.firstOfDay;",
          to: "  if (o.mode === 'first') return true;",
        },
      ],
      expect: [/그날 처음 — 이번에 연 것이/],
    },
    {
      id: 'O2',
      name: '접기가 접힘을 무시한다',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: "  if (o.mode === 'collapse') return !o.collapsed;",
          to: "  if (o.mode === 'collapse') return true;",
        },
      ],
      expect: [/접기 —/],
    },
    {
      id: 'O3',
      name: '배너가 모든 탭에',
      tests: T_OPT,
      edits: [{ file: OPT, from: '  if (!BANNER_TABS.includes(o.tab)) return false;\n', to: '' }],
      expect: [/Flow 탭만/],
    },
    {
      id: 'O5',
      name: '결정 값이 소유자 결정과 다르다(늘)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: "export const FRAME_OPTIONS: FrameOptions = { banner: 'first', contrast: 'aa' };",
          to: "export const FRAME_OPTIONS: FrameOptions = { banner: 'always', contrast: 'aa' };",
        },
      ],
      expect: [/소유자 결정/],
    },
    {
      id: 'O6',
      name: '<html data-contrast> 를 안 단다',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: "  if (typeof document !== 'undefined')\n    document.documentElement.dataset.contrast = FRAME_OPTIONS.contrast;\n",
          to: '',
        },
      ],
      expect: [/initFrameOptions/],
    },
    {
      id: 'O7',
      name: 'Flow 에 있는 동안 다시 판정한다(그날을 적자마자 배너가 사라진다)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  visit ??= readItem(BANNER_DAY_KEY, store) !== localDay(nowMs);',
          to: '  visit = readItem(BANNER_DAY_KEY, store) !== localDay(nowMs);',
        },
      ],
      expect: [/같은 날 다시/],
    },
    {
      id: 'O8',
      name: 'Flow 를 떠나도 방문이 안 끝난다(같은 날 돌아오면 다시 보인다)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  if (!BANNER_TABS.includes(tab)) {\n    visit = null;\n    return false;\n  }',
          to: '  if (!BANNER_TABS.includes(tab)) {\n    return false;\n  }',
        },
      ],
      expect: [/같은 날 다시/],
    },
    {
      id: 'O9',
      name: '날짜를 안 본다(한 번 보이면 다음 날에도 안 보인다)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  visit ??= readItem(BANNER_DAY_KEY, store) !== localDay(nowMs);',
          to: '  visit ??= readItem(BANNER_DAY_KEY, store) === null;',
        },
      ],
      expect: [/같은 날 다시/],
    },
    {
      id: 'O10',
      name: '로컬 날짜의 달이 하나 어긋난다',
      tests: T_OPT,
      edits: [{ file: OPT, from: '${p(d.getMonth() + 1)}', to: '${p(d.getMonth())}' }],
      expect: [/로컬 날짜/],
    },
    {
      id: 'O11',
      name: '막힌 저장소에서 읽기가 던진다',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  try {\n    return store?.getItem(key) ?? null;\n  } catch {\n    return null;\n  }',
          to: '  return store?.getItem(key) ?? null;',
        },
      ],
      expect: [/막힌 저장소/],
    },
    {
      id: 'O12',
      name: '막힌 저장소에서 쓰기가 던진다',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  try {\n    store?.setItem(key, value);\n  } catch {',
          to: '  {\n    store?.setItem(key, value);\n  }\n  {',
        },
      ],
      expect: [/막힌 저장소/],
    },
    {
      id: 'O13',
      name: '깃발이 0 도 켜짐으로 읽힌다(펼쳐도 접힌 채)',
      tests: T_OPT,
      edits: [
        { file: OPT, from: "  readItem(key, store) === '1';", to: '  !!readItem(key, store);' },
      ],
      expect: [/1 만 켜짐/],
    },
    {
      id: 'O14',
      name: '그린 날 대신 "봤다"만 적는다(같은 날 다시 열어도 보인다)',
      tests: T_OPT,
      edits: [
        {
          file: OPT,
          from: '  writeItem(BANNER_DAY_KEY, localDay(nowMs), store);',
          to: "  writeItem(BANNER_DAY_KEY, '1', store);",
        },
      ],
      expect: [/같은 날 다시/],
    },
    {
      id: 'H1',
      name: '그리지 않았는데 그날을 적는다(다른 탭으로 들어온 방문)',
      tests: T_OPT,
      edits: [
        {
          file: HOOK,
          from: "    if (shown && mode === 'first') markBannerShown();",
          to: "    if (mode === 'first') markBannerShown();",
        },
      ],
      expect: [/훅/],
    },
    {
      id: 'H2',
      name: '접기를 기억하지 않는다',
      tests: T_OPT,
      edits: [{ file: HOOK, from: '      writeFlag(BANNER_COLLAPSED_KEY, next);\n', to: '' }],
      expect: [/훅/],
    },
    {
      id: 'H3',
      name: '훅이 그날 처음을 판정하지 않는다(날마다 보인다)',
      tests: T_OPT,
      edits: [
        {
          file: HOOK,
          from: "  const firstOfDay = mode === 'first' && firstOfDayVisit(tab);",
          to: "  const firstOfDay = mode === 'first';",
        },
      ],
      expect: [/훅/],
    },
    // ── 대비 4곳(결정 ②) · 토큰 ──
    {
      id: 'C1',
      name: '제안 윤곽이 AA 미달',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-control-line: #6b7281;',
          to: '  --color-control-line: #4b5563;',
        },
      ],
      expect: [/제안 값 = AA/],
    },
    {
      id: 'C2',
      name: '제안 공지 단추 글자가 흰색(3.27:1)',
      tests: T_OPT,
      edits: [
        { file: CSS, from: '  --color-on-action: #040711;', to: '  --color-on-action: #ffffff;' },
      ],
      expect: [/제안 값 = AA/],
    },
    {
      id: 'C3',
      name: '제안 역할 색이 원본(3.07:1)',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-agent-role-dim: #a78bd6;',
          to: '  --color-agent-role-dim: #7655a8;',
        },
      ],
      expect: [/제안 값 = AA/],
    },
    {
      id: 'C4',
      name: '제안 안 읽음 칩 글자가 원본(4.31:1)',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-chip-dim-text: #9ba1ad;',
          to: '  --color-chip-dim-text: #91949d;',
        },
      ],
      expect: [/제안 값 = AA/],
    },
    {
      id: 'C5',
      name: '원본 값이 실측과 다르다(지금 화면이 아니다)',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-control-line: #384151;',
          to: '  --color-control-line: #374151;',
        },
      ],
      expect: [/원본 값 = 기획 실측/],
    },
    {
      id: 'C6',
      name: '원본이 다섯째 색을 덮는다',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-on-action: #ffffff;\n',
          to: '  --color-on-action: #ffffff;\n  --color-frame-muted: #91949d;\n',
        },
      ],
      expect: [/원본이 덮는 것은 그 넷/],
    },
    {
      id: 'C7',
      name: '원본에 꺼진 줄 흐림이 없다(지금 화면이 아니다)',
      tests: T_OPT,
      edits: [{ file: CSS, from: '  --agent-dim-opacity: 0.6;\n', to: '' }],
      expect: [/원본이 덮는 것은 그 넷/],
    },
    {
      id: 'C8',
      name: '제안에도 꺼진 줄을 흐린다(대비 둘이 다시 미달)',
      tests: T_OPT,
      edits: [{ file: CSS, from: '  --agent-dim-opacity: 1;', to: '  --agent-dim-opacity: 0.6;' }],
      expect: [/원본이 덮는 것은 그 넷/],
    },
    {
      id: 'C9',
      name: '제안 역할 색이 기획 값에서 한 칸 벗어난다(대비는 그대로 통과)',
      tests: T_OPT,
      edits: [
        {
          file: CSS,
          from: '  --color-agent-role-dim: #a78bd6;',
          to: '  --color-agent-role-dim: #a78bd7;',
        },
      ],
      expect: [/제안 값 = AA/],
    },
    {
      id: 'L1',
      name: '꺼진 줄 흐림을 박는다(토큰 밖)',
      tests: T_OPT,
      edits: [
        {
          file: LIST,
          from: "isOnline ? '' : 'opacity-(--agent-dim-opacity)'",
          to: "isOnline ? '' : 'opacity-60'",
        },
      ],
      expect: [/꺼진 에이전트 줄 = 토큰/],
    },
    {
      id: 'L2',
      name: '꺼진 줄 역할 색을 박는다',
      tests: T_OPT,
      edits: [
        {
          file: LIST,
          from: "isOnline ? 'text-purple-400' : 'text-agent-role-dim'",
          to: "isOnline ? 'text-purple-400' : 'text-purple-400'",
        },
      ],
      expect: [/꺼진 에이전트 줄 = 토큰/],
    },
    {
      id: 'Y1',
      name: '공지 단추 글자가 토큰이 아니다',
      tests: T_OPT,
      edits: [{ file: STYLE, from: 'bg-action text-on-action', to: 'bg-action text-white' }],
      expect: [/채운 단추/],
    },
    {
      id: 'Y2',
      name: '다른 곳에 채운 단추(로그아웃)',
      tests: T_OPT,
      edits: [
        {
          file: GATE,
          from: 'hover:underline underline-offset-3',
          to: 'hover:underline underline-offset-3 bg-action',
        },
      ],
      expect: [/채운 단추/],
    },
    // ── 위 막대 반응형 · 배너 장식 ──
    {
      id: 'T1',
      name: '세션 시간을 늘 보인다(960 이하에서도)',
      tests: T_OPT,
      edits: [
        {
          file: TOP,
          from: '{session && <span className="hidden over960:inline-flex">{session}</span>}',
          to: '{session}',
        },
      ],
      expect: [/위 막대 반응형/],
    },
    {
      id: 'T2',
      name: '단축키 힌트가 960 이 아니라 768 기준',
      tests: T_OPT,
      edits: [
        {
          file: TOP,
          from: '<kbd className="hidden over960:inline ',
          to: '<kbd className="hidden md:inline ',
        },
      ],
      expect: [/위 막대 반응형/],
    },
    {
      id: 'T3',
      name: '계정이 720 이 아니라 768 기준',
      tests: T_OPT,
      edits: [
        {
          file: TOP,
          from: '{account && <div className="hidden over720:flex items-center">{account}</div>}',
          to: '{account && <div className="hidden md:flex items-center">{account}</div>}',
        },
      ],
      expect: [/위 막대 반응형/],
    },
    {
      id: 'T4',
      name: '브랜드가 흰색이 아니다',
      tests: T_OPT,
      edits: [
        {
          file: TOP,
          from: 'font-bold text-frame-strong whitespace-nowrap',
          to: 'font-bold text-frame-secondary whitespace-nowrap',
        },
      ],
      expect: [/브랜드 · 화면 이름만 흰색/],
    },
    {
      id: 'T5',
      name: '접기 단추가 위 막대에 없다',
      tests: T_OPT,
      edits: [{ file: TOP, from: '      {bannerToggle}\n', to: '' }],
      expect: [/브랜드 · 화면 이름만 흰색/],
    },
    {
      id: 'N1',
      name: '배너 그림이 보조 기기에 읽힌다',
      tests: T_OPT,
      edits: [
        {
          file: BANNER,
          from: '      aria-hidden="true"\n      focusable="false"\n      data-banner-art=""',
          to: '      focusable="false"\n      data-banner-art=""',
        },
      ],
      expect: [/배너 — 그림은 장식/],
    },
    {
      id: 'N2',
      name: '배너 안에 링크',
      tests: T_OPT,
      edits: [
        {
          file: BANNER,
          from: '<p className="text-[28px] leading-[30px] font-bold text-frame-strong truncate">\n          MCP Agent Hub\n        </p>',
          to: '<a href="#/flow" className="text-[28px] leading-[30px] font-bold text-frame-strong truncate">\n          MCP Agent Hub\n        </a>',
        },
      ],
      expect: [/배너 — 그림은 장식/],
    },
    {
      id: 'N3',
      name: '배너 그림을 720 이하에서도 그린다',
      tests: T_OPT,
      edits: [
        {
          file: BANNER,
          from: '      className="hidden over720:block h-full w-auto flex-shrink-0"',
          to: '      className="block h-full w-auto flex-shrink-0"',
        },
      ],
      expect: [/배너 — 그림은 장식/],
    },
  ],
} satisfies MutationBundle;
