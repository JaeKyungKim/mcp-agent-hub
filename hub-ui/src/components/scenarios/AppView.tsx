// Draws an app: ordinary page elements for what the engine says is on the screen now (`see`). Nothing is decided here — which parts are there,
// what their words are, what can be pressed. What an agent wrote is only ever a text node or an attribute, never HTML, and there is no part with
// an address in it, so a press can lead nowhere but into the scenario (`hands`). A picture is named by its number in the hub's image store.
//
// Drawn into a shadow tree (ShadowBox.tsx) with its own styles (appStyle.ts).
import { useContext, useEffect, useLayoutEffect, useRef, useState, type AriaAttributes, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { t } from '../../i18n';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { NavIcon } from '../../nav/icons';
import { Glyph } from '../kanban/kanbanIcons';
import { glide } from './appGlide';
import { APP_CSS, fullSize, holdsControls, isBox, layOut, NAME_BOX, pictureOf, pinned, sizeOf, spotOf, tone, type Size } from './appStyle';
import { Extras } from './extras';
import { HUB_TABS, MOST_CHARS, type AppDoc, type AppState, type Icon, type Seen, type Spot, type View } from './engine';

export interface Hands {
  /** `at` = where on a picture. Without it: in the middle, or it is no picture. */
  onTap: (id: string, at?: Spot) => void;
  onType: (id: string, text: string) => void;
}

interface Common {
  narrow: boolean;
  hands: Hands;
  /** the part the demo is about to press, and where on it when the order says so */
  aim: string | null;
  aimAt: Spot | null;
  data: AppState['data'];
  /** how large the pictures were uploaded, by their numbers */
  sizes: Extras['pictures'];
  /** the person wants less motion */
  calm: boolean;
}

const classes = (...all: (string | false | undefined)[]): string | undefined => all.filter(Boolean).join(' ') || undefined;

// The same part of a document keeps its element while others come and go around it, and so does each item of a list: focus, the caret and a
// Korean syllable that is just being put together survive a new drawing. Counted by identity — places in the list shift.
const numbers = new WeakMap<object, number>();
let counted = 0;
function numberOf(o: object): number {
  let n = numbers.get(o);
  if (n === undefined) numbers.set(o, (n = ++counted));
  return n;
}
const keyOf = (s: Seen): string => (s.row ? `${numberOf(s.part)}-${numberOf(s.row)}` : String(numberOf(s.part)));

function AppIcon({ name }: { name: Icon }) {
  return name === 'close' || name === 'check' ? <Glyph name={name} /> : <NavIcon name={name} />;
}
const iconName = (name: Icon): string => (name === 'close' || name === 'check' ? t().scenarios.frame[name] : t().nav.label[name]);

const uploadedOf = (c: Common, s: Seen): Size | undefined => (s.text !== undefined && Object.hasOwn(c.sizes, s.text) ? c.sizes[s.text] : undefined);

type Marks = AriaAttributes & { 'data-id'?: string; 'data-aim'?: string };

/** A picture of the hub, or the box that says the name of one that is still to come — or that does not load. When it can be pressed, or something is
 *  pinned on it, all of that stands in one box, so that a place on the picture stays that place however small the picture gets. */
function PictureView({ seen: s, style, look, mark, button, press, ...c }: Common & { seen: Seen; style: CSSProperties; look: string | undefined; mark: Marks; /** null = it cannot be pressed */ button: HTMLAttributes<HTMLElement> | null; press: (at?: Spot) => void }) {
  const p = s.part;
  const sheet = useRef<HTMLDivElement>(null);
  const [lost, setLost] = useState<string | null>(null);
  const src = pictureOf(s.text);
  const named = src === null || src === lost;
  const size = named ? { width: NAME_BOX[0], height: NAME_BOX[1], ...style } : style;
  const alone = button === null && p.pins === undefined;
  const picture = named ? (
    <span {...(alone && mark)} role="img" aria-label={p.alt ?? s.text} className={classes('image', alone && look)} style={alone ? size : undefined}>
      {s.text}
    </span>
  ) : (
    <img {...(alone && mark)} src={src} alt={p.alt ?? ''} className={classes('picture', alone && look)} style={alone ? size : undefined} draggable={false} onError={() => setLost(src)} />
  );
  if (alone) return picture;
  const across = fullSize(s, uploadedOf(c, s))[0];
  const click = (e: MouseEvent) => {
    e.stopPropagation();
    press(sheet.current ? spotOf(e, sheet.current.getBoundingClientRect()) : undefined);
  };
  return (
    <div {...mark} {...button} onClick={button ? click : undefined} aria-label={button?.role === 'group' ? (p.alt ?? (named ? s.text : undefined)) : undefined} className={classes('pinboard', look)} style={size}>
      <div ref={sheet} className="sheet">
        {picture}
        {/* of another beginning they are others: nothing glides back to the start */}
        {s.kids.map((k) => (
          <Pin key={`${numberOf(c.data)}-${keyOf(k)}`} seen={k} across={across} {...c} />
        ))}
        {c.aimAt && s.id !== undefined && s.id === c.aim && <i data-spot="" className="spot" style={{ left: `${c.aimAt[0]}%`, top: `${c.aimAt[1]}%` }} />}
      </div>
    </div>
  );
}

/** A part on a picture, with its middle at its place. The element stays the same from one drawing to the next, so that it can glide. */
function Pin({ seen: s, across, ...c }: Common & { seen: Seen; across: number | undefined }) {
  const el = useRef<HTMLDivElement>(null);
  const style = pinned(s, across, uploadedOf(c, s));
  const [x, y] = s.at ?? [50, 50];
  const last = useRef<Spot>([x, y]);
  const secs = c.calm ? 0 : s.part.glide;
  useLayoutEffect(() => {
    if (el.current) glide(el.current, last.current, [x, y], secs);
    last.current = [x, y];
  }, [x, y, secs]);
  return (
    <div ref={el} className={classes('pin', style.width !== undefined && 'scaled')} style={style}>
      <PartView seen={s} {...c} />
    </div>
  );
}

function PartView({ seen: s, inCol = false, ...c }: Common & { seen: Seen; inCol?: boolean }) {
  const p = s.part;
  const style = layOut(s, c.narrow, inCol, uploadedOf(c, s));
  const press = (at?: Spot) => {
    if (s.live && s.id !== undefined) c.hands.onTap(s.id, at);
  };
  const taps = p.tap !== undefined && s.id !== undefined;
  /** One with controls inside stays a group — the inside of a button is not read out */
  const group = taps && holdsControls(s);
  const mark = {
    'data-id': s.id,
    'data-aim': s.id !== undefined && s.id === c.aim ? '' : undefined,
    'aria-disabled': (s.dim && (taps || p.input !== undefined)) || undefined,
    // the one that has been chosen
    'aria-pressed': taps && !group ? s.picked : undefined,
    'aria-current': (group && s.picked) || undefined,
  };
  // the press belongs to the innermost part that takes one — also while that part is faint
  const onClick = taps
    ? (e: MouseEvent) => {
        e.stopPropagation();
        press();
      }
    : undefined;
  /** For a part that is no button by nature */
  const asButton = taps
    ? {
        role: group ? 'group' : 'button',
        tabIndex: 0,
        onClick,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          if (!e.repeat) press();
        },
      }
    : {};
  const look = [taps && 'press', s.dim && 'dim'] as const;

  if (p.text !== undefined) {
    const size = sizeOf(p);
    const words = { ...style, fontSize: size, lineHeight: `${Math.round(size * 1.5)}px`, fontWeight: p.bold ? 700 : 400, color: tone(p.tone ?? 'primary') };
    // the largest letters are a headline — unless they are a number, which is only large
    const As = p.size === 'xl' && !taps && /\p{L}/u.test(s.text ?? '') ? 'h3' : 'span';
    return (
      <As {...mark} {...asButton} className={classes('text', p.nowrap && 'nowrap', ...look)} style={words}>
        {s.text}
      </As>
    );
  }
  if (p.button !== undefined)
    return (
      <button type="button" {...mark} onClick={onClick} className={classes('button', p.look, s.picked && 'picked', s.dim && 'dim')} style={style}>
        {s.text}
      </button>
    );
  if (p.tag !== undefined)
    return (
      <span {...mark} {...asButton} className={classes('tag', p.look, ...look)} style={style}>
        {s.text}
      </span>
    );
  if (p.icon !== undefined) {
    const drawn = { ...style, fontSize: p.size === undefined ? 20 : sizeOf(p), color: tone(p.tone ?? 'primary') };
    return taps ? (
      <button type="button" {...mark} onClick={onClick} aria-label={p.alt ?? iconName(p.icon)} className={classes('icon', ...look)} style={drawn}>
        <AppIcon name={p.icon} />
      </button>
    ) : (
      <span {...mark} {...(p.alt ? { role: 'img', 'aria-label': p.alt } : {})} className={classes('icon', ...look)} style={drawn}>
        <AppIcon name={p.icon} />
      </span>
    );
  }
  if (p.image !== undefined) return <PictureView seen={s} style={style} look={classes(...look)} mark={mark} button={taps ? asButton : null} press={press} {...c} />;
  if (p.meter !== undefined) {
    const value = (name: string) => Number(s.row && Object.hasOwn(s.row, name) ? s.row[name] : c.data[name]) || 0;
    return (
      <span {...mark} role="img" aria-label={p.alt ?? p.meter.map(([name]) => `${name} ${value(name)}`).join(' · ')} {...asButton} className={classes('meter', ...look)} style={{ width: 200, height: 12, ...style }}>
        {p.meter.map(([name, colour], i) => value(name) > 0 && <i key={i} style={{ flex: `${value(name)} 1 0`, background: tone(colour) }} />)}
      </span>
    );
  }
  if (p.input !== undefined)
    return (
      <input
        {...mark}
        type="text"
        value={s.value ?? ''}
        placeholder={s.text}
        aria-label={s.text}
        maxLength={MOST_CHARS}
        // the keys of a phone; what is not a number the engine leaves out
        inputMode={p.number ? 'decimal' : undefined}
        readOnly={s.dim}
        onChange={(e) => s.id !== undefined && c.hands.onType(s.id, e.target.value)}
        onClick={(e) => e.stopPropagation()}
        // no form, no name, and every sign browsers and password managers look for that says: do not fill this in
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore=""
        data-bwignore=""
        data-lpignore="true"
        data-form-type="other"
        className={classes('input', s.dim && 'dim')}
        style={style}
      />
    );
  if (isBox(p))
    return (
      <div {...mark} {...asButton} className={classes(...look)} style={style}>
        {s.kids.map((k) => (
          <PartView key={keyOf(k)} seen={k} inCol={p.col !== undefined || style.flexDirection === 'column'} {...c} />
        ))}
      </div>
    );
  // an empty space — with a tap a place to press, which nobody can see
  return taps ? <span {...mark} {...asButton} aria-label={p.alt ?? s.id} className={classes(...look)} style={style} /> : <span aria-hidden="true" style={style} />;
}

