// The list of scenarios — of every workspace, grouped, or of the one that is picked: a picture, the title, game or web app, how the demo went, who
// wrote it. The head of a group leads to that workspace alone, and the parts of a story stand together. A search, chips by kind and the order stand
// on top, as over the boards of the Kanban tab; what they leave is worked out in scenarioView.ts. New ones appear by themselves (useHubScenarios.ts
// follows the change events). Archived ones and the two samples of the dashboard are folded; with nothing else to show the samples are open.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { Glyph } from '../kanban/kanbanIcons';
import { btnLine, btnQuiet, choice, groupHead, searchField, selectField, stickyRow, tag, underStickyRow } from '../kanban/kanbanStyle';
import { shortAgent } from '../kanban/kanbanView';
import type { LookObject, ScenarioDoc, Series } from './engine';
import { Extras, NO_EXTRAS } from './extras';
import { SAMPLES, sampleDemo, sampleSheet } from './samples';
import { hubSheet, versionOf } from './scenarioData';
import { demoText, hashForScenario, KIND_PICKS, kindText, LIST_SORTS, LIST_VIEW, liveliest, scenarioListing, type Bunch, type Listing, type ListSort, type ListView } from './scenarioView';
import { PlaceStill } from './PlaceStill';
import { useLooks } from './useLooks';
import type { DemoResult, HubScenarioCard, HubScenarios } from './wire';

/** Width by height of a picture in the list */
const RATIO = 16 / 11;

/** Which of the folded ones are open */
export interface Folds {
  archived: boolean;
  samples: boolean;
}

export interface ListProps {
  /** every workspace, the archived ones too */
  hub: HubScenarios;
  /** null = every workspace, grouped */
  workspace: string | null;
  /** the hub has no workspace at all */
  none?: boolean;
  view: ListView;
  onView: (v: ListView) => void;
  folds: Folds;
  onFolds: (f: Folds) => void;
  /** one workspace alone, or every one again (null) */
  onWorkspace: (choice: string | null) => void;
}

