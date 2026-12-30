// Scenarios tab — what can be worked out without a page: addresses, which scenarios the list shows and in which order, the words of a list line and
// the scene that stands for a whole game. Pure (test/scenario-view.test.ts · mutations scenario-view).
import { t } from '../../i18n';
import { byTitle } from '../../i18n/format';
import { lang } from '../../i18n/state';
import { hashForTab } from '../../nav/menu';
import { byWorkspace } from '../kanban/kanbanView';
import { tell, type AppDoc, type AppState, type GameDoc, type GameState, type LogLine, type LookObject, type Part, type ScenarioDoc, type Series } from './engine';
import { SCENARIO_NAME, type DemoResult, type HubScenarioCard, type ScenarioCard } from './wire';

/** Three ways to look at one document: play it, the map of its scenes, the drawings it uses */
export const WAYS = ['run', 'map', 'objects'] as const;
export type Way = (typeof WAYS)[number];

/** The scenarios that come with the dashboard. ":" cannot be in the name of a stored one. */
export const SAMPLE = 'sample:';

export interface Route {
  name: string;
  /** null = the workspace that is picked in the top bar */
  workspace: string | null;
  /** null = the newest */
  version: number | null;
  way: Way;
}

/** `#/scenarios` is the list, `#/scenarios/<name>` one scenario in the workspace that is picked. What the page itself links to also says which
 *  workspace — a name is unique only there, so that a reload, "back" and a copied link open the same one — and which version and way. */
export function hashForScenario(name: string, o: Partial<Omit<Route, 'name'>> = {}): string {
  const q = new URLSearchParams();
  if (o.workspace) q.set('ws', o.workspace);
  if (o.version) q.set('version', String(o.version));
  if (o.way && o.way !== 'run') q.set('way', o.way);
  return `${hashForTab('scenarios')}/${name}${q.size ? `?${q}` : ''}`;
}

/** null = the list, also for an address that names nothing */
export function scenarioFromHash(hash: string): Route | null {
  const m = /^#\/scenarios\/([^/?#]+)\/?(?:\?([^#]*))?$/.exec(hash);
  if (!m || !SCENARIO_NAME.test(m[1].startsWith(SAMPLE) ? m[1].slice(SAMPLE.length) : m[1])) return null;
  const q = new URLSearchParams(m[2] ?? '');
  const version = /^[1-9]\d{0,8}$/.test(q.get('version') ?? '') ? Number(q.get('version')) : null;
  return { name: m[1], workspace: q.get('ws') || null, version, way: WAYS.find((w) => w === q.get('way')) ?? 'run' };
}

// ─── the list ─────────────────────────────

