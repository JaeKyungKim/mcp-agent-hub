// The drawings of a scenario, ready to be put on a picture. An object is written as letters or as cells of a PNG; here each of its frames
// becomes a small canvas with exactly its own points. The running game, the still pictures and the list of objects all draw from these, so an
// object looks the same everywhere. What nobody has drawn yet gets a box with its name on it.
import type { LookObject } from './engine';

export type Frame = HTMLCanvasElement;
export interface Look {
  label?: string;
  fps: number;
  poses: Record<string, Frame[]>;
}
export interface Looks {
  /** the frame to show at a time · `still` = the first one · a box with the name when there is no drawing. `box` = its words and cells across */
  frame: (look: string, at: { pose?: string; t?: number; still?: boolean; box?: { words: string; size: number } }) => Frame;
  get: (look: string) => Look | undefined;
}

/** Points across one cell of the map */
export const POINTS = 16;
/** Points across one cell in a name box — three times as fine, so that the name can be read */
const BOX = 3 * POINTS;

function blank(w: number, h: number): [Frame, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('this browser draws no pictures');
  g.imageSmoothingEnabled = false;
  return [c, g];
}

function fromLetters(rows: readonly string[], palette: Record<string, string>): Frame {
  const [c, g] = blank(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((letter, x) => {
      if (letter === '.') return;
      g.fillStyle = palette[letter];
      g.fillRect(x, y, 1, 1);
    }),
  );
  return c;
}

/** A PNG of the hub's image store — as a picture element, which never runs or fetches anything that might be inside */
async function picture(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

const eachFrame = <A, B>(poses: Record<string, A[]>, draw: (a: A) => B): Record<string, B[]> => Object.fromEntries(Object.entries(poses).map(([p, all]) => [p, all.map(draw)]));

/** `sheetUrl` = the address of an uploaded image. One that cannot be read leaves its objects as name boxes; the game still runs. */
export async function loadLooks(objects: readonly LookObject[], sheetUrl: (image: string) => string): Promise<Looks> {
  const ids = [...new Set(objects.flatMap((o) => (o.how === 'sheet' ? [o.image] : [])))];
  const sheets = new Map(await Promise.all(ids.map(async (id) => [id, await picture(sheetUrl(id)).catch(() => null)] as const)));
  const looks = new Map<string, Look>();
  for (const o of objects) {
    const head = { label: o.label, fps: o.fps ?? 6 };
    if (o.how === 'pixels') looks.set(o.name, { ...head, poses: eachFrame(o.poses, (rows) => fromLetters(rows, o.palette)) });
    else {
      const sheet = sheets.get(o.image);
      const [w, h] = o.cell;
      if (sheet)
        looks.set(o.name, {
          ...head,
          poses: eachFrame(o.poses, ([col, row]) => {
            const [c, g] = blank(w, h);
            g.drawImage(sheet, col * w, row * h, w, h, 0, 0, w, h);
            return c;
          }),
        });
    }
  }
  return withBoxes(looks);
}

/** The look-up: pose, else the resting one, else any · then the frame of that moment */
export function withBoxes(looks: ReadonlyMap<string, Look>, draw: (words: string, size: number) => Frame = nameBox): Looks {
  const boxes = new Map<string, Frame>();
  return {
    get: (look) => looks.get(look),
    frame: (look, { pose = 'idle', t = 0, still = false, box = { words: look, size: 1 } }) => {
      const l = looks.get(look);
      const frames = l && (Object.hasOwn(l.poses, pose) ? l.poses[pose] : (l.poses.idle ?? Object.values(l.poses)[0]));
      if (l && frames?.length) return frames[still ? 0 : Math.floor(t * l.fps) % frames.length];
      const key = `${box.size} ${box.words}`;
      let made = boxes.get(key);
      if (!made) boxes.set(key, (made = draw(box.words, box.size)));
      return made;
    },
  };
}

/** The colours of a CSS token, in whatever notation the page writes them */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
}

function nameBox(words: string, size: number): Frame {
  const px = BOX * size;
  const [c, g] = blank(px, px);
  g.fillStyle = token('frame-raised');
  g.strokeStyle = token('amber-500');
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(4, 4, px - 8, px - 8, 6);
  g.fill();
  g.stroke();
  const font = (n: number) => `${n}px ${getComputedStyle(document.documentElement).getPropertyValue('--font-sans') || 'sans-serif'}`;
  const room = px - 14;
  // smaller letters for a longer name; what still does not fit is cut
  for (let n = 13; ; n--) {
    g.font = font(n);
    const lines = wrap(words, (s) => g.measureText(s).width <= room);
    const most = Math.floor(room / (n * 1.2));
    if (lines.length > most && n > 8) continue;
    g.fillStyle = token('frame-strong');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.slice(0, most).forEach((line, i, all) => g.fillText(line, px / 2, px / 2 + (i - (all.length - 1) / 2) * n * 1.2));
    return c;
  }
}

/** Fills lines with whole words; a word longer than a line is broken */
export function wrap(text: string, fits: (s: string) => boolean): string[] {
  const lines: string[] = [];
  let line = '';
  const put = (s: string) => {
    if (fits(line + s)) line += s;
    else if ([...s].length > 1 && !fits(s)) for (const ch of s) put(ch);
    else {
      if (line.trim()) lines.push(line.trim());
      line = s.trimStart();
    }
  };
  for (const word of text.split(/(?<=\s|[_-])/u)) put(word);
  if (line.trim()) lines.push(line.trim());
  return lines;
}
