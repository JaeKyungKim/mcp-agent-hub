// Playing and drawing a game on the Scenarios tab — the demo a person watches is the one the hub played, a press is one press, the clock stands
// still behind a window and never jumps, less motion is less motion, and nothing is left of a game that was closed.
import type { MutationBundle } from './types';

const R = 'hub-ui/src/components/scenarios/gameRun.ts';
const K = 'hub-ui/src/components/scenarios/gameKeys.ts';
const S = 'hub-ui/src/components/scenarios/gameStage.ts';
const P = 'hub-ui/src/components/scenarios/placing.ts';
const L = 'hub-ui/src/components/scenarios/looks.ts';
const RUN = 'hub-ui/src/components/scenarios/run.ts';
const GAME = ['hub-ui/test/scenario-game.test.ts'];
const STAGE = ['hub-ui/test/scenario-stage.test.ts'];

export default {
  about: 'Scenarios tab — a game being played and drawn: demo, keys, clock, less motion, the bar, speech, leaving',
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
      edits: [{ file: R, from: "      this.mode = 'play';\n      this.changed();\n    }\n    if (key", to: '      this.changed();\n    }\n    if (key' }],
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
      edits: [{ file: R, from: 'if (this.paused || ', to: 'if (' }],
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
      edits: [{ file: K, from: '  if (at !== null && at !== stage && at.closest(TAKEN) !== null) return null;\n', to: '' }],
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
  ],
} satisfies MutationBundle;
