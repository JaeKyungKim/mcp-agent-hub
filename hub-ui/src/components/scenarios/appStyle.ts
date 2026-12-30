// How the parts of an app are laid out: from the few words an agent can write (row, col, w, grow, pad …) to page styles. An agent never writes a
// position or a style, and picks colours by name — the names are the hub's own tokens (index.css). Pure (test/scenario-app.test.ts ·
// mutations scenario-app).
import type { CSSProperties } from 'react';
import { imageUrl } from '../kanban/kanbanView';
import type { Part, Seen, Tone } from './engine';

const TONE: Record<Tone, string> = {
  base: 'frame-base',
  surface: 'frame-surface',
  raised: 'frame-raised',
  line: 'frame-line',
  control: 'control-line',
  strong: 'frame-strong',
  primary: 'frame-primary',
  secondary: 'frame-secondary',
  muted: 'frame-muted',
  subtle: 'frame-subtle',
  notice: 'notice-bg',
  noticeLine: 'notice-line',
  noticeText: 'notice-text',
  // the amber of the hub's own decision buttons
  action: 'amber-500',
  onAction: 'on-action',
  accent: 'accent',
  good: 'success',
};
export const tone = (name: Tone): string => `var(--color-${TONE[name]})`;
/** The tokens an app is drawn with — a picture of it has to bring them along (capture.ts) */
export const TOKENS = [...new Set(Object.values(TONE))].map((n) => `--color-${n}`);

const SIZE = { s: 13, m: 15, l: 18, xl: 26 };
export const sizeOf = (p: Part): number => (typeof p.size === 'number' ? p.size : SIZE[p.size ?? 'm']);

/** An app this wide or less is laid out as on a phone: columns under each other */
export const NARROW = 760;
/** A column wider than this takes the whole width on a phone */
const WIDE_PART = 180;
/** The most room around and between parts on a phone */
const PHONE_ROOM = 24;

export const isBox = (p: Part): boolean => p.row !== undefined || p.col !== undefined;
const roomy = (kids: readonly Seen[]): boolean => kids.some((k) => (k.part.w ?? 0) > WIDE_PART);

/** The row is laid out as a column: on a phone, when it holds wide columns */
export const stacks = (s: Seen, narrow: boolean): boolean => narrow && s.part.row !== undefined && (s.part.align === 'fill' || roomy(s.kids));

/** The address of a picture that is named by its number in the hub's image store — the only address an app can have. Any other name is a
 *  picture still to come: a box that says the name. */
export const pictureOf = (name = ''): string | null => (/^img_[0-9a-f]{24}$/.test(name) ? imageUrl(name) : null);

/** Something in it can be pressed or typed into */
export const holdsControls = (s: Seen): boolean => s.kids.some((k) => k.part.tap !== undefined || k.part.input !== undefined || k.part.button !== undefined || holdsControls(k));

/** Everything about a part that is place and size. `inCol` = it stands in a column, where a part fills the width unless it is told otherwise. */
export function layOut(s: Seen, narrow: boolean, inCol: boolean): CSSProperties {
  const p = s.part;
  const room = (n: number) => (narrow ? Math.min(n, PHONE_ROOM) : n);
  const box = isBox(p);
  const css: CSSProperties = { maxWidth: '100%' };
  if (box) {
    const stacked = stacks(s, narrow);
    css.display = 'flex';
    css.flexDirection = p.row && !stacked ? 'row' : 'column';
    css.gap = room(p.gap ?? 0);
    css.minWidth = 0;
    if (p.row && !stacked) {
      css.alignItems = p.align === 'middle' ? 'center' : p.align === 'fill' ? 'stretch' : 'flex-start';
      if (narrow) css.flexWrap = 'wrap';
    }
  } else if (p.gap !== undefined && s.text === undefined && p.icon === undefined && p.meter === undefined) {
    // a gap by itself is an empty space
    css.width = room(p.gap);
    css.height = room(p.gap);
  }
  if (p.pad !== undefined) css.padding = Array.isArray(p.pad) ? `${room(p.pad[0])}px ${room(p.pad[1])}px` : room(p.pad);
  if (p.fill) css.background = tone(p.fill);
  if (p.line) css.border = `1px solid ${tone(p.line === true ? 'line' : p.line)}`;
  if (p.round) css.borderRadius = p.round;

  const small = p.button !== undefined || p.tag !== undefined;
  if (narrow && (p.w ?? 0) > WIDE_PART) {
    css.width = 'auto';
    css.alignSelf = 'stretch';
    css.flex = 'none';
  } else if (p.w !== undefined) {
    css.width = p.w;
    css.flex = 'none';
  }
  if (p.image !== undefined && p.w !== undefined && p.h !== undefined) {
    // where there is less room a picture gets smaller, not narrower
    css.aspectRatio = `${p.w} / ${p.h}`;
    css.height = 'auto';
  } else if (p.h !== undefined) css[box || small ? 'minHeight' : 'height'] = p.h;
  if (p.grow) {
    css.flex = narrow && box ? '1 1 auto' : `${p.grow} 1 0`;
    css.minWidth = 0;
  } else if (p.w === undefined && p.text === undefined && !narrow) css.flexShrink = 0;
  if (inCol && (small || p.image !== undefined) && !p.grow && p.w === undefined) css.alignSelf = 'flex-start';
  if (p.stretch) css.alignSelf = 'stretch';
  return css;
}

