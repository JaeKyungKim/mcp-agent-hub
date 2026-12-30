// What an agent reads before it writes a scenario — the English translation of ./guide-ko.ts, for hubs that answer in English. The examples are the
// same scenarios with other words in them (test/scenario-guide.test.ts compares the two, and plays this one as well).
import { APP_SECS, MOST, MOST_SECS, MOST_WAITS } from './engine';

export const GAME_GUIDE_EN = `# How to write a game scenario
Write a 2D game seen from above as JSON. No code. Every place is a cell [x, y], and [0, 0] is the top left. One cell is 16×16 points.

{
  "kind": "game", "title": "Lighting the lighthouse", "about": "Trade a shell for a sword, beat the sand crab and light the lighthouse",
  "size": [10, 7],                          // cells across and down, from 8×6 to ${MOST.across}×${MOST.down}, the same for every scene
  "tiles": { ".": "grass", "#": "tree", "L": "gate_shut", "D": "gate" },   // letter on the maps → name of an object
  "solid": "#L",                            // the letters nobody can walk through
  "names": { "sword": "wooden sword", "shell": "shell", "key": "key", "crab": "sand crab" },   // what the screen calls them (things carried · cast · enemies)
  "cast": {
    "hero":  { "look": "hero", "hearts": 3, "speed": 4.5, "needs": "sword", "blade": "sword" },   // needs = must be carried to swing · blade = the object seen while swinging
    "keeper": { "look": "keeper", "solid": true },                                                // stands still
    "crab":  { "look": "crab", "role": "enemy", "hits": 1, "move": "wander", "speed": 1.5, "throws": "pebble", "every": 2.5, "shot": 4.5 },
    "shell": { "look": "shell" }, "key": { "look": "key" }, "lamp": { "look": "lamp_off", "solid": true }
  },
  "has": { "sword": false, "shell": 0, "key": 0 },   // what the hero carries at the start (there or not, or how many)
  "start": { "scene": "field", "at": [4, 4] },
  "scenes": [
    { "id": "field", "name": "Field", "about": "The keeper is looking for a shell",
      "map": ["####L#####", "#........#", "#........#", "#.........", "#........#", "#........#", "##########"],   // as many rows as size says · one letter for each cell across
      "doors": [ { "at": [4, 0], "to": "tower", "arrive": [4, 5], "needs": { "key": 1 }, "as": "D" } ],          // a locked door: the letter of its cell has to be in solid, and turns into as when the key is used
      "sides": { "east": "beach" },         // walking out through an open cell on that edge leads to the same row on the opposite edge of the next scene. That cell has to be open too
      "things": [ { "cast": "keeper", "id": "keeper", "at": [2, 2] }, { "cast": "shell", "id": "shell", "at": [7, 4] } ],
      "rules": [
        { "on": "touch shell", "do": [ { "give": "shell" }, { "remove": "shell" } ] },
        { "on": "touch keeper", "once": false, "if": { "sword": false, "shell": 0 }, "do": [ { "say": "Bring me a shell and I will give you a sword.", "by": "keeper" } ] },
        { "on": "touch keeper", "if": { "shell": ">=1" }, "do": [ { "take": "shell" }, { "give": "sword" }, { "say": "Thank you. Take this sword.", "by": "keeper" } ] }
      ] },
    { "id": "beach", "name": "Beach", "about": "A sand crab guards the key",
      "map": ["##########", "#........#", "#........#", ".........#", "#........#", "#........#", "##########"],
      "sides": { "west": "field" },
      "things": [ { "cast": "crab", "id": "crab-1", "at": [6, 2] } ],
      "rules": [
        { "on": "clear", "do": [ { "put": { "cast": "key", "id": "key", "at": [5, 4] } } ] },
        { "on": "touch key", "do": [ { "give": "key" }, { "remove": "key" } ] }
      ] },
    { "id": "tower", "name": "Lighthouse", "about": "The lamp is out",
      "map": ["##########", "#........#", "#........#", "#........#", "#........#", "#........#", "####D#####"],
      "doors": [ { "at": [4, 6], "to": "field", "arrive": [4, 1] } ],
      "things": [ { "cast": "lamp", "id": "lamp", "at": [4, 2] } ],
      "rules": [ { "on": "touch lamp", "do": [ { "look": "lamp", "as": "lamp_on" }, { "say": "The lamp is burning." }, { "win": "The ships have found their way" } ] } ] }
  ],
  "goal": "Light the lighthouse",
  "demo": [ "touch shell", "touch keeper", "leave east", "fight", "touch key", "leave west", "door tower", "touch lamp" ]
}

- An enemy in cast: role is "enemy" · hits = how many hits it takes · move = wander · chase · pace · still · size 2 = 2×2 cells · flies true = passes over solid cells as well. throws = the object it throws · every = seconds between throws · shot = how fast it flies · spread 3 = three at once toward the hero. What is thrown vanishes at solid cells and passes over water (~) only. At most ${MOST.foes} enemies in one scene, counting those that rules put there.
- A door: arrive is the cell to stand on behind it · face is the way to look there (up · down · left · right).
- on: "enter" (coming into the scene) · "clear" (all enemies of the scene are beaten) · "touch <id>" (touching that thing — once each time the hero comes up to it; to touch it again, walk away and come back).
- if · unless: { "sword": true } when it is equal, { "key": ">=1" } to compare (>= · <= · > · <). With several, all have to hold. In an array, one is enough.
- The things a rule does go into do one by one: say (by is the cast who speaks) · give (count) · take (takes away what is carried · count) · heal (fills hearts · more adds to the most there can be) · open ([x, y], as a letter) · look (id, as the name of an object: only the drawing changes) · put ({cast, id, at}) · remove (id) · win ("last words"). There are also speed · strike · lose · wait · chance, in a section of their own below. Numbers go up to a billion.
- For something to pick up, write give and remove together in do. A story ends with win.

# The order in which rules happen
- When something happens, all rules of the scene are looked at in the order they are written. Their conditions are judged by what the hero carries at that moment. What one rule gives is seen from the next event on. That is why the two keeper rules above never happen at once.
- do goes in the order it is written. After a say, the rest waits until the person has read on.
- A rule happens once. A rule that was passed over because its condition did not hold has not been used up. Write "once": false to let it happen every time.
- What stays after leaving a scene: what is carried · removed · put · drawn differently · opened · beaten, and the rules that have happened. Enemies still standing begin again at their first place, and whatever was thrown is gone.

# Time, chance and using what is carried
This example is a whole game as well.

{
  "kind": "game", "title": "Before sunset", "about": "Trade berries for a charm and chase the wolf away",
  "size": [10, 7], "tiles": { ".": "grass", "#": "tree" }, "solid": "#", "names": { "berry": "berry", "charm": "charm", "wolf": "wolf" },
  "cast": { "hero": { "look": "hero" }, "wolf": { "look": "wolf", "role": "enemy", "hits": 2, "move": "still" }, "berry": { "look": "berry" }, "shrine": { "look": "shrine", "solid": true }, "nest": { "look": "nest" } },
  "has": { "berry": 1, "charm": false },
  "use": [                                  // what the hero uses with a button
    { "id": "eat", "label": "Eat a berry", "needs": { "berry": 1 }, "do": [ { "heal": 1 }, { "speed": 7 }, { "wait": 10, "do": [ { "speed": 4.5 } ] } ] },   // fast for 10 seconds
    { "id": "charm", "label": "Use the charm", "needs": { "charm": true }, "every": 2, "do": [ { "strike": 3 } ] } ],
  "start": { "scene": "wood", "at": [2, 3] },
  "scenes": [
    { "id": "wood", "name": "Wood", "map": ["##########", "#........#", "#........#", "#........#", "#........#", "#........#", "##########"],
      "things": [ { "cast": "nest", "at": [4, 0] }, { "cast": "berry", "id": "berry", "at": [3, 1] }, { "cast": "shrine", "id": "shrine", "at": [2, 5] }, { "cast": "wolf", "id": "wolf", "at": [5, 4] } ],
      "rules": [
        { "on": "enter", "do": [ { "wait": 90, "show": "Until sunset", "unless": { "charm": true }, "do": [ { "lose": "The sun has set" } ] } ] },          // a time limit: the charm lifts it
        { "on": "touch berry", "once": false, "do": [ { "give": "berry" }, { "remove": "berry" }, { "wait": 5, "do": [ { "put": { "cast": "berry", "id": "berry", "at": [3, 1] } } ] } ] },   // grows again after 5 seconds
        { "on": "touch shrine", "once": false, "if": { "berry": ">=1", "charm": false }, "do": [ { "take": "berry" },
          { "chance": 0.5, "do": [ { "give": "charm" }, { "look": "hero", "as": "hero_charm" } ], "else": [ { "say": "Nothing happens." } ] } ] },
        { "on": "clear", "do": [ { "win": "The wood is quiet" } ] } ] } ],
  "goal": "Chase the wolf away before sunset",
  "demo": [ "use eat", "touch berry", "miss", "touch shrine", "wait 5", "touch berry", "touch shrine", "use charm", "use charm" ]
}

- Something that comes later, or one way or the other, is written as one step with a do of its own. What is written behind it does not wait for it. Steps inside steps go ${MOST.nested} deep at most.
- wait: do happens after so many seconds (0.1 to 600). The clock stands still during speech and while the scene changes. With show, the seconds that are left are on the screen under these words. if · unless have to hold all the while: the moment they do not, nothing more comes of the wait. At most ${MOST_WAITS} things wait at once.
- A wait goes on when the scene is left. What belongs to a scene (open · look · put · remove) happens in the scene whose rule it is, the rest where the hero is.
- chance: how likely do is, between 0 and 1. When it fails, else happens (may be left out). When trying costs something, write take in front of it.
- use: at most ${MOST.uses}. needs works as for a door: a number is used up, true only has to be carried. every = seconds until it can be used again. Nothing that belongs to a scene can stand in it.
- The hero: look with "hero" as the id changes how the hero is drawn, speed how fast it walks. Both stay until the next change, in every scene. strike 3 = hits every enemy within 3 cells once. lose = the story ends badly.
- Things without a touch rule may stand on blocked cells, like the nest above: they are only there to be looked at.

# Demo
demo is what the hub plays through when the scenario is saved: door <scene> · leave <north|south|east|west> · touch <id> · fight (until all enemies are beaten) · use <id> (waits until it can be used) · wait <seconds> · miss. In a demo a chance always comes true; after miss the very next one does not. Write it from the beginning all the way to win. The same touch twice in a row touches only once. Something that was removed and is put there again needs a wait until then in front of its touch. To change three at a time, write count with take and give in the rule. A door can only be used in the scene it stands in. The whole demo may not take more than ${MOST_SECS / 60} minutes.

# Objects
Draw one for every name used in tiles · look, throws and blade of the cast · look in a rule or in use. The drawing is written in letters. "." is transparent. A map cell fills all of its 16×16. Whatever has not been uploaded yet is shown as a box with its name on it.
{ "name": "key", "label": "key", "how": "pixels", "palette": { "k": "#1a1b2e", "y": "#f9d24f" }, "fps": 6, "poses": { "idle": [ ["................", ... 16 rows of 16 letters] ] } }
The hero can have down · up · left · right in poses. Something of size 2 takes up 2×2 cells and is drawn with 32×32 (also when it is no enemy). What is thrown may be 8×8.
To use a PNG, write "how": "sheet", "image": "the number of the uploaded image", "cell": [16, 16], "poses": { "idle": [[0, 0]] }: which cells of it. Put several drawings on one picture.
One drawing, written in letters or a cell of a PNG, has at most ${MOST.points}×${MOST.points} points, and a pose at most ${MOST.frames} drawings. A drawing more than 16 points wide is fitted into the cells it takes up (one cell, or 2×2 with size 2), so it shows more detail than 16×16. What a 3D tool renders can be used as well: make it this small and upload it as a PNG with a transparent background.
A map cell with its ground painted in (a rock on grass, say) belongs on that ground only. On sand, a square of grass is left around the rock. On another ground, put an object with a transparent background into things, with "solid": true in its cast when nobody can walk through it.

Outside addresses are not possible anywhere. The hub finds all mistakes and answers where and why.

# Saving it in the hub
- Put the objects there first, with put_scenario_objects. All scenarios of the workspace share the names. What is there already can be used as it is; a different drawing gets the name of the story in front, so that the two do not collide: "lighthouse-key".
- Save the first version with create_scenario. When it is refused, put right what problems says and send it again. After saving, demo.stopped says where and why the demo stopped.
- One picture of the scenes comes with the answer, each the way it looks when one has just walked in. See whether the maps and the objects look the way they should, and put right what does not. After a change only the scenes come that look different from the version before. To see them again, call get_scenario with look: true.
- To change it, send update_scenario the base_version and only the scenes that changed. The earlier versions stay. A new version is drawn with the newest version of the objects, so when only an object changed, make a new version without scenes.
- Split a large story into several scenarios. One holds at most ${MOST.places} scenes and ${MOST.chars} characters. "series": { "name": "name of the story", "part": 2 } in each keeps them together in the list. Nothing the hero carries goes on to the next one.
- A person plays it on the dashboard, captures what should change and tells you a file number (f_...). Written in capture of get_scenario, it gives the picture, the scene and the state of that moment.
`;

