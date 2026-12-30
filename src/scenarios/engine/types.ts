// What a scenario is made of. An agent writes one of these two documents — a game or an app — as JSON. Nothing in it is code: it is played by
// the engine in this folder and drawn by the hub (a game with PixiJS, an app with page elements).
//
// ⛔ Everything in src/scenarios/engine runs in the hub and in the browser: no DOM, no database, no clock, no Math.random, nothing imported
//   from outside this folder (test/scenario-engine.test.ts looks). The dashboard reaches it through hub-ui/src/components/scenarios/engine.ts.

/** [x, y] in cells — [0, 0] is the top left */
export type Cell = [number, number];
export type Dir = 'up' | 'down' | 'left' | 'right';
export type Side = 'north' | 'south' | 'west' | 'east';
export type Value = string | number | boolean;
/** One item of a list that an app repeats */
export type Row = Record<string, Value>;
/** All of the pairs have to hold: a plain value is equal, a string such as ">=1" compares. In a list of these, one is enough. */
export type Cond = Record<string, Value> | Record<string, Value>[];
/**
 * A step that has steps of its own, for something that comes later or one way or the other. It has the same shape wherever steps can be written,
 * and whatever is written behind it does not wait for it.
 */
export interface Later<Step> {
  /** seconds until `do` happens */
  wait: number;
  /** has to hold all the while: the moment it does not, nothing more comes of it */
  if?: Cond;
  unless?: Cond;
  do: Step[];
}
export interface Chance<Step> {
  /** how likely `do` is, between 0 and 1 */
  chance: number;
  do: Step[];
  else?: Step[];
}

/** A story told in several scenarios: what they are called together, and which of them this one is. Nothing is carried over from one to the next. */
export interface Series {
  name: string;
  part: number;
}

// ─── a game ─────────────────────────────────────────────

export interface GameDoc {
  kind: 'game';
  title: string;
  about?: string;
  series?: Series;
  /** cells across and down — the same for every scene, and always one whole screen */
  size: Cell;
  /** letter on the maps → the object that draws it */
  tiles: Record<string, string>;
  /** the letters nobody can walk through */
  solid: string;
  /** what the screen calls the things the hero carries and the cast */
  names?: Record<string, string>;
  cast: { hero: Cast } & Record<string, Cast>;
  /** what the hero carries at the start: there or not, or how many */
  has?: Record<string, boolean | number>;
  /** what the hero can do with what is carried: up to three buttons */
  use?: Use[];
  start: { scene: string; at: Cell };
  scenes: Scene[];
  /** in words — when it is there, the demo has to end with a win */
  goal?: string;
  demo?: string[];
}

export interface Cast {
  look: string;
  /** cells across and down it takes up (1 or 2) */
  size?: number;
  /** cannot be walked through */
  solid?: boolean;
  speed?: number;
  // the hero
  hearts?: number;
  /** must be carried to swing the blade */
  needs?: string;
  /** the object that is swung */
  blade?: string;
  // an enemy
  role?: 'enemy';
  hits?: number;
  move?: 'wander' | 'chase' | 'pace' | 'still';
  flies?: boolean;
  /** the object that is thrown · seconds between throws · its speed · how many at once */
  throws?: string;
  every?: number;
  shot?: number;
  spread?: number;
}

export interface Scene {
  id: string;
  name?: string;
  about?: string;
  /** one string a row, one letter a cell */
  map: string[];
  doors?: Door[];
  /** walking off this side leads to the opposite side of that scene */
  sides?: Partial<Record<Side, string>>;
  things?: Thing[];
  rules?: Rule[];
}

export interface Door {
  at: Cell;
  to: string;
  arrive: Cell;
  face?: Dir;
  /** a locked door: a number is used up, true only has to be carried */
  needs?: Record<string, number | boolean>;
  /** the letter the cell gets once it is unlocked */
  as?: string;
}

export interface Thing {
  cast: string;
  id?: string;
  at: Cell;
}

export interface Use {
  id: string;
  /** the words on its button */
  label: string;
  /** as for a door: a number is used up, true only has to be carried. Left out = it can always be used. */
  needs?: Record<string, number | boolean>;
  /** seconds until it can be used again */
  every?: number;
  /** nothing in here can belong to a scene */
  do: Effect[];
}

export interface Rule {
  /** "enter" · "clear" · "touch <id>" */
  on: string;
  /** false = every time, not only the first */
  once?: boolean;
  if?: Cond;
  unless?: Cond;
  do: Effect[];
}

