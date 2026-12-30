// The checks before a scenario is saved (src/scenarios/engine/check.ts · review.ts).
//   ① every way to break a scenario has its answer: where, and why — the table below covers every code the checker can give
//   ② the limits: twenty enemies a scene, three minutes of demo, the size of a document
//   ③ nobody is asked for a password, and there are no links and no outside addresses
//   ④ whatever arrives, the checker answers; and what it accepts, the engine plays to the end
//   ⑤ both languages say everything
//   ⑥ every mistake in one answer — and none that is only the consequence of another
//   ⑦ a web app: words that sink into what lies under them · the pictures it shows, and what is only a box with a name
//   ⑧ what the demo has never pressed, touched or used
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as E from '../src/scenarios/engine';
import type { AppDoc, GameDoc, LookObject, Part } from '../src/scenarios/engine';
import { examples, guideApp, guideGame, GUIDES, room, sample, sampleText, SAMPLES, WORDS, words } from './scenario-kit';

// The examples of the guides are the documents to break: together they use nearly everything there is.
type Loose = any;
const key = (): Loose => ({ name: 'key', how: 'pixels', palette: { k: '#1a1b2e' }, poses: { idle: [['k.', '.k']] } });

interface Broken {
  /** what is done to the document, or to the objects sent with it */
  game?: (d: Loose, objects: Loose[]) => void;
  app?: (d: Loose) => void;
  objects?: Loose;
  /** the answers, whole */
  bad?: string[];
  warn?: string[];
}
const shop = (d: Loose): Loose => d.screens[0].body.col;
/** What pressing "plus" does */
const plus = (d: Loose): Loose => shop(d)[1].row[2].tap;
const PLUS = 'screens.shop.body.col[1].row[2].tap';
/** Waits inside each other, this many */
const deep = (n: number): Loose => ({ wait: 1, do: n > 1 ? [deep(n - 1)] : [] });
const TABLE: Broken[] = [
  // ── the shape ──
  { game: (d) => (d.kind = 'movie'), bad: ['kind: "game" 이나 "app" 이어야 한다'] },
  { game: (d) => delete d.title, bad: ['title: 없다(꼭 있어야 한다)'] },
  { game: (d) => (d.title = 7), bad: ['title: 글이어야 한다'] },
  { game: (d) => (d.title = 'x'.repeat(101)), bad: ['title: 글은 100자까지다 — 101자'] },
  { game: (d) => (d.sound = 'bell'), bad: ['scenario: 모르는 칸 sound — 쓸 수 있는 것: kind · title · about · series · demo · size · tiles · solid · names · cast · has · use · start · scenes · goal'] },
  { game: (d) => (d.series = 'The coast'), bad: ['series: 객체여야 한다'] },
  { game: (d) => (d.series = { name: ' ', part: 0 }), bad: ['series.name: 없다(꼭 있어야 한다)', 'series.part: 1에서 999 사이의 정수여야 한다'] },
  { app: (d) => (d.series = { name: 'x'.repeat(61) }), bad: ['series.name: 글은 60자까지다 — 61자', 'series.part: 없다(꼭 있어야 한다)'] },
  { game: (d) => (d.scenes[0].thing = []), bad: ['scenes.field: 모르는 칸 thing — 쓸 수 있는 것: id · name · about · map · doors · sides · things · rules'] },
  { game: (d) => (d.size = [30, 7]), bad: ['size[0]: 8에서 24 사이의 정수여야 한다'] },
  { game: (d) => (d.size = 'big'), bad: ['size: 칸은 [가로, 세로] 정수 둘이어야 한다'] },
  { game: (d) => (d.cast.hero.speed = 'fast'), bad: ['cast.hero.speed: 0.2에서 10 사이의 수여야 한다'] },
  { game: (d) => (d.cast.keeper.solid = 'yes'), bad: ['cast.keeper.solid: true 나 false 여야 한다'] },
  { game: (d) => (d.cast.crab.move = 'fly'), bad: ['cast.crab.move: "fly"은(는) 쓸 수 없다 — 쓸 수 있는 것: wander · chase · pace · still'] },
  { game: (d) => (d.cast.crab.look = 'red crab'), bad: ['cast.crab.look: 쓸 수 없는 이름이다 — 글자 · 숫자 · _ · - 로 60자까지. "red crab"'] },
  { game: (d) => (d.tiles.TT = 'tower'), bad: ['tiles: 글자 하나여야 한다'] },
  { game: (d) => Object.assign(d.tiles, Object.fromEntries(Array.from({ length: 97 }, (_, i) => [String.fromCharCode(0x4e00 + i), 'grass']))), bad: ['tiles: 100개까지다 — 101개'] },
  { game: (d) => (d.solid = '#'.repeat(101)), bad: ['solid: 글은 100자까지다 — 101자'] },
  { game: (d) => (d.scenes = {}), bad: ['scenes: 배열이어야 한다'] },
  { game: (d) => (d.scenes = []), bad: ['scenes: 비었다'] },
  { game: (d) => (d.start = 'field'), bad: ['start: 객체여야 한다'] },
  { game: (d) => (d.scenes = Array.from({ length: 61 }, (_, i) => ({ ...d.scenes[0], id: `s${i}` }))), bad: ['scenes: 60개까지다 — 61개'] },
  { game: (d) => (d.scenes[0].rules[0].on = 'click shell'), bad: ['scenes.field.rules[0].on: on 은 "enter" · "clear" · "touch <id>" 만 — "click shell"'] },
  { game: (d) => (d.scenes[0].rules[0].if = {}), bad: ['scenes.field.rules[0].if: 조건이 비었다'] },
  { game: (d) => (d.scenes[0].rules[0].if = { shell: null }), bad: ['scenes.field.rules[0].if.shell: 글 · 수 · true · false 중 하나여야 한다'] },
  { game: (d) => (d.scenes[0].rules[0].do[0] = { play: 'song' }), bad: ['scenes.field.rules[0].do[0]: 모르는 일 "play" — 쓸 수 있는 것: say · give · take · heal · speed · strike · open · look · put · remove · win · lose · wait · chance'] },
  { game: (d) => (d.scenes[0].rules[0].do = [{ give: 'shell', remove: 'shell' }]), bad: ['scenes.field.rules[0].do[0]: 한 번에 한 가지만 적는다 — give · remove 을(를) 따로 적는다'] },
  { app: (d) => (shop(d)[0].tone = 'red'), bad: [`screens.shop.body.col[0].tone: 모르는 색 이름 "red" — 쓸 수 있는 것: ${E.TONES.join(' · ')}`] },
  { app: (d) => (shop(d)[0].fill = '#ff0000'), bad: [`screens.shop.body.col[0].fill: 모르는 색 이름 "#ff0000" — 쓸 수 있는 것: ${E.TONES.join(' · ')}`] },
  { app: (d) => shop(d).push({ meter: ['count'] }), bad: ['screens.shop.body.col[5].meter[0]: ["값 이름", "색"] 꼴이어야 한다'] },
  { app: (d) => (shop(d)[3].button = 'x'), bad: ['screens.shop.body.col[3]: 한 부품에는 하나만 적는다 — text · button'] },
  { app: (d) => shop(d).push({ bold: true }), bad: ['screens.shop.body.col[5]: 무엇을 그릴지 없다 — text · button · tag · icon · image · meter · input · row · col · each · gap 중 하나'] },

  // ── objects ──
  { game: (_, o) => o.push({ ...key(), poses: { idle: [['k.', '.k', 'k']] } }), bad: ['key.idle[0]: 3째 줄이 2칸이 아니라 1칸'] },
  { game: (_, o) => o.push({ ...key(), poses: { idle: [['m.', '.ó']] } }), bad: ['key.idle[0]: 색이 없는 글자 m ó'] },
  { game: (_, o) => o.push({ ...key(), palette: { k: 'gold' } }), bad: ['key.palette.k: 색은 "#1a2b3c" 꼴이어야 한다'] },
  { game: (_, o) => o.push({ ...key(), poses: {} }), bad: ['key.poses: poses 가 비었다'] },
  { game: (_, o) => o.push({ name: 'key', how: 'sheet', image: '../../secret.png', cell: [16, 16], poses: { idle: [[0, 0]] } }), bad: ['key.image: 올린 이미지의 번호여야 한다 — 주소나 경로는 쓸 수 없다'] },
  { game: (_, o) => o.push(key(), key()), bad: ['key: "key"이(가) 두 번 나온다'] },
  { objects: 'none', game: () => undefined, bad: ['objects: 배열이어야 한다'] },
  { game: (_, o) => o.push(key()), warn: ['objects: 올린 오브젝트가 없다 — 이름표를 단 네모로 그린다: grass · tree · gate_shut · gate · hero · sword · keeper · crab · pebble · shell · lamp_off · lamp_on'] },

  // ── a game ──
  { game: (d) => delete d.cast.hero, bad: ['cast.hero: 주인공이 없다'] },
  { game: (d) => (d.scenes[1].map[4] = '#.......#'), bad: ['beach: 5째 줄이 10칸이 아니라 9칸'] },
  { game: (d) => d.scenes[1].map.pop(), bad: ['beach: 지도가 7줄이 아니라 6줄'] },
  { game: (d) => (d.scenes[1].map[4] = '#..?.....#'), bad: ['beach: 모르는 칸 글자 "?"'] },
  { game: (d) => (d.scenes[1].id = 'field'), bad: ['scenes: "field"이(가) 두 번 나온다'] },
  { game: (d) => (d.start.scene = 'home'), bad: ['start.scene: 없는 장면 "home"'] },
  { game: (d) => (d.start.at = [0, 0]), bad: ['start.at: 시작 칸이 막혀 있거나 지도 밖이다'] },
  { game: (d) => (d.scenes[2].doors[0].to = 'moon'), bad: ['tower: 없는 장면 "moon"로 가는 문'] },
  { game: (d) => (d.scenes[2].doors[0].arrive = [0, 0]), bad: ['tower: "field"의 도착 칸이 막혀 있거나 지도 밖이다'] },
  { game: (d) => (d.scenes[2].doors[0].at = [4, 7]), bad: ['scenes.tower.doors[0].at: 지도 밖의 칸 [4, 7]'] },
  { game: (d) => (d.scenes[0].map[0] = '####D#####'), bad: ['scenes.field.doors[0]: 잠긴 문의 칸 글자 "D"이(가) solid 에 없다 — 열쇠 없이 지나간다'] },
  { game: (d) => delete d.scenes[0].doors[0].as, bad: ['scenes.field.doors[0]: needs 가 있으면 as(열린 뒤의 칸 글자)도 적는다'] },
  { game: (d) => (d.scenes[0].doors[0].as = 'L'), bad: ['scenes.field.doors[0].as: "L"은(는) solid 라 열어도 지나갈 수 없다'] },
  { game: (d) => (d.scenes[0].doors[0].needs = { gold: 1 }), bad: ['scenes.field.doors[0].needs: has 에 없고 give 로 주지도 않는 "gold"'] },
  { game: (d) => (d.scenes[1].sides.west = 'moon'), bad: ['beach: 없는 장면 "moon"'] },
  { game: (d) => (d.scenes[1].map[3] = '#........#'), bad: ['field: 동쪽으로 나가면 "beach"에서 들어설 칸이 모두 막혀 있다', 'beach: 서쪽 끝에 나갈 수 있는 빈 칸이 없다'] },
  { game: (d) => (d.scenes[0].things[1].cast = 'pearl'), bad: ['scenes.field.things[1]: cast 에 없는 "pearl"'] },
  { game: (d) => (d.scenes[0].things[1].cast = 'hero'), bad: ['scenes.field.things[1]: 주인공은 things 에 놓지 않는다 — 처음 자리는 start 에 적는다'] },
  { game: (d) => (d.scenes[0].things[1].at = [0, 4]), bad: ['scenes.field.things[1]: shell 이(가) 막힌 칸 위에 있다'] },
  { game: (d) => (d.scenes[1].rules[1].on = 'touch gem'), bad: ['scenes.beach.rules[1]: 이 장면에 없는 id "gem"'] },
  { game: (d) => (d.scenes[1].rules[1].do[1].remove = 'gem'), bad: ['scenes.beach.rules[1].do[1]: 이 장면에 없는 id "gem"'] },
  { game: (d) => (d.scenes[0].rules[0].do[0] = { give: 'pearl', count: 3 }), bad: ['scenes.field.rules[0].do[0]: count 는 has 에 수로 적은 것에만 쓴다 — "pearl": 0 을 has 에 더한다'] },
  // later, by chance, and what is used
  { game: (d) => d.scenes[0].rules[0].do.push({ wait: 0, do: [] }), bad: ['scenes.field.rules[0].do[2].wait: 0.1에서 600 사이의 수여야 한다'] },
  { game: (d) => d.scenes[0].rules[0].do.push({ wait: 3 }), bad: ['scenes.field.rules[0].do[2].do: 없다(꼭 있어야 한다)'] },
  { game: (d) => d.scenes[0].rules[0].do.push({ wait: 3, do: [{ remove: 'gem' }], if: { gold: 1 } }), bad: ['scenes.field.rules[0].do[2]: has 에 없고 give 로 주지도 않는 "gold"', 'scenes.field.rules[0].do[2].do[0]: 이 장면에 없는 id "gem"'] },
  { game: (d) => d.scenes[0].rules[0].do.push({ wait: 3, do: [], if: Object.fromEntries(Array.from({ length: 21 }, () => 'shell').map((k, i) => [k + i, 1])) }), bad: ['scenes.field.rules[0].do[2].if: 20개까지다 — 21개', ...Array.from({ length: 21 }, (_, i) => `scenes.field.rules[0].do[2]: has 에 없고 give 로 주지도 않는 "shell${i}"`)] },
  { game: (d) => d.scenes[0].rules[0].do.push({ chance: 1, do: [] }), bad: ['scenes.field.rules[0].do[2].chance: 0 보다 크고 1 보다 작은 수여야 한다 — 0.75 = 네 번에 세 번'] },
  { game: (d) => d.scenes[0].rules[0].do.push({ chance: 0.5, do: [], else: [{ take: 'gold' }] }), bad: ['scenes.field.rules[0].do[2].else[0]: has 에 없고 give 로 주지도 않는 "gold"'] },
  { game: (d) => d.scenes[0].rules[0].do.push(deep(5)), bad: [`scenes.field.rules[0].do[2]${'.do[0]'.repeat(4)}.do: 일 안에 일은 4겹까지 적는다`] },
  { game: (d) => d.scenes[0].rules[0].do.push(...Array.from({ length: 4 }, () => ({ wait: 1, do: Array.from({ length: 51 }, () => ({ heal: 1 })) }))), bad: ['scenes.field.rules[0].do: wait 과 chance 안에 적는 일은 모두 200개까지다 — 204개'] },
  { game: (d) => d.scenes[0].rules[0].do.push({ strike: 9 }, { speed: 0 }), bad: ['scenes.field.rules[0].do[2].strike: 0.5에서 5 사이의 수여야 한다', 'scenes.field.rules[0].do[3].speed: 0.2에서 10 사이의 수여야 한다'] },
  { game: (d) => (d.use = [{ id: 'eat', label: 'Eat', needs: { gold: 1 }, do: [{ wait: 1, do: [{ remove: 'shell' }, { look: 'keeper', as: 'x' }, { look: 'hero', as: 'x' }] }] }]), bad: ['use[0].needs: has 에 없고 give 로 주지도 않는 "gold"', 'use[0].do[0].do[0]: remove 은(는) 장면에 매인 일이라 use 에 쓸 수 없다 — 그 장면의 rules 에 적는다', 'use[0].do[0].do[1]: look 은(는) 장면에 매인 일이라 use 에 쓸 수 없다(주인공 = "hero" 만) — 그 장면의 rules 에 적는다'] },
  { game: (d) => (d.use = [{ id: 'eat', do: [] }, { id: 'eat', label: 'Eat', do: [] }]), bad: ['use[0].label: 없다(꼭 있어야 한다)', 'use: "eat"이(가) 두 번 나온다'] },
  { game: (d) => (d.use = Array.from({ length: 4 }, (_, i) => ({ id: `u${i}`, label: 'x', do: [] }))), bad: ['use: 3개까지다 — 4개'] },
  { game: (d) => (d.scenes[0].rules[0].do[0].count = 2e9), bad: ['scenes.field.rules[0].do[0].count: 1에서 1000000000 사이의 정수여야 한다'] },
  { game: (d) => Object.assign(d.scenes[2], { map: ['###LL#####', ...d.scenes[2].map.slice(1)], doors: [...d.scenes[2].doors, { at: [3, 0], to: 'beach', arrive: [2, 2] }] }), warn: ['scenes.tower.doors[1]: 닫힌 문인데 여는 규칙(open)이 없다'] },
  { game: (d) => (d.scenes[0].map[2] = '#.........'), warn: ['field: 동쪽 끝의 빈 칸 가운데 일부는 "beach"에서 막혀 있어 지나갈 수 없다'] },
  { game: (d) => d.scenes.push({ id: 'attic', map: d.scenes[1].map.map((r: string) => r.replace('.........#', '#........#')) }), warn: ['attic: 갈 수 없다', 'demo: 시연이 지나지 않는 장면: attic'] },
  { game: (d) => delete d.demo, warn: ['demo: 없다 — 시연을 보여 줄 수 없다'] },

  // ── an app ──
  { app: (d) => (d.start = 'home'), bad: ['start: 없는 화면 "home"로 간다'] },
  { app: (d) => (d.screens[1].body.col[2].tap[0].go = 'home'), bad: ['screens.done.body.col[2].tap[0]: 없는 화면 "home"로 간다'] },
  { app: (d) => (shop(d)[3].text = '{order}건'), bad: ['screens.shop.body.col[3]: data 에 없는 값 "order" — 처음 값을 data 에 적는다'] },
  { app: (d) => (shop(d)[3].text = '{2nd}'), bad: ['screens.shop.body.col[3]: data 에 없는 값 "2nd" — 처음 값을 data 에 적는다'] },
  { app: (d) => (shop(d)[4].each = 'items'), bad: ['screens.shop.body.col[4]: data 에 "items" 목록이 없다 — "items": [ ... ] 을 적는다'] },
  { app: (d) => (shop(d)[1].row[2].tap = [{ set: { orders: 0 } }]), bad: ['screens.shop.body.col[1].row[2].tap[0]: "orders"은(는) 목록이라 통째로 바꿀 수 없다 — 한 건 더하기는 add 를 쓴다'] },
  { app: (d) => (shop(d)[1].row[2].tap = [{ add: { count: { what: 'x' } } }]), bad: ['screens.shop.body.col[1].row[2].tap[0]: 한 건을 더하려면 data 의 "count"이(가) 목록이어야 한다'] },
  { app: (d) => (shop(d)[1].row[2].tap = [{ add: { orders: 1 } }]), bad: ['screens.shop.body.col[1].row[2].tap[0]: "orders"은(는) 목록이다 — 더할 한 건을 { ... } 로 적는다'] },
  { app: (d) => delete shop(d)[1].row[2].id, bad: ['screens.shop.body.col[1].row[2]: tap 이 있으면 id 도 적는다'] },
  { app: (d) => (shop(d)[3].dim = { count: 0 }), bad: ['screens.shop.body.col[3]: dim 은 누르거나 적는 것에만 쓴다'] },
  { app: (d) => (shop(d)[1].row[2].tap = [{ add: { memo: 1 } }]), bad: ['screens.shop.body.col[1].row[2].tap[0]: 더하려면 data 의 "memo" 처음 값이 수여야 한다'] },
  { app: (d) => delete shop(d)[2].id, bad: ['screens.shop.body.col[2]: input 에는 id 를 적는다'] },
  { app: (d) => (shop(d)[2].value = 'memo'), bad: ['screens.shop.body.col[2]: input 의 value 는 "{이름}" 꼴이어야 입력한 글이 담긴다'] },
  { app: (d) => (shop(d)[3].value = '{memo}'), bad: ['screens.shop.body.col[3]: value 는 input 에만 쓴다'] },
  { app: (d) => delete shop(d)[4].show, bad: ['screens.shop.body.col[4]: each 에는 한 건을 그리는 show 를 적는다'] },
  { app: (d) => (shop(d)[3].show = { text: 'x' }), bad: ['screens.shop.body.col[3]: show 는 each 와 함께 쓴다'] },
  { app: (d) => (d.screens[1].body = { each: 'orders', show: { text: '{what}' } }), bad: ['screens.done.body: each 는 row 나 col 안에 적는다'] },
  { app: (d) => shop(d)[4].show.col.push({ each: 'orders', show: { text: '{what}' } }), bad: ['screens.shop.body.col[4].show.col[3]: each 안에 each 는 쓸 수 없다'] },
  { app: (d) => (shop(d)[2].id = 'order-1'), bad: ['screens.shop: "order-1"은(는) 되풀이하는 부품의 이름과 겹친다'] },
  { app: (d) => delete d.screens[0].over[0].if, bad: ['screens.shop.over[0]: 앞에 뜨는 창에는 if 를 적는다 — 없으면 늘 떠 있다'] },
  { app: (d) => (shop(d)[1].row[2].tap = [{ add: { orders: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`f${i}`, i])) } }]), bad: ['screens.shop.body.col[1].row[2].tap: 한 번 눌러 바꾸는 값은 200개까지다 — 201개'] },
  // later, by chance, counted, chosen, and on a picture
  { app: (d) => plus(d).push({ add: { count: 'two' } }), bad: [`${PLUS}[1].add.count: 더할 값으로 읽을 수 없다 "two" — 수, 또는 "{이름}" 과 수를 * 로 이은 글(넷까지 · 뺄 때는 맨 앞에 -): "-{price}*{count}"`] },
  { app: (d) => plus(d).push({ add: { count: '{cound}*2' } }, { add: { orders: '{count}' } }), bad: [`${PLUS}[1]: data 에 없는 값 "cound" — 처음 값을 data 에 적는다`, `${PLUS}[2]: "orders"은(는) 목록이다 — 더할 한 건을 { ... } 로 적는다`] },
  { app: (d) => plus(d).push({ wait: 2, show: 'x', do: [] }), bad: [`${PLUS}[1]: 모르는 칸 show — 쓸 수 있는 것: wait · if · unless · do`] },
  { app: (d) => plus(d).push({ wait: 2, if: { cound: 1 }, do: [{ chance: 0.5, do: [], else: [{ go: 'home' }] }] }), bad: [`${PLUS}[1]: data 에 없는 값 "cound" — 처음 값을 data 에 적는다`, `${PLUS}[1].do[0].else[0]: 없는 화면 "home"로 간다`] },
  { app: (d) => plus(d).push({ set: { memo: '{@x}' } }), bad: [`${PLUS}[1]: {@x} 은(는) image 의 tap 안에서만 쓴다 — 그림의 어디를 눌렀는지다`] },
  { app: (d) => (shop(d)[3].text = '{@y}'), bad: ['screens.shop.body.col[3]: {@y} 은(는) image 의 tap 안에서만 쓴다 — 그림의 어디를 눌렀는지다'] },
  { app: (d) => (shop(d)[3].picked = { count: 0 }), bad: ['screens.shop.body.col[3]: picked 는 누를 수 있는 것(tap)에만 쓴다'] },
  { app: (d) => (shop(d)[1].row[2].picked = { cound: 0 }), bad: ['screens.shop.body.col[1].row[2]: data 에 없는 값 "cound" — 처음 값을 data 에 적는다'] },
  { app: (d) => (shop(d)[3].number = true), bad: ['screens.shop.body.col[3]: number 는 input 에만 쓴다'] },
  { app: (d) => (shop(d)[3].pins = []), bad: ['screens.shop.body.col[3]: pins 는 image 에만 쓴다'] },
  { app: (d) => shop(d).push({ image: 'map', pins: [{ text: 'x' }] }), bad: ['screens.shop.body.col[5].pins[0]: 그림 위의 표시(pins)에는 at 을 적는다 — [가로, 세로], 저마다 0 에서 100'] },
  { app: (d) => shop(d).push({ image: 'map', pins: [{ at: [1, 1], image: 'small', pins: [] }] }), bad: ['screens.shop.body.col[5].pins[0]: 그림 위의 표시(pins) 안에 있는 그림에는 다시 pins 를 쓸 수 없다'] },
  { app: (d) => shop(d).push({ image: 'map', pins: [{ at: [1, 101], text: 'x' }, { at: ['{count}x', 1], text: 'x' }, { at: ['{cound}', 1], glide: 0, text: 'x' }] }), bad: [...[0, 1].map((i) => `screens.shop.body.col[5].pins[${i}].at: [가로, 세로] 둘이어야 한다 — 저마다 0 에서 100 사이의 수나 "{이름}"`), 'screens.shop.body.col[5].pins[2].glide: 0.1에서 60 사이의 수여야 한다', 'screens.shop.body.col[5].pins[2]: data 에 없는 값 "cound" — 처음 값을 data 에 적는다'] },
  { app: (d) => Object.assign(shop(d)[3], { at: [1, 2], glide: 2 }), bad: ['at', 'glide'].map((k) => `screens.shop.body.col[3]: ${k} 은(는) 그림 위의 표시(pins)에만 쓴다 — 되풀이하는 표시면 show 안에 적는다`) },
  { app: (d) => shop(d).push({ image: 'map', pins: [{ at: [1, 1], each: 'orders', show: { at: [2, 2], text: '{what}' } }] }), bad: ['screens.shop.body.col[5].pins[0]: at 은(는) 그림 위의 표시(pins)에만 쓴다 — 되풀이하는 표시면 show 안에 적는다'] },
  { app: (d) => plus(d).push({ wait: 1, do: Array.from({ length: 40 }, () => ({ chance: 0.5, do: Array.from({ length: 5 }, () => ({ toast: 'x' })) })) }), bad: [`${PLUS}: wait 과 chance 안에 적는 일은 모두 200개까지다 — 240개`] },
  { app: (d) => plus(d).push({ wait: 1, do: [{ add: { orders: Object.fromEntries(Array.from({ length: 199 }, (_, i) => [`f${i}`, i])) } }] }), bad: [`${PLUS}: 한 번 눌러 바꾸는 값은 200개까지다 — 201개`] },
  { app: (d) => shop(d).push({ image: '약도' }), warn: ['image: 그림이 아니라 이름을 적은 네모로 보인다: 약도 — 허브에 올린 그림의 번호(img_...)를 적으면 그 그림이 보인다'] },
  { app: (d) => (shop(d)[3].tone = 'notice'), warn: ['shop: 글이 바탕에 묻혀 거의 안 보인다 — "지난 주문 {orders}건"의 색 notice, 바탕 base. 이 바탕에는 primary 을(를) 쓴다'] },
  { app: (d) => (shop(d).push({ id: 'map', image: 'plan', tap: [{ set: { memo: '{@x}' } }] }), (d.demo = ['tap map 300 200', 'tap map 40, 60', 'tap map 40 60', 'tap map', 'tap plus 300 200', ...d.demo])), warn: ['demo[0]: 그림의 자리는 0 에서 100 사이의 수 둘이다("tap map 40 60") — "300 200"은(는) 뜻한 자리가 아니다', 'demo[1]: 그림의 자리는 0 에서 100 사이의 수 둘이다("tap map 40 60") — "40, 60"은(는) 뜻한 자리가 아니다'] },
  { app: (d) => shop(d)[4].show.col.push(...Array.from({ length: 250 }, () => ({ gap: 1 }))), bad: ['screens.shop: 한 화면에 그리는 것은 50000개까지다 — 51839개(목록은 늘어날 수 있는 만큼 센다)'] },
];