/** The list — pure but for its pictures (tests draw it) */
export function ScenarioListView({ hub, workspace, none = false, view, onView, folds, onFolds, onWorkspace }: ListProps) {
  const L = t().scenarios.list;
  const title = useRef<HTMLHeadingElement>(null);
  const list = scenarioListing(hub.scenarios, workspace, view);
  const nothing = list.total === 0;
  // the button that was pressed is not in the new list: the keyboard goes on from the title
  const goTo = (choice: string | null) => {
    onWorkspace(choice);
    title.current?.focus({ preventScroll: true });
  };
  return (
    <section aria-label={t().scenarios.title}>
      <div className="bg-frame-surface px-4 md:px-6 pt-5 pb-[17px]">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 ref={title} tabIndex={-1} className="text-2xl md:text-[28px] leading-tight font-bold text-frame-strong outline-none">
            {t().scenarios.title}
          </h2>
          <p role="status" className="text-sm text-frame-muted tabular-nums">
            {list.shown < list.total ? L.countOf(list.shown, list.total) : workspace === null && !nothing ? L.countAll(list.workspaces, list.total) : L.count(list.total)}
          </p>
          {workspace !== null && (
            <button type="button" onClick={() => goTo(null)} className={`${btnQuiet} -my-3 -ml-3 md:ml-auto`}>
              {L.everyWorkspace}
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[15px] text-frame-secondary break-keep">{L.lead}</p>
      </div>
      {hub.scenarios.some((s) => workspace === null || s.workspace === workspace) && <Tools list={list} view={view} onView={onView} />}

      <div className="@container/list px-4 md:px-6 pt-3 pb-10 flex flex-col gap-6">
        {workspace !== null
          ? list.groups.map((g) => <Lines key={g.workspace} bunches={g.bunches} />)
          : list.groups.length > 0 && (
              <div className={`grid gap-x-4 gap-y-6 items-start ${columns(MOST_COLUMNS)}`}>
                {list.groups.map((g) => (
                  <section key={g.workspace} aria-label={g.workspace} data-group={g.workspace} className={`min-w-0 ${spans(g.across)}`}>
                    <h3 className={`z-[5] bg-frame-base ${underStickyRow}`}>
                      <button type="button" onClick={() => goTo(g.workspace)} className={groupHead}>
                        <span className="truncate">{g.workspace}</span>
                        <span className="flex-none font-medium text-frame-muted tabular-nums">{L.count(g.scenarios.length)}</span>
                        <span className="ml-auto flex-none inline-flex items-center gap-1 text-[13px] font-normal text-frame-muted group-hover:text-frame-strong">
                          {L.only}
                          <Glyph name="back" className="rotate-180" />
                        </span>
                      </button>
                    </h3>
                    <Lines bunches={g.bunches} across={g.across} inGroup />
                  </section>
                ))}
              </div>
            )}
        {nothing ? (
          <p className="max-w-[72ch] rounded-md border border-frame-line bg-frame-surface p-4 text-[15px] leading-6 text-frame-secondary break-keep">{none ? L.noWorkspace : workspace === null ? L.emptyAll : L.empty}</p>
        ) : (
          list.shown === 0 && (
            <p className="flex flex-wrap items-center gap-3 text-[15px] text-frame-muted">
              {L.noMatch}
              <button type="button" onClick={() => onView({ ...LIST_VIEW, sort: view.sort })} className={btnLine}>
                {L.clear}
              </button>
            </p>
          )
        )}

        {list.archived.length > 0 && (
          <Fold label={L.archived(list.archived.length)} open={folds.archived} onToggle={() => onFolds({ ...folds, archived: !folds.archived })}>
            <Lines bunches={list.archived.map((s) => ({ series: null, scenarios: [s] }))} named={workspace === null} />
          </Fold>
        )}
        <Fold label={L.samples(SAMPLES.length)} open={nothing || folds.samples} onToggle={nothing ? undefined : () => onFolds({ ...folds, samples: !folds.samples })}>
          <p className="text-sm text-frame-muted break-keep">{L.samplesNote}</p>
          <Cards>
            {SAMPLES.map((s) => (
              <Card
                key={s.name}
                name={s.name}
                href={hashForScenario(s.name)}
                kind={kindText({ kind: s.doc.kind, device: s.doc.kind === 'app' ? s.doc.device : undefined })}
                title={s.doc.title}
                sizes={sizesOf(s.doc, s.objects.length)}
                demo={sampleDemo(s)}
                by={L.sampleBy}
                picture={<Picture doc={s.doc} objects={s.objects} sheetUrl={sampleSheet} />}
              />
            ))}
          </Cards>
        </Fold>
      </div>
    </section>
  );
}

/** A search, the order, and the chips — which stay on top while the list scrolls */
function Tools({ list, view, onView }: { list: Listing; view: ListView; onView: (v: ListView) => void }) {
  const L = t().scenarios.list;
  return (
    <>
      <div className="-mt-px bg-frame-surface px-4 md:px-6 pb-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <span className="relative flex-[1_1_16rem] md:max-w-[360px]">
          <Glyph name="search" className="absolute left-3.5 top-3.5 text-frame-muted" />
          <input type="search" aria-label={L.search} placeholder={L.searchHint} value={view.query} onChange={(e) => onView({ ...view, query: e.target.value })} className={searchField} />
        </span>
        <label className="flex items-center gap-2.5 text-sm text-frame-muted">
          {L.sort}
          <select value={view.sort} onChange={(e) => onView({ ...view, sort: e.target.value as ListSort })} className={selectField}>
            {LIST_SORTS.map((s) => (
              <option key={s} value={s}>
                {L.sorts[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div role="group" aria-label={L.kindLabel} className={stickyRow}>
        {KIND_PICKS.map((k) => (
          <button key={k} type="button" data-kind={k} aria-pressed={view.kind === k} onClick={() => onView({ ...view, kind: k })} className={choice(view.kind === k, false)}>
            {L.kinds[k]}
            <span className="tabular-nums font-normal text-frame-muted">{list.kinds[k]}</span>
          </button>
        ))}
      </div>
    </>
  );
}

const sizesOf = (doc: ScenarioDoc, objects: number): string => {
  const L = t().scenarios.list;
  return doc.kind === 'game' ? `${L.scenes(doc.scenes.length)} · ${L.objects(objects)}` : L.screens(doc.screens.length);
};

/** A folded part of the list — `onToggle` absent = it is always open, with a plain heading */
function Fold({ label, open, onToggle, children }: { label: string; open: boolean; onToggle?: () => void; children: ReactNode }) {
  const head = 'text-[15px] leading-6 font-semibold';
  return (
    <section className="flex flex-col gap-3">
      {onToggle ? (
        <button type="button" aria-expanded={open} onClick={onToggle} className={`self-start min-h-11 flex items-center gap-2 ${head} text-frame-muted hover:text-frame-strong ${FRAME_FOCUS}`}>
          <Glyph name="down" className={open ? '' : '-rotate-90'} />
          {label}
        </button>
      ) : (
        <h3 className={`${head} text-frame-strong`}>{label}</h3>
      )}
      {open && children}
    </section>
  );
}

/** As many columns as have room for lines of 30rem with 1rem between them. A group is as wide as it has lines, so that small groups stand beside
 *  each other. Measured by the browser and not by a script: a list that is shown again stands as it did, and so does its scroll position. */
const COLUMNS = ['grid-cols-[minmax(0,1fr)]', '@min-[61rem]/list:grid-cols-2', '@min-[92rem]/list:grid-cols-3', '@min-[123rem]/list:grid-cols-4'];
const SPANS = ['', '@min-[61rem]/list:col-span-2', '@min-[92rem]/list:col-span-3', '@min-[123rem]/list:col-span-4'];
const MOST_COLUMNS = COLUMNS.length;
const columns = (most: number): string => COLUMNS.slice(0, most).join(' ');
const spans = (lines: number): string => SPANS.slice(0, lines).join(' ');

const Cards = ({ across = MOST_COLUMNS, children }: { across?: number; children: ReactNode }) => <ul className={`grid gap-4 ${columns(across)}`}>{children}</ul>;

/** `across` = no more lines than this beside each other · `inGroup` = under the head of a workspace · `named` = each says which workspace it is of */
function Lines({ bunches, across, inGroup = false, named = false }: { bunches: readonly Bunch[]; across?: number; inGroup?: boolean; named?: boolean }) {
  const line = (s: HubScenarioCard, alone: boolean) => <Line key={`${s.workspace}/${s.name}`} scenario={s} alone={alone} named={named} />;
  const Head = inGroup ? 'h4' : 'h3';
  return (
    <Cards across={across}>
      {bunches.map(({ series, scenarios }) =>
        series === null ? (
          scenarios.map((s) => line(s, true))
        ) : (
          <li key={`series ${series}`} className="col-span-full min-w-0">
            <section aria-label={series} data-series={series} className="border-y border-frame-line pt-2 pb-3 sm:rounded-md sm:border-x sm:px-3">
              <Head className="pb-2 flex flex-wrap items-baseline gap-x-2 text-[15px] leading-6 font-semibold text-frame-strong break-keep wrap-anywhere">
                {series}
                <span className="text-[13px] font-medium text-frame-muted tabular-nums">{t().scenarios.series.count(scenarios.length)}</span>
              </Head>
              <Cards across={across}>{scenarios.map((s) => line(s, false))}</Cards>
            </section>
          </li>
        ),
      )}
    </Cards>
  );
}

/** `alone` = no other part of its series stands beside it, so it says what the story is called */
function Line({ scenario: s, alone, named }: { scenario: HubScenarioCard; alone: boolean; named: boolean }) {
  const L = t().scenarios.list;
  return (
    <Card
      name={s.name}
      workspace={s.workspace}
      named={named}
      href={hashForScenario(s.name, { workspace: s.workspace })}
      kind={kindText(s)}
      series={s.series}
      alone={alone}
      title={s.title}
      sizes={`${s.kind === 'game' ? `${L.scenes(s.places)} · ${L.objects(s.objects)}` : L.screens(s.places)} · ${t().scenarios.version(s.version)}`}
      demo={s.demo}
      by={shortAgent(s.agent, s.workspace)}
      at={s.updatedAt}
      archived={s.archivedAt !== null}
      picture={<StoredPicture workspace={s.workspace} name={s.name} version={s.version} />}
    />
  );
}

function Card({
  name,
  workspace,
  named,
  href,
  kind,
  series,
  alone = false,
  title,
  sizes,
  demo,
  by,
  at,
  archived,
  picture,
}: {
  name: string;
  /** absent = one of the samples */
  workspace?: string;
  named?: boolean;
  href: string;
  kind: string;
  series?: Series;
  alone?: boolean;
  title: string;
  sizes: string;
  demo: DemoResult | null;
  by: string;
  at?: string;
  archived?: boolean;
  picture: ReactNode;
}) {
  const L = t().scenarios.list;
  const S = t().scenarios.series;
  const went = demoText(demo);
  return (
    <li>
      <a
        href={href}
        data-scenario={name}
        data-workspace={workspace}
        aria-label={L.open([title, ...(series ? [S.partOf(series.name, series.part)] : []), ...(named ? [workspace] : [])].join(' — '))}
        className={`group h-full scroll-mt-28 rounded-md border border-frame-raised bg-frame-surface overflow-hidden grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] hover:bg-frame-raised hover:border-control-line ${archived ? 'opacity-75' : ''} ${FRAME_FOCUS}`}
      >
        <span aria-hidden="true" className="block bg-frame-base" style={{ aspectRatio: RATIO }}>
          {picture}
        </span>
        <span className="min-w-0 p-4 flex flex-col items-start justify-center gap-1.5 text-sm leading-[22px]">
          <span className="max-w-full flex flex-wrap gap-1.5">
            <span className={tag}>{kind}</span>
            {series && (
              <span className={`${tag} min-w-0 inline-flex gap-1.5`}>
                {alone && <span className="truncate">{series.name}</span>}
                <span className="flex-none">{S.part(series.part)}</span>
              </span>
            )}
            {archived && <span className={tag}>{L.archivedTag}</span>}
          </span>
          <span className="text-lg leading-snug font-bold text-frame-strong break-keep wrap-anywhere">
            {title}
            {named && <span className="block text-[13px] leading-5 font-normal text-frame-muted">{workspace}</span>}
          </span>
          <span className="text-frame-secondary tabular-nums">{sizes}</span>
          <DemoLine {...went} />
          <span className="text-frame-muted wrap-anywhere">
            {by}
            {at && <span className="tabular-nums"> · {fmtDateTime(at)}</span>}
          </span>
        </span>
      </a>
    </li>
  );
}

/** How the demo went — green when it came through, amber with where and why when it stopped */
export function DemoLine({ ok, text }: ReturnType<typeof demoText>) {
  return <span className={`break-keep wrap-anywhere ${ok ? 'text-success' : ok === false ? 'text-notice-text' : 'text-frame-muted'}`}>{text}</span>;
}

function Picture({ doc, objects, pictures = NO_EXTRAS.pictures, sheetUrl }: { doc: ScenarioDoc; objects: readonly LookObject[]; pictures?: Extras['pictures']; sheetUrl: (image: string) => string }) {
  const looks = useLooks(doc.kind === 'game' ? objects : null, sheetUrl);
  const extras = useMemo(() => ({ ...NO_EXTRAS, pictures }), [pictures]);
  return (
    <Extras value={extras}>
      <PlaceStill doc={doc} looks={looks} place={doc.kind === 'game' ? liveliest(doc) : doc.start} ratio={RATIO} zoom={2} />
    </Extras>
  );
}

/** The picture of a stored scenario — its document is asked for when the line comes near the screen */
function StoredPicture({ workspace, name, version }: { workspace: string; name: string; version: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [got, setGot] = useState<{ doc: ScenarioDoc; objects: LookObject[]; pictures: Extras['pictures'] } | null>(null);
  useEffect(() => {
    if (near || !box.current) return;
    const seen = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '400px' });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let alive = true;
    versionOf(workspace, name, version).then(
      (d) => {
        if (alive) setGot(d.version);
      },
      () => undefined, // no picture — the words of the line stand on their own
    );
    return () => {
      alive = false;
    };
  }, [near, workspace, name, version]);
  return (
    <span ref={box} className="block w-full h-full">
      {got && <Picture doc={got.doc} objects={got.objects} pictures={got.pictures} sheetUrl={hubSheet} />}
    </span>
  );
}
