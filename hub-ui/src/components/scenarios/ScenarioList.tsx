// The list of scenarios — a picture, the title, game or web app, how the demo went, who wrote it. New ones appear by themselves (the page
// follows the change events). Archived ones and the two samples of the dashboard are folded; with nothing else to show the samples are open.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { Glyph } from '../kanban/kanbanIcons';
import { tag } from '../kanban/kanbanStyle';
import { shortAgent } from '../kanban/kanbanView';
import type { LookObject, ScenarioDoc } from './engine';
import { SAMPLES, sampleDemo, sampleSheet } from './samples';
import { hubSheet, versionOf } from './scenarioData';
import { demoText, hashForScenario, kindText, liveliest } from './scenarioView';
import { PlaceStill } from './PlaceStill';
import { useLooks } from './useLooks';
import type { DemoResult, ScenarioCard, ScenarioList } from './wire';

/** Width by height of a picture in the list */
const RATIO = 16 / 11;

/** Which of the folded ones are open */
export interface Folds {
  archived: boolean;
  samples: boolean;
}

/** The list — pure but for its pictures (tests draw it). `workspace` null = the hub has none yet. */
export function ScenarioListView({ workspace, list, folds, onFolds }: { workspace: string | null; list: ScenarioList | null; folds: Folds; onFolds: (f: Folds) => void }) {
  const L = t().scenarios.list;
  const live = list?.scenarios.filter((s) => s.archivedAt === null) ?? [];
  const old = list?.scenarios.filter((s) => s.archivedAt !== null) ?? [];
  const nothing = workspace === null || (list !== null && live.length === 0);
  return (
    <section aria-label={t().scenarios.title} className="px-4 md:px-6 pt-5 pb-10 flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-2xl md:text-[28px] leading-tight font-bold text-frame-strong">{t().scenarios.title}</h2>
          {list && (
            <p role="status" className="text-sm text-frame-muted tabular-nums">
              {L.count(live.length)}
            </p>
          )}
        </div>
        <p className="mt-1.5 text-[15px] text-frame-secondary break-keep">{L.lead}</p>
      </div>
      {live.length > 0 && <Lines scenarios={live} workspace={workspace} />}
      {nothing && <p className="max-w-[72ch] rounded-md border border-frame-line bg-frame-surface p-4 text-[15px] leading-6 text-frame-secondary break-keep">{workspace === null ? L.noWorkspace : L.empty}</p>}

      {(list?.archived ?? 0) > 0 && (
        <Fold label={L.archived(list?.archived ?? 0)} open={folds.archived} onToggle={() => onFolds({ ...folds, archived: !folds.archived })}>
          {old.length > 0 ? <Lines scenarios={old} workspace={workspace} /> : <p className="text-sm text-frame-muted">{t().scenarios.loading}</p>}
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
    </section>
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

const Cards = ({ children }: { children: ReactNode }) => <ul className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,30rem),1fr))]">{children}</ul>;

function Lines({ scenarios, workspace }: { scenarios: readonly ScenarioCard[]; workspace: string | null }) {
  const L = t().scenarios.list;
  return (
    <Cards>
      {scenarios.map((s) => (
        <Card
          key={s.name}
          name={s.name}
          href={hashForScenario(s.name, { workspace })}
          kind={kindText(s)}
          title={s.title}
          sizes={`${s.kind === 'game' ? `${L.scenes(s.places)} · ${L.objects(s.objects)}` : L.screens(s.places)} · ${t().scenarios.version(s.version)}`}
          demo={s.demo}
          by={shortAgent(s.agent, workspace ?? '')}
          at={s.updatedAt}
          archived={s.archivedAt !== null}
          picture={workspace !== null && <StoredPicture workspace={workspace} name={s.name} version={s.version} />}
        />
      ))}
    </Cards>
  );
}

function Card({
  name,
  href,
  kind,
  title,
  sizes,
  demo,
  by,
  at,
  archived,
  picture,
}: {
  name: string;
  href: string;
  kind: string;
  title: string;
  sizes: string;
  demo: DemoResult | null;
  by: string;
  at?: string;
  archived?: boolean;
  picture: ReactNode;
}) {
  const L = t().scenarios.list;
  const went = demoText(demo);
  return (
    <li>
      <a
        href={href}
        data-scenario={name}
        aria-label={L.open(title)}
        className={`group h-full rounded-md border border-frame-raised bg-frame-surface overflow-hidden grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] hover:bg-frame-raised hover:border-control-line ${archived ? 'opacity-75' : ''} ${FRAME_FOCUS}`}
      >
        <span aria-hidden="true" className="block bg-frame-base" style={{ aspectRatio: RATIO }}>
          {picture}
        </span>
        <span className="min-w-0 p-4 flex flex-col items-start justify-center gap-1.5 text-sm leading-[22px]">
          <span className="flex flex-wrap gap-1.5">
            <span className={tag}>{kind}</span>
            {archived && <span className={tag}>{L.archivedTag}</span>}
          </span>
          <span className="text-lg leading-snug font-bold text-frame-strong break-keep wrap-anywhere">{title}</span>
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

function Picture({ doc, objects, sheetUrl }: { doc: ScenarioDoc; objects: readonly LookObject[]; sheetUrl: (image: string) => string }) {
  const looks = useLooks(doc.kind === 'game' ? objects : null, sheetUrl);
  return <PlaceStill doc={doc} looks={looks} place={doc.kind === 'game' ? liveliest(doc) : doc.start} ratio={RATIO} zoom={2} />;
}

/** The picture of a stored scenario — its document is asked for when the line comes near the screen */
function StoredPicture({ workspace, name, version }: { workspace: string; name: string; version: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const [got, setGot] = useState<{ doc: ScenarioDoc; objects: LookObject[] } | null>(null);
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
        if (alive) setGot({ doc: d.version.doc, objects: d.version.objects });
      },
      () => undefined, // no picture — the words of the line stand on their own
    );
    return () => {
      alive = false;
    };
  }, [near, workspace, name, version]);
  return (
    <span ref={box} className="block w-full h-full">
      {got && <Picture doc={got.doc} objects={got.objects} sheetUrl={hubSheet} />}
    </span>
  );
}
