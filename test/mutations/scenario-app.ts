// Playing and laying out an app on the Scenarios tab — the demo is the hub's own, a press takes it over, the layout is what the words mean on a
// desk and on a phone, and nothing an agent wrote becomes HTML.
import type { MutationBundle } from './types';

const R = 'hub-ui/src/components/scenarios/appRun.ts';
const RUN = 'hub-ui/src/components/scenarios/run.ts';
const S = 'hub-ui/src/components/scenarios/appStyle.ts';
const V = 'hub-ui/src/components/scenarios/scenarioView.ts';
const D = 'hub-ui/src/components/scenarios/AppView.tsx';

export default {
  about: 'Scenarios tab — an app being played and laid out: demo, taking over, rows and columns on a phone, no HTML from an agent',
  tests: ['hub-ui/test/scenario-app.test.ts'],
  mutations: [
    {
      id: 'SA1',
      name: 'an order that fails is passed over',
      edits: [{ file: R, from: '    if (r.ok) this.at += 1;\n    else this.stuck = r.why;', to: '    this.at += 1;' }],
      expect: [/stops the demo there/],
    },
    {
      id: 'SA2',
      name: 'the text of an order loses its spaces',
      edits: [{ file: R, from: "text: m[3] ?? ''", to: "text: (m[3] ?? '').trim()" }],
      expect: [/read as the hub reads it/],
    },
    {
      id: 'SA3',
      name: 'the demo keeps pressing after a person has pressed',
      edits: [{ file: R, from: "  tap(id: string): void {\n    this.mode = 'play';", to: '  tap(id: string): void {' }],
      expect: [/goes on from where the demo stands/],
    },
    {
      id: 'SA4',
      name: 'the demo keeps pressing after a person has typed',
      edits: [{ file: R, from: "  type(id: string, text: string): void {\n    this.mode = 'play';", to: '  type(id: string, text: string): void {' }],
      expect: [/goes on from where the demo stands/],
    },
    {
      id: 'SA5',
      name: 'from the beginning, but with the values as they were',
      edits: [{ file: R, from: '    this.st = newApp(this.doc);\n    this.reset();', to: '    this.reset();' }],
      expect: [/always starts over|starts over in the same mode/],
    },
    {
      id: 'SA6',
      name: 'the demo goes on behind a window',
      edits: [{ file: R, from: "if (this.paused || this.mode !== 'demo'", to: "if (this.mode !== 'demo'" }],
      expect: [/stands still while a window/],
    },
    {
      id: 'SA7',
      name: 'pausing twice counts as two changes',
      edits: [{ file: RUN, from: '    if (on === this.paused) return;\n', to: '' }],
      expect: [/stands still while a window/],
    },
    {
      id: 'SA8',
      name: 'what the demo is about to press is not known',
      edits: [{ file: R, from: '(orderOf(this.order)?.id ?? null)', to: 'null' }],
      expect: [/known before it does/],
    },
    {
      id: 'SA9',
      name: 'an input at the bottom of a screen is not counted',
      edits: [{ file: V, from: '...(s.foot ? [s.foot] : []), ', to: '' }],
      expect: [/an input is found wherever/],
    },
    {
      id: 'SA10',
      name: 'a row stays a row on a phone, however wide its columns',
      edits: [{ file: S, from: "narrow && s.part.row !== undefined && (s.part.align === 'fill' || roomy(s.kids))", to: "narrow && s.part.row !== undefined && s.part.align === 'fill'" }],
      expect: [/turns into a column/],
    },
    {
      id: 'SA11',
      name: 'a wide part keeps its width on a phone and sticks out',
      edits: [{ file: S, from: 'if (narrow && (p.w ?? 0) > WIDE_PART) {', to: 'if (narrow && (p.w ?? 0) > 9999) {' }],
      expect: [/takes the whole width of a phone/],
    },
    {
      id: 'SA12',
      name: 'the room around parts is not cut on a phone',
      edits: [{ file: S, from: 'narrow ? Math.min(n, PHONE_ROOM) : n', to: 'n' }],
      expect: [/never more than 24|a gap by itself/],
    },
    {
      id: 'SA13',
      name: 'a button is as high as it was told, although its words need more',
      edits: [{ file: S, from: "css[box || small ? 'minHeight' : 'height']", to: "css[box ? 'minHeight' : 'height']" }],
      expect: [/grow with their words/],
    },
    {
      id: 'SA14',
      name: 'a button in a column is as wide as the column',
      edits: [{ file: S, from: "  if (inCol && (small || p.image !== undefined) && !p.grow && p.w === undefined) css.alignSelf = 'flex-start';\n", to: '' }],
      expect: [/as wide as its words/],
    },
    {
      id: 'SA15',
      name: 'a growing box on a phone is squeezed to nothing',
      edits: [{ file: S, from: "css.flex = narrow && box ? '1 1 auto' : `${p.grow} 1 0`;", to: 'css.flex = `${p.grow} 1 0`;' }],
      expect: [/never less than what is in it/],
    },
    {
      id: 'SA16',
      name: 'a list line with a button of its own is a button, so nobody hears the inner one',
      edits: [{ file: S, from: ' || k.part.button !== undefined || holdsControls(k)', to: '' }],
      expect: [/makes a part a group/],
    },
    {
      id: 'SA17',
      name: 'a colour the hub does not have',
      edits: [{ file: S, from: "good: 'success',", to: "good: 'green',", }],
      expect: [/one of the hub’s own/],
    },
    {
      id: 'SA20',
      name: 'a phone zooms into the inputs of an app',
      edits: [{ file: S, from: '.narrow .input { height: 44px; font-size: 16px; }', to: '.narrow .input { height: 44px; }' }],
      expect: [/typing does not make the page jump/],
    },
    {
      id: 'SA21',
      name: 'a picture is squeezed where there is less room',
      edits: [{ file: S, from: "    css.aspectRatio = `${p.w} / ${p.h}`;\n    css.height = 'auto';", to: '    css.height = p.h;' }],
      expect: [/gets smaller, not narrower/],
    },
    {
      id: 'SA22',
      name: 'whatever begins like a number of a picture becomes an address',
      edits: [{ file: S, from: '(/^img_[0-9a-f]{24}$/.test(name)', to: '(/^img_[0-9a-f]{24}/.test(name)' }],
      expect: [/the only address an app can have/],
    },
    {
      id: 'SA18',
      name: 'the words of an agent are put into the page as HTML',
      edits: [{ file: D, from: "className={classes('tag', p.look, ...look)} style={style}>\n        {s.text}\n      </span>", to: "className={classes('tag', p.look, ...look)} style={style} dangerouslySetInnerHTML={{ __html: s.text ?? '' }} />" }],
      expect: [/no file of the tab has a way/],
    },
    {
      id: 'SA19',
      name: 'a part of an app can be a link',
      edits: [{ file: D, from: '      <span {...mark} {...asButton} className={classes(\'tag\'', to: '      <a href={s.text} {...mark} {...asButton} className={classes(\'tag\'' }],
      expect: [/without an element that has an address/],
    },
    {
      id: 'SA23',
      name: 'whatever an agent wrote is the address of a picture',
      edits: [{ file: D, from: 'src={src} alt', to: 'src={s.text} alt' }],
      expect: [/without an element that has an address/],
    },
  ],
} satisfies MutationBundle;
