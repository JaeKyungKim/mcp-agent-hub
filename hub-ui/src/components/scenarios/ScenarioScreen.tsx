// One scenario of the Scenarios tab: what it is and who wrote it, its versions, and the scenario itself. A person runs it, captures a moment and
// archives it — there is nothing here to change it with. A change is a new version, and an agent writes that.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { usePolledResource } from '../../hooks/usePolledResource';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { LIVE_DEPS } from '../../live/changes';
import { hashForTab } from '../../nav/menu';
import { Glyph } from '../kanban/kanbanIcons';
import { btnLine, btnQuiet, tag } from '../kanban/kanbanStyle';
import { serverMessage, shortAgent } from '../kanban/kanbanView';
import { startOf, type LookObject, type ScenarioDoc } from './engine';
import { GameRun } from './gameRun';
import type { GameScreen } from './gameScreen';
import { PlayGame } from './Play';
import { SAMPLES, sampleDemo, sampleSheet } from './samples';
import { hubSheet, scenarioUrl, setArchived } from './scenarioData';
import { DemoLine } from './ScenarioList';
import { demoText, hashForScenario, kindText, type Route } from './scenarioView';
import { PlaceStill } from './PlaceStill';
import { useLooks } from './useLooks';
import type { DemoResult, ScenarioDetail } from './wire';

/** What the parts of the screen need to know about the scenario, stored or not */
export interface Shown {
  doc: ScenarioDoc;
  objects: LookObject[];
  sheetUrl: (image: string) => string;
  demo: DemoResult | null;
}

/** One of the two that come with the dashboard */
export function SampleScreen({ route }: { route: Route }) {
  const s = SAMPLES.find((x) => x.name === route.name);
  if (!s) return <NotThere />;
  return (
    <>
      <Head doc={s.doc} demo={sampleDemo(s)} tags={[t().scenarios.list.sampleTag]} />
      <Body doc={s.doc} objects={s.objects} sheetUrl={sampleSheet} demo={sampleDemo(s)} />
    </>
  );
}