const run = (b: Broken): { r: E.Review; bad: string[]; warn: string[] } => {
  const doc: Loose = b.game ? guideGame() : guideApp();
  const objects: Loose[] = [];
  (b.game ?? b.app)?.(doc, objects);
  const r = E.review(doc, b.objects ?? objects);
  return { r, bad: r.bad.map((p) => E.tellProblem(p)), warn: r.warn.map((p) => E.tellProblem(p)) };
};

describe('① every way to break it has its answer', () => {
  test('the documents that are broken are whole before', () => {
    for (const doc of [guideGame(), guideApp()]) {
      const r = E.review(doc);
      assert.deepEqual([r.ok, r.bad, r.demo?.ok], [true, [], true], doc.title);
    }
  });

  test('each answer says where and why, and nothing besides', () => {
    for (const b of TABLE) {
      const { r, bad, warn } = run(b);
      const what = String(b.game ?? b.app).slice(0, 120);
      if (b.bad) assert.deepEqual([r.ok, bad], [false, b.bad], what);
      else {
        assert.deepEqual([r.ok, bad], [true, []], what);
        for (const w of b.warn ?? []) assert.ok(warn.includes(w), `${what}\nmissing: ${w}\ngiven: ${warn.join('\n')}`);
      }
    }
  });

  test('the answers the plan shows', () => {
    const beach = sample('our-game');
    const doc = beach.scenario as Loose;
    const told = (change: (d: Loose) => void) => {
      const d = structuredClone(doc);
      change(d);
      const r = E.review(d, beach.objects);
      return r.demo && !r.demo.ok ? E.tellStop(r.demo) : r.bad.map((p) => E.tellProblem(p)).join('\n');
    };
    assert.equal(told((d) => (d.scenes[2].map[4] = d.scenes[2].map[4].slice(1))), 'beach: 5째 줄이 16칸이 아니라 15칸');
    assert.equal(told((d) => (d.scenes[3].doors[0].to = 'tower')), 'lake: 없는 장면 "tower"로 가는 문');
    assert.equal(told((d) => (d.demo = ['leave east', 'fight'])), '시연 2번째 줄 fight: 주인공이 쓰러졌다');
    assert.equal(told((d) => d.scenes[4].doors.splice(2, 1)), '시연 8번째 줄 door bats: 이 장면에는 그 문이 없다');
    const bread = sample('sonnet-bread');
    const sign = bread.objects.find((o) => o.name === 'sign_bread') as Loose;
    delete sign.palette.m;
    assert.deepEqual(E.review(bread.scenario, bread.objects).bad.map((p) => E.tellProblem(p)), ['sign_bread.idle[0]: 색이 없는 글자 m']);
  });

  test('a demo that stops half way is told by its line — the scenario can still be saved', () => {
    const stop = (doc: E.ScenarioDoc, demo: string[]) => {
      const r = E.review({ ...doc, demo });
      assert.equal(r.ok, true, demo.join());
      assert.ok(r.demo && !r.demo.ok, demo.join());
      return E.tellStop(r.demo);
    };
    const game = guideGame();
    const app = guideApp();
    const seen = [
      [stop(game, ['dance']), '시연 1번째 줄 dance: 모르는 시연 명령 "dance"'],
      [stop(game, ['touch shell']), '시연: win 에 닿지 않고 시연이 끝났다'],
      [stop(game, ['touch crab-1']), '시연 1번째 줄 touch crab-1: 그것이 지금 이 장면에 없다'],
      [stop(game, ['door tower']), '시연 1번째 줄 door tower: 60초 안에 끝나지 않았다'],
      [stop(game, ['leave north']), '시연 1번째 줄 leave north: 그 쪽으로는 나가는 길이 없다(sides)'],
      [stop(app, ['tap plus', 'tap yes']), '시연 2번째 줄 tap yes: 지금 화면(주문)에 누를 수 있는 "yes"이(가) 없다'],
      [stop(app, ['tap ask']), '시연 1번째 줄 tap ask: "ask"은(는) 지금 흐려서 쓸 수 없다(dim)'],
      [stop(app, ['type plus 1']), '시연 1번째 줄 type plus 1: 지금 화면(주문)에 입력 칸 "plus"이(가) 없다'],
      [stop(app, ['press plus']), '시연 1번째 줄 press plus: 모르는 시연 명령 "press plus"'],
      [stop(app, ['tap plus']), '시연: 시연이 끝났는데 goal 의 orders 이(가) "2"이(가) 아니라 "1"이다'],
    ];
    for (const [have, want] of seen) assert.equal(have, want);
    // walled in: the thing, the door and the way out are there, but there is no way to them
    const walled = (more: Parameters<typeof room>[1], order: string) =>
      stop(room([], { map: ['####D#####', '#####..###', '##########', '#...#.....', '#...######', '#...######', '##########'], ...more }, { start: { scene: 'room', at: [2, 4] }, scenes: [{ id: 'b', map: ['##########', '#........#', '#........#', '.........#', '#........#', '#........#', '##########'] }] }), [order]);
    assert.equal(walled({ things: [{ cast: 'coin', id: 'coin', at: [5, 1] }] }, 'touch coin'), '시연 1번째 줄 touch coin: 그것까지 갈 길이 없다');
    assert.equal(walled({ doors: [{ at: [4, 0], to: 'b', arrive: [4, 4] }], things: [] }, 'door b'), '시연 1번째 줄 door b: 그 문까지 갈 길이 없다');
    assert.equal(walled({ sides: { east: 'b' }, things: [] }, 'leave east'), '시연 1번째 줄 leave east: 그 쪽으로 나갈 칸까지 갈 길이 없다');
  });

  test('no code of the checker is missing from this file', () => {
    const src = ['check.ts', 'review.ts'].map((f) => readFileSync(join(__dirname, '..', 'src', 'scenarios', 'engine', f), 'utf8')).join('\n');
    const codes = E.CODES.filter((c) => src.includes(`['${c}'`) || new RegExp(`\\? '${c}'|: '${c}'[,\\]]`).test(src));
    assert.ok(codes.length > 60, `only ${codes.length} codes were found in the source`);
    const given = new Set<string>(TABLE.flatMap((b) => [...run(b).r.bad, ...run(b).r.warn]).map((p) => p.note[0]));
    const elsewhere = ['tooLong', 'tooDeep', 'more', 'tooManyFoes', 'demoTooLong', 'noLink', 'outside', 'noSecret', 'neverPressed', 'neverTouched', 'neverUsed', 'passedMore'];
    assert.deepEqual(codes.filter((c) => !given.has(c) && !elsewhere.includes(c)), []);
  });
});

