// The one moving canvas of the page: PixiJS's renderer, the loop, and a picture of the moment. It draws while the browser tab is on the screen,
// and nothing is left of it once it is closed.
import type { GameRun } from './gameRun';
import { GameStage, stageSize, type Ink, type StageOptions } from './gameStage';
import { loadPixi, type Pixi } from './loadPixi';
import { token, type Looks } from './looks';

/** The hub's colours as numbers, whatever notation the page has them in — PixiJS does not read all of them */
function inkOf(names: Record<keyof Ink, string>): Ink {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  const number = (name: string): number => {
    if (!g) return 0;
    g.fillStyle = token(name);
    g.fillRect(0, 0, 1, 1);
    const [r, green, b] = g.getImageData(0, 0, 1, 1).data;
    return (r << 16) | (green << 8) | b;
  };
  return Object.fromEntries(Object.entries(names).map(([k, name]) => [k, number(name)])) as unknown as Ink;
}

const fontOf = (): string => getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || 'sans-serif';
function measurer(font: string): StageOptions['measure'] {
  const g = document.createElement('canvas').getContext('2d');
  return (text, size, bold) => {
    if (!g) return text.length * size;
    g.font = `${bold ? 700 : 500} ${size}px ${font}`;
    return g.measureText(text).width;
  };
}

export interface ScreenOptions extends Pick<StageOptions, 'ui' | 'calm' | 'words'> {
  /** canvas points for one point of the stage */
  resolution: number;
}

export class GameScreen {
  private readonly pixi: Pixi;
  private readonly renderer: Awaited<ReturnType<Pixi['startRenderer']>>;
  private readonly stage: GameStage;
  private readonly run: GameRun;
  private frame = 0;
  private last = 0;
  private drawn: unknown = null;

  /** Downloads PixiJS when it is the first game, starts a renderer and puts its canvas into `host` */
  static async open(host: HTMLElement, run: GameRun, looks: Looks, o: ScreenOptions): Promise<GameScreen> {
    const pixi = await loadPixi();
    const renderer = await pixi.startRenderer({ ...stageSize(run.doc), background: '#000000', resolution: o.resolution });
    return new GameScreen(host, run, looks, o, pixi, renderer);
  }

  private constructor(host: HTMLElement, run: GameRun, looks: Looks, o: ScreenOptions, pixi: Pixi, renderer: GameScreen['renderer']) {
    this.pixi = pixi;
    this.renderer = renderer;
    this.run = run;
    const font = fontOf();
    this.stage = new GameStage(pixi, run.doc, looks, {
      ...o,
      font,
      measure: measurer(font),
      ink: inkOf({ base: 'frame-base', surface: 'frame-surface', line: 'frame-line', strong: 'frame-strong', muted: 'frame-muted', mark: 'amber-500', good: 'success', heart: 'red-400' }),
    });
    const { canvas } = renderer;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.setAttribute('aria-hidden', 'true');
    host.replaceChildren(canvas);
    document.addEventListener('visibilitychange', this.onVisible);
    this.draw();
    this.onVisible();
  }

  /** How it draws: "webgl" with a graphics card, else "canvas" */
  get way(): string {
    return this.renderer.name;
  }

  private draw(): void {
    this.drawn = this.run.st;
    this.stage.draw(this.run.st, this.run.spoken);
    this.renderer.render(this.stage.root);
  }

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const secs = (now - this.last) / 1000;
    this.last = now;
    // a new game after a restart is drawn also while the clock stands still
    if (this.run.advance(Math.max(0, secs)) || this.drawn !== this.run.st) this.draw();
  };

  /** A tab nobody sees does not play on, and a key that comes up elsewhere is not held down for ever */
  private readonly onVisible = (): void => {
    cancelAnimationFrame(this.frame);
    if (document.hidden) this.run.releaseAll();
    else {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  /** The moment as a PNG ("data:" address), or null when this browser cannot read it. Taken from the drawing: a 3D canvas that is copied later
   *  comes out empty. */
  shot(): string | null {
    try {
      this.draw();
      const { width, height, root } = this.stage;
      const canvas = this.renderer.extract.canvas({ target: root, frame: new this.pixi.Rectangle(0, 0, width, height), resolution: 1, clearColor: '#000000' });
      return (canvas as HTMLCanvasElement).toDataURL('image/png');
    } catch {
      return null;
    }
  }

  /** Takes everything down. A browser allows only a few 3D canvases at a time, so this one is given back at once. */
  close(): void {
    cancelAnimationFrame(this.frame);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.stage.destroy();
    this.renderer.canvas.remove();
    this.renderer.destroy(true);
  }
}
