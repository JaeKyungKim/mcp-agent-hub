// Draws an app: ordinary page elements for what the engine says is on the screen now (`see`). Nothing is decided here — which parts are there,
// what their words are, what can be pressed. What an agent wrote is only ever a text node or an attribute, never HTML, and there is no part with
// an address in it, so a press can lead nowhere but into the scenario (`hands`). A picture is named by its number in the hub's image store.
//
// Drawn into a shadow tree (ShadowBox.tsx) with its own styles (appStyle.ts).
import { useEffect, useLayoutEffect, useRef, useState, type ImgHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { t } from '../../i18n';
import { NavIcon } from '../../nav/icons';
import { Glyph } from '../kanban/kanbanIcons';
import { APP_CSS, holdsControls, isBox, layOut, pictureOf, sizeOf, tone } from './appStyle';
import { HUB_TABS, MOST_CHARS, type AppDoc, type AppState, type Icon, type Seen, type View } from './engine';

export interface Hands {
  onTap: (id: string) => void;
  onType: (id: string, text: string) => void;
}

interface Common {
  narrow: boolean;
  hands: Hands;
  /** the part the demo is about to press */
  aim: string | null;
  data: AppState['data'];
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

/** One that does not load leaves the box that a picture still to come has */
function Picture({ box, ...img }: ImgHTMLAttributes<HTMLImageElement> & { box: ReactNode }) {
  const [lost, setLost] = useState(false);
  return lost ? box : <img {...img} draggable={false} onError={() => setLost(true)} />;
}

function PartView({ seen: s, inCol = false, ...c }: Common & { seen: Seen; inCol?: boolean }) {
  const p = s.part;
  const style = layOut(s, c.narrow, inCol);
  const press = () => {
    if (s.live && s.id !== undefined) c.hands.onTap(s.id);
  };
  const taps = p.tap !== undefined && s.id !== undefined;
  const mark = {
    'data-id': s.id,
    'data-aim': s.id !== undefined && s.id === c.aim ? '' : undefined,
    'aria-disabled': (s.dim && (taps || p.input !== undefined)) || undefined,
  };
  // the press belongs to the innermost part that takes one — also while that part is faint
  const onClick = taps
    ? (e: MouseEvent) => {
        e.stopPropagation();
        press();
      }
    : undefined;
  /** For a part that is no button by nature. One with controls inside stays a group — the inside of a button is not read out. */
  const asButton = taps
    ? {
        role: holdsControls(s) ? 'group' : 'button',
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
      <button type="button" {...mark} onClick={onClick} className={classes('button', p.look, s.dim && 'dim')} style={style}>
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
  if (p.image !== undefined) {
    const box = (
      <span {...mark} role="img" aria-label={p.alt ?? s.text} {...asButton} className={classes('image', ...look)} style={{ width: 160, height: 100, ...style }}>
        {s.text}
      </span>
    );
    const src = pictureOf(s.text);
    return src === null ? box : <Picture key={src} box={box} {...mark} {...asButton} src={src} alt={p.alt ?? ''} className={classes('picture', ...look)} style={style} />;
  }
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
  return <span aria-hidden="true" style={style} />;
}

/** The whole app as it stands: its frame, the screen, the window in front of it and the notice at the bottom. */
export function AppView({ doc, st, view, narrow, hands, aim = null, follow = false }: { doc: AppDoc; st: AppState; view: View; narrow: boolean; hands: Hands; aim?: string | null; /** a person is working it: the focus goes along to a new screen or window */ follow?: boolean }) {
  const L = t().scenarios.frame;
  const root = useRef<HTMLDivElement>(null);
  const common: Common = { narrow, hands, aim, data: st.data };
  const { screen, body, foot, over } = view;
  const behind = over !== null;
  useFocusAlong(root, screen.id, over ? numberOf(over.part) : 0, follow);
  // what the demo is about to press is brought into sight — inside the app, the page does not move
  useEffect(() => {
    const el = root.current?.querySelector('[data-aim]');
    const box = el?.closest('.body, .veil, .menu');
    if (!el || !box) return;
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2;
  }, [aim, screen.id, narrow]);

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

/** What a window says first — its name */
const firstWords = (s: Seen): string | undefined => s.part.text !== undefined && s.text ? s.text : s.kids.map(firstWords).find((w) => w !== undefined);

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
