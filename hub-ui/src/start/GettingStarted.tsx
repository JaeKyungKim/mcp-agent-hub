// 시작하기 체크리스트 — 그리기(12-01 · 소유자 O1 ~ O5 "권고대로" · 규칙 = startView.ts · 자료 = startData.ts · 열림 = startOpen.ts).
//   GettingStarted   App 이 늘 둔다 — 자동으로 뜰지 한 번 정하고(허브에 닿은 뒤) · 열려 있으면 창
//   StartButton      위 막대 "시작하기" — 언제든 같은 창(탭이 아니다)
//   StartDialogView  창 꼴(순수 — 시험이 그려 본다) · Esc 닫기 · 초점 가두기 · 닫으면 연 단추로 초점을 돌려준다
// 꼴 = 화면 틀 토큰(frame-* · control-line · success — 색 값을 박지 않는다) · 채운 단추 없음(채운 단추 = 허브 공지 하나 · docs/claude/frame.md).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { refreshAuth, setupNotice, tlsCmdOf } from '../auth/authClient';
import { useAuth } from '../auth/useAuth';
import type { RestReach } from '../frame/statusView';
import { FRAME_FOCUS, OUTLINE_CONTROL } from '../frame/frameStyle';
import { NavIcon } from '../nav/icons';
import { hashForTab, navItem } from '../nav/menu';
import { lang, t } from '../i18n';
import { rich } from '../i18n/rich';
import { decideAutoOpen, startStartData } from './startData';
import {
  autoOpenDecided,
  closeGettingStarted,
  markAutoOpenDecided,
  openGettingStarted,
  useStartOpen,
} from './startOpen';
import {
  DEFAULT_REST_PORT,
  EMPTY_FACTS,
  STEP_IDS,
  allFinished,
  finishedCount,
  hubHostOf,
  judgeSteps,
  loadMemo,
  memoAfter,
  saveMemo,
  setupCommands,
  type StartFacts,
  type StartMemo,
  type StepState,
  type StepVerdict,
} from './startView';

/** 이 대시보드를 연 주소 — 기억 자리(host:port)와 명령의 허브 주소(hostname) */
const pageHost = () => (typeof location === 'undefined' ? '' : location.host);
const pageHostname = () => (typeof location === 'undefined' ? '' : location.hostname);

/** 글을 클립보드로 — 안전한 출처(HTTPS · localhost)면 Clipboard API · 아니면 고른 글 복사 · 못 하면 false(직접 고르라고 알린다) */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof window !== 'undefined' && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 권한 거절 등 — 아래 옛 길로
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'fixed -left-[9999px] top-0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

// ── 위 막대 단추 ─────────────────────────────────────────────────────

export function StartButton() {
  const open = useStartOpen();
  const L = t().start;
  return (
    <button
      type="button"
      data-start-button=""
      onClick={openGettingStarted}
      title={L.buttonTitle}
      aria-label={L.buttonTitle}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={`${OUTLINE_CONTROL} gap-1.5 px-2 md:px-3 rounded-sm`}
    >
      <NavIcon name="start" className="w-4 h-4 text-frame-muted" />
      <span className="hidden sm:inline">{L.button}</span>
    </button>
  );
}

// ── App 이 두는 것 — 자동으로 뜰지 · 창 ─────────────────────────────────

export function GettingStarted({ rest }: { rest: RestReach }) {
  const host = pageHost();
  const open = useStartOpen();
  // 자동으로 뜰지 — 허브에 닿은 뒤(rest = ok) 한 번. 못 닿아 못 정했으면 다음에 닿을 때 다시(startData.ts decideAutoOpen)
  useEffect(() => {
    if (rest !== 'ok' || autoOpenDecided()) return;
    let alive = true;
    void decideAutoOpen(loadMemo(host)).then((yes) => {
      if (!alive || yes === null || autoOpenDecided()) return;
      markAutoOpenDecided();
      if (yes) openGettingStarted();
    });
    return () => {
      alive = false;
    };
  }, [rest, host]);
  return open ? <StartDialog host={host} /> : null;
}