// ─── ② ─────────────────────────────────────────────

describe('② the limits', () => {
  const crabs = (n: number, more: Parameters<typeof room>[0] = []): GameDoc =>
    room(more, { things: Array.from({ length: n }, (_, i) => ({ cast: 'crab', id: `c${i}`, at: [1 + (i % 8), 1 + Math.floor(i / 8)] as E.Cell })) }, { start: { scene: 'room', at: [4, 5] } });

  test('twenty enemies in a scene, counting those a rule puts there — each once', () => {
    const put = (id: string): E.Effect => ({ put: { cast: 'crab', id, at: [8, 5] } });
    assert.deepEqual(E.check(crabs(20)).bad, []);
    assert.deepEqual(E.check(crabs(21)).bad, [{ at: 'room', note: ['tooManyFoes', 20, 21] }]);
    assert.deepEqual(E.check(crabs(18, [{ on: 'enter', do: [put('a'), put('b')] }, { on: 'clear', do: [put('a')] }])).bad, []);
    assert.deepEqual(E.check(crabs(18, [{ on: 'enter', do: [put('a'), put('b'), put('c')] }])).bad, [{ at: 'room', note: ['tooManyFoes', 20, 21] }]);
  });

  test('what is only there to be looked at may stand on a blocked cell — what is touched and what fights may not', () => {
    const wall: E.Cell = [0, 3];
    const at = (thing: Partial<E.Thing>, rules: E.Rule[] = []) => E.check(room(rules, { things: [{ cast: 'coin', id: 'moss', at: wall, ...thing }] })).bad.map((p) => E.tellProblem(p));
    const no = 'scenes.room.things[0]: moss 이(가) 막힌 칸 위에 있다';
    assert.deepEqual(at({}), []);
    assert.deepEqual(at({}, [{ on: 'touch moss', do: [] }]), [no]);
    assert.deepEqual(at({ cast: 'crab' }), [no]);
    assert.deepEqual(at({ at: [0, 9] }), ['scenes.room.things[0].at: 지도 밖의 칸 [0, 9]'], 'it has to be on the map all the same');
    // what a rule puts there, now or later, is judged alike
    const put = (more: E.Rule[] = []) => E.check(room([{ on: 'enter', do: [{ wait: 1, do: [{ put: { cast: 'coin', id: 'moss', at: wall } }] }] }, ...more])).bad.map((p) => E.tellProblem(p));
    assert.deepEqual([put(), put([{ on: 'touch moss', do: [] }])], [[], ['scenes.room.rules[0].do[0].do[0]: moss 이(가) 막힌 칸 위에 있다']]);
    // a cell that a rule opens is open enough, however deep inside the rule that stands
    assert.deepEqual(E.check(room([{ on: 'touch moss', do: [] }, { on: 'enter', do: [{ chance: 0.5, do: [{ wait: 1, do: [{ open: wall, as: '.' }] }] }] }], { things: [{ cast: 'coin', id: 'moss', at: wall }] })).bad, []);
  });

  test('whoever goes through a document looks inside every step', () => {
    const inside = (e: E.Effect): E.Effect[] => [{ wait: 1, do: [{ chance: 0.5, do: [], else: [{ chance: 0.5, do: [e] }] }] }];
    const crab = { put: { cast: 'crab', id: 'new', at: [2, 2] } } as E.Effect;
    // an enemy that comes counts, what it gives can be asked for, and what it turns into has to be drawn
    assert.deepEqual(E.check(crabs(20, [{ on: 'enter', do: inside(crab) }])).bad, [{ at: 'room', note: ['tooManyFoes', 20, 21] }]);
    const doc = room([{ on: 'enter', do: inside({ give: 'pearl' }) }, { on: 'enter', if: { pearl: true }, do: inside({ look: 'lamp', as: 'lamp_blue' }) }], {}, { use: [{ id: 'u', label: 'u', needs: { pearl: true, ruby: true }, do: inside({ give: 'ruby' }) }, { id: 'v', label: 'v', do: inside({ look: 'hero', as: 'hero_blue' }) }] });
    assert.deepEqual(E.check(doc).bad, []);
    assert.deepEqual(E.looksOf(doc).slice(-2), ['lamp_blue', 'hero_blue']);
  });

  test('three minutes of demo — a longer one is refused, at the line where the time ran out', () => {
    const waits = (secs: number[]) => E.review(room([{ on: 'touch lamp', do: [{ win: 'end' }] }], {}, { demo: [...secs.map((s) => `wait ${s}`), 'touch lamp'] }));
    assert.equal(waits([59, 59, 59]).demo?.ok, true);
    const long = waits([59, 59, 59, 5]);
    assert.equal(long.ok, false);
    assert.deepEqual(long.bad.map((p) => E.tellProblem(p)), ['demo: 시연이 3분을 넘는다 — 180초까지다. 줄을 줄이거나 장면을 짧게 한다']);
    assert.ok(long.demo && !long.demo.ok && long.demo.at === 4 && long.demo.secs === 180);
    // an app rests on every line, so the same three minutes are so many lines
    const taps = (n: number) => E.review({ ...guideApp(), goal: undefined, demo: Array.from({ length: n }, () => 'tap plus') });
    assert.deepEqual([taps(112).ok, taps(120).ok], [true, false]);
  });

  test('what one screen draws: a list counts as long as it can get', () => {
    const doc: Loose = guideApp();
    shop(doc)[4].show.col.push(...Array.from({ length: 250 }, () => ({ gap: 1 })));
    assert.deepEqual(E.check(doc).bad.map((p) => p.note[0]), ['tooMuchDrawn']);
    doc.screens[0].over[0].col[1].row[1].tap.shift(); // no tap makes it longer any more: one order it is
    assert.deepEqual(E.check(doc).bad, []);
  });

  test('a document that is too long or nested too deep is refused before anything looks inside', () => {
    const long: Loose = guideApp();
    long.data.memo = 'x'.repeat(E.MOST.chars);
    assert.deepEqual(E.check(long).bad, [{ at: 'scenario', note: ['tooLong', E.MOST.chars] }]);
    const deep: Loose = guideApp();
    let p: Part = { text: 'x' };
    for (let k = 0; k < 20_000; k++) p = { col: [p] };
    deep.screens[0].body = p;
    assert.deepEqual(E.check(deep).bad, [{ at: 'scenario', note: ['tooDeep', E.MOST.depth] }]);
    assert.deepEqual(E.check(guideGame(), [{ ...key(), label: 'x'.repeat(E.MOST.objectChars) }]).bad, [{ at: 'objects', note: ['tooLong', E.MOST.objectChars] }]);
  });

  test('a document full of mistakes gets the first answers and the number of the others', () => {
    const doc: Loose = guideGame();
    doc.scenes[0].rules = Array.from({ length: 100 }, () => ({ on: 'never', do: [] }));
    const { bad } = E.check(doc);
    assert.equal(bad.length, E.MOST.answers + 1);
    assert.equal(E.tellProblem(bad[E.MOST.answers]), 'scenario: 틀린 곳이 적어도 60군데 더 있다');
    // a hundred thousand of them are not looked up one by one: that alone would hold the hub for minutes
    const worse: Loose = guideApp();
    worse.screens[0].body = { col: Array.from({ length: 300 }, () => ({ col: Array.from({ length: 300 }, () => ({})) })) };
    const before = performance.now();
    assert.equal(E.tellProblem(E.check(worse).bad[E.MOST.answers]), 'scenario: 틀린 곳이 적어도 460군데 더 있다');
    assert.ok(performance.now() - before < 3000, 'the checker looked at all of them');
  });

  test('one mistake is told once, and one behind another is told as well', () => {
    const doc: Loose = guideGame();
    doc.cast.hero.needs = 'spear';
    doc.scenes[0].things[1].at = [0, 4];
    doc.start.scene = 'home';
    assert.deepEqual(E.check(doc).bad.map((p) => E.tellProblem(p)), [
      'cast.hero.needs: has 에 없고 give 로 주지도 않는 "spear"',
      'start.scene: 없는 장면 "home"',
      'scenes.field.things[1]: shell 이(가) 막힌 칸 위에 있다',
    ]);
  });

  test('a closed door that opens together with a locked one beside it is no reason to wonder', () => {
    const doc: Loose = guideGame();
    doc.scenes[0].map[0] = '####LL####';
    doc.scenes[0].doors.push({ at: [5, 0], to: 'tower', arrive: [4, 5] });
    assert.deepEqual(E.check(doc).warn.map((p) => p.note[0]), ['notUploaded']);
  });
});

