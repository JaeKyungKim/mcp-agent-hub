// 접속 기기 탭의 작은 조각(11-09 개편 · Claude Design 2차 시안을 대시보드 회색 계열로 옮김 — Machines 탭 B안과 같은 결).
// 규칙은 없다(그리기만) — 표시 규칙은 devicesView.ts · authView.ts.
import type { ReactNode } from 'react';

export const card = 'rounded-lg border border-gray-700 bg-gray-800/70';
export const btnBase = 'inline-flex items-center justify-center gap-1 rounded px-2.5 py-1 text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed';
/** 주 단추(허용) */
export const btnPrimary = `${btnBase} bg-blue-600 text-white hover:bg-blue-500`;
/** 보조 단추(새로고침 · 알림 켜기 · 연장 · 확인 · 거절) */
export const btnSecondary = `${btnBase} border border-gray-600 bg-gray-800 text-gray-100 hover:bg-gray-700`;
/** 끊는 단추(회수 · 끊기) */
export const btnDanger = `${btnBase} border border-red-800 text-red-300 hover:bg-red-900/40`;

const PILL: Record<'gray' | 'amber' | 'green' | 'blue' | 'red', string> = {
  gray: 'border-gray-600 text-gray-300',
  amber: 'border-amber-600/70 bg-amber-900/30 text-amber-300',
  green: 'border-green-700/70 bg-green-900/30 text-green-300',
  blue: 'border-blue-700/70 bg-blue-900/30 text-blue-200',
  red: 'border-red-700/70 bg-red-900/30 text-red-300',
};

export function Pill({ tone = 'gray', children, title }: { tone?: keyof typeof PILL; children: ReactNode; title?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 whitespace-nowrap ${PILL[tone]}`} title={title}>
      {children}
    </span>
  );
}

/** 탭 안의 큰 칸(할 일 · 주소별 접속 · 로그인 · 자격 · 지표) */
export function Section({ title, badge, note, children }: { title: string; badge?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {badge}
        {note && <span className="text-xs text-gray-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** 카드 머리(제목 · 수 · 오른쪽 글) */
export function CardHead({ icon, title, count, right, sub }: { icon?: GlyphName; title: string; count?: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-gray-700 px-4 py-3">
      {icon && (
        <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded bg-gray-700/70 text-gray-300">
          <Glyph name={icon} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          {count !== undefined && <span className="text-xs text-gray-400">{count}</span>}
        </div>
        {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
      </div>
      {right && <div className="w-full text-xs text-gray-400 md:w-auto md:text-right">{right}</div>}
    </div>
  );
}

export type GlyphName = 'link' | 'warn' | 'layers' | 'globe' | 'clock' | 'terminal' | 'script' | 'plug' | 'key' | 'gear' | 'bell' | 'refresh' | 'monitor';

const GLYPHS: Record<GlyphName, ReactNode> = {
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  warn: <path d="M12 4 2.5 20h19zM12 10v4M12 17h.01" />,
  layers: <path d="M12 4 4 8l8 4 8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  terminal: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="m7.5 10 2.5 2-2.5 2M12 15h4" />
    </>
  ),
  script: (
    <>
      <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" />
      <path d="M14 3v4h4M10.5 12 9 13.5l1.5 1.5M13.5 12l1.5 1.5-1.5 1.5" />
    </>
  ),
  plug: <path d="M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" />,
  key: (
    <>
      <circle cx="8" cy="15" r="3.5" />
      <path d="m10.5 12.5 8-8M16 7l2 2M14 9l1.5 1.5" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>
  ),
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />,
  refresh: <path d="M19 12a7 7 0 1 1-2.05-4.95M19 4.5V8h-3.5" />,
  monitor: (
    <>
      <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
      <path d="M9 20h6M12 16.5V20" />
    </>
  ),
};

export function Glyph({ name, className = 'h-4 w-4' }: { name: GlyphName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {GLYPHS[name]}
    </svg>
  );
}

/** 이름 · 값 두 칸 줄(짝지은 머신 · 대시보드 로그인 카드) */
export function KV({ k, children, tone }: { k: string; children: ReactNode; tone?: string }) {
  return (
    <div className="flex gap-3 text-xs">
      <span className="w-20 flex-shrink-0 whitespace-nowrap text-gray-500">{k}</span>
      <span className={`min-w-0 ${tone ?? 'text-gray-200'}`}>{children}</span>
    </div>
  );
}