interface AppViewProps {
  doc: AppDoc;
  st: AppState;
  view: View;
  narrow: boolean;
  hands: Hands;
  aim?: string | null;
  aimAt?: Spot | null;
  /** a person is working it: the focus goes along to a new screen or window */
  follow?: boolean;
  /** the time of the app stands still, so nothing glides either */
  still?: boolean;
}

/** The whole app as it stands: its frame, the screen, the window in front of it and the notice at the bottom. */
export function AppView({ doc, st, view, narrow, hands, aim = null, aimAt = null, follow = false, still = false }: AppViewProps) {
  const L = t().scenarios.frame;
  const root = useRef<HTMLDivElement>(null);
  const common: Common = { narrow, hands, aim, aimAt, data: st.data, sizes: useContext(Extras).pictures, calm: useReducedMotion() };
  const { screen, body, foot, over } = view;
  const behind = over !== null;
  useFocusAlong(root, screen.id, over ? numberOf(over.part) : 0, follow);
  // what the demo is about to press is brought into sight — inside the app, the page does not move
  const [spotX, spotY] = aimAt ?? [];
  useEffect(() => {
    const el = root.current?.querySelector('[data-spot]') ?? root.current?.querySelector('[data-aim]');
    const box = el?.closest('.body, .veil, .menu');
    if (!el || !box) return;
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2;
  }, [aim, spotX, spotY, screen.id, narrow]);
  // after the pins have been sent on their way (the effects of what is inside come first)
  useLayoutEffect(() => {
    for (const a of root.current?.getAnimations({ subtree: true }) ?? []) {
      if (still) a.pause();
      else if (a.playState === 'paused') a.play();
    }
  }, [still]);

  const hub = doc.device === 'hub';
  const menu = hub && (
    <div className="menu" role="group" aria-label={L.menu} inert={behind}>
      {HUB_TABS.map((tab) => {
        const there = doc.screens.some((s) => s.tab === tab);
        if (narrow && !there) return null;
        const count = view.badges[tab] ?? 0;
        const inside: ReactNode = (
          <>
            <span className="icon">
              <NavIcon name={tab} />
            </span>
            {t().nav.label[tab]}
            {count > 0 && <b className="badge">{count}</b>}
          </>
        );
        const id = `nav-${tab}`;
        const look = classes('item', screen.tab === tab && 'on');
        return there ? (
          <button key={tab} type="button" className={look} data-id={id} data-aim={id === aim ? '' : undefined} aria-current={screen.tab === tab ? 'page' : undefined} onClick={() => hands.onTap(id)}>
            {inside}
          </button>
        ) : (
          <span key={tab} className={look}>
            {inside}
          </span>
        );
      })}
    </div>
  );
  return (
    <div ref={root} className={classes('app', narrow && 'narrow')} role="group" aria-label={doc.title}>
      <style>{APP_CSS}</style>
      {hub && (
        <div className="top" inert={behind}>
          {!narrow && (
            <>
              <b>MCP Agent Hub</b>
              <span className="slash">/</span>
            </>
          )}
          <span className="ws">{narrow ? doc.workspace : `Workspace ${doc.workspace ?? ''}`}</span>
          <span className="slash">/</span>
          <b>{screen.tab ? t().nav.label[screen.tab] : (screen.name ?? screen.id)}</b>
          {!narrow && (
            <span className="find">
              <span className="icon">
                <NavIcon name="search" />
              </span>
              {t().nav.search} Ctrl K
            </span>
          )}
        </div>
      )}
      <div className="mid" style={narrow ? { flexDirection: 'column' } : undefined}>
        {!narrow && menu}
        <div className="side" inert={behind}>
          <div key={screen.id} className="body" role="region" aria-label={screen.name ?? screen.id} tabIndex={-1}>
            {body && <PartView seen={body} {...common} />}
          </div>
          {foot && (
            <div className="foot">
              <PartView seen={foot} {...common} />
            </div>
          )}
        </div>
        {narrow && menu}
      </div>
      {hub && !narrow && (
        <div className="state" inert={behind}>
          <i />
          {t().frame.status.link.online}
        </div>
      )}
      {over && (
        <div key={keyOf(over)} className="veil">
          <div className="window" role="dialog" aria-modal="true" aria-label={firstWords(over) ?? screen.name ?? screen.id} tabIndex={-1}>
            <PartView seen={over} inCol {...common} />
          </div>
        </div>
      )}
      <div role="status">
        {view.toast && (
          <div className="toast">
            <span className="icon">
              <Glyph name="check" />
            </span>
            {view.toast}
          </div>
        )}
      </div>
    </div>
  );
}

