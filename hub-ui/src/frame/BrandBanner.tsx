// 브랜드 배너 — 공지 줄 아래 96px 띠(기획 "브랜드 배너" 11-14 · docs/claude/frame.md). 원본 그림(PNG)을 Design System 의 BrandBanner 꼴대로
// SVG 로 다시 그렸다(선명 · 색 = 토큰 · 그림 파일 0). 왼쪽 = 이름(28px) + 한 줄 설명 · 오른쪽 = 색 블록 + 점 격자.
// 그림은 장식 — aria-hidden · focusable=false · 720px 이하 숨김. ⛔ 배너 안에 단추 · 링크를 넣지 않는다(접기 단추는 위 막대 — BannerToggle).
// 언제 그리나 = frameOptions.ts(결정 ① · Flow 탭만) · useBrandBanner.ts.
import { t } from '../i18n';
import { BANNER_ID } from './frameOptions';
import { FRAME_FOCUS } from './frameStyle';

/** 점 격자 — Design System 의 자리 그대로(아래 두 줄 다섯 + 위 오른쪽 둘) */
const DOTS: ReadonlyArray<readonly [number, number]> = [
  ...[248, 272, 296, 320, 344].flatMap((x) => [64, 88].map((y) => [x, y] as const)),
  [320, 40],
  [344, 40],
];

export function BannerArt() {
  return (
    <svg
      viewBox="0 0 352 96"
      width="352"
      height="96"
      aria-hidden="true"
      focusable="false"
      data-banner-art=""
      className="hidden over720:block h-full w-auto flex-shrink-0"
    >
      <rect x="0" y="-8" width="96" height="64" rx="6" className="fill-accent" />
      <rect x="0" y="64" width="96" height="40" rx="6" className="fill-frame-raised" />
      <rect x="104" y="16" width="96" height="88" rx="6" className="fill-action" />
      <rect x="208" y="-8" width="88" height="56" rx="6" className="fill-notice-bg" />
      <circle cx="224" cy="76" r="8" className="fill-success" />
      {DOTS.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="2" className="fill-frame-line" />
      ))}
    </svg>
  );
}

export function BrandBanner() {
  const L = t().frame.banner;
  return (
    <div
      id={BANNER_ID}
      data-brand-banner=""
      className="flex items-center justify-between gap-6 h-24 pl-4 bg-frame-base border-b border-frame-line overflow-hidden flex-shrink-0"
    >
      <div className="min-w-0 pr-4">
        <p className="text-[28px] leading-[30px] font-bold text-frame-strong truncate">
          MCP Agent Hub
        </p>
        <p className="mt-1 text-[13px] leading-[18px] text-frame-muted truncate">{L.tagline}</p>
      </div>
      <BannerArt />
    </div>
  );
}

/** 결정 ① "접기" 일 때만 — 위 막대의 브랜드 바로 뒤(배너 안 단추 없음 · 위 막대 오른쪽 묶음에 단추를 더하지 않음 — 두 규칙을 지키는 자리) */
export function BannerToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  const L = t().frame.banner;
  const label = collapsed ? L.expand : L.collapse;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={collapsed ? undefined : BANNER_ID}
      aria-label={label}
      title={label}
      data-banner-toggle=""
      className={`inline-flex items-center justify-center w-6.5 h-6.5 flex-shrink-0 rounded-sm text-frame-muted hover:text-frame-strong hover:bg-frame-raised ${FRAME_FOCUS}`}
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="w-4 h-4"
      >
        <path d={collapsed ? 'M4 6l4 4 4-4' : 'M4 10l4-4 4 4'} />
      </svg>
    </button>
  );
}
