// The two scenarios that come with the dashboard — a game and an app — so that there is something to run before any agent has written one. They
// are part of the build and not in the hub: nothing about them is stored, asked for or archived.
import app from '../../../../src/scenarios/samples/our-app.json';
import game from '../../../../src/scenarios/samples/our-game.json';
import { rehearse, type LookObject, type ScenarioDoc } from './engine';
import { SAMPLE } from './scenarioView';
import type { DemoResult } from './wire';

export interface Sample {
  /** its name in an address: "sample:our-game" */
  name: string;
  doc: ScenarioDoc;
  objects: LookObject[];
}

const of = (name: string, s: { scenario: unknown; objects: unknown }): Sample => ({ name: SAMPLE + name, doc: s.scenario as ScenarioDoc, objects: s.objects as LookObject[] });
export const SAMPLES: readonly Sample[] = [of('our-game', game), of('our-app', app)];

/** The one sheet they use. Vite puts it into the build and gives its address here. */
const TILES = new URL('../../../../src/scenarios/samples/tiles.png', import.meta.url).href;
export const sampleSheet = (): string => TILES;

const played = new Map<string, DemoResult>();
/** How the demo goes — played here, as the hub does when it saves one */
export function sampleDemo(s: Sample): DemoResult {
  let demo = played.get(s.name);
  if (!demo) played.set(s.name, (demo = rehearse(s.doc)));
  return demo;
}