/** The app's own styles. They stand in a shadow tree, so nothing of the dashboard reaches in and nothing of an app reaches out. */
export const APP_CSS = `
*, *::before, *::after { box-sizing: border-box; }
.app { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; overflow: hidden; background: ${tone('base')}; color: ${tone('primary')}; font: 400 15px/1.5 var(--font-sans); text-align: left; }
.app button { font: inherit; color: inherit; text-align: inherit; }
.text { margin: 0; white-space: pre-wrap; word-break: keep-all; overflow-wrap: anywhere; }
.nowrap { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.button { display: inline-flex; align-items: center; justify-content: center; min-height: 38px; padding: 0 16px; border: 1px solid ${tone('control')}; border-radius: 5px; background: ${tone('raised')}; font-weight: 700; white-space: nowrap; cursor: pointer; }
.app .button { color: ${tone('strong')}; }
.app .button.main { background: ${tone('action')}; border-color: ${tone('action')}; color: ${tone('onAction')}; }
.button.ghost { background: transparent; border-color: transparent; }
.button:hover { filter: brightness(1.12); }
.tag { display: inline-block; padding: 0 8px; border: 1px solid ${tone('line')}; border-radius: 4px; background: ${tone('raised')}; color: ${tone('secondary')}; font-size: 13px; line-height: 22px; white-space: nowrap; }
.tag.warn { background: ${tone('notice')}; border-color: ${tone('noticeLine')}; color: ${tone('noticeText')}; }
.icon { display: inline-block; padding: 0; border: 0; background: none; line-height: 0; }
.icon svg { width: 1em; height: 1em; }
.image { display: grid; place-items: center; padding: 4px; border: 1px solid ${tone('line')}; border-radius: 4px; background: ${tone('raised')}; color: ${tone('secondary')}; font-size: 13px; text-align: center; overflow: hidden; }
.picture { display: block; height: auto; }
.meter { display: flex; gap: 2px; }
.meter i { border-radius: 4px; }
.input { min-width: 0; height: 40px; padding: 0 12px; border: 1px solid ${tone('control')}; border-radius: 5px; background: ${tone('base')}; color: ${tone('primary')}; font: inherit; }
.input::placeholder { color: ${tone('muted')}; opacity: 1; }
.press { cursor: pointer; }
.press:hover { filter: brightness(1.12); }
.dim { opacity: .45; cursor: not-allowed; }
.dim:hover { filter: none; }
.narrow .button, .narrow .tag { white-space: normal; overflow-wrap: anywhere; }
.narrow .button { min-height: 44px; }
/* a phone zooms into an input with smaller letters */
.narrow .input { height: 44px; font-size: 16px; }
:focus-visible { outline: 2px solid ${tone('accent')}; outline-offset: 2px; }
[data-aim] { outline: 2px solid ${tone('accent')}; outline-offset: 3px; }
.top { flex: none; display: flex; align-items: center; gap: 12px; height: 44px; padding: 0 18px; border-bottom: 1px solid ${tone('line')}; white-space: nowrap; overflow: hidden; }
.top b, .menu .on { color: ${tone('strong')}; }
.top .slash { color: ${tone('subtle')}; }
.top .ws { padding: 2px 11px; border: 1px solid ${tone('control')}; border-radius: 5px; background: ${tone('raised')}; overflow: hidden; text-overflow: ellipsis; }
.top .find { display: flex; align-items: center; gap: 8px; margin-left: auto; color: ${tone('secondary')}; }
.mid { flex: 1; min-height: 0; display: flex; }
.menu { flex: none; display: flex; flex-direction: column; gap: 3px; width: 72px; padding: 8px 5px; border-right: 1px solid ${tone('line')}; overflow: hidden auto; }
.item { position: relative; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; min-height: 46px; padding: 2px 0; border: 0; border-radius: 5px; background: none; font-size: 12px; line-height: 18px; }
.app .item { color: ${tone('muted')}; font-size: 12px; line-height: 18px; }
.app .item.on { background: ${tone('raised')}; color: ${tone('strong')}; }
.item .icon { font-size: 22px; }
.item.on .icon { color: ${tone('accent')}; }
button.item { cursor: pointer; }
.badge { position: absolute; top: 0; left: calc(50% + 4px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: ${tone('action')}; color: ${tone('onAction')}; font-weight: 700; text-align: center; }
.side { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.body { flex: 1; min-height: 0; display: flex; overflow: auto; outline-offset: -2px; }
.body > * { flex: 1 1 0 !important; min-width: 0; min-height: 100%; align-self: flex-start !important; }
.foot { flex: none; display: flex; border-top: 1px solid ${tone('line')}; background: ${tone('base')}; }
.foot > * { flex: 1 1 0 !important; min-width: 0; }
.state { flex: none; display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 18px; border-top: 1px solid ${tone('line')}; color: ${tone('secondary')}; font-size: 13px; }
.state i { width: 8px; height: 8px; border-radius: 4px; background: ${tone('good')}; }
.narrow .menu { flex-direction: row; gap: 0; width: 100%; padding: 0; border-right: 0; border-top: 1px solid ${tone('line')}; overflow: auto hidden; }
.narrow .item { flex: 1 0 64px; min-height: 56px; border-radius: 0; }
.veil { position: absolute; inset: 0; display: flex; padding: 16px; background: rgb(0 0 0 / .62); overflow: auto; }
.veil > * { margin: auto; flex: none; }
.window { max-width: 100%; }
.narrow .window { width: 100%; }
.toast { position: absolute; left: 50%; bottom: 46px; display: flex; align-items: center; gap: 10px; max-width: calc(100% - 32px); padding: 10px 18px; border: 1px solid ${tone('good')}; border-radius: 8px; background: ${tone('raised')}; color: ${tone('strong')}; font-weight: 700; transform: translateX(-50%); pointer-events: none; }
.toast .icon { color: ${tone('good')}; font-size: 20px; flex: none; }
`;