/** 열려 있는 동안의 창 — 자료를 받고(startData.ts) · 판정하고 · 새로 끝난 단계와 다 끝냄을 기억한다 */
function StartDialog({ host }: { host: string }) {
  const auth = useAuth();
  const [memo, setMemo] = useState<StartMemo>(() => loadMemo(host));
  const [facts, setFacts] = useState<StartFacts>(EMPTY_FACTS);

  useEffect(() => {
    const h = startStartData({
      authenticated: auth.authenticated,
      onFacts: (p) => setFacts((f) => ({ ...f, ...p })),
    });
    return () => h.stop();
  }, [auth.authenticated]);

  // 계정이 막 생겼을 수 있다(다른 PC 의 등록 화면) — 열 때 로그인 상태를 한 번 다시
  useEffect(() => {
    void refreshAuth();
  }, []);

  // 허브 자료로 끝난 단계 · 다 끝냄을 기억한다 — 그리는 동안 맞춘다(React 의 "이전 렌더의 정보 저장" 꼴 · memoAfter 는 새로 끝난 것이 없으면 null 이라
  // 한 번 더 그리고 멈춘다). effect 안에서 setState 하면 연쇄 렌더 — react-hooks/set-state-in-effect(12-02 CI lint 가 잡았다).
  const next = memoAfter(memo, auth, facts);
  if (next) setMemo(next);

  // 바뀐 기억을 브라우저에 적는다(바깥 저장소 맞추기 = effect 의 일) — 열 때 읽은 값은 다시 쓰지 않는다
  const saved = useRef(memo);
  useEffect(() => {
    if (saved.current === memo) return;
    saved.current = memo;
    saveMemo(host, memo);
  }, [host, memo]);

  const remember = (next: StartMemo) => setMemo(next);
  const close = () => {
    saveMemo(host, { ...memo, dismissed: true });
    closeGettingStarted();
  };
  const skipOtherPc = (on: boolean) => {
    const next: StartMemo = { ...memo };
    if (on) next.skipOtherPc = true;
    else delete next.skipOtherPc;
    remember(next);
  };

  const hubHost = hubHostOf(pageHostname());
  const notice = setupNotice(auth);
  return (
    <StartDialogView
      steps={judgeSteps(auth, facts, memo)}
      login={auth.login}
      setupUrl={notice?.kind === 'setup' ? notice.url : null}
      tlsCmd={tlsCmdOf(auth)}
      agents={facts.agents}
      commands={setupCommands(hubHost ?? t().start.steps.otherPc.hostPlaceholder, facts.restPort ?? DEFAULT_REST_PORT, lang())}
      hostKnown={hubHost !== null}
      onClose={close}
      onSkipOtherPc={skipOtherPc}
    />
  );
}

// ── 창 꼴(순수) ──────────────────────────────────────────────────────

export interface StartDialogViewProps {
  steps: StepVerdict[];
  /** 로그인한 ID(① 끝) */
  login: string | null;
  /** 첫 계정 등록 주소(① 계정 0개 · https 만 — authClient setupNotice) */
  setupUrl: string | null;
  /** ① HTTPS 안내의 인증서 만들기 명령(허브가 준 것 — authClient tlsCmdOf · 꾸러미면 꾸러미 도구) */
  tlsCmd: string;
  /** 등록된 에이전트 수(④ 끝) */
  agents: number | null;
  /** ③ 설정 스크립트 한 줄 — 허브 주소 · REST 포트를 채운 것 */
  commands: { ps1: string; sh: string };
  /** 허브 주소를 알았나(아니면 자리표 · 안내 한 줄) */
  hostKnown: boolean;
  onClose: () => void;
  onSkipOtherPc: (skip: boolean) => void;
  /** 시험용 — 기본은 copyText */
  onCopy?: (text: string) => Promise<boolean>;
}

const TITLE_ID = 'getting-started-title';
const INTRO_ID = 'getting-started-intro';
const LINK = `${OUTLINE_CONTROL} px-3 rounded-sm`;
const TEXT_BUTTON = `text-[13px] text-frame-muted underline underline-offset-2 hover:text-frame-strong rounded-sm ${FRAME_FOCUS}`;

/** 창 안에서 Tab 이 닿는 것(보이는 것만) */
function focusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')].filter(
    (el) => el.getClientRects().length > 0,
  );
}

