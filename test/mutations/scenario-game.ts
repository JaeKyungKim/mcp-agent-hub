// Playing and drawing a game on the Scenarios tab — the demo a person watches is the one the hub played, whoever takes it over has a game of their
// own, a press is one press and a use one use, the clock stands still behind a window and never jumps, what runs out and what is missing can be seen,
// less motion is less motion, and nothing is left of a game that was closed.
import type { MutationBundle } from './types';

const R = 'hub-ui/src/components/scenarios/gameRun.ts';
const K = 'hub-ui/src/components/scenarios/gameKeys.ts';
const S = 'hub-ui/src/components/scenarios/gameStage.ts';
const P = 'hub-ui/src/components/scenarios/placing.ts';
const L = 'hub-ui/src/components/scenarios/looks.ts';
const RUN = 'hub-ui/src/components/scenarios/run.ts';
const U = 'hub-ui/src/components/scenarios/uses.ts';
const N = 'hub-ui/src/i18n/units.ts';
const GAME = ['hub-ui/test/scenario-game.test.ts'];
const STAGE = ['hub-ui/test/scenario-stage.test.ts'];

export default {
  about: 'Scenarios tab — a game being played and drawn: demo, chance, keys, things to use, clock, less motion, the bar, speech, leaving',
  tests: GAME,
  mutations: [
    {
      id: 'SG1',
      name: 'finishing an order of the demo takes a step, so it drifts from what the hub played',
      edits: [{ file: R, from: '      this.at += 1;\n      this.memory = {};\n', to: '      this.at += 1;\n      this.memory = {};\n      return {};\n' }],
      expect: [/in the very same steps/],
    },
    {
      id: 'SG2',
      name: 'the demo is played with another seed',
      edits: [{ file: R, from: 'const SEED = 7;', to: 'const SEED = 8;' }],
      expect: [/comes to its end as it did/],
    },
    {
      id: 'SG3',
      name: 'orders left after the end stop the demo',
      edits: [{ file: R, from: '    if (this.st.over) return {}; // whatever orders are left, the story is told\n', to: '' }],
      expect: [/orders that are left after the end|comes to its end/],
      tests: GAME,
    },
    {
      id: 'SG4',
      name: 'a key press does not take the demo over',
      edits: [{ file: R, from: '  press(key: Key): void {\n    this.takeOver();\n', to: '  press(key: Key): void {\n' }],
      expect: [/any key takes the demo over/],
    },
    {
      id: 'SG5',
      name: 'holding the key flips through the speech',
      edits: [{ file: R, from: "    if (key === 'act' && !this.held.has(key)) this.fresh = true;", to: "    if (key === 'act') this.fresh = true;" }, { file: R, from: '        this.fresh = false;\n        this.held.delete(\'act\');', to: '' }],
      expect: [/one press turns one page/],
    },
    {
      id: 'SG6',
      name: 'the press that closes a speech also strikes',
      edits: [{ file: R, from: "        this.held.delete('act');\n", to: '' }],
      expect: [/one press turns one page/],
    },
    {
      id: 'SG7',
      name: 'keys of a window that lost the focus stay down',
      edits: [{ file: R, from: '    this.held.clear();\n', to: '' }],
      expect: [/for as long as it is held/],
    },
    {
      id: 'SG8',
      name: 'the game runs on behind the capture window',
      edits: [{ file: R, from: 'if (this.paused || this.still)', to: 'if (this.still)' }],
      expect: [/stands still while something is in front/],
    },
    {
      id: 'SG9',
      name: 'after a pause the game catches up',
      edits: [{ file: R, from: 'Math.min(secs, MOST_AT_ONCE)', to: 'secs' }],
      expect: [/does not catch up/],
    },
    {
      id: 'SG25',
      name: 'a picture that comes a moment early gets no step, the next one two',
      edits: [{ file: R, from: 'while (this.rest >= 1 / HZ - EARLY)', to: 'while (this.rest >= 1 / HZ)' }],
      expect: [/one step for every picture/],
    },
    {
      id: 'SG10',
      name: 'the page is drawn again sixty times a second',
      edits: [{ file: R, from: '    if (now === this.shown) return;\n', to: '' }],
      expect: [/not sixty times a second/],
    },
    {
      id: 'SG11',
      name: 'the demo goes on from where a person left the game',
      edits: [{ file: RUN, from: "    if (mode === 'demo') this.restart();\n    else this.changed();", to: '    this.changed();' }],
      expect: [/any key takes the demo over/],
    },
    {
      id: 'SG12',
      name: 'the game takes the space bar from a button',
      edits: [{ file: K, from: '  if (at !== null && at !== stage && !own && at.closest(TAKEN) !== null) return null;\n', to: '' }],
      expect: [/while nothing else on the page wants them/],
    },
    {
      id: 'SG13',
      name: 'the game takes Ctrl and an arrow, and half a Korean syllable',
      edits: [{ file: K, from: '  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;\n', to: '' }],
      expect: [/while nothing else on the page wants them/],
    },
    {
      id: 'SG14',
      name: 'an opened door still looks shut',
      tests: STAGE,
      edits: [{ file: S, from: '|${JSON.stringify(st.opened[scene] ?? 0)}`', to: '`' }],
      expect: [/an opened door another one/],
    },
    {
      id: 'SG15',
      name: 'less motion still slides',
      tests: STAGE,
      edits: [{ file: S, from: "const slide = !calm && st.move?.how === 'slide'", to: "const slide = st.move?.how === 'slide'" }],
      expect: [/with less motion it stands/],
    },
    {
      id: 'SG16',
      name: 'less motion still fades',
      tests: STAGE,
      edits: [{ file: S, from: "if (st.move?.how === 'fade' && !calm) {", to: "if (st.move?.how === 'fade') {" }],
      expect: [/with less motion neither/],
    },
    {
      id: 'SG17',
      name: 'a new sprite for everyone in every picture',
      tests: STAGE,
      edits: [{ file: S, from: "(this.actors.children[i] as Made<'Sprite'> | undefined) ?? this.actors.addChild(", to: 'this.actors.addChild(' }],
      expect: [/used again/],
    },
    {
      id: 'SG18',
      name: 'textures are left behind when the game is closed',
      tests: STAGE,
      edits: [{ file: S, from: '    for (const t of this.textures.values()) t.destroy(true);\n', to: '' }],
      expect: [/taken down with it/],
    },
    {
      id: 'SG19',
      name: 'a long speech covers the bar and runs out of the picture',
      tests: STAGE,
      edits: [{ file: S, from: 'if (lines.length * size * 1.5 <= most || size <= 14) break;', to: 'break;' }],
      expect: [/stays inside the picture/],
    },
    {
      id: 'SG20',
      name: 'hearts in a game where nothing can hurt',
      tests: STAGE,
      edits: [{ file: S, from: "if (Object.values(this.doc.cast).some((c) => c.role === 'enemy'))", to: 'if (this.doc)' }],
      expect: [/hearts only where something can hurt/],
    },
    {
      id: 'SG21',
      name: 'the name of a scene runs into the things that are carried',
      tests: STAGE,
      edits: [{ file: S, from: 'this.cut(name, big, true, room)', to: 'name' }],
      expect: [/a long name of a scene is cut/],
    },
    {
      id: 'SG22',
      name: 'the blade is always in front',
      tests: STAGE,
      edits: [{ file: P, from: "h.dir === 'up' ? [...swung, hero] : [hero, ...swung]", to: '[hero, ...swung]' }],
      expect: [/only behind when it is swung upward/],
    },
    {
      id: 'SG23',
      name: 'the hero blinks although less motion was asked for',
      tests: STAGE,
      edits: [{ file: P, from: '(calm ? left > 0 : left > 0 && Math.floor(left * speed) % 2 === 1)', to: '(left > 0 && Math.floor(left * speed) % 2 === 1)' }],
      expect: [/only paler/],
    },
    {
      id: 'SG24',
      name: 'what nobody has drawn is not shown at all',
      tests: STAGE,
      edits: [{ file: L, from: 'if (l && frames?.length) return frames[still', to: 'if (frames?.length || !l) return (frames ?? [draw("", 1)])[still' }],
      expect: [/a box with its name stands there|a drawing: the pose/],
    },
    {
      id: 'SG26',
      name: 'the demo on the page is left to chance',
      edits: [{ file: R, from: 'newGame(this.doc, SEED, true)', to: 'newGame(this.doc, SEED)' }],
      expect: [/night-meadow: comes to its end as it did/],
    },
    {
      id: 'SG27',
      name: 'a person gets the same game every time',
      edits: [{ file: R, from: 'newGame(this.doc, this.seed())', to: 'newGame(this.doc, SEED)' }],
      expect: [/begins every game with another seed/],
    },
    {
      id: 'SG28',
      name: 'everything still comes true for whoever has taken the demo over',
      edits: [{ file: R, from: '    this.st.demo = false;\n', to: '' }],
      expect: [/a game of their own/],
    },
    {
      id: 'SG29',
      name: 'chance does not begin anew when the demo is taken over',
      edits: [{ file: R, from: '    this.st.seed = this.seed();\n', to: '' }],
      expect: [/a game of their own/],
    },
    {
      id: 'SG30',
      name: '"Try it yourself" leaves the game a demo',
      edits: [{ file: R, from: "    if (mode === 'play') this.takeOver();\n    else super.setMode(mode);", to: '    super.setMode(mode);' }],
      expect: [/a game of their own/],
    },
    {
      id: 'SG31',
      name: 'a time limit runs out on somebody who reads that the demo is over',
      edits: [{ file: R, from: "over.t > END : this.mode === 'demo' && this.demoOver && !say && !move && Boolean(waits?.length)", to: 'over.t > END : !waits && Boolean(say && move)' }],
      expect: [/nothing that was put off comes by itself/],
    },
    {
      id: 'SG50',
      name: 'nobody hears that the demo is over, or why it stopped, while something is put off',
      edits: [{ file: R, from: '        this.tellNews();\n        break;\n', to: '        break;\n' }],
      expect: [/nothing that was put off comes by itself/],
    },
    {
      id: 'SG32',
      name: 'one press uses a thing again and again',
      edits: [{ file: R, from: 'use: this.wanted.shift()', to: 'use: this.wanted[0]' }],
      expect: [/one press is one use/],
    },
    {
      id: 'SG33',
      name: 'a press on what cannot be used takes the demo over',
      edits: [{ file: R, from: 'u.id === id && u.ready', to: 'u.id === id' }],
      expect: [/leaves the demo alone/],
    },
    {
      id: 'SG34',
      name: 'the page does not hear of the seconds that are left',
      edits: [{ file: R, from: ', usesOf(this.doc, st), countdowns(st)]', to: ']' }],
      expect: [/told once a second/],
    },
    {
      id: 'SG35',
      name: 'a button that rests is drawn again sixty times a second',
      edits: [{ file: U, from: 'rest: Math.ceil(u.rest)', to: 'rest: u.rest' }],
      expect: [/told once a second/],
    },
    {
      id: 'SG36',
      name: 'a digit works only where it is typed without Shift and without Korean',
      edits: [{ file: K, from: /return key === 'End' .*;/, to: 'return code === key ? 1 : 0;' }],
      expect: [/by the digit or by the place of its key/],
    },
    {
      id: 'SG37',
      name: 'the game takes digits it has no use for',
      edits: [{ file: K, from: 'n > 0 && n <= uses', to: 'n > 0 && uses >= 0' }],
      expect: [/as many as there are things to use/],
    },
    {
      id: 'SG38',
      name: 'Enter on a button of the game goes to the game',
      edits: [{ file: K, from: "own && key === 'act' ? null : key", to: 'key' }],
      expect: [/keeps what presses it/],
    },
    {
      id: 'SG39',
      name: 'a button promises more uses than there is enough for',
      edits: [{ file: U, from: 'Math.min(...enough)', to: 'Math.max(...enough)' }],
      expect: [/how often there is enough of everything/],
    },
    {
      id: 'SG40',
      name: 'whoever does not see the button is not told what is missing',
      edits: [{ file: U, from: "L.usable(u.times) : '', rests, why)", to: "L.usable(u.times) : '', rests)" }],
      expect: [/all of it for whoever does not see it/],
    },
    {
      id: 'SG41',
      name: 'a large count is rounded up',
      edits: [{ file: N, from: 'Math.floor(n / (size / 10))', to: 'Math.round(n / (size / 10))' }],
      expect: [/never more than there is/],
    },
    {
      id: 'SG42',
      name: 'the last ten seconds look like all the others',
      tests: STAGE,
      edits: [{ file: S, from: 'const hurry = secs <= HURRY;', to: 'const hurry = secs < 0;' }],
      expect: [/another colour for the last ten/],
    },
    {
      id: 'SG43',
      name: 'a countdown runs out of the picture of a phone',
      tests: STAGE,
      edits: [{ file: S, from: '      if (x > left && x + w > right) [x, y] = [left, y + h + 6];\n', to: '' }],
      expect: [/still inside the picture/],
    },
    {
      id: 'SG44',
      name: 'the countdown that is over first is left out for want of room',
      tests: STAGE,
      edits: [{ file: S, from: 'all.filter((x) => x.secs <= last).slice(', to: 'all.slice(' }],
      expect: [/those that are over first/],
    },
    {
      id: 'SG45',
      name: 'the ring of a strike spreads although less motion was asked for',
      tests: STAGE,
      edits: [{ file: S, from: 'const far = calm ? f.r : 0.4', to: 'const far = 0.4' }],
      expect: [/does not move/],
    },
    {
      id: 'SG46',
      name: 'the hero looks as before although a rule has changed that',
      tests: STAGE,
      edits: [{ file: P, from: 'h.look ?? doc.cast.hero.look', to: 'doc.cast.hero.look' }],
      expect: [/looks the way a rule has changed it/],
    },
    {
      id: 'SG47',
      name: 'a story that is lost ends with our words instead of its own',
      tests: STAGE,
      edits: [{ file: S, from: 'over.win ? over.text : over.text || words.lost', to: 'over.win ? over.text : words.lost' }],
      expect: [/lost in its own words/],
    },
    {
      id: 'SG48',
      name: 'a long end covers the bar',
      tests: STAGE,
      edits: [{ file: S, from: 'if (lines.length * size * 1.35 <= h / 2 - 8 || size <= 14) break;', to: 'break;' }],
      expect: [/stays between the bar and the middle/],
    },
    {
      id: 'SG49',
      name: 'a large count in the panel is a row of digits',
      tests: ['test/scenario-engine.test.ts'],
      edits: [{ file: 'src/scenarios/engine/status.ts', from: "typeof v === 'number' ? commas(v)", to: "typeof v === 'number' ? String(v)" }],
      expect: [/the status panel calls things by their names/],
    },
  ],
} satisfies MutationBundle;
