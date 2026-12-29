import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, RefObject } from 'react';
import axios from 'axios';
import { REPORT_CSS } from './reportCss';
import {
  BlockNode,
  ImageDataContext,
  type Block,
  type ImageBlock,
  type ImageResolver,
  type SectionBlock,
} from './blocks';
import Md from './Md';
import Label from './Label';
import { labelText } from './labelParts';
import { loadNavFolded, saveNavFolded } from './navFold';
import { loadScheme, saveScheme, type ReportScheme } from './reportScheme';
import SchemeButton from './SchemeButton';
import { NO_REPORT_LINKS, ReportLinksContext, type ReportLinkMap } from './reportRefs';
import { hashForReport } from '../../nav/menu';
import ReportVersionPanel, { StaleVersionBanner } from './ReportVersionPanel';
import { StatusBanner } from './StatusBits';
import type { LapsedStatus, ReportStatus } from './statusView';
import { needsVersionsFetch, versionsValidFor, type VersionsResponse } from './versionFormat';
import { escapeHtml } from '../../util/escapeHtml';
import { t } from '../../i18n';

/** Looks of a report (mirrors THEMES in src/reports/schema.ts) */
export type ReportTheme = 'dark' | 'paper' | 'brief';
/** What lies behind the report in a downloaded file — the brief look follows the computer that opens it */
const PAGE_CSS: Record<ReportTheme, string> = {
  dark: 'background:#0b0f1a;',
  paper: 'background:#e7e9ee;',
  brief: 'color-scheme:light dark;background:light-dark(#ffffff,#121827);',
};

const themeClass = (theme: ReportTheme | undefined, scheme: ReportScheme): string =>
  theme === 'paper' ? ' paper' : theme === 'brief' ? ` brief brief-${scheme}` : '';