/** The chips over the list */
export const KIND_PICKS = ['all', 'game', 'app'] as const;
export type KindPick = (typeof KIND_PICKS)[number];
export const LIST_SORTS = ['recent', 'title'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/** What a person has set over the list */
export interface ListView {
  query: string;
  kind: KindPick;
  sort: ListSort;
}
export const LIST_VIEW: ListView = { query: '', kind: 'all', sort: 'recent' };

/** What stands together in the list: the parts of a series, in their order — or a scenario by itself (null) */
export interface Bunch {
  series: string | null;
  scenarios: HubScenarioCard[];
}
export interface Group {
  workspace: string;
  /** every scenario of it that is shown, in the order they stand there */
  scenarios: HubScenarioCard[];
  bunches: Bunch[];
  /** how many of them can stand beside each other */
  across: number;
}
export interface Listing {
  /** scenarios in use before anything is left out, and how many workspaces they are in */
  total: number;
  workspaces: number;
  shown: number;
  /** how many of each kind the search leaves */
  kinds: Record<KindPick, number>;
  groups: Group[];
  archived: HubScenarioCard[];
}

/** Puts the parts of a series together where the first of them stood. One part alone stands by itself. */
function bunched(list: readonly HubScenarioCard[]): Bunch[] {
  const bunches: Bunch[] = [];
  const of = new Map<string, Bunch>();
  for (const s of list) {
    const name = s.series?.name;
    const there = name === undefined ? undefined : of.get(name);
    if (there) {
      there.series = name ?? null;
      there.scenarios.push(s);
      continue;
    }
    const own: Bunch = { series: null, scenarios: [s] };
    bunches.push(own);
    if (name !== undefined) of.set(name, own);
  }
  for (const b of bunches) b.scenarios.sort((x, y) => (x.series?.part ?? 0) - (y.series?.part ?? 0));
  return bunches;
}

/** A series has lines of its own; what is between two of them follows one another */
function acrossOf(bunches: readonly Bunch[]): number {
  let [most, row] = [0, 0];
  for (const b of bunches) {
    row = b.series === null ? row + 1 : 0;
    most = Math.max(most, row, b.scenarios.length);
  }
  return most;
}

/**
 * The list a person sees, of one workspace or of every one (null). The hub sends the last one saved first, so the first group is the workspace with
 * the newest scenario — and the groups stay in that order whatever is searched for and however the scenarios inside them are ordered.
 */
export function scenarioListing(all: readonly HubScenarioCard[], workspace: string | null, view: ListView): Listing {
  const { groups, archived } = byWorkspace(all, workspace, (s) => s.archivedAt !== null);
  const q = view.query.trim().toLowerCase();
  const found = (s: HubScenarioCard) => !q || [s.title, s.name, s.about ?? '', s.series?.name ?? '', s.workspace, s.agent].some((x) => x.toLowerCase().includes(q));
  const ofKind = (s: HubScenarioCard) => view.kind === 'all' || s.kind === view.kind;
  const picked = (list: readonly HubScenarioCard[]) => {
    const shown = list.filter((s) => found(s) && ofKind(s));
    return view.sort === 'title' ? shown.sort(byTitle()) : shown;
  };
  const used = groups.flatMap((g) => g.items);
  const left = used.filter(found);
  const shown = groups.flatMap((g): Group[] => {
    const bunches = bunched(picked(g.items));
    return bunches.length ? [{ workspace: g.workspace, scenarios: bunches.flatMap((b) => b.scenarios), bunches, across: acrossOf(bunches) }] : [];
  });
  return {
    total: used.length,
    workspaces: groups.length,
    shown: shown.reduce((n, g) => n + g.scenarios.length, 0),
    kinds: { all: left.length, game: left.filter((s) => s.kind === 'game').length, app: left.filter((s) => s.kind === 'app').length },
    groups: shown,
    archived: picked(archived),
  };
}

// ─── a story in several parts ─────────────────────────────

/** The nearest parts in front of and behind this one that can be opened: an archived one is passed over. Of two that say they are the same part the
 *  one that was saved last. `all` = every scenario of the hub, the last one saved first. */
export function partsAround(all: readonly HubScenarioCard[], workspace: string, name: string, series: Series | undefined): Record<'before' | 'next', HubScenarioCard | null> {
  const near: Record<'before' | 'next', HubScenarioCard | null> = { before: null, next: null };
  for (const s of all) {
    if (!series || s.series?.name !== series.name || s.workspace !== workspace || s.archivedAt !== null || s.name === name || s.series.part === series.part) continue;
    const side = s.series.part < series.part ? 'before' : 'next';
    const far = (x: HubScenarioCard) => Math.abs((x.series?.part ?? 0) - series.part);
    const had = near[side];
    if (had === null || far(s) < far(had)) near[side] = s;
  }
  return near;
}

/** The story has been told — a person has come to its end, or the demo has: now the next part can follow */
export const isTold = (run: { mode: 'demo' | 'play'; demoOver: boolean; stuck: unknown; st: GameState | AppState }): boolean =>
  ('over' in run.st && run.st.over?.win === true) || (run.mode === 'demo' && run.demoOver && !run.stuck);

// ─── a line of the list ─────────────────────────────

/** "Game" · "Web app · hub frame" */
export function kindText(s: Pick<ScenarioCard, 'kind' | 'device'>): string {
  const L = t().scenarios;
  return s.kind === 'game' ? L.game : `${L.app} · ${L.device[s.device ?? 'window']}`;
}

/** How far the demo came when the hub played it at saving */
export function demoText(demo: DemoResult | null): { ok: boolean | null; text: string } {
  const L = t().scenarios.demo;
  if (!demo) return { ok: null, text: L.none };
  if (demo.ok) return { ok: true, text: demo.taps === undefined ? L.through(Math.round(demo.secs)) : L.throughTaps(demo.taps) };
  const why = tell(demo.why, lang());
  return { ok: false, text: demo.cmd === null ? L.stoppedAtEnd(why) : L.stopped(demo.at, demo.cmd, why) };
}

export const placeName = (doc: ScenarioDoc, id: string): string => (doc.kind === 'game' ? doc.scenes : doc.screens).find((p) => p.id === id)?.name ?? id;

/** The scene that shows best what a game is about: where its cast takes up the most room, enemies counted twice. The first of equals. */
export function liveliest(doc: GameDoc): string {
  const busy = doc.scenes.map((s) =>
    (s.things ?? []).reduce((n, x) => {
      const c = doc.cast[x.cast];
      return n + (c.size ?? 1) ** 2 * (c.role === 'enemy' ? 2 : 1);
    }, 0),
  );
  return doc.scenes[busy.indexOf(Math.max(...busy))].id;
}

/** Width by height of a small picture of one of its scenes or screens */
export const ratioOf = (doc: ScenarioDoc): number => (doc.kind === 'game' ? doc.size[0] / doc.size[1] : 16 / 11);

export interface ObjectLine {
  name: string;
  label?: string;
  /** letters or a PNG · null = nobody has drawn it */
  how: LookObject['how'] | null;
  /** how many pictures it has in all its poses */
  frames: number;
  from: string | null;
}
/** The objects of a scenario in the order they were written, then those that nobody has drawn yet */
export const objectLines = (objects: readonly LookObject[], missing: readonly string[], from: (name: string) => string | null): ObjectLine[] => [
  ...objects.map((o) => ({ name: o.name, label: o.label, how: o.how, frames: Object.values<unknown[]>(o.poses).reduce((n, all) => n + all.length, 0), from: from(o.name) })),
  ...missing.map((name) => ({ name, how: null, frames: 0, from: null })),
];

/** What happened, oldest first: a time in a game, a number in an app */
export const logLines = (log: readonly LogLine[]): { when: string; text: string }[] =>
  log.map((l, i) => ({ when: l.t === undefined ? String(i + 1) : t().scenarios.panel.secs(l.t.toFixed(1)), text: tell(l.note, lang()) }));

const partsIn = (p: Part): Part[] => [p, ...[...(p.row ?? p.col ?? p.pins ?? []), ...(p.show ? [p.show] : [])].flatMap(partsIn)];
/** Every part of an app, whether or not it is shown now */
export const partsOf = (doc: AppDoc): Part[] => doc.screens.flatMap((s) => [s.body, ...(s.foot ? [s.foot] : []), ...(s.over ?? [])].flatMap(partsIn));
export const hasInput = (doc: AppDoc): boolean => partsOf(doc).some((p) => p.input !== undefined);