// ─── ③ ─────────────────────────────────────────────

describe('③ no passwords, no links, no outside addresses', () => {
  const ask = (input: Partial<Part>, before?: string, names?: AppDoc['names']): string[] => {
    const name = input.value?.slice(1, -1) ?? 'memo';
    const doc: AppDoc = { kind: 'app', title: 't', data: { [name]: '' }, names, start: 's', screens: [{ id: 's', body: { col: [...(before ? [{ text: before }] : []), { id: 'field', input: 'write here', value: `{${name}}`, ...input }] } }] };
    return E.check(doc).bad.map((p) => p.note[0]);
  };

  test('an input that asks for a password or a code — by its hint, its id, the value behind it, or the words in front of it', () => {
    for (const hint of ['비밀번호를 적어 주세요', '비밀 번호', '패스워드', '핀 번호', 'Your password', 'pass phrase', 'PIN', '인증번호 6자리', '보안 코드', 'API key', 'API 키', 'one-time code', 'Client secret', 'CVC']) assert.deepEqual(ask({ input: hint }), ['noSecret'], hint);
    for (const id of ['password', 'userPassword', 'pw', 'otp', 'login-pin', 'cardCvc', 'clientSecret', 'secret_key']) assert.deepEqual(ask({ id }), ['noSecret'], id);
    assert.deepEqual(ask({ value: '{passwd}' }), ['noSecret']);
    assert.deepEqual(ask({}, '비밀번호'), ['noSecret']);
    assert.deepEqual(ask({ alt: 'password' }), ['noSecret']);
    assert.deepEqual(ask({}, undefined, { memo: '비밀번호' }), ['noSecret']);
    assert.deepEqual(ask({}, undefined, { memo: { name: 'Password' } }), ['noSecret']);
    const field: Part = { id: 'field', input: 'write here', value: '{memo}' };
    const form = (...col: Part[]) => E.check({ kind: 'app', title: 't', data: { memo: '' }, start: 's', screens: [{ id: 's', body: { col } }] }).bad.map((p) => p.note[0]);
    assert.deepEqual(form({ row: [{ col: [{ text: '비밀번호' }], w: 80 }, field] }), ['noSecret'], 'the label in a box of its own');
    assert.deepEqual(form({ text: '비밀번호' }, { row: [field, { gap: 8 }] }), ['noSecret'], 'the input in a box of its own');
    assert.deepEqual(form({ col: [{ text: '비밀번호를 바꾸는 법' }, { text: '설정에서 바꿉니다' }] }, field), [], 'something else to read, not the name of the input');
  });

  test('there is no way to hide what is typed', () => {
    for (const more of [{ type: 'password' }, { password: true }, { secret: true }]) assert.deepEqual(ask(more as Partial<Part>), ['noSecret'], JSON.stringify(more));
  });

  test('other questions may be asked, and other parts may speak of passwords', () => {
    for (const hint of ['고칠 것을 적어 주세요', '이름', 'Opinion', 'Pinned message', 'Compass', '핀란드 주소', '토큰 수', '옮길 카드 번호', '암호화폐 이름', 'Secretary']) assert.deepEqual(ask({ input: hint }), [], hint);
    for (const id of ['pinned', 'spinner', 'opwd']) assert.deepEqual(ask({ id }), [], id);
    const doc = guideApp();
    shop(doc).push({ text: '비밀번호는 묻지 않습니다' });
    assert.deepEqual(E.check(doc).bad, []);
  });

  test('a link has no place, and an address is refused wherever it stands', () => {
    for (const k of ['href', 'link', 'url', 'src']) {
      const doc = guideApp();
      Object.assign(shop(doc)[0], { [k]: 'x' });
      assert.deepEqual(E.check(doc).bad.map((p) => E.tellProblem(p)), ['screens.shop.body.col[0]: 링크와 바깥 주소는 넣을 수 없다 — 화면을 옮기려면 tap 의 go 를 쓴다'], k);
    }
    const places: [string, (d: Loose, s: string) => void, 'game' | 'app'][] = [
      ['screens.shop.body.col[3].text', (d, s) => (shop(d)[3].text = s), 'app'],
      ['data.memo', (d, s) => (d.data.memo = s), 'app'],
      ['data.orders[0].what', (d, s) => (d.data.orders[0].what = s), 'app'],
      ['screens.shop.body.col[1].row[2].tap[0].toast', (d, s) => (shop(d)[1].row[2].tap = [{ toast: s }]), 'app'],
      ['screens.shop.over[0].col[1].row[1].tap[0].add.orders.note', (d, s) => (d.screens[0].over[0].col[1].row[1].tap[0].add.orders.note = s), 'app'],
      ['scenes.field.rules[1].do[0].say', (d, s) => (d.scenes[0].rules[1].do[0].say = s), 'game'],
      ['names.sword', (d, s) => (d.names.sword = s), 'game'],
      ['about', (d, s) => (d.about = s), 'game'],
    ];
    for (const [at, put, kind] of places) {
      const doc = kind === 'app' ? guideApp() : guideGame();
      put(doc, 'see https://example.com/x now');
      assert.deepEqual(E.check(doc).bad, [{ at, note: ['outside', 'https://example.com/x'] }], at);
    }
    const said = (s: string) => {
      const doc = guideApp();
      shop(doc)[3].text = s;
      return E.check(doc).bad.length;
    };
    for (const s of ['www.example.com', 'javascript:alert(1)', 'mailto:me', 'data:text/html,x', 'HTTP://A.B', 'ftp://a']) assert.equal(said(s), 1, s);
    for (const s of ['10:30 시작', 'data: 셋', 'a/b', '1.5배', 'e.g. this', '비율 16:9', 'JavaScript: 첫걸음']) assert.equal(said(s), 0, s);
  });
});