/** One thing a rule does — exactly one of these words */
export type Effect =
  | { say: string; by?: string }
  | { give: string; count?: number }
  | { take: string; count?: number }
  | { heal: number; more?: number }
  /** the hero walks this fast from now on, and with "hero" as the id of look is drawn like this: both until the next change, in every scene */
  | { speed: number }
  | { look: string; as: string }
  /** hits every enemy this near to the hero once */
  | { strike: number }
  | { open: Cell; as: string }
  | { put: Thing }
  | { remove: string }
  | { win: string }
  | { lose: string }
  /** with `show`, the seconds left are on the screen under these words */
  | (Later<Effect> & { show?: string })
  | Chance<Effect>;
/** An effect that waits its turn. `scene` = the one it belongs to, when it stood inside a wait or a chance: the hero may be somewhere else by
 *  then. '' = to none: it is something the hero uses. */
export type Due = Effect & { scene?: string };

/** What is pressed during one step */
export interface Input {
  dx?: number;
  dy?: number;
  hit?: boolean;
  ok?: boolean;
  /** the id of something in `use` */
  use?: string;
  /** only in a demo: the next thing left to chance goes wrong */
  miss?: boolean;
}

export interface Item {
  id: string;
  cast: string;
  /** the object that draws it now — a rule may have changed it */
  look: string;
  x: number;
  y: number;
}

export interface Foe extends Item {
  dir: Dir;
  walk: number;
  hits: number;
  hurt: number;
  go: number;
  reload: number;
}

export interface Shot {
  look: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  by: string;
}

/** Something put off until later */
export interface Waiting {
  /** the scene whose rule put it off — what belongs to a scene happens there, wherever the hero is · '' = something the hero used */
  scene: string;
  /** seconds left, and how many there were at first. They only run while the hero can move: not during speech or a change of scene. */
  left: number;
  secs: number;
  show?: string;
  if?: Cond;
  unless?: Cond;
  do: Effect[];
}

/** A moment of a game. Plain JSON: a capture stores it, and playing on from it gives the same result again. What has a "?" came in later: a
 *  moment that was captured before does not have it. */
export interface GameState {
  t: number;
  seed: number;
  /** a demo is playing: whatever is left to chance comes true, but for the next `miss` times */
  demo?: boolean;
  miss?: number;
  scene: string;
  /** the scenes seen so far, in order */
  seen: string[];
  has: Record<string, boolean | number>;
  /** `look` and `speed` = what a rule has changed */
  hero: { x: number; y: number; dir: Dir; hp: number; max: number; safe: number; swing: number; walk: number; struck: string[]; look?: string; speed?: number };
  foes: Foe[];
  shots: Shot[];
  things: Item[];
  /** what stays the way it is after leaving a scene — by scene, then by id or cell */
  gone: Record<string, Record<string, true>>;
  /** `instead` = in the place of the one that the scene has had under this id from the start */
  placed: Record<string, Record<string, Thing & { instead?: true }>>;
  looks: Record<string, Record<string, string>>;
  opened: Record<string, Record<string, string>>;
  done: Record<string, Record<string, true>>;
  /** how often each thing was touched */
  count: Record<string, Record<string, number>>;
  /** the things the hero stands on, so that one visit is one touch */
  near: Record<string, { x: number; y: number; half: number }>;
  say: { text: string; by?: string; t: number } | null;
  queue: Due[];
  /** what has been put off, in the order it was */
  waits?: Waiting[];
  /** how often each thing was used, and the seconds until it can be used again */
  used?: Record<string, number>;
  rest?: Record<string, number>;
  /** a strike has felled the last enemy: the rules hear of it with the next step */
  clear?: boolean;
  move: { to: string; at: Cell; t: number; secs: number; how: 'fade' | 'slide'; dir?: Dir; face?: Dir } | null;
  over: { win: boolean; text: string; t: number } | null;
  log: LogLine[];
  /** short-lived marks for the drawing */
  fx: ({ kind: 'give'; what: string; t: number } | { kind: 'puff'; x: number; y: number; size: number; t: number } | { kind: 'strike'; x: number; y: number; r: number; t: number })[];
}

// ─── an app ─────────────────────────────────────────────

/** The menus of the hub's own frame that a screen can belong to */
export const HUB_TABS = ['flow', 'kanban', 'scenarios', 'explorer', 'reports', 'files', 'guides', 'machines', 'tech', 'tools'] as const;
export type HubTab = (typeof HUB_TABS)[number];
/** Colours and icons are chosen by name — a document cannot bring its own */
export const TONES = ['base', 'surface', 'raised', 'line', 'control', 'strong', 'primary', 'secondary', 'muted', 'subtle', 'notice', 'noticeLine', 'noticeText', 'action', 'onAction', 'accent', 'good'] as const;
export type Tone = (typeof TONES)[number];
export const ICONS = [...HUB_TABS, 'search', 'close', 'check'] as const;
export type Icon = (typeof ICONS)[number];
export const DEVICES = ['hub', 'phone', 'window'] as const;

