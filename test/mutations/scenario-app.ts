// Playing and laying out an app on the Scenarios tab — the demo is the hub's own, also in its time; a press takes it over, and from there on the time
// is the real one; the layout is what the words mean on a desk and on a phone; what stands on a picture stays at its place; and nothing an agent
// wrote becomes HTML.
import type { MutationBundle } from './types';

const R = 'hub-ui/src/components/scenarios/appRun.ts';
const RUN = 'hub-ui/src/components/scenarios/run.ts';
const S = 'hub-ui/src/components/scenarios/appStyle.ts';
const V = 'hub-ui/src/components/scenarios/scenarioView.ts';
const D = 'hub-ui/src/components/scenarios/AppView.tsx';
const G = 'hub-ui/src/components/scenarios/appGlide.ts';

export default {
  about: 'Scenarios tab — an app being played and laid out: demo, taking over, its time, rows and columns on a phone, places on a picture, no HTML from an agent',
  tests: ['hub-ui/test/scenario-app.test.ts'],
  mutations: [
    {
      id: 'SA1',
      name: 'an order that fails is passed over',
      edits: [{ file: R, from: '      if (r.ok) this.at += 1;\n      else this.stuck = r.why;', to: '      void r;\n      this.at += 1;' }],
      expect: [/stops the demo there/],
    },
    {
      id: 'SA2',
      name: 'the demo has luck of its own, and ends as it likes',
      edits: [{ file: R, from: "this.mode === 'demo' ? (firstMoment(this.doc) as AppState) : newApp(this.doc, this.seed())", to: "void firstMoment ?? newApp(this.doc, this.seed())" }],
      expect: [/the same moment, to the letter|begins as at the hub/],
    },
    {
      id: 'SA3',
      name: 'the demo keeps pressing after a person has pressed or typed',
      edits: [{ file: R, from: '      this.takeOver();\n      does();', to: '      does();' }],
      expect: [/goes on from where the demo stands/],
    },
    {
      id: 'SA4',
      name: 'whoever takes the demo over is told that everything comes true',
      edits: [{ file: R, from: '{ demo: false, miss: 0, seed: this.seed() }', to: '{ miss: 0, seed: this.seed() }' }],
      expect: [/a person has luck of their own/],
    },
    {
      id: 'SA5',
      name: 'from the beginning, but with the values as they were',
      edits: [{ file: R, from: '    this.st = this.first();\n    this.reset();', to: '    this.reset();' }],
      expect: [/always starts over|starts over in the same mode/],
    },
    {
      id: 'SA6',
      name: 'an order is carried out behind a window',
      edits: [{ file: R, from: 'if (!this.paused && this.due !== undefined) this.carryOn();', to: 'if (this.due !== undefined) this.carryOn();' }],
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
      edits: [{ file: R, from: "o && 'id' in o ? o.id : null", to: "o && 'id' in o ? null : null" }],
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
      edits: [{ file: S, from: 's.at === undefined && (p.w ?? 0) > WIDE_PART', to: 's.at === undefined && (p.w ?? 0) > 9999' }],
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
    {
      id: 'SA24',
      name: 'what has gone by until a press goes by after it',
      edits: [{ file: R, from: '    this.goBy();\n    happens?.();', to: '    happens?.();\n    this.goBy();' }],
      expect: [/goes by before it/],
    },
    {
      id: 'SA25',
      name: 'the time of the app goes by while the demo rests in front of a press',
      edits: [{ file: R, from: "if (o?.verb === 'wait') this.letBy(by);", to: 'this.letBy(by);' }],
      expect: [/it goes by with "wait" only/],
    },
    {
      id: 'SA26',
      name: 'after a pause a wait of the demo begins anew',
      edits: [{ file: R, from: "      if (this.due?.verb !== 'wait') this.left = inMs(APP_SECS);", to: '      this.begin();' }],
      expect: [/goes on with what was left|ends with the moment of the hub/],
    },
    {
      id: 'SA27',
      name: 'the time goes on where nobody can see the app',
      edits: [{ file: R, from: 'if (!this.watched || this.paused) {', to: 'if (this.paused) {' }],
      expect: [/stands still behind a window of the page and where nobody can see it/],
    },
    {
      id: 'SA28',
      name: 'the time goes on behind the window of a capture',
      edits: [{ file: R, from: 'if (!this.watched || this.paused) {', to: 'if (!this.watched) {' }],
      expect: [/stands still behind a window of the page and where nobody can see it/],
    },
    {
      id: 'SA29',
      name: 'the time goes on after the demo, although nobody has taken over',
      edits: [{ file: R, from: '    if (o === undefined) return;\n    const by', to: '    if (o === undefined) return void this.letBy(ms);\n    const by' }],
      expect: [/after the demo it stands still/],
    },
    {
      id: 'SA30',
      name: 'what is less than a thousandth of a second is lost with every letter',
      edits: [{ file: R, from: '    this.since += ms;', to: '    this.since = this.clock.now();' }],
      expect: [/goes by before it/],
    },
    {
      id: 'SA31',
      name: 'a miss takes as long as a press',
      edits: [{ file: R, from: "while (this.due?.verb === 'miss') {", to: "while (this.due?.verb === 'miss' && this.at < 0) {" }],
      expect: [/a miss takes no time/],
    },
    {
      id: 'SA32',
      name: 'what is due in the middle of a wait comes at its end',
      edits: [{ file: R, from: 'Math.min(soon, this.left) : this.left', to: 'this.left : this.left' }],
      expect: [/what is due in between happens then/],
    },
    {
      id: 'SA33',
      name: 'a wait that is too long for the hub is waited for',
      edits: [{ file: R, from: "    if (o?.verb === 'wait' && o.secs > ORDER_SECS) this.stuck = ['orderTooLong', ORDER_SECS];\n", to: '    void ORDER_SECS;\n' }],
      expect: [/for the reason the hub gives/],
    },
    {
      id: 'SA34',
      name: 'the page is drawn again although nothing has happened',
      edits: [{ file: R, from: 'if (next !== null && inMs(next) <= ms) this.changed();', to: 'if (next !== null) this.changed();' }],
      expect: [/for a person it is the real one/],
    },
    {
      id: 'SA35',
      name: 'nobody sees where on the picture the demo is about to press',
      edits: [{ file: R, from: "o?.verb === 'tap' && o.at ? [on(o.at[0]), on(o.at[1])] : null", to: "o?.verb === 'tap' && o.at ? (void on, null) : null" }],
      expect: [/and where on a picture/],
    },
    {
      id: 'SA36',
      name: 'every person has the same luck',
      edits: [{ file: RUN, from: 'Math.floor(Math.random() * 0x7ffffffe)', to: '6' }],
      expect: [/a person has luck of their own/],
    },
    {
      id: 'SA37',
      name: 'a pin stands where a point across is taken for one down',
      edits: [{ file: S, from: 'const [x, y] = s.at ?? [50, 50];\n  const place', to: 'const [y, x] = s.at ?? [50, 50];\n  const place' }],
      expect: [/a pin stands with its middle at its place/],
    },
    {
      id: 'SA38',
      name: 'an empty space stays as large as it was when the picture gets smaller',
      edits: [{ file: S, from: 'if (!across || wide === undefined) return place;', to: 'if (across || wide === undefined) return place;' }],
      expect: [/shrink along with the picture/],
    },
    {
      id: 'SA39',
      name: 'words get smaller with the picture until nobody can read them',
      edits: [{ file: S, from: ': isSpace(s) ? [w ?? gap, h ?? gap] : [];', to: ': [w ?? gap, h ?? gap];' }],
      expect: [/shrink along with the picture, words do not/],
    },
    {
      id: 'SA40',
      name: 'a pin at the edge makes the app scroll sideways',
      edits: [{ file: S, from: 'height: 100%; contain: layout; }', to: 'height: 100%; }' }],
      expect: [/a pin stands with its middle at its place/],
    },
    {
      id: 'SA41',
      name: 'a key presses the corner of a picture',
      edits: [{ file: S, from: '  e.detail === 0 ? undefined : [', to: '  [' }],
      expect: [/where a picture was pressed/],
    },
    {
      id: 'SA42',
      name: 'on a small picture another place is pressed than was meant',
      edits: [{ file: S, from: '((e.clientX - on.left) / on.width) * 100', to: '(e.clientX - on.left)' }],
      expect: [/where a picture was pressed/],
    },
    {
      id: 'SA43',
      name: 'a picture has no place until it has come, and then everything below it jumps',
      edits: [{ file: S, from: 'p.image !== undefined && uploaded && !(p.grow && p.h !== undefined)', to: 'p.image !== undefined && uploaded && p.h === -1' }],
      expect: [/has its place before it has come/],
    },
    {
      id: 'SA44',
      name: 'the one that has been chosen has no edge',
      edits: [{ file: S, from: '  if (s.picked) css.boxShadow = ring(p);\n', to: '  void ring;\n' }],
      expect: [/has an edge of its own/],
    },
    {
      id: 'SA45',
      name: 'the edge of the chosen one takes room of its own',
      edits: [{ file: S, from: '  if (s.picked) css.boxShadow = ring(p);\n', to: '  if (s.picked) css.boxShadow = ring(p);\n  if (s.picked) css.border = `2px solid ${tone(\'accent\')}`;\n' }],
      expect: [/and nothing moves/],
    },
    {
      id: 'SA46',
      name: 'what is sent somewhere else on the way jumps to where it was going first',
      edits: [{ file: G, from: 'const from = seenAt(el, last);', to: 'const from = last;' }],
      expect: [/sent on half way it starts where it is seen/],
    },
    {
      id: 'SA47',
      name: 'who wants less motion sees it glide',
      edits: [{ file: G, from: '  if (secs > 0) ways.set', to: '  ways.set' }],
      expect: [/it is there at once/],
    },
    {
      id: 'SA48',
      name: 'every drawing makes a pin anew, so nothing ever glides',
      edits: [{ file: D, from: '<Pin key={`${numberOf(c.data)}-${keyOf(k)}`}', to: '<Pin key={`${numberOf({})}-${keyOf(k)}`}' }],
      expect: [/keeps its element/],
    },
    {
      id: 'SA49',
      name: 'what is inside of something faint gets fainter with every box around it',
      edits: [{ file: S, from: '.dim .dim { opacity: 1; }\n', to: '' }],
      expect: [/is not fainter still/],
    },
  ],
} satisfies MutationBundle;