export function StoredScreen({ workspace, route }: { workspace: string; route: Route }) {
  const L = t().scenarios.head;
  const { data, error, reload } = usePolledResource<ScenarioDetail>(scenarioUrl(workspace, route.name, route.version), {
    errorMessage: L.notThere,
    live: { workspace, tables: LIVE_DEPS.scenarios },
  });
  // A newer version does not push the open one away: someone may be in the middle of it. It says so and waits.
  const [shown, setShown] = useState<ScenarioDetail['version'] | null>(null);
  if (data && shown === null) setShown(data.version);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  if (!data || !shown) return error ? <NotThere /> : <p className="p-6 text-sm text-frame-muted">{t().scenarios.loading}</p>;

  const s = data.scenario;
  const archived = s.archivedAt !== null;
  const archive = async () => {
    setBusy(true);
    setRefused(null);
    try {
      await setArchived(workspace, s.name, !archived);
      reload();
    } catch (e) {
      setRefused(serverMessage(e, L.archiveFail));
    } finally {
      setBusy(false);
    }
  };
  const goTo = (version: number) => {
    window.location.hash = hashForScenario(s.name, { ...route, workspace, version: version === s.version ? null : version });
  };
  return (
    <>
      <Head
        doc={shown.doc}
        demo={shown.demo}
        tags={archived ? [t().scenarios.list.archivedTag] : []}
        by={shortAgent(shown.agent, workspace)}
        note={shown.note}
        at={shown.createdAt}
        versions={
          // the number alone, and the whole line of each version in the menu that opens
          <span className={`${tag} relative inline-flex items-center gap-1 border border-control-line text-frame-primary has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}>
            {t().scenarios.version(shown.number)}
            <Glyph name="down" />
            <select aria-label={L.versions} value={shown.number} onChange={(e) => goTo(Number(e.target.value))} className="absolute -inset-y-2.5 inset-x-0 opacity-0 cursor-pointer text-sm bg-frame-base text-frame-primary">
              {data.versions.map((v) => (
                <option key={v.number} value={v.number}>
                  {t().scenarios.version(v.number)} · {fmtDateTime(v.createdAt)}
                  {v.note ? ` · ${v.note}` : ''}
                </option>
              ))}
            </select>
          </span>
        }
        actions={
          <button type="button" disabled={busy} onClick={() => void archive()} className={btnQuiet}>
            {archived ? L.unarchive : L.archive}
          </button>
        }
      />
      {refused && <p className="px-4 md:px-6 pb-3 text-sm text-red-400">{refused}</p>}
      {shown.number < s.version && (
        <Band text={route.version === null ? L.newer(s.version) : L.older(shown.number, s.version)}>
          <button type="button" className={btnLine} onClick={() => (route.version === null ? setShown(data.version) : goTo(s.version))}>
            {L.openNewest}
          </button>
        </Band>
      )}
      <Body key={shown.number} doc={shown.doc} objects={shown.objects} sheetUrl={hubSheet} demo={shown.demo} />
    </>
  );
}

const Band = ({ text, children }: { text: string; children: ReactNode }) => (
  <div role="status" className="mx-4 md:mx-6 mb-4 px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-control-line bg-frame-raised text-[15px] text-frame-primary">
    <span className="flex-1 min-w-[12rem] break-keep">{text}</span>
    {children}
  </div>
);

function Back() {
  return (
    <a href={hashForTab('scenarios')} className={`${btnQuiet} -ml-3`}>
      <Glyph name="back" />
      {t().scenarios.head.back}
    </a>
  );
}

function NotThere() {
  return (
    <div className="px-4 md:px-6 py-3 flex flex-col items-start gap-3">
      <Back />
      <p className="text-[15px] text-frame-secondary break-keep">{t().scenarios.head.notThere}</p>
    </div>
  );
}

/** Title, kind, who wrote it and how its demo went. Opens with the focus on the title. */
function Head({
  doc,
  demo,
  tags,
  by,
  at,
  note,
  versions,
  actions,
}: {
  doc: ScenarioDoc;
  demo: DemoResult | null;
  tags: string[];
  by?: string;
  at?: string;
  note?: string | null;
  versions?: ReactNode;
  actions?: ReactNode;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <header className="px-4 md:px-6 pt-2 pb-4 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <Back />
        <span className="flex-1" />
        {actions}
      </div>
      <div className="min-w-0">
        <h2 ref={title} tabIndex={-1} className="text-2xl md:text-[28px] leading-tight font-bold text-frame-strong break-keep wrap-anywhere outline-none">
          {doc.title}
        </h2>
        {doc.about && <p className="mt-1.5 max-w-[80ch] text-[15px] leading-6 text-frame-secondary break-keep wrap-anywhere">{doc.about}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-frame-muted">
          <span className={tag}>{kindText({ kind: doc.kind, device: doc.kind === 'app' ? doc.device : undefined })}</span>
          {versions}
          {tags.map((x) => (
            <span key={x} className={tag}>
              {x}
            </span>
          ))}
          <DemoLine {...demoText(demo)} />
          {by && (
            <span className="wrap-anywhere">
              {by}
              {at && <span className="tabular-nums"> · {fmtDateTime(at)}</span>}
            </span>
          )}
        </p>
        {note && <p className="mt-1.5 text-sm text-frame-secondary break-keep wrap-anywhere">{note}</p>}
      </div>
    </header>
  );
}

function Body({ doc, objects, sheetUrl }: Shown) {
  const looks = useLooks(doc.kind === 'game' ? objects : null, sheetUrl);
  const calm = useReducedMotion();
  // it begins with its demo — unless the person wants less motion, then nothing moves before they press something
  const [run] = useState(() => (doc.kind === 'game' ? new GameRun(doc, calm ? 'play' : 'demo', calm) : null));
  const [, setScreen] = useState<GameScreen | null>(null);
  if (run) return <PlayGame run={run} looks={looks} calm={calm} onScreen={setScreen} />;
  return (
    <div className="px-4 md:px-6 pb-10">
      <PlaceStill doc={doc} looks={looks} place={startOf(doc)} ratio={16 / 11} zoom={3} />
    </div>
  );
}