export interface AppDoc {
  kind: 'app';
  title: string;
  about?: string;
  series?: Series;
  /** hub = the hub draws its own frame around it · phone = 390 wide · window = nothing around it (also when left out) */
  device?: (typeof DEVICES)[number];
  workspace?: string;
  /** the values that change, and the lists that are repeated */
  data?: Record<string, Value | Row[]>;
  /** what the status panel shows, in this order, and how it calls it */
  names?: Record<string, string | { name: string; values?: Record<string, string> }>;
  /** menu → the value on its badge */
  badges?: Partial<Record<HubTab, string>>;
  start: string;
  screens: Screen[];
  /** has to hold when the demo is over */
  goal?: Cond;
  demo?: string[];
}

export interface Screen {
  id: string;
  tab?: HubTab;
  name?: string;
  about?: string;
  body: Part;
  /** stays at the bottom while the body scrolls */
  foot?: Part;
  /** windows in front of the screen — the first whose condition holds; only its parts answer then */
  over?: Part[];
}

export interface Part {
  // what it is — exactly one of these (gap by itself is an empty space)
  text?: string;
  button?: string;
  tag?: string;
  icon?: Icon;
  image?: string;
  meter?: [string, Tone][];
  /** the words that stand in the empty input */
  input?: string;
  row?: Part[];
  col?: Part[];
  /** the name of a list: `show` is drawn once for every item, side by side with the other parts of the row or col it stands in */
  each?: string;
  show?: Part;
  gap?: number;
  // what goes with some of them
  /** "{name}" — where the text typed into an input goes */
  value?: string;
  /** an input that keeps only what belongs to a number */
  number?: boolean;
  alt?: string;
  /** on top of an image, the later ones over the earlier: parts with `at`, or an `each` whose `show` has it */
  pins?: Part[];
  /** a pin: where its middle is, in hundredths of the picture from the top left — a number, or the value of a "{name}" */
  at?: [number | string, number | string];
  /** a pin: how many seconds it takes to its new place when `at` changes */
  glide?: number;
  look?: 'main' | 'plain' | 'ghost' | 'warn';
  // any part
  id?: string;
  tap?: Act[];
  if?: Cond;
  unless?: Cond;
  /** while this holds it is drawn faint and cannot be pressed or typed into */
  dim?: Cond;
  /** while this holds, something that can be pressed is shown as the one that has been chosen */
  picked?: Cond;
  w?: number;
  h?: number;
  grow?: number;
  pad?: number | [number, number];
  fill?: Tone;
  line?: true | Tone;
  round?: number;
  align?: 'middle' | 'fill';
  stretch?: boolean;
  size?: 's' | 'm' | 'l' | 'xl' | number;
  bold?: boolean;
  tone?: Tone;
  nowrap?: boolean;
}

/** One thing that pressing does — exactly one of these words. What is added is a number, an item for a list, or a text that says what to
 *  multiply: "-{price}*{count}". In the tap of an image `{@x}` and `{@y}` say where it was pressed. */
export type Act = { go: string } | { set: Record<string, Value> } | { add: Record<string, number | string | Row> } | { toast: string } | Later<Act> | Chance<Act>;

/** A place on a picture, in hundredths from its left and from its top */
export type Spot = [number, number];

/** Something an app has put off until later */
export interface AppWaiting {
  /** seconds left, and how many there were at first */
  left: number;
  secs: number;
  if?: Cond;
  unless?: Cond;
  do: Act[];
  /** the item whose part was pressed: its list, and which one it is, counted from 1 */
  item?: [list: string, n: number];
  /** where the picture was pressed */
  at?: Spot;
}

/** A moment of an app. Plain JSON, like a game's — and as there, what has a "?" came in later. */
export interface AppState {
  screen: string;
  /** the screens seen so far, in order */
  seen: string[];
  data: Record<string, Value | Row[]>;
  toast: string | null;
  taps: number;
  log: LogLine[];
  /** for what is left to chance, as in a game */
  seed?: number;
  demo?: boolean;
  miss?: number;
  /** what has been put off, in the order it was. Pressing takes no time: it only goes by when somebody lets it (`pass`). */
  waits?: AppWaiting[];
}

// ─── both ─────────────────────────────────────────────

export type ScenarioDoc = GameDoc | AppDoc;

/** A drawing under a name: points written as letters, or cells of a PNG that is already in the hub's image store */
export type LookObject = { name: string; label?: string; fps?: number } & (
  | { how: 'pixels'; palette: Record<string, string>; poses: Record<string, string[][]> }
  | { how: 'sheet'; image: string; cell: Cell; poses: Record<string, Cell[]> }
);

/** Something that happened: `t` and `scene` in a game, `id` = the input that was typed into */
export interface LogLine {
  t?: number;
  scene?: string;
  id?: string;
  note: import('./words').Note;
}
