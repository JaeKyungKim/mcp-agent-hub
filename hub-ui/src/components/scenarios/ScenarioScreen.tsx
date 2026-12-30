// One scenario of the Scenarios tab: what it is and who wrote it, its versions, and the scenario itself. A person runs it, captures a moment and
// archives it — there is nothing here to change it with. A change is a new version, and an agent writes that.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../../i18n';
import { fmtDateTime } from '../../i18n/format';
import { usePolledResource } from '../../hooks/usePolledResource';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { LIVE_DEPS } from '../../live/changes';
import { hashForTab } from '../../nav/menu';
import { Glyph } from '../kanban/kanbanIcons';
import { btnLine, btnMain, btnQuiet, tag } from '../kanban/kanbanStyle';
import { serverMessage, shortAgent } from '../kanban/kanbanView';
import { appPicture } from './appPicture';
import { AppRun } from './appRun';
import { momentOf, type Moment } from './capture';
import { CaptureDialog } from './CaptureDialog';
import type { LookObject, ScenarioDoc } from './engine';
import { Extras, NO_EXTRAS } from './extras';
import { GameRun } from './gameRun';
import type { GameScreen } from './gameScreen';
import { ObjectList } from './ObjectList';
import { PlayApp, PlayGame } from './Play';
import { SAMPLES, sampleDemo, sampleSheet } from './samples';
import { hubSheet, scenarioUrl, setArchived } from './scenarioData';
import { DemoLine } from './ScenarioList';
import { segment, segments } from './scenarioStyle';
import { demoText, hashForScenario, kindText, partsAround, WAYS, type Route } from './scenarioView';
import { SceneMap } from './SceneMap';
import { useLooks } from './useLooks';
import type { DemoResult, HubScenarioCard, ScenarioDetail } from './wire';

/** What the parts of the screen need to know about the scenario, stored or not */
interface Shown {
  doc: ScenarioDoc;
  objects: LookObject[];
  sheetUrl: (image: string) => string;
  demo: DemoResult | null;
  /** the names of objects nobody has drawn yet */
  missing: readonly string[];
  /** where an object came from · `note` = said once for all of them */
  from: (object: string) => string | null;
  note?: string;
  /** how large the pictures of an app were uploaded */
  pictures?: Extras['pictures'];
}
const NONE: readonly string[] = [];

/** One of the two that come with the dashboard */
export function SampleScreen({ route }: { route: Route }) {
  const s = SAMPLES.find((x) => x.name === route.name);
  if (!s) return <NotThere />;
  const L = t().scenarios;
  return <Opened shown={{ doc: s.doc, objects: s.objects, sheetUrl: sampleSheet, demo: sampleDemo(s), missing: NONE, from: () => L.objects.sampleFrom, note: L.objects.samples }} route={route} version={null} head={{ tags: [L.list.sampleTag] }} />;
}