/** The dashboard names dark or light on the report itself; a file leaves it to the computer that opens it */
const withoutScheme = (rootHtml: string): string =>
  rootHtml.replace(/(<div class="report-root[^"]*?) brief-(?:dark|light)(?=[ "])/, '$1');

export interface ReportData {
  id: number;
  workspaceId: string;
  agentId: string | null;
  template: string;
  name: string | null;
  title: string;
  meta: {
    tag?: string;
    date?: string;
    footer?: string;
    layout?: 'full' | 'plain';
    theme?: ReportTheme;
  } | null;
  blocks: Block[];
  createdAt: string | null;
  /** 그 name 의 상태(서버가 이 판 기준으로 판정 · 없으면 null) — 옛 주소로 들어와도 폐기·철회·이관을 본다. */
  status?: ReportStatus | null;
  /** 새 판으로 풀린 상태(예: 확정 뒤 새 판 = 다시 확인할 것). */
  lapsedStatus?: LapsedStatus | null;
  /** The reports this one points to (src/reports/report-links.ts) — missing when there are none or the hub is older */
  reportLinks?: { id: number; title: string }[];
}

const slugify = (s: string) =>
  (s || 'report')
    .trim()
    .replace(/[^\w가-힣.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'report';

const FONTS_HTML =
  '<link rel="preconnect" href="https://fonts.googleapis.com">' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
  '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500;700;900&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">';

// Only on the dashboard (next to REPORT_CSS, never in the download) — so a file downloaded with the menu folded still has its menu.
const SCREEN_CSS = '.report-root.nav-folded aside{display:none;}';
// Only in the download — links to other reports lead nowhere there, so they read as plain text.
const STANDALONE_CSS =
  '.report-root a[data-hub-link]{color:inherit;text-decoration:none;pointer-events:none;}';

// Wrap rendered .report-root markup into a self-contained, scoped .html document
// (used by both the live download button and the SSR verification script).
export function buildStandaloneHtml(
  title: string,
  reportRootHtml: string,
  theme: ReportTheme = 'dark',
): string {
  // The outer page bg sits behind .report-root (which paints its own themed surface);
  // match it to the theme so there's no dark flash around a paper report.
  const page = PAGE_CSS[theme] ?? PAGE_CSS.dark;
  return (
    '<!DOCTYPE html>\n<html lang="ko">\n<head>\n<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
    `<title>${escapeHtml(title)}</title>\n${FONTS_HTML}\n<style>\n` +
    `html,body{margin:0;padding:0;min-height:100%;${page}}\n` +
    `${REPORT_CSS}\n${STANDALONE_CSS}\n</style>\n</head>\n<body>\n${withoutScheme(reportRootHtml)}\n</body>\n</html>`
  );
}

// ─── image inlining (keeps the download self-contained) ───
// The image block carries only `ref` (image_id); bytes live at GET /images/:ref.
// We pre-fetch each referenced image and inline it as a base64 data: URI BEFORE the
// body renders, so the Image block renders synchronously and the script-less
// outerHTML download snapshot already contains the bytes (no network, no script).

// Walk the (recursive) block tree and collect every image ref, deduped.
export function collectImageRefs(blocks: Block[]): string[] {
  const refs = new Set<string>();
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      if (b.type === 'image' && (b as ImageBlock).ref) refs.add((b as ImageBlock).ref);
      else if (b.type === 'section') walk((b as SectionBlock).blocks ?? []);
    }
  };
  walk(blocks ?? []);
  return [...refs];
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

// Resolve refs → Map<ref, data:URI>. Failures (404/network) are simply omitted →
// the block renders a placeholder, never a broken network <img src>. Only image/*
// blobs are accepted (defense-in-depth — the server already sets a trusted mime).
export async function resolveImages(refs: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  await Promise.allSettled(
    refs.map(async (ref) => {
      const res = await axios.get(`/api/images/${encodeURIComponent(ref)}`, {
        responseType: 'blob',
      });
      const blob = res.data as Blob;
      if (!blob.type.startsWith('image/')) return;
      map.set(ref, await blobToDataUri(blob));
    }),
  );
  return map;
}

// ─── pure presentational body (the .report-root subtree) ──
// No data fetching, no browser-only effects → also server-renderable. Event
// handlers are simply ignored by renderToStaticMarkup. The download export reuses
// this exact structure via the live DOM's outerHTML. `images` (ref → data:URI) is
// provided to image blocks via context; pass it for live render AND for SSR capture
// (renderToStaticMarkup) so inlined images survive — omit it and images render as
// placeholders.
export function ReportBody({
  report,
  activeId = '',
  rootRef,
  images,
  navFolded = false,
  scheme = 'dark',
}: {
  report: ReportData;
  activeId?: string;
  rootRef?: RefObject<HTMLDivElement | null>;
  images?: Map<string, string>;
  /** The section menu is folded away (dashboard only) */
  navFolded?: boolean;
  /** Dark or light — the brief look only */
  scheme?: ReportScheme;
}) {
  const resolveImage = useMemo<ImageResolver>(
    () => (ref: string) => images?.get(ref) ?? null,
    [images],
  );
  // hero renders in <main>; top-level sections drive the sidebar nav (anchor ids).
  const { sections, hero, content } = useMemo(() => {
    const blocks = report.blocks ?? [];
    const secs = blocks.filter((b): b is SectionBlock => b.type === 'section');
    secs.forEach((s, i) => {
      if (!s.id) s.id = `s${i + 1}`;
    });
    const h = blocks.find((b) => b.type === 'hero') ?? null;
    return { sections: secs, hero: h, content: blocks.filter((b) => b !== h) };
  }, [report]);

  const footer = report.meta?.footer ?? report.meta?.date ?? '';
  const themeCls = themeClass(report.meta?.theme, scheme);

  // plain layout (meta.layout:'plain') — no sidebar, centered single-column
  // "document" style for short / reading-focused reports. Title + footer render
  // inline in <main>; same blocks + same download pipeline (outerHTML snapshot).
  if (report.meta?.layout === 'plain') {
    return (
      <ImageDataContext.Provider value={resolveImage}>
        <div className={`report-root plain${themeCls}`} ref={rootRef}>
          <main>
            {!hero && (report.meta?.tag || report.title) && (
              <header className="plain-head">
                {report.meta?.tag && <div className="logo-tag">{report.meta.tag}</div>}
                <h1 className="plain-title">
                  <Label>{report.title}</Label>
                </h1>
              </header>
            )}
            {hero && <BlockNode block={hero} />}
            <div className="content">
              {content.map((b, i) => (
                <BlockNode block={b} key={i} />
              ))}
            </div>
            {footer && (
              <div className="report-footer">
                {report.meta?.footer ? <Md>{footer}</Md> : footer}
              </div>
            )}
          </main>
        </div>
      </ImageDataContext.Provider>
    );
  }

  return (
    <ImageDataContext.Provider value={resolveImage}>
      <div className={`report-root${themeCls}${navFolded ? ' nav-folded' : ''}`} ref={rootRef}>
        <aside>
          <div className="sidebar-logo">
            {report.meta?.tag && <div className="logo-tag">{report.meta.tag}</div>}
            <h2>
              <Label>{report.title}</Label>
            </h2>
          </div>
          <nav>
            {sections.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className={activeId === s.id ? 'active' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  rootRef?.current
                    ?.querySelector<HTMLElement>(`#${CSS.escape(s.id as string)}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                <span className="nav-num">{s.num ?? ''}</span>
                <Label>{s.title}</Label>
              </a>
            ))}
          </nav>
          {footer && (
            <div className="sidebar-footer">{report.meta?.footer ? <Md>{footer}</Md> : footer}</div>
          )}
        </aside>
        <main>
          {hero && <BlockNode block={hero} />}
          <div className="content">
            {content.map((b, i) => (
              <BlockNode block={b} key={i} />
            ))}
          </div>
        </main>
      </div>
    </ImageDataContext.Provider>
  );
}

export default function ReportView({
  reportId,
  onOpenVersion,
  onLoaded,
}: {
  reportId: number;
  /** 판 전환은 위로 알린다 — 빵부스러기 제목·현재 id 를 소유한 것이 ReportsPage 이기 때문. */
  onOpenVersion: (id: number, title: string) => void;
  /** 본문이 왔다 — 주소(#/reports/<id>)로 들어와 워크스페이스 · 제목을 모르던 빵부스러기가 채운다 */
  onLoaded?: (r: Pick<ReportData, 'id' | 'workspaceId' | 'title'>) => void;
}) {
  // 알림 함수는 부르는 쪽이 그릴 때마다 새로 만든다 — 받기 effect 가 그것 때문에 다시 돌지 않게 마지막 것을 ref 로
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });
  // Keyed by id so a stale fetch never paints over a newer one, and so we never
  // setState synchronously in the effect body (the reset is implicit: when
  // reportId changes, loaded.id !== reportId ⇒ shows loading until the fetch lands).
  const [loaded, setLoaded] = useState<{
    id: number;
    report: ReportData | null;
    images: Map<string, string>;
    error: string | null;
  }>({
    id: reportId,
    report: null,
    images: new Map(),
    error: null,
  });
  const [activeId, setActiveId] = useState<string>('');
  // 판 이력. name 이 없는 리포트는 애초에 묶음이 아니라 조회하지 않는다.
  // ⚠️ **폴링하지 않는다** — 리포트를 열 때 한 번만. 응답이 판 수에 비례하고 서버가 tag 추출을
  //    위해 문서를 파싱한다(26판 묶음 실측 6.1ms). REST 와 MCP 가 한 프로세스라 그만큼 둘 다 멈춘다.
  //    그래도 **열 때마다 한 번은** 받는다: 개수뿐 아니라 "지금 옛 판인가"(latestId)를 알아야
  //    경고 배너를 띄울 수 있고, 그건 화면 정확성 문제라 미룰 수 없다.
  const [versions, setVersions] = useState<VersionsResponse | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [navFolded, setNavFolded] = useState(() => loadNavFolded(window.innerWidth));
  // Read before the first paint, so a report never shows the other ground for a moment
  const [scheme, setScheme] = useState(() => loadScheme());
  // Where the reader was in a report they left through a link — Back returns to that place
  const leftAt = useRef(new Map<number, number>());

  useEffect(() => {
    let cancelled = false;
    // Fetch the report, then inline every referenced image as a data: URI BEFORE
    // first paint. The body renders only once images resolve, so the live DOM
    // always carries the bytes → the synchronous download snapshot stays
    // self-contained with no race (no <img src=/api/...> ever reaches the DOM).
    (async () => {
      try {
        const r = await axios.get<ReportData>(`/api/reports/${reportId}`);
        const report = r.data;
        const images = await resolveImages(collectImageRefs(report.blocks ?? []));
        if (!cancelled) {
          setLoaded({ id: reportId, report, images, error: null });
          onLoadedRef.current?.({ id: reportId, workspaceId: report.workspaceId, title: report.title });
        }
      } catch {
        if (!cancelled) {
          setLoaded({
            id: reportId,
            report: null,
            images: new Map(),
            error: t().reports.view.loadFail,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reportId]);

  const report = loaded.id === reportId ? loaded.report : null;
  const images = loaded.id === reportId ? loaded.images : undefined;
  const error = loaded.id === reportId ? loaded.error : null;
  const links = useMemo<ReportLinkMap>(
    () =>
      report?.reportLinks?.length
        ? new Map(report.reportLinks.map((l) => [l.id, labelText(l.title)]))
        : NO_REPORT_LINKS,
    [report],
  );

  useLayoutEffect(() => {
    const top = report ? leftAt.current.get(report.id) : undefined;
    if (top === undefined || !report || !scrollRef.current) return;
    leftAt.current.delete(report.id);
    scrollRef.current.scrollTop = top;
  }, [report]);

  // A link to another report is an ordinary hash link (the Reports tab follows the address). A report opened from the list has no
  // address of its own yet, so write it before leaving — otherwise Back would have nothing to return to.
  const onReportClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (!(e.target instanceof Element) || !e.target.closest('a[data-hub-link]')) return;
    leftAt.current.set(reportId, scrollRef.current?.scrollTop ?? 0);
    window.history.replaceState(window.history.state, '', hashForReport(reportId));
  };

  const toggleNav = () => {
    setNavFolded(!navFolded);
    saveNavFolded(!navFolded);
  };

  const changeScheme = (next: ReportScheme) => {
    setScheme(next);
    saveScheme(next);
  };

  // 판 이력 — 리포트가 도착한 뒤 (workspaceId, name) 으로 한 번. 실패는 조용히 넘긴다:
  // 이력을 못 받은 것이 리포트를 못 읽는 것은 아니므로 본문 렌더를 막지 않는다.
  const reportName = report?.name ?? null;
  const reportWs = report?.workspaceId ?? null;
  useEffect(() => {
    // name 없는 리포트는 묶음이 아니다 → 그냥 안 부른다. **여기서 setState 하지 않는다** —
    // effect 본문의 동기 setState 는 렌더를 연쇄시키고, eslint 가 오류로 막는다.
    //
    // ⚠️ null 검사를 needsVersionsFetch 안에도 두고 여기에도 둔다. 함수가 타입 술어가 아니라
    //    TS 가 아래 `encodeURIComponent(reportWs)` 에서 좁혀진 타입을 못 얻기 때문이다.
    //    (이 줄을 지웠다가 그때의 `npm run check` 는 통과하고 `npm run build` 에서 터졌다 — 지금은 check 가
    //     typecheck:ui(tsc -b)로 hub-ui 앱 소스도 타입체크한다.)
    if (!reportWs || !reportName) return;
    if (!needsVersionsFetch(versions, reportWs, reportName)) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await axios.get<VersionsResponse>(
          `/api/workspaces/${encodeURIComponent(reportWs)}/reports/versions`,
          { params: { name: reportName } },
        );
        if (!cancelled) setVersions(r.data);
      } catch {
        if (!cancelled) setVersions(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reportWs, reportName, versions]);

  // 판정은 versionFormat.ts 의 순수 함수가 소유한다(테스트·고장 주입이 닿도록).
  const vdata = versionsValidFor(versions, reportId);
  const isStale = vdata != null && vdata.latestId !== reportId;

  // Highlight the nav entry for the section currently in view.
  useEffect(() => {
    const scrollEl = scrollRef.current;
    const root = rootRef.current;
    if (!scrollEl || !root || !report) return;
    const sectionEls = Array.from(root.querySelectorAll<HTMLElement>('.section'));
    if (!sectionEls.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActiveId((e.target as HTMLElement).id);
        });
      },
      { root: scrollEl, threshold: 0.08, rootMargin: '0px 0px -70% 0px' },
    );
    sectionEls.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [report]);

  // Self-contained .html export: the rendered .report-root + scoped CSS + fonts.
  const download = () => {
    const root = rootRef.current;
    if (!root || !report) return;
    const blob = new Blob(
      [buildStandaloneHtml(labelText(report.title), root.outerHTML, report.meta?.theme ?? 'dark')],
      {
        type: 'text/html;charset=utf-8',
      },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // 옛 판은 파일명에 id 를 박는다. 판마다 제목이 같아서, 안 박으면 최신본과 **같은 이름의
    // 파일**이 되어 화면 밖(다운로드 폴더)에서는 구분할 방법이 사라진다.
    a.download = isStale
      ? `${slugify(report.title)}-r${report.id}.html`
      : `${slugify(report.title)}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;

  // ⚠️ 예전엔 여기서 `if (!report) return <로딩 중…>` 으로 **전체를 갈아치웠다**. 그러면 판을
  // 바꿀 때마다 툴바·판 이력 패널·경고 배너까지 통째로 사라졌다 돌아온다(MutationObserver
  // 실측 69~119ms). 그 셋은 **본문이 아니라 판 목록에 의존**하므로 로딩 중에도 그대로 둔다 —
  // 로딩 표시는 본문 자리에서만 한다.
  //
  // 제목은 본문이 아직 없을 때 판 목록에서 가져온다(목록이 각 판의 title 을 갖고 있다).
  const title = report?.title ?? vdata?.versions.find((v) => v.id === reportId)?.title ?? '';
  const L = t().reports.view;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* toolbar (dashboard chrome — excluded from the export) */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-gray-700 bg-gray-950 flex-shrink-0">
        <div className="flex items-center gap-2 flex-1 min-w-16">
          {report && report.meta?.layout !== 'plain' && (
            <button
              onClick={toggleNav}
              aria-expanded={!navFolded}
              className="text-xs rounded px-2 py-1 border flex-shrink-0 bg-gray-800 border-gray-600 text-gray-300 hover:text-white hover:border-gray-500"
              title={navFolded ? L.navOpenTitle : L.navFoldTitle}
            >
              {navFolded ? L.navOpen : L.navFold}
            </button>
          )}
          <span className="text-xs text-gray-400 truncate" title={labelText(title)}>
            {labelText(title)}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SchemeButton theme={report?.meta?.theme} scheme={scheme} onChange={changeScheme} />
          {vdata != null && vdata.count > 1 && (
            <button
              onClick={() => setShowVersions((v) => !v)}
              aria-expanded={showVersions}
              className={`text-xs rounded px-3 py-1 border ${
                showVersions
                  ? 'bg-gray-700 border-gray-500 text-white'
                  : 'bg-gray-800 border-gray-600 text-gray-300 hover:text-white hover:border-gray-500'
              }`}
              title={L.versionsTitle(vdata.count)}
            >
              {L.versionsButton(vdata.count)}
            </button>
          )}
          <button
            onClick={download}
            disabled={!report}
            className="text-xs bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded px-3 py-1"
          >
            {L.download}
          </button>
        </div>
      </div>

      {report && (
        <StatusBanner status={report.status ?? null} lapsed={report.lapsedStatus ?? null} />
      )}

      {isStale && vdata && (
        <StaleVersionBanner
          currentId={reportId}
          latestId={vdata.latestId}
          onOpenLatest={() => onOpenVersion(vdata.latestId, title)}
        />
      )}

      {showVersions && vdata && (
        <ReportVersionPanel
          data={vdata}
          currentId={reportId}
          onOpen={(id) => {
            if (id !== reportId)
              onOpenVersion(id, vdata.versions.find((v) => v.id === id)?.title ?? title);
          }}
        />
      )}

      {/* scroll area hosting the natively-rendered report */}
      <div className="flex-1 min-h-0 overflow-auto" ref={scrollRef} onClick={onReportClick}>
        <style>{REPORT_CSS + SCREEN_CSS}</style>
        {report ? (
          <ReportLinksContext.Provider value={links}>
            <ReportBody report={report} activeId={activeId} rootRef={rootRef} images={images} navFolded={navFolded} scheme={scheme} />
          </ReportLinksContext.Provider>
        ) : (
          <div className="p-6 text-xs text-gray-500">{L.loading}</div>
        )}
      </div>
    </div>
  );
}
