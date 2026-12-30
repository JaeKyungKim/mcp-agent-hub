// Shared by the tests of the Scenarios tab — the twelve scenarios of the trial as the hub would answer them, two small documents to try a rule
// in, and a look at everything a page draws. Not a test file (it is not in the list of package.json).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rehearse, type AppDoc, type GameDoc, type LookObject, type Part, type ScenarioDoc } from '../src/components/scenarios/engine';
import type { DemoResult, HubScenarioCard } from '../src/components/scenarios/wire';

const DIRS = ['../../src/scenarios/samples/', '../../test/fixtures/scenarios/'].map((d) => fileURLToPath(new URL(d, import.meta.url)));

export interface Written {
  name: string;
  doc: ScenarioDoc;
  objects: LookObject[];
}
/** Two written by hand, ten by models that had read nothing but the guide */
export const TWELVE: Written[] = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { scenario, objects } = JSON.parse(readFileSync(dir + f, 'utf8'));
      return { name: f.slice(0, -5), doc: scenario, objects };
    }),
);
export const GAMES = TWELVE.filter((s): s is Written & { doc: GameDoc } => s.doc.kind === 'game');
export const APPS = TWELVE.filter((s): s is Written & { doc: AppDoc } => s.doc.kind === 'app');

/** The web app with every word that came in later: time, chance, places on a picture, one of a series */
export const BOATS: AppDoc = JSON.parse(readFileSync(new URL('../../test/fixtures/scenarios/words/lake-boats.json', import.meta.url), 'utf8')).scenario;

export const demoOf = (doc: ScenarioDoc): DemoResult => {
  const { seen, secs, ...r } = rehearse(doc);
  return r.ok ? { seen, secs, ok: true, hearts: r.hearts, taps: r.taps } : { seen, secs, ok: false, at: r.at, cmd: r.cmd, why: r.why };
};

export const AT = '2026-12-30T04:00:00.000Z';
/** A line of the list */
export const line = (s: Written, over: Partial<HubScenarioCard> = {}): HubScenarioCard => ({
  workspace: 'shop-app',
  name: s.name,
  kind: s.doc.kind,
  ...(s.doc.kind === 'app' ? { device: s.doc.device ?? 'window' } : {}),
  title: s.doc.title,
  version: 1,
  agent: 'shop-app-api-a',
  places: (s.doc.kind === 'game' ? s.doc.scenes : s.doc.screens).length,
  objects: s.objects.length,
  demo: demoOf(s.doc),
  createdAt: AT,
  updatedAt: AT,
  archivedAt: null,
  ...over,
});

/** An app of one screen with these parts under each other */
export const screenWith = (col: Part[], more: Partial<AppDoc> = {}): AppDoc => ({
  kind: 'app',
  title: 'one screen',
  start: 'home',
  ...more,
  screens: [{ id: 'home', name: 'Home', body: { col } }, ...(more.screens ?? [])],
});