// ─── ④ ─────────────────────────────────────────────

type Path = (string | number)[];
/** Every place in a document, from the outside in */
const paths = (v: unknown, at: Path = [], out: Path[] = []): Path[] => {
  if (typeof v === 'object' && v !== null)
    for (const k of Object.keys(v)) {
      const p = [...at, Array.isArray(v) ? Number(k) : k];
      out.push(p);
      paths((v as Record<string, unknown>)[k], p, out);
    }
  return out;
};
const at = (v: Loose, p: Path): Loose => p.reduce((o, k) => o?.[k], v);

describe('④ whatever arrives', () => {
  test('things that are no scenario at all', () => {
    for (const v of [undefined, null, 0, '', 'game', [], [1], true, {}, { kind: 'game' }, { kind: 'app' }, { kind: ['game'] }, { kind: 'game', scenes: null }]) {
      const r = E.review(v, v);
      assert.equal(r.ok, false, JSON.stringify(v));
      for (const p of r.bad) assert.doesNotMatch(E.tellProblem(p), /undefined|\[object/, JSON.stringify(v));
    }
  });

  test('names that every object already has are refused, wherever a name can stand — the engine keeps its records under them', () => {
    const taken = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];
    // through JSON, as they arrive: written in the source, "__proto__" would mean something else
    const renamed = (doc: E.ScenarioDoc, from: string, to: string) => JSON.parse(JSON.stringify(doc).replaceAll(`"${from}"`, `"${to}"`).replaceAll(`touch ${from}`, `touch ${to}`));
    for (const to of taken) {
      for (const from of ['field', 'keeper', 'shell', 'crab-1', 'lamp_on']) assert.ok(E.check(renamed(guideGame(), from, to)).bad.some((p) => p.note[0] === 'badName'), `${from} → ${to}`);
      for (const from of ['shop', 'orders', 'what', 'memo', 'plus']) assert.ok(E.check(renamed(guideApp(), from, to)).bad.some((p) => p.note[0] === 'badName'), `${from} → ${to}`);
      for (const [name, all] of [['night-meadow', ['bell', 'tea', 'fog-1', 'shepherd-bell']], ['lake-boats', ['moving', 'px', 'pier', 'hours']]] as const)
        for (const from of all) assert.ok(E.check(renamed(words(name).scenario, from, to)).bad.some((p) => p.note[0] === 'badName'), `${from} → ${to}`);
    }
    // and should such a document ever be played unchecked, it keeps to itself
    for (const to of taken) {
      const doc = renamed(guideGame(), 'field', to);
      const st = E.newGame(doc);
      for (let k = 0; k < 400; k++) E.step(doc, st, k < 60 ? { dx: 1 } : { dx: k % 3 ? -1 : 0, dy: k % 3 ? 0 : -1, ok: true });
      assert.deepEqual([Object.keys(Object.prototype), Object.keys(Object)], [[], []], to);
      assert.equal(({} as Loose).shell, undefined);
      assert.equal((Object as Loose).shell, undefined, to);
    }
  });

  /** The same numbers every time: a failure can be run again */
  const chance = (seed: number) => () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
  };
  const ODD: unknown[] = [null, true, 0, -1, 0.5, 2, 1e9, '', 'x', 'hero', '~', [], {}, [[]], [0, 0], [99, 99], 'constructor', '__proto__', '{x}', '{wait}', { a: 1 }, 'touch hero', '>=1'];
  /** and what the newer words are made of */
  const NEWER: unknown[] = ['{@x}', '-{x}*{count}*2', '{hours}*0.5', [50, '{x}'], [{ wait: 0.1, do: [] }], [{ chance: 0.5, do: [], else: [{ wait: 1, do: [] }] }], [{ strike: 5 }], [{ speed: 10 }], { hours: 1 }, { bell: true }];

  test('a thousand samples with something torn out, swapped or made up: the checker answers, and the engine plays what it lets through', () => {
    const rnd = chance(20261230);
    const pick = <T>(all: T[]): T => all[Math.floor(rnd() * all.length)];
    let refused = 0;
    let played = 0;
    for (const name of [...SAMPLES, ...WORDS]) {
      const newer = WORDS.includes(name);
      const text = newer ? JSON.stringify(words(name)) : sampleText(name);
      // the drawings are most of a game: among the newer ones only the story is looked at
      const all = paths(JSON.parse(text)).filter((p) => !newer || p[0] === 'scenario');
      const [keys, odd] = newer ? [['wait', 'do', 'else', 'chance', 'show', 'use', 'every', 'strike', 'look', 'pins', 'at', 'glide', 'picked', 'number', 'unless'], [...ODD, ...NEWER]] : [['x', 'constructor', 'once', 'if', 'tap', 'each', 'dim', 'size', 'look'], ODD];
      for (let k = 0; k < (newer ? 500 : 85); k++) {
        const d: Loose = JSON.parse(text);
        const p = pick(all);
        const box = at(d, p.slice(0, -1));
        const last = p[p.length - 1];
        const how = Math.floor(rnd() * 5);
        if (how === 0 && Array.isArray(box)) box.splice(Number(last), 1);
        else if (how === 0) delete box[last];
        else if (how === 1) box[last] = structuredClone(at(d, pick(all)));
        else if (how === 2 && !Array.isArray(box)) box[pick(keys)] = pick(odd);
        else if (how === 3 && typeof box[last] === 'number') box[last] += pick([-1, 1, 5, 0.5]);
        else if (how === 3 && typeof box[last] === 'string') box[last] = box[last].slice(1);
        else box[last] = pick(odd);
        const what = `${name} ${p.join('.')} (${how})`;
        try {
          const r = E.review(d.scenario, d.objects);
          for (const x of [...r.bad, ...r.warn]) assert.doesNotMatch(E.tellProblem(x) + E.tellProblem(x, 'en'), /undefined|\[object|NaN/);
          if (!r.ok) {
            assert.ok(r.bad.length > 0);
            refused++;
            continue;
          }
          played++;
          wander(d.scenario, rnd);
        } catch (e) {
          throw new Error(`${what}: ${(e as Error).stack}`, { cause: e });
        }
      }
    }
    assert.ok(refused > 1000 && played > 300, `refused ${refused} · played ${played}`);
  });

  /** Presses at random for a while — and the moment stays something that can be stored */
  function wander(doc: E.ScenarioDoc, rnd: () => number): void {
    let st: E.GameState | E.AppState;
    if (doc.kind === 'game') {
      st = E.newGame(doc, 3);
      for (let k = 0; k < 400; k++) {
        const a = Math.floor(rnd() * 6);
        E.step(doc, st, { dx: a === 0 ? 1 : a === 1 ? -1 : 0, dy: a === 2 ? 1 : a === 3 ? -1 : 0, hit: a === 4, ok: k % 25 === 0, ...(a === 5 && doc.use?.length ? { use: doc.use[k % doc.use.length].id } : {}) });
      }
      E.usesNow(doc, st);
      for (const s of doc.scenes) E.peek(doc, s.id);
      E.gameStatus(doc, st);
    } else {
      st = E.newApp(doc);
      for (let k = 0; k < 25; k++) {
        const all = [...E.reach(E.see(doc, st))].filter((s) => s.id);
        const s = all[Math.floor(rnd() * all.length)];
        if (s?.id && s.part.input !== undefined) E.type(doc, st, s.id, 'abc');
        else if (s?.id) E.tap(doc, st, s.id, [rnd() * 140 - 20, rnd() * 100]);
        if (k % 4 === 0) E.pass(doc, st, rnd() * 3);
      }
      E.appStatus(doc, st);
    }
    E.lay(doc);
    assert.deepEqual(JSON.parse(JSON.stringify(st)), st);
    assert.deepEqual(Object.keys(Object.prototype), []);
  }
});

