// What an agent gets to see of a scenario, since it cannot open the page: the scenes of a game as one picture, the screens of an app in words.
// After a change only what looks different from the version before — the rest it has seen.
//
// It all happens after the scenario has been saved and in turns, like the review: other requests are answered in between.
import { inArray } from 'drizzle-orm';
import { loadSharp } from '../api/routes/images';
import { db } from '../db';
import { reportImages } from '../db/schema';
import { tr } from '../i18n';
import { headText } from '../tools/response-budget';
import { peek, type AppDoc, type AppState, type GameDoc, type GameState, type LookObject, type ScenarioDoc } from './engine';
import { howToRead, outline, outlines, titleOf } from './outline';
import { sizesOf } from './pictures';
import { inTurns, nextTurn } from './review-in-turns';
import { blank, drawAll, drawMoment, fromLetters, gridFor, POINTS, type Looks, type Picture } from './still';

export interface Version {
  doc: ScenarioDoc;
  objects: LookObject[];
}
export interface ShowOptions {
  /** what looks the same there is left out */
  before?: Version;
  /** this scene or screen only */
  only?: string;
  /** the moment a demo stopped at — shown as well */
  stopped?: GameState | AppState;
}

export interface Shown {
  /** the scenes of the picture, a text for each of its rows — or the screens, in the order they are described */
  names: string[];
  /** the names there was no room for */
  left: string[];
  /** a game */
  png?: Buffer;
  /** an app */
  text?: string;
}

/** Nothing in it = nothing looks different */
export async function show(now: Version, o: ShowOptions = {}): Promise<Shown> {
  await nextTurn();
  return now.doc.kind === 'game' ? showGame(now.doc, now.objects, o) : showApp(now.doc, o);
}

// ─── a game ─────────────────────────────────────────────

/** Uploaded pictures as points, as far to the right and down as somebody uses them. One after the other: a large one takes 64 MB. */
async function sheetsOf(objects: LookObject[]): Promise<Map<string, Picture>> {
  const ends = new Map<string, [number, number]>();
  for (const o of objects)
    if (o.how === 'sheet')
      for (const [x, y] of Object.values(o.poses).map((frames) => frames[0])) {
        const [w, h] = ends.get(o.image) ?? [0, 0];
        ends.set(o.image, [Math.max(w, (x + 1) * o.cell[0]), Math.max(h, (y + 1) * o.cell[1])]);
      }
  const out = new Map<string, Picture>();
  if (!ends.size) return out;
  const sharp = await loadSharp();
  const rows = db.select({ id: reportImages.id, bytes: reportImages.bytes }).from(reportImages).where(inArray(reportImages.id, [...ends.keys()])).all();
  for (const { id, bytes } of rows) {
    const [width, height] = ends.get(id) as [number, number];
    const { data, info } = await sharp(bytes as Buffer).extract({ left: 0, top: 0, width, height }).toColourspace('srgb').ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
    out.set(id, { w: info.width, h: info.height, rgba: data });
  }
  return out;
}

/** The first picture of every pose */
function looksFrom(objects: LookObject[], sheets: Map<string, Picture>): Looks {
  const first = <A>(poses: Record<string, A[]>, make: (a: A) => Picture) => Object.fromEntries(Object.entries(poses).map(([p, frames]) => [p, make(frames[0])]));
  const looks = new Map<string, Record<string, Picture>>();
  for (const o of objects) {
    if (o.how === 'pixels') looks.set(o.name, first(o.poses, (rows) => fromLetters(rows, o.palette)));
    else {
      const sheet = sheets.get(o.image);
      const [w, h] = o.cell;
      if (sheet)
        looks.set(
          o.name,
          first(o.poses, ([col, row]) => {
            const rgba = new Uint8Array(w * h * 4);
            for (let y = 0; y < h; y++) {
              const from = ((row * h + y) * sheet.w + col * w) * 4;
              rgba.set(sheet.rgba.subarray(from, from + w * 4), y * w * 4);
            }
            return { w, h, rgba };
          }),
        );
    }
  }
  return looks;
}

