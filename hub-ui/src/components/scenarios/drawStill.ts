// A picture of a scene as it stands before anything has happened there, for the list, the row of scenes and the map — on a plain canvas, so that
// they need neither PixiJS nor one of the few 3D canvases a browser allows. Point for point what PixiJS draws of the same moment.
import { peek, tileIn, type GameDoc } from './engine';
import { POINTS, type Frame, type Looks } from './looks';
import { placed, spread } from './placing';

export function drawStill(canvas: HTMLCanvasElement, doc: GameDoc, looks: Looks, scene: string, zoom: number): void {
  const [cols, rows] = doc.size;
  canvas.width = cols * POINTS * zoom;
  canvas.height = rows * POINTS * zoom;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.imageSmoothingEnabled = false;
  g.scale(zoom, zoom);
  const put = (f: Frame, x: number, y: number, size: number) => {
    const k = spread(f.width, size, POINTS);
    g.drawImage(f, Math.round(x * POINTS) - (f.width * k) / 2, Math.round(y * POINTS) - (f.height * k) / 2, f.width * k, f.height * k);
  };
  const st = peek(doc, scene);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const look = doc.tiles[tileIn(doc, st, scene, x, y) ?? ''];
      if (look) put(looks.frame(look, { still: true, box: { words: look, size: 1 } }), x + 0.5, y + 0.5, 1);
    }
  for (const p of placed(doc, st, true)) put(looks.frame(p.look, { pose: p.pose, still: true, box: { words: p.words, size: p.size } }), p.x, p.y, p.size);
}