// ─── ⑤ ─────────────────────────────────────────────

test('⑤ everything has its words in both languages: no Korean in the English ones, no slot left empty', () => {
  const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
  const args = ['north', 'south', 'west', 'east'];
  for (const code of E.CODES) {
    // a side where a side is asked for, otherwise anything: the words have to show it
    const first = /^(?:bySide|side(?:Shut|Blocked|Partly))$/.test(code) ? args[0] : code === 'demoTooLong' ? 180 : '<0>';
    const note = [code, first, ...args.slice(1).map((_, i) => `<${i + 1}>`)] as unknown as E.Note;
    const [ko, en] = [E.tell(note, 'ko'), E.tell(note, 'en')];
    assert.ok(ko.length && en.length, code);
    assert.doesNotMatch(en, HANGUL, `${code}: ${en}`);
    for (const t of [ko, en]) {
      assert.doesNotMatch(t, /undefined|NaN(?!\d)/, `${code}: ${t}`);
      assert.equal(t.normalize('NFKC'), t, `${code} has a letter that changes on its way to an agent: ${t}`);
    }
    // the same things are told in both
    assert.deepEqual([...new Set(ko.match(/<\d>/g))].sort(), [...new Set(en.match(/<\d>/g))].sort(), code);
  }
});

test('⑤ the objects of the samples are the only ones there are: a scenario without them says which are missing', () => {
  const { scenario, objects } = sample('opus-library');
  assert.deepEqual(E.check(scenario, objects).warn, []);
  const less = objects.filter((o: LookObject) => o.name !== 'cat');
  assert.deepEqual(E.check(scenario, less).warn, [{ at: 'objects', note: ['notUploaded', 'cat'] }]);
});

