// A captured moment of a scenario: a copy of its state, a picture of it where the browser can make one, and what a person is told about both
// before anything leaves the page. Pure (test/scenario-capture.test.ts · mutations scenario-capture-page); the pictures are made in gameScreen.ts
// and appPicture.ts, the window is CaptureDialog.tsx.
import type { AppDoc, AppState, GameState } from './engine';
import { partsOf, SAMPLE } from './scenarioView';
import { CAPTURE_MAX_BYTES, type CaptureRequest } from './wire';

export interface Moment {
  /** the scene or screen */
  place: string;
  /** a copy: nothing that happens later changes it */
  state: GameState | AppState;
  /** a PNG as a "data:" address · null = this browser cannot make one */
  picture: string | null;
}

export const momentOf = (st: GameState | AppState, picture: string | null): Moment => ({
  place: 'scene' in st ? st.scene : st.screen,
  state: JSON.parse(JSON.stringify(st)) as GameState | AppState,
  picture,
});

/** Every text that has been typed and is in the state, each once: those the list of what happened still has — also those the app has cleared
 *  since — and what stands in the inputs now, because that list forgets its oldest lines. `hint` = the words of the empty input. */
export function typedTexts(doc: AppDoc, st: AppState): { hint: string; text: string }[] {
  const inputs = partsOf(doc).filter((p) => p.input !== undefined && p.id !== undefined);
  // in a list an input has the number of its item behind its name
  const hintOf = (id: string): string => (inputs.find((p) => p.id === id) ?? inputs.find((p) => id.replace(/-\d+$/, '') === p.id))?.input ?? id;
  const all = st.log.flatMap((l) => (l.id !== undefined && l.note[0] === 'typed' && l.note[1] ? [{ hint: hintOf(l.id), text: l.note[1] }] : []));
  for (const p of inputs) {
    const name = /^\{([^{}:]+)\}$/.exec(p.value ?? '')?.[1];
    if (name === undefined) continue;
    const written = new Set(Object.values(doc.data ?? {}).flatMap((v) => (Array.isArray(v) ? v.map((row) => row[name]) : [])).concat(typeof doc.data?.[name] === 'string' ? [doc.data[name]] : []));
    const now = [st.data[name], ...Object.values(st.data).flatMap((v) => (Array.isArray(v) ? v.map((row) => row[name]) : []))];
    // what the agent wrote itself was not typed by anyone
    for (const v of now) if (typeof v === 'string' && v && !written.has(v)) all.push({ hint: p.input ?? '', text: v });
  }
  return all.filter((x, i) => all.findIndex((y) => y.text === x.text) === i);
}

/** What the hub is sent. The picture without the "data:image/png;base64," in front. */
export const requestOf = (m: Moment, version: number): CaptureRequest => ({ version, place: m.place, state: m.state, png: m.picture === null ? null : m.picture.slice(m.picture.indexOf(',') + 1) });

/** Whether the hub takes this much — asked before it is sent (CAPTURE_MAX_BYTES says why) */
export const fits = (r: CaptureRequest): boolean => new TextEncoder().encode(JSON.stringify(r)).length <= CAPTURE_MAX_BYTES;

/** The name of the downloaded file — what the hub calls its own copy */
export const fileNameOf = (name: string, version: number | null, m: Moment): string =>
  `${name.startsWith(SAMPLE) ? name.slice(SAMPLE.length) : name}${version === null ? '' : `-v${version}`}-${m.place}.${m.picture === null ? 'json' : 'png'}`;

/** Without a picture the file is the moment itself */
export const jsonOf = (name: string, version: number | null, m: Moment): string => JSON.stringify({ scenario: name, version, place: m.place, state: m.state }, null, 2);

/** Text for an XML document: without the characters that XML does not know, not even written as a number. One of them and there is no picture. */
export const forXml = (s: string): string =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

/** Page elements as a picture address: an SVG that holds them. "data:" and not "blob:" — what a browser draws from there may be read back. */
export function svgAddress(xhtml: string, width: number, height: number, scale: number): string {
  const n = (v: number) => String(Math.round(v * scale));
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${width} ${height}"><foreignObject width="100%" height="100%">${forXml(xhtml)}</foreignObject></svg>`,
  )}`;
}