export const APP_GUIDE_EN = `# How to write an app scenario
Write the screens of an app that can be clicked through as JSON. No code. There are no coordinates. Put rows (row) and columns (col) inside each other and the hub lays them out.

{
  "kind": "app", "title": "Taking bread orders", "about": "Fill the basket, write a note and order",
  "device": "hub",                          // hub = the hub draws its own frame around it (menu · top bar) · phone = a phone 390 wide · window = an empty window. The last two draw their own menus
  "workspace": "shop-app",
  "data": { "count": 0, "price": 0, "memo": "", "ask": false, "wait": 1,                    // the values that change. Every value that is used gets its first value here
            "orders": [ { "what": "2 salt rolls", "note": "One bag, please", "state": "Baking" } ] },   // a list to repeat
  "names": { "count": "In the basket", "price": "Total", "ask": { "name": "Question", "values": { "true": "open", "false": "closed" } } },   // what the status panel calls them. Only these are shown, in this order
  "badges": { "kanban": "wait" },           // the value on the badge of a menu — only in the frame of the hub · the names are those of tab below
  "start": "shop",
  "screens": [
    { "id": "shop", "tab": "kanban", "name": "Order", "about": "Fill the basket and write a note",   // tab = flow · kanban · scenarios · explorer · reports · files · guides · machines · tech · tools
      "body": { "col": [
        { "row": [ { "text": "Bread orders", "size": "xl", "bold": true, "tone": "strong" }, { "gap": 1, "grow": 1 }, { "text": "{price:,} won", "tone": "action", "size": "l" } ], "align": "middle" },
        { "row": [ { "text": "Salt roll 3,000 won", "grow": 1 }, { "text": "{count}" }, { "id": "plus", "button": "Add", "tap": [ { "add": { "count": 1, "price": 3000 } } ] } ], "align": "middle", "gap": 12 },
        { "id": "memo", "input": "Write a note", "value": "{memo}" },
        { "text": "{orders} orders so far", "tone": "muted", "size": "s" },
        { "each": "orders", "show": { "id": "order", "col": [ { "text": "{what}", "bold": true }, { "text": "{note}", "tone": "muted", "unless": { "note": "" } }, { "tag": "{state}" } ],
            "gap": 6, "pad": 16, "fill": "surface", "line": true, "round": 6, "tap": [ { "set": { "state": "Done" } } ] } }
      ], "gap": 14, "pad": 24 },
      "foot": { "row": [ { "id": "ask", "button": "Order", "look": "main", "grow": 1, "dim": { "count": 0 }, "tap": [ { "set": { "ask": true } } ] } ], "pad": 16 },   // a row that stays at the bottom of the screen
      "over": [ { "col": [                  // a window in front: it is open while its if holds, and nothing behind it can be pressed then
          { "text": "{count} salt rolls, {price:,} won", "bold": true },
          { "row": [ { "id": "no", "button": "Cancel", "tap": [ { "set": { "ask": false } } ] },
                     { "id": "yes", "button": "Order", "look": "main", "tap": [
                       { "add": { "orders": { "what": "{count} salt rolls", "note": "{memo}", "state": "Baking" }, "wait": 1 } },
                       { "set": { "ask": false, "count": 0, "price": 0, "memo": "" } }, { "toast": "Ordered" }, { "go": "done" } ] } ], "gap": 10 }
        ], "w": 460, "pad": 24, "gap": 16, "fill": "surface", "line": true, "round": 8, "if": { "ask": true } } ] },
    { "id": "done", "tab": "kanban", "name": "Ordered", "about": "The order has come in",
      "body": { "col": [ { "icon": "check" }, { "text": "We have your order", "size": "l", "bold": true, "tone": "good" }, { "id": "back", "button": "Order more", "tap": [ { "go": "shop" } ] } ], "gap": 14, "pad": 24 } }
  ],
  "goal": { "orders": 2, "count": 0 },      // these values have to be there when the demo is over
  "demo": [ "tap plus", "tap plus", "type memo Two bags, please", "tap ask", "tap yes", "tap back", "tap order-2" ]
}

- A part is exactly one of these: text · button (look: main · plain · ghost) · tag (look: warn) · icon (a name = the menus · search · close · check) · input (its hint · id · value is "{name of a value}") · meter ([["name of a value", "colour"], ...]) · image (the number of an uploaded picture · alt) · gap (empty space) · row ([...]) · col ([...]) · each (the name of a list · show).
- Any part can have: id · tap · if · unless · w · h · grow (takes the space that is left) · pad (a number or [above and below, left and right]) · gap (between the parts) · fill · line (true or a colour) · round · align ("middle" · "fill") · stretch (true = as high as it can be).
- text: size s · m · l · xl · bold · tone · nowrap (stays on one line).
- Colours for words and icons (tone): strong · primary · secondary · muted · subtle · accent · good · action · noticeText (on notice) · onAction (on action). Colours for the ground (fill) and for lines (line): base · surface · raised · line · control · notice (a box with a warning) · noticeLine · action. Words in the colour of a ground sink into it and cannot be seen.
- For a screen of several columns, put col into row, and give the wide one grow: 1 and the narrow one w and stretch: true. Give that row align: "fill". On a narrow screen the hub puts them below each other by itself.
- {wait} in a text turns into the value it has now. {price:,} puts commas in, and a list turns into the number of its items.
- tap (what pressing does, in this order, one thing each): go (a screen) · set ({values}) · add ({value: a number to add}) · toast ("a message"), and wait · chance from the section below. With tap, write an id too. "{memo}" in set copies that value.
- Lists: each goes inside a row or a col, and show is drawn once for every item. {what} inside show is the value of that item, and set and add change that item as well. To press it, its number goes behind the name: order-1 · order-2. To add an item, write { "name of the list": { ... } } in add; it goes to the end.
- if · unless · dim: { "open": true } when it is equal, { "wait": ">=1" } to compare. With several, all have to hold. In an array, one is enough: "dim": [ { "who": "" }, { "day": "" } ] is faint as long as one of the two is empty.
- dim is only for a part with tap or input. While it holds, the part is faint and cannot be pressed or typed into. What can never be pressed, like a seat that is taken, gets tap and dim together. To hide it, use if.
- What a person types into an input goes into the value of value. An input may not ask for a password or a verification code.
- demo is what the hub presses when the scenario is saved: "tap <id>" · "tap <id of an image> <across> <down>" · "type <id> <text>" · "wait <seconds>" · "miss". Time goes by only with wait. A chance always comes true; after miss the very next one does not. A menu is nav-<tab>, and can be pressed only when there is a screen for that tab. Only what is on the screen at that moment and not faint can be pressed. At most ${Math.floor(MOST_SECS / APP_SECS)} lines, and with every wait no more than ${MOST_SECS / 60} minutes.
- Links and outside addresses are not possible, not even as text. The hub finds all mistakes and answers where and why.

# Time, chance and places on a picture
This example is a whole web app as well.

{
  "kind": "app", "title": "Sending a robot", "about": "Pick a place on the map and send the robot there",
  "data": { "x": 20, "y": 75, "goalX": 50, "goalY": 50, "state": "waiting", "plan": "", "fee": 0, "boxes": "", "sum": 0,
            "stops": [ { "name": "Store", "sx": 20, "sy": 75 }, { "name": "Gate", "sx": 80, "sy": 20 } ] },
  "names": { "state": "Robot", "sum": "Paid" },
  "start": "map",
  "screens": [
    { "id": "map", "name": "Map", "body": { "col": [
        { "id": "floor", "image": "Ground floor", "alt": "Map of the ground floor", "w": 480, "h": 300,      // the number of an uploaded picture (img_...) shows that picture
          "tap": [ { "set": { "goalX": "{@x}", "goalY": "{@y}" } } ],                     // where the picture was pressed
          "pins": [                                                                        // what is put on top of it
            { "each": "stops", "show": { "at": [ "{sx}", "{sy}" ], "id": "stop", "tag": "{name}", "tap": [ { "set": { "goalX": "{sx}", "goalY": "{sy}" } } ] } },
            { "at": [ "{goalX}", "{goalY}" ], "icon": "close", "tone": "action" },
            { "at": [ "{x}", "{y}" ], "glide": 2, "tag": "Robot", "look": "warn" } ] },      // slides to its new place within 2 seconds
        { "row": [
            { "id": "slow", "button": "Normal 1,000", "picked": { "plan": "slow" }, "tap": [ { "set": { "plan": "slow", "fee": 1000 } } ] },      // shown as chosen while picked holds
            { "id": "fast", "button": "Fast 1,500", "picked": { "plan": "fast" }, "tap": [ { "set": { "plan": "fast", "fee": 1500 } } ] },
            { "id": "boxes", "input": "How many boxes", "value": "{boxes}", "number": true } ], "gap": 8, "align": "middle" },                    // takes nothing but a number
        { "id": "go", "button": "Send", "look": "main", "dim": [ { "plan": "" }, { "boxes": "" }, { "state": "on its way" } ], "tap": [
            { "set": { "x": "{goalX}", "y": "{goalY}", "state": "on its way" } },
            { "add": { "sum": "{fee}*{boxes}" } },                                          // multiplied, then added
            { "wait": 2, "do": [ { "chance": 0.8, "do": [ { "set": { "state": "arrived" } }, { "toast": "The robot has arrived" } ], "else": [ { "set": { "state": "the way is blocked" } } ] } ] } ] },
        { "text": "{state} · {sum:,} paid" }
      ], "gap": 14, "pad": 24 } } ],
  "goal": { "state": "arrived", "sum": 6000 },
  "demo": [ "tap floor 60 40", "tap fast", "type boxes 2", "miss", "tap go", "wait 2", "tap stop-2", "tap go", "wait 2" ]
}

- image: the number of a picture uploaded to the hub (it begins with img_) shows that picture, any other text a box with that name on it. With w alone the height follows the picture. Only in the tap of an image there are {@x} and {@y}: 0 at the top left, 100 at the bottom right.
- pins are ordinary parts on top of an image. at = where the middle of the part goes ([across, down], each a number from 0 to 100 or "{name}"). glide = seconds to its new place (0.1 to 60). The later ones lie over the earlier. An empty space with a tap makes a region of the picture that can be pressed: { "at": [30, 40], "gap": 0, "w": 90, "h": 60, "id": "room", "tap": [ ... ] }.
- wait and chance are written as one step with a do of its own. What is written behind it does not wait for it. A wait takes 0.1 to 600 seconds · if · unless have to hold all the while · it goes on when the screen changes · at most ${MOST_WAITS} at once. chance is between 0 and 1; when it fails, else happens (may be left out). Steps inside steps go ${MOST.nested} deep at most.
- A text in add is worked out first: up to four "{name}" and numbers joined with *, and - in front to take away: "-{price}*{count}". A product has at most two decimals, and what cannot be read as a number counts as 0. set works nothing out: it keeps the text as it is written.

# Saving it in the hub
- Save the first version with create_scenario. When it is refused, put right what problems says and send it again. After saving, demo.stopped says where and why the demo stopped.
- The words and the things to press on each screen come with the answer. [Order → yes] can be pressed with tap yes, a ~ in front means that it is faint now and a * that it is shown as chosen. When the demo stopped, the screen at that moment comes first. After a change only the screens come that look different from the version before. To see them again, call get_scenario with look: true.
- To change it, send update_scenario the base_version and only the screens that changed. The earlier versions stay.
- Split a large app into several scenarios. One holds at most ${MOST.places} screens and ${MOST.chars} characters. "series": { "name": "name of the app", "part": 2 } in each keeps them together in the list. No value goes on to the next one.
- A person clicks through it on the dashboard, captures what should change and tells you a file number (f_...). Written in capture of get_scenario, it gives the picture, the screen and the values of that moment, with what the person typed.
`;