/** `all` = the scenarios of every workspace (useHubScenarios.ts): among them are the other parts of the story */
export function StoredScreen({ workspace, route, all }: { workspace: string; route: Route; all: readonly HubScenarioCard[] }) {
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
  const from = (object: string): string | null => {
    const o = shown.origins[object];
    return o ? [shortAgent(o.agent, workspace), o.source].filter(Boolean).join(' · ') : null;
  };
  return (
    <Opened
      key={shown.number}
      shown={{ doc: shown.doc, objects: shown.objects, sheetUrl: hubSheet, demo: shown.demo, missing: shown.missing, from, pictures: shown.pictures }}
      route={{ ...route, workspace }}
      version={shown.number}
      head={{
        ...partsAround(all, workspace, s.name, shown.doc.series),
        tags: archived ? [t().scenarios.list.archivedTag] : [],
        by: `${workspace} · ${shortAgent(shown.agent, workspace)}`,
        note: shown.note,
        at: shown.createdAt,
        versions: (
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
        ),
        actions: (
          <button type="button" disabled={busy} onClick={() => void archive()} className={btnQuiet}>
            {archived ? L.unarchive : L.archive}
          </button>
        ),
      }}
    >
      {refused && <p className="px-4 md:px-6 pb-3 text-sm text-red-400">{refused}</p>}
      {shown.number < s.version && (
        <Band text={route.version === null ? L.newer(s.version) : L.older(shown.number, s.version)}>
          <button type="button" className={btnLine} onClick={() => (route.version === null ? setShown(data.version) : goTo(s.version))}>
            {L.openNewest}
          </button>
        </Band>
      )}
    </Opened>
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

interface HeadProps {
  /** the parts of the story around this one */
  before?: HubScenarioCard | null;
  next?: HubScenarioCard | null;
  tags: string[];
  by?: string;
  at?: string;
  note?: string | null;
  versions?: ReactNode;
  actions?: ReactNode;
}

/** Title, kind, who wrote it and how its demo went; on the right what to look at. Opens with the focus on the title. */
function Head({ doc, demo, before = null, next = null, tags, by, at, note, versions, actions, tools }: HeadProps & { doc: ScenarioDoc; demo: DemoResult | null; tools: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <header className="px-4 md:px-6 pt-2 pb-4 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <Back />
        <span className="flex-1" />
        {actions}
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_24rem]">
          {doc.series && <SeriesLine name={doc.series.name} part={doc.series.part} before={before} next={next} />}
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
        <div className="flex flex-wrap items-center gap-2.5">{tools}</div>
      </div>
    </header>
  );
}

/** Of a story in several parts: its name, which part this is, and the ways to the ones around it */
export function SeriesLine({ name, part, before, next }: { name: string; part: number; before: HubScenarioCard | null; next: HubScenarioCard | null }) {
  const L = t().scenarios.series;
  const way = (to: HubScenarioCard, which: string, back: boolean) => (
    <a href={hashForScenario(to.name, { workspace: to.workspace })} aria-label={L.open(which, to.title)} title={to.title} className={btnQuiet}>
      {back && <Glyph name="back" />}
      {which}
      {!back && <Glyph name="back" className="rotate-180" />}
    </a>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-[15px] leading-6">
      <span className="font-semibold text-frame-secondary break-keep wrap-anywhere">{L.partOf(name, part)}</span>
      {(before || next) && (
        <nav aria-label={L.around} className="flex -my-1 -ml-3">
          {before && way(before, L.before, true)}
          {next && way(next, L.next, false)}
        </nav>
      )}
    </div>
  );
}

/** Play it, its map, its drawings. Each has an address, so "back" leads through them and a link opens the same one. */
function Ways({ route }: { route: Route }) {
  const L = t().scenarios.ways;
  return (
    <nav aria-label={L.label} className={segments}>
      {WAYS.map((way) => (
        <a key={way} href={hashForScenario(route.name, { ...route, way })} aria-current={way === route.way ? 'page' : undefined} className={segment(way === route.way)}>
          {L[way]}
        </a>
      ))}
    </nav>
  );
}

/** An open scenario. What is being played stays as it is while a person looks at the map or the objects. */
function Opened({ shown, route, version, head, children }: { shown: Shown; route: Route; /** null = a sample, which the hub does not have */ version: number | null; head: HeadProps; /** between the head and the scenario */ children?: ReactNode }) {
  const { doc, objects, sheetUrl, pictures = NO_EXTRAS.pictures } = shown;
  const { next = null } = head;
  const extras = useMemo(() => ({ pictures, next }), [pictures, next]);
  const looks = useLooks(doc.kind === 'game' ? objects : null, sheetUrl);
  const calm = useReducedMotion();
  // it begins with its demo — unless the person wants less motion, then nothing moves before they press something
  const [run] = useState(() => {
    const mode = calm ? 'play' : 'demo';
    return doc.kind === 'game' ? new GameRun(doc, mode, calm) : new AppRun(doc, mode);
  });
  const [screen, setScreen] = useState<GameScreen | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [moment, setMoment] = useState<Moment | null>(null);
  const running = route.way === 'run' && (run instanceof AppRun || screen !== null);
  // it stands still from the press until the window of the capture is closed · what the last moments have brought is on the page before that is
  // looked at
  const capture = async () => {
    if (run.paused) return;
    flushSync(() => run.pause(true));
    if (run instanceof GameRun) return setMoment(momentOf(run.st, screen?.shot() ?? null));
    const app = page.current?.querySelector('[data-frame] [data-app]')?.shadowRoot?.querySelector<HTMLElement>('.app');
    const taken = momentOf(run.st, null);
    setMoment({ ...taken, picture: app ? await appPicture(app) : null });
  };
  const close = () => {
    setMoment(null);
    run.pause(false);
  };
  return (
    <Extras value={extras}>
      <div ref={page}>
        <Head
          {...head}
          doc={doc}
          demo={shown.demo}
          tools={
            <>
              <Ways route={route} />
              <button type="button" disabled={!running} onClick={() => void capture()} className={btnMain}>
                {t().scenarios.capture.title}
              </button>
            </>
          }
        />
        {children}
        {moment && <CaptureDialog doc={doc} moment={moment} name={route.name} version={version} workspace={route.workspace} onClose={close} />}
        {route.way === 'map' ? (
          <SceneMap doc={doc} looks={looks} />
        ) : route.way === 'objects' ? (
          <ObjectList objects={objects} missing={shown.missing} looks={looks} from={shown.from} note={shown.note} />
        ) : run instanceof GameRun ? (
          <PlayGame run={run} looks={looks} calm={calm} onScreen={setScreen} />
        ) : (
          <PlayApp run={run} />
        )}
      </div>
    </Extras>
  );
}
