// The two scenarios that come with the dashboard — a game and an app — so that there is something to run before any agent has written one. They
// are part of the build and not in the hub: nothing about them is stored, asked for or archived. Both are written in Korean; a dashboard in
// another language reads the same files with every text said in English (lang/en.json: one line for each text).
import { lang } from '../../i18n/state';
import english from '../../../../src/scenarios/samples/lang/en.json';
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

/** The same value with every text that has a line in `words` said that way. A text is replaced as a whole — only the words behind
 *  "type <input> " in a line of a demo count as a text of their own. */
export function reworded<T>(value: T, words: Readonly<Record<string, string>>): T {
  const say = (s: string): string => {
    if (Object.hasOwn(words, s)) return words[s];
    const typed = /^(\s*type\s+\S+\s)(.+)$/s.exec(s);
    return typed && Object.hasOwn(words, typed[2]) ? typed[1] + words[typed[2]] : s;
  };
  const go = (v: unknown): unknown =>
    typeof v === 'string' ? say(v) : Array.isArray(v) ? v.map(go) : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)])) : v;
  return go(value) as T;
}

/** `doc` and `objects` are read in the language the dashboard shows at that moment */
const of = (name: string, written: { scenario: unknown; objects: unknown }): Sample => {
  let inEnglish: typeof written | undefined;
  const now = () => (lang() === 'ko' ? written : (inEnglish ??= reworded(written, english)));
  return {
    name: SAMPLE + name,
    get doc() {
      return now().scenario as ScenarioDoc;
    },
    get objects() {
      return now().objects as LookObject[];
    },
  };
};
export const SAMPLES: readonly Sample[] = [of('our-game', game), of('our-app', app)];

/** The one sheet they use. Vite puts it into the build and gives its address here. */
const TILES = new URL('../../../../src/scenarios/samples/tiles.png', import.meta.url).href;
export const sampleSheet = (): string => TILES;

const played = new Map<string, DemoResult>();
/** How the demo goes — played here, as the hub does when it saves one */
export function sampleDemo(s: Sample): DemoResult {
  const key = `${lang()} ${s.name}`; // what the demo says is in the language of the document
  let demo = played.get(key);
  if (!demo) played.set(key, (demo = rehearse(s.doc)));
  return demo;
}