/** What a window says first — its name. What is pinned on a picture is none. */
const firstWords = (s: Seen): string | undefined => (s.part.text !== undefined && s.text ? s.text : s.part.image !== undefined ? undefined : s.kids.map(firstWords).find((w) => w !== undefined));

/** When a press opens a window or another screen, the element that was pressed is gone or behind it. The focus goes on to what has opened, and
 *  back to that element when the window closes — unless the person is somewhere else on the page by now. */
function useFocusAlong(root: RefObject<HTMLDivElement | null>, screen: string, over: number, follow: boolean): void {
  const last = useRef({ screen, over, from: null as string | null });
  useLayoutEffect(() => {
    const el = root.current;
    const was = last.current;
    if (!el || (was.screen === screen && was.over === over)) return;
    const tree = el.getRootNode() as Document | ShadowRoot;
    const at = tree.activeElement;
    const opened = over !== 0 && was.over === 0;
    last.current = { screen, over, from: opened ? ((at as HTMLElement | null)?.dataset.id ?? null) : was.from };
    if (!follow) return;
    const out = document.activeElement;
    const elsewhere = out !== null && out !== document.body && !(tree instanceof ShadowRoot && out === tree.host) && !el.contains(out);
    if (elsewhere || (at && el.contains(at) && !at.closest('[inert]'))) return;
    const back = !over && was.from !== null ? el.querySelector<HTMLElement>(`.side [data-id="${was.from}"]`) : null;
    (over ? el.querySelector<HTMLElement>('.window') : (back ?? el.querySelector<HTMLElement>('.body')))?.focus({ preventScroll: true });
  }, [root, screen, over, follow]);
}