/** The scenes that do not look the same in the two versions, at the size they are shown */
function changed(ids: string[], now: [GameDoc, Looks], was: [GameDoc, Looks]): () => string[] | null {
  const draw = ([doc, looks]: [GameDoc, Looks], id: string): Picture | null => {
    if (!doc.scenes.some((s) => s.id === id)) return null;
    const cell = 2 * POINTS;
    const to = blank(doc.size[0] * cell, doc.size[1] * cell);
    drawMoment(to, 0, 0, cell, doc, peek(doc, id), looks);
    return to;
  };
  const out: string[] = [];
  let i = 0;
  return () => {
    if (i >= ids.length) return out;
    const id = ids[i++];
    const [a, b] = [draw(now, id), draw(was, id)];
    if (!a || !b || a.w !== b.w || !Buffer.from(a.rgba.buffer).equals(Buffer.from(b.rgba.buffer))) out.push(id);
    return null;
  };
}

async function showGame(doc: GameDoc, objects: LookObject[], { before, only, stopped }: ShowOptions): Promise<Shown> {
  const sheets = await sheetsOf([...objects, ...(before?.objects ?? [])]);
  const looks = looksFrom(objects, sheets);
  let ids = doc.scenes.map((s) => s.id).filter((id) => only === undefined || id === only);
  if (before?.doc.kind === 'game') ids = await inTurns(changed(ids, [doc, looks], [before.doc, looksFrom(before.objects, sheets)]));
  const moments = [
    ...(stopped && 'hero' in stopped ? [{ name: tr`${stopped.scene}(시연이 멈춘 순간)`, st: stopped }] : []),
    ...ids.map((id) => ({ name: id, st: peek(doc, id) })),
  ];
  if (!moments.length) return { names: [], left: [] };
  const grid = gridFor(doc.size, moments.length);
  const shown = moments.slice(0, grid.across * grid.down);
  const { w, h, rgba } = await inTurns(drawAll(doc, looks, shown.map((m) => m.st), grid));
  const png = await (await loadSharp())(rgba, { raw: { width: w, height: h, channels: 4 } }).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
  const names = Array.from({ length: Math.ceil(shown.length / grid.across) }, (_, row) => shown.slice(row * grid.across, (row + 1) * grid.across).map((m) => m.name).join(' · '));
  return { names, left: moments.slice(shown.length).map((m) => m.name), png };
}

// ─── an app ─────────────────────────────────────────────

/** Letters of all descriptions together, and of one */
const MOST_TEXT = 12_000;
const MOST_ONE = 4_000;

async function showApp(doc: AppDoc, { before, only, stopped }: ShowOptions): Promise<Shown> {
  const sizes = sizesOf(doc);
  const was = before?.doc.kind === 'app' ? await inTurns(outlines(before.doc, sizesOf(before.doc))) : [];
  const blocks = (await inTurns(outlines(doc, sizes))).filter(
    (b) => (only === undefined || b.screen === only) && !was.some((w) => w.screen === b.screen && w.window === b.window && w.text === b.text),
  );
  const moment = (name: string, words: string) => ({ name, text: `# ${name}\n${headText(words, MOST_ONE)}` });
  const parts = [
    ...(stopped && 'screen' in stopped ? [moment(tr`${stopped.screen}(시연이 멈춘 순간)`, outline(doc, stopped, sizes))] : []),
    ...blocks.map((b) => ({ name: b.window ? tr`${b.screen}(창 ${b.window})` : b.screen, text: `${titleOf(doc, b)}\n${headText(b.text, MOST_ONE)}` })),
  ];
  if (!parts.length) return { names: [], left: [] };
  let room = MOST_TEXT;
  const fits = parts.findIndex((p) => (room -= p.text.length + 2) < 0);
  const shown = fits < 0 ? parts : parts.slice(0, fits);
  return { names: shown.map((p) => p.name), left: parts.slice(shown.length).map((p) => p.name), text: [howToRead(), ...shown.map((p) => p.text)].join('\n\n') };
}