export function StartDialogView(p: StartDialogViewProps) {
  const L = t().start;
  const ref = useRef<HTMLDivElement>(null);
  const finished = finishedCount(p.steps);
  const total = STEP_IDS.length;
  const complete = allFinished(p.steps);

  // 열 때 창에 초점 · 닫으면 연 자리(위 막대 단추 등)로 돌려준다
  useEffect(() => {
    const prev = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
    ref.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      p.onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = focusables(ref.current);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-start sm:items-center justify-center bg-black/60 p-3 sm:p-6 overflow-y-auto">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        aria-describedby={INTRO_ID}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        data-getting-started=""
        data-complete={complete ? '' : undefined}
        className="w-full max-w-xl flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] bg-frame-surface text-frame-primary border border-frame-line rounded-lg shadow-xl focus:outline-none"
      >
        <header className="flex items-start gap-3 px-4 sm:px-5 pt-4 pb-3 border-b border-frame-line">
          <div className="min-w-0">
            <h2 id={TITLE_ID} className="text-base font-semibold text-frame-strong">
              {L.title}
            </h2>
            <p id={INTRO_ID} className="mt-0.5 text-[13px] leading-[18px] text-frame-muted">
              {complete ? L.readyBody : L.intro}
            </p>
          </div>
          <button
            type="button"
            onClick={p.onClose}
            aria-label={L.closeLabel}
            title={L.closeLabel}
            className={`ml-auto flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-sm text-frame-muted hover:text-frame-strong hover:bg-frame-raised ${FRAME_FOCUS}`}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <div className="px-4 sm:px-5 pt-3 flex items-center gap-3 text-xs text-frame-muted">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={finished}
            aria-label={L.progress(finished, total)}
            className="flex-1 h-1.5 rounded-full bg-frame-raised overflow-hidden"
          >
            <span className="block h-full bg-success" style={{ width: `${Math.round((finished / total) * 100)}%` }} />
          </div>
          <span className="whitespace-nowrap">{L.progress(finished, total)}</span>
        </div>

        {complete && (
          <p role="status" data-ready="" className="mx-4 sm:mx-5 mt-3 px-3 py-2 rounded-md border border-success text-success text-sm font-semibold">
            {L.ready}
          </p>
        )}

        <ol className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 flex flex-col gap-5">
          {p.steps.map((s, i) => (
            <li key={s.id} data-step={s.id} data-state={s.state} className="flex gap-3">
              <Mark state={s.state} n={i + 1} />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-frame-strong leading-6">
                  {L.steps[s.id].title}
                  <span className="sr-only"> — {L.state[s.state]}</span>
                </h3>
                <StepBody step={s} p={p} />
              </div>
            </li>
          ))}
        </ol>

        <footer className="flex justify-end gap-2 px-4 sm:px-5 py-3 border-t border-frame-line">
          <button type="button" onClick={p.onClose} className={`${OUTLINE_CONTROL} px-3 rounded-sm`}>
            {complete ? L.close : L.later}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** 단계 표시 — 끝 = 체크(초록) · 건너뜀 = 줄표 · 할 일 = 번호(모양으로도 갈린다 — 색만으로 전하지 않는다) */
function Mark({ state, n }: { state: StepState; n: number }) {
  const base = 'flex-shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full border text-xs font-semibold';
  if (state === 'done')
    return (
      <span aria-hidden="true" data-mark="done" className={`${base} border-success text-success`}>
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12 5 5 9-10" />
        </svg>
      </span>
    );
  if (state === 'skipped')
    return (
      <span aria-hidden="true" data-mark="skipped" className={`${base} border-frame-subtle text-frame-muted`}>
        –
      </span>
    );
  return (
    <span aria-hidden="true" data-mark={state} className={`${base} border-control-line ${state === 'unknown' ? 'text-frame-muted' : 'text-frame-primary'}`}>
      {n}
    </span>
  );
}

const Line = ({ children }: { children: ReactNode }) => <p className="text-[13px] leading-[18px] text-frame-secondary">{children}</p>;
const Sub = ({ children }: { children: ReactNode }) => <p className="mt-1 text-xs leading-4 text-frame-muted">{children}</p>;
const Code = ({ children }: { children: ReactNode }) => <code className="font-mono text-[12px] text-frame-primary">{children}</code>;

/** 붙여 넣을 글 + 복사 단추 — 명령 = 고정폭 · 아무 데서나 줄바꿈(긴 주소) · 예문(prose) = 본문 글꼴 · 낱말 단위 줄바꿈 */
function CopyBox({ text, label, onCopy, prose }: { text: string; label: string; onCopy: (text: string) => Promise<boolean>; prose?: boolean }) {
  const L = t().start;
  const [st, setSt] = useState<'idle' | 'ok' | 'fail'>('idle');
  const face = prose ? 'font-sans text-[13px] break-words' : 'font-mono text-xs break-all';
  return (
    <div className="mt-2">
      <div className="flex items-start gap-2">
        <code
          data-copy-text=""
          className={`flex-1 min-w-0 block px-2 py-1.5 rounded-sm bg-frame-base border border-frame-line ${face} leading-[18px] text-frame-primary whitespace-pre-wrap select-all`}
        >
          {text}
        </code>
        <button
          type="button"
          data-copy=""
          aria-label={`${L.copy} — ${label}`}
          onClick={() => void onCopy(text).then((ok) => setSt(ok ? 'ok' : 'fail'))}
          className={`${OUTLINE_CONTROL} px-2 rounded-sm`}
        >
          {st === 'ok' ? L.copied : L.copy}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {st === 'ok' ? L.copied : ''}
      </span>
      {st === 'fail' && (
        <p role="alert" className="mt-1 text-xs text-red-300">
          {L.copyFail}
        </p>
      )}
    </div>
  );
}

/** 끝난 단계의 명령 · 예문 — 접어 둔다(다른 PC 를 더 붙이거나 에이전트를 더 등록할 때) */
function Again({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="mt-1 group">
      <summary className={`cursor-pointer text-xs text-frame-muted hover:text-frame-strong rounded-sm ${FRAME_FOCUS}`}>{label}</summary>
      {children}
    </details>
  );
}

function StepBody({ step, p }: { step: StepVerdict; p: StartDialogViewProps }) {
  const L = t().start;
  const copy = p.onCopy ?? copyText;
  const unknown = step.state === 'unknown' ? <Sub>{L.unknownNote}</Sub> : null;
  switch (step.id) {
    case 'account': {
      const S = L.steps.account;
      if (step.state === 'done') return <Line>{S.done(p.login ?? '')}</Line>;
      if (step.variant === 'off')
        return (
          <>
            <Line>{S.off}</Line>
            <Sub>{S.offSub}</Sub>
          </>
        );
      if (step.variant === 'https')
        return (
          <>
            <Line>{S.https}</Line>
            <Sub>{rich(S.httpsSub, { cmd: <Code>{p.tlsCmd}</Code> })}</Sub>
          </>
        );
      if (step.variant === 'setup')
        return (
          <>
            <Line>{S.setup}</Line>
            <Sub>{S.setupSub}</Sub>
            {p.setupUrl && (
              <a href={p.setupUrl} target="_blank" rel="noopener noreferrer" className={`${LINK} mt-2`}>
                {S.setupOpen}
              </a>
            )}
          </>
        );
      return unknown;
    }
    case 'thisPc': {
      const S = L.steps.thisPc;
      if (step.state === 'done') return <Line>{S.done}</Line>;
      const off = step.variant === 'off';
      return (
        <>
          <Line>{off ? S.off : S.login}</Line>
          <Sub>{off ? S.offSub : S.loginSub}</Sub>
          {unknown}
        </>
      );
    }
    case 'otherPc': {
      const S = L.steps.otherPc;
      if (step.state === 'skipped' && step.variant === 'off') return <Line>{S.off}</Line>;
      if (step.state === 'skipped')
        return (
          <>
            <Line>{S.skipped}</Line>
            <button type="button" data-unskip="" onClick={() => p.onSkipOtherPc(false)} className={`mt-1 ${TEXT_BUTTON}`}>
              {S.unskip}
            </button>
          </>
        );
      const how = (
        <>
          <CopyBox text={p.commands.ps1} label="PowerShell" onCopy={copy} />
          <details className="mt-2">
            <summary className={`cursor-pointer text-xs text-frame-muted hover:text-frame-strong rounded-sm ${FRAME_FOCUS}`}>{S.shToggle}</summary>
            <Sub>{S.shLead}</Sub>
            <CopyBox text={p.commands.sh} label={S.shToggle} onCopy={copy} />
          </details>
          {!p.hostKnown && <Sub>{S.hostHint}</Sub>}
          <Sub>{S.sub}</Sub>
        </>
      );
      if (step.state === 'done')
        return (
          <>
            <Line>{S.done}</Line>
            <Again label={S.more}>{how}</Again>
          </>
        );
      return (
        <>
          <Line>{S.lead}</Line>
          {step.variant === 'https' && <Sub>{S.https}</Sub>}
          {how}
          {unknown}
          <button type="button" data-skip="" onClick={() => p.onSkipOtherPc(true)} className={`mt-2 ${TEXT_BUTTON}`}>
            {S.skip}
          </button>
        </>
      );
    }
    case 'agent': {
      const S = L.steps.agent;
      const how = (
        <>
          <CopyBox text={S.prompt} label={S.title} onCopy={copy} prose />
          <Sub>{S.sub}</Sub>
        </>
      );
      if (step.state === 'done')
        return (
          <>
            <Line>{S.done(p.agents ?? 0)}</Line>
            <Again label={L.again}>{how}</Again>
          </>
        );
      return (
        <>
          <Line>{S.lead}</Line>
          {how}
          {unknown}
        </>
      );
    }
    case 'first': {
      const S = L.steps.first;
      const links = (
        <div className="mt-2 flex flex-wrap gap-2">
          {(['flow', 'reports'] as const).map((tab) => (
            <a key={tab} href={hashForTab(tab)} onClick={p.onClose} className={LINK}>
              {S.open(navItem(tab).label)}
            </a>
          ))}
        </div>
      );
      return (
        <>
          <Line>{step.state === 'done' ? S.done : S.lead}</Line>
          {step.state !== 'done' && <Sub>{S.sub}</Sub>}
          {unknown}
          {links}
        </>
      );
    }
  }
}