// ─── ⑥ ─────────────────────────────────────────────

describe('⑥ every mistake in one answer', () => {
  const told = (doc: unknown, objects: unknown = []) => E.check(doc, objects).bad.map((p) => E.tellProblem(p));

  test('a word that nobody knows, a value, a screen, a condition: the first answer names them all', () => {
    const doc: Loose = guideApp();
    shop(doc).push({ text: 'x', size: 'huge' }, { slider: 3 }, { text: '{nothere}' }, { id: 'away', button: 'x', tap: [{ go: 'nowhere' }] }, { text: 'x', dim: { nothere2: true } });
    assert.deepEqual(told(doc), [
      'screens.shop.body.col[5].size: "huge"은(는) 쓸 수 없다 — 쓸 수 있는 것: s · m · l · xl',
      'screens.shop.body.col[6]: 모르는 칸 slider',
      'screens.shop.body.col[6]: 무엇을 그릴지 없다 — text · button · tag · icon · image · meter · input · row · col · each · gap 중 하나',
      'screens.shop.body.col[7]: data 에 없는 값 "nothere" — 처음 값을 data 에 적는다',
      'screens.shop.body.col[8].tap[0]: 없는 화면 "nowhere"로 간다',
      'screens.shop.body.col[9]: data 에 없는 값 "nothere2" — 처음 값을 data 에 적는다',
      'screens.shop.body.col[9]: dim 은 누르거나 적는 것에만 쓴다',
    ]);
  });

  test('a game: a row that is too short, a word too many and a door to nowhere, in three scenes', () => {
    const doc: Loose = guideGame();
    doc.cast.crab.speed = 'fast';
    doc.scenes[0].map[4] = '#.......#';
    doc.scenes[1].rules[1].do[0].sing = 'a song';
    doc.scenes[2].doors[0].to = 'moon';
    assert.deepEqual(told(doc), [
      'cast.crab.speed: 0.2에서 10 사이의 수여야 한다',
      'scenes.beach.rules[1].do[0]: 모르는 칸 sing — 쓸 수 있는 것: give · count',
      'field: 5째 줄이 10칸이 아니라 9칸',
      'tower: 없는 장면 "moon"로 가는 문',
    ]);
  });

  test('a broken drawing does not hide what is wrong with the story, whatever words are in it', () => {
    const doc: Loose = guideGame();
    doc.start.scene = 'home';
    for (const word of ['gold', 'home']) assert.deepEqual(told(doc, [{ ...key(), palette: { k: word } }]), ['key.palette.k: 색은 "#1a2b3c" 꼴이어야 한다', 'start.scene: 없는 장면 "home"']);
  });

  test('a name in something that could not be read is not called missing elsewhere', () => {
    const cases: [E.ScenarioDoc, (d: Loose) => void, string[]][] = [
      [guideGame(), (d) => (d.scenes[0].thing = d.scenes[0].things.splice(1)), ['scenes.field: 모르는 칸 thing — 쓸 수 있는 것: id · name · about · map · doors · sides · things · rules']],
      [guideGame(), (d) => delete Object.assign(d, { hass: d.has }).has, ['scenario: 모르는 칸 hass — 쓸 수 있는 것: kind · title · about · series · demo · size · tiles · solid · names · cast · has · use · start · scenes · goal']],
      [guideApp(), (d) => delete Object.assign(d, { values: d.data }).data, ['scenario: 모르는 칸 values — 쓸 수 있는 것: kind · title · about · series · demo · device · workspace · data · names · badges · start · screens · goal']],
      [guideApp(), (d) => (shop(d)[0].row[2] = { button: 'x', on_tap: [], dim: { count: 0 } }), ['screens.shop.body.col[0].row[2]: 모르는 칸 on_tap']],
    ];
    for (const [doc, change, want] of cases) {
      change(doc);
      assert.deepEqual(told(doc), want);
    }
  });

  test('a mistake is not swallowed by others that have nothing to do with it', () => {
    const more = {
      game: (d: Loose) => {
        d.about = 7;
        d.cast.lamp.solid = 'yes';
        d.scenes[2].rules[0].do.splice(1, 0, { dance: true });
      },
      app: (d: Loose) => {
        d.about = 7;
        d.screens[1].body.col.push({ text: 7 }, { slider: 3 });
      },
    };
    let compared = 0;
    for (const b of TABLE) {
      if (!b.bad || b.objects || b.bad[0].startsWith('kind:')) continue;
      const kind = b.game ? 'game' : 'app';
      const doc: Loose = kind === 'game' ? guideGame() : guideApp();
      const objects: Loose[] = [];
      more[kind](doc);
      (b.game ?? b.app)?.(doc, objects);
      const bad = told(doc, objects);
      assert.ok(bad.includes('about: 글이어야 한다'));
      for (const x of b.bad) assert.ok(bad.includes(x), `${String(b.game ?? b.app).slice(0, 120)}\nnot told: ${x}\ntold: ${bad.join('\n')}`);
      compared++;
    }
    assert.ok(compared > 70, `only ${compared} mistakes were compared`);
  });

  /** What the checker says of a shape, not of a meaning */
  const SHAPE = new Set<string>(['missing', 'unknownWord', 'badKind', 'notText', 'textTooLong', 'badName', 'notNumber', 'notWhole', 'notFlag', 'notValue', 'notOneOf', 'badTone', 'notCell', 'notLetter', 'notMeter', 'notList', 'notObject', 'emptyList', 'listTooLong', 'emptyCond', 'unknownDo', 'oneAtATime', 'oneKind', 'noKind', 'badOn', 'noLink', 'noSecret']);
  /** A path the way the answers write it — scenes by their id, or by their number when it cannot be read */
  const written = (doc: Loose, path: Path): string[] => {
    const join = (from: string, p: Path) => p.reduce<string>((s, k) => (typeof k === 'number' ? `${s}[${k}]` : s ? `${s}.${k}` : k), from);
    const [first, second, ...rest] = path;
    if ((first !== 'scenes' && first !== 'screens') || typeof second !== 'number') return [join('', path)];
    return [join(`${first}[${second}]`, rest), join(`${first}.${doc[first]?.[second]?.id}`, rest)];
  };
  const WRONG: unknown[] = [null, 7, -1, 0.3, true, 'two words', '', [], {}];
  const GONE = Symbol('left out');

  test('whatever is torn out of a document or put into it: what cannot be read is told, and nothing that follows from it', () => {
    let broken = 0;
    for (const whole of [guideGame(), guideApp(), ...WORDS.map((n) => words(n).scenario)]) {
      const text = JSON.stringify(whole);
      for (const path of paths(whole))
        for (const v of [...WRONG, GONE]) {
          const doc: Loose = JSON.parse(text);
          const box = at(doc, path.slice(0, -1));
          const last = path[path.length - 1];
          if (v !== GONE) box[last] = structuredClone(v);
          else if (Array.isArray(box)) continue;
          else delete box[last];
          const { bad } = E.check(doc);
          if (!bad.some((p) => SHAPE.has(p.note[0]))) continue;
          broken++;
          const places = written(doc, path);
          const above = written(doc, path.slice(0, -1));
          for (const p of bad) {
            const near = places.some((x) => p.at === x || p.at.startsWith(`${x}.`) || p.at.startsWith(`${x}[`)) || above.includes(p.at) || p.at === 'scenario';
            assert.ok(near && SHAPE.has(p.note[0]), `${path.join('.')} = ${JSON.stringify(v === GONE ? 'left out' : v)}\n${bad.map((x) => E.tellProblem(x)).join('\n')}`);
          }
        }
    }
    assert.ok(broken > 3000, `only ${broken} documents were broken`);
  });

  test('the drawings nobody has made yet are named for a document that is refused, too — as far as it can be read', () => {
    const doc: Loose = guideGame();
    doc.start.scene = 'home';
    doc.cast.lamp.look = 7;
    const r = E.review(doc, [key()]);
    assert.deepEqual([r.ok, r.missing], [false, ['grass', 'tree', 'gate_shut', 'gate', 'hero', 'sword', 'keeper', 'crab', 'pebble', 'shell', 'lamp_on']]);
    assert.deepEqual([E.review(guideApp()).missing, E.check(null).missing], [[], []]);
  });
});

// ─── ⑦ ─────────────────────────────────────────────

describe('⑦ a web app: what a person will see of it', () => {
  const app = (parts: Part[], data: AppDoc['data'] = {}, more: Partial<E.Screen> = {}): AppDoc => ({ kind: 'app', title: 'a', data, start: 's', screens: [{ id: 's', body: { col: parts }, ...more }] });
  const warned = (doc: AppDoc, code: string) => {
    const { bad, warn } = E.check(doc);
    assert.deepEqual(bad, []);
    return warn.filter((w) => w.note[0] === code).map((w) => w.note.slice(1));
  };
  const sunk = (parts: Part[], more: Partial<E.Screen> = {}) => warned(app(parts, { list: [{ t: 'x' }], n: 0 }, more), 'hardToRead');

  test('words and icons are held against the nearest ground: their own, the box around them, else that of the app', () => {
    assert.deepEqual(sunk([{ text: 'a', tone: 'notice' }]), [['a', 'notice', 'base', 'primary']]);
    assert.deepEqual(sunk([{ fill: 'notice', row: [{ text: 'a', tone: 'notice' }, { text: 'b', tone: 'noticeText' }] }]), [['a', 'notice', 'notice', 'noticeText']]);
    assert.deepEqual(sunk([{ fill: 'action', col: [{ col: [{ icon: 'check' }] }] }]), [['check', 'primary', 'action', 'onAction']], 'words without a colour have one all the same');
    assert.deepEqual(sunk([{ text: 'a', tone: 'onAction', fill: 'action' }, { text: 'b', tone: 'onAction' }]), [['b', 'onAction', 'base', 'primary']]);
    assert.deepEqual(sunk([{ each: 'list', show: { fill: 'strong', col: [{ text: '{t}', tone: 'secondary' }] } }]), [['{t}', 'secondary', 'strong', 'onAction']]);
    // a button, a tag and an input bring a ground of their own; a meter has no words
    assert.deepEqual(sunk([{ fill: 'action', row: [{ button: 'x' }, { tag: 'y' }, { id: 'n', input: 'z', value: '{n}' }, { meter: [['n', 'action']] }] }]), []);
    assert.deepEqual(sunk([], { foot: { text: 'foot', tone: 'base' }, over: [{ if: { n: 1 }, fill: 'surface', col: [{ text: 'window', tone: 'raised' }] }] }), [['foot', 'base', 'base', 'primary'], ['window', 'raised', 'surface', 'primary']]);
  });

  test('on a picture nobody can say what lies under a pin — unless it brings a ground', () => {
    const pins: Part[] = [{ at: [1, 1], text: 'a', tone: 'base' }, { at: [2, 2], fill: 'surface', row: [{ text: 'b', tone: 'base' }] }];
    assert.deepEqual(sunk([{ image: 'map', pins }]), [['b', 'base', 'surface', 'primary']]);
  });

  test('the same colours on the same ground are told once a screen, with the first of the words', () => {
    assert.deepEqual(sunk(['a', 'b', 'c', 'd', 'e', 'a', 'x'.repeat(60)].map((text): Part => ({ text, tone: 'notice' }))), [['a · b · c · +3', 'notice', 'base', 'primary']]);
  });

  test('nothing of the samples and the guides sinks', () => {
    for (const doc of [...SAMPLES.map((n) => sample(n).scenario), ...Object.values(GUIDES).flatMap((g) => examples(g.app))]) assert.deepEqual(E.check(doc).warn.filter((w) => w.note[0] === 'hardToRead'), [], doc.title);
  });

  const [a, b, c] = ['a', 'b', 'c'].map((x) => `img_${x.repeat(24)}`);

  test('the pictures of the hub that it shows, with the place where each is written — also those a value can hold', () => {
    const doc = app(
      [
        { image: a },
        { image: '{pic}' },
        { image: 'plan {pic}' },
        { image: `${c}x` },
        { id: 'go', button: 'go', tap: [{ set: { pic: b, other: c } }, { wait: 1, do: [{ add: { list: { pic: c } } }, { set: { pic: '{other}' } }] }] },
        { each: 'list', show: { image: '{pic}' } },
      ],
      { pic: 'a plan', other: '', list: [{ pic: a }, { pic: '' }] },
    );
    assert.deepEqual(E.check(doc).pictures, [
      { at: 'screens.s.body.col[0].image', image: a },
      { at: 'data.list[0].pic', image: a },
      { at: 'screens.s.body.col[4].tap[0].set.pic', image: b },
      { at: 'screens.s.body.col[4].tap[1].do[0].add.list.pic', image: c },
    ]);
    assert.deepEqual(E.picturesIn(doc), E.check(doc).pictures);
    // everything else is a box, and that is told: a number that is a letter too long, and the value it starts with
    assert.deepEqual(warned(doc, 'onlyNamed'), [[`${c}x · a plan`]]);
    assert.deepEqual(E.check({ ...doc, title: 7 }).pictures.length, 4, 'a document that is refused says so as well');
    assert.deepEqual(warned(app([{ image: a }]), 'onlyNamed'), []);
  });
});

// ─── ⑧ ─────────────────────────────────────────────

describe('⑧ what the demo has passed by', () => {
  const passed = (doc: E.ScenarioDoc) => E.review(doc).warn.filter((w) => /^(?:never|passed)/.test(w.note[0])).map((w) => [w.at, ...w.note]);

  test('a web app: every part that can be pressed and never was, screen by screen — a repeated one counts once, the same name elsewhere for itself', () => {
    const tap = [{ toast: 'x' }];
    const doc: AppDoc = {
      kind: 'app',
      title: 'a',
      data: { l: [{ n: 1 }, { n: 2 }], open: false },
      start: 'one',
      screens: [
        { id: 'one', body: { col: [{ id: 'next', button: 'next', tap: [{ go: 'two' }] }, { each: 'l', show: { id: 'card', button: '{n}', tap } }, { image: 'map', pins: [{ at: [1, 1], id: 'pin', gap: 5, tap }, { at: [2, 2], id: 'pin-b', gap: 5, tap }] }, { text: 'not a button' }] }, over: [{ if: { open: true }, id: 'window', button: 'ok', tap }] },
        { id: 'two', body: { id: 'next', button: 'next', tap: [{ go: 'one' }] }, foot: { id: 'foot', button: 'foot', tap } },
      ],
      demo: ['tap card-2', 'tap pin', 'tap next'],
    };
    assert.deepEqual(passed(doc), [['one', 'neverPressed', 'pin-b · window'], ['two', 'neverPressed', 'next · foot']]);
    assert.deepEqual(passed({ ...doc, demo: ['tap card-2', 'tap nothing'] }), [], 'a demo that stopped has not come to the end');
    assert.deepEqual(passed({ ...doc, demo: [] }), [], 'without a demo that is what is said');
  });

  test('a game: what a rule waits for, scene by scene, and what the hero can use', () => {
    const doc = guideGame();
    assert.deepEqual(passed(doc), []);
    doc.scenes[0].things?.push({ cast: 'lamp', id: 'post', at: [2, 5] });
    doc.scenes[0].rules?.push({ on: 'touch post', do: [] }, { on: 'touch post', if: { shell: 1 }, do: [] });
    doc.use = [{ id: 'a', label: 'a', do: [] }, { id: 'b', label: 'b', do: [] }];
    doc.demo = ['use b', ...(doc.demo ?? [])];
    assert.deepEqual(passed(doc), [['field', 'neverTouched', 'post'], ['use', 'neverUsed', 'a']]);
  });

  test('thirty names are written out, and the others are counted', () => {
    const screen = (id: string, n: number): E.Screen => ({ id, body: { col: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, button: 'x', tap: [{ go: 'b' }] })) } });
    const doc: AppDoc = { kind: 'app', title: 'a', start: 'a', screens: [screen('a', 21), screen('b', 40), screen('c', 5)], demo: ['tap a0'] };
    const all = passed(doc);
    assert.deepEqual(all.map((w) => [w[0], w[1], String(w[2]).split(' · ').length]), [['a', 'neverPressed', 20], ['b', 'neverPressed', 10], ['demo', 'passedMore', 1]]);
    assert.equal(all[2][2], 35);
    assert.deepEqual(E.review(doc).demo && 'pressed' in (E.review(doc).demo as object), false, 'it is not part of what is stored of a demo');
  });
});
