// What an agent reads before it writes a scenario — the Korean original. The examples are whole scenarios: the test takes them out of the text,
// reviews them and plays them, and it looks for every word the checker knows (test/scenario-guide.test.ts).
import { APP_SECS, MOST, MOST_SECS, MOST_WAITS } from './engine';

export const GAME_GUIDE_KO = `# 게임 시나리오 쓰는 법
위에서 내려다보는 2D 게임을 JSON 자료로 적는다. 코드는 넣지 않는다. 자리는 모두 [x, y] 칸 번호이고 왼쪽 위가 [0, 0] 이다. 칸 하나는 16×16 점이다.

{
  "kind": "game", "title": "등대에 불 켜기", "about": "조개를 검과 바꾸고 모래게를 물리쳐 등대에 불을 켠다",
  "size": [10, 7],                          // 장면의 가로 · 세로 칸 수. 8×6 에서 ${MOST.across}×${MOST.down} 까지 · 모든 장면이 같다
  "tiles": { ".": "grass", "#": "tree", "L": "gate_shut", "D": "gate" },   // 지도에 쓰는 글자 → 오브젝트 이름
  "solid": "#L",                            // 지나갈 수 없는 글자들
  "names": { "sword": "나무 검", "shell": "조개", "key": "열쇠", "crab": "모래게" },   // 화면에 보일 말(가진 것 · 등장인물 · 적)
  "cast": {
    "hero":  { "look": "hero", "hearts": 3, "speed": 4.5, "needs": "sword", "blade": "sword" },   // needs = 이것을 가져야 휘두른다 · blade = 휘두를 때 보이는 오브젝트
    "keeper": { "look": "keeper", "solid": true },                                                // 가만히 있는 것
    "crab":  { "look": "crab", "role": "enemy", "hits": 1, "move": "wander", "speed": 1.5, "throws": "pebble", "every": 2.5, "shot": 4.5 },
    "shell": { "look": "shell" }, "key": { "look": "key" }, "lamp": { "look": "lamp_off", "solid": true }
  },
  "has": { "sword": false, "shell": 0, "key": 0 },   // 가진 것의 처음 값(있다 · 없다 또는 개수)
  "start": { "scene": "field", "at": [4, 4] },
  "scenes": [
    { "id": "field", "name": "들판", "about": "등대지기가 조개를 찾는다",
      "map": ["####L#####", "#........#", "#........#", "#.........", "#........#", "#........#", "##########"],   // size 의 세로 줄 수 · 한 줄은 가로 글자 수
      "doors": [ { "at": [4, 0], "to": "tower", "arrive": [4, 5], "needs": { "key": 1 }, "as": "D" } ],          // 잠긴 문: 그 칸 글자는 solid 여야 하고, 열쇠를 쓰면 as 글자로 바뀐다
      "sides": { "east": "beach" },         // 그 쪽 끝의 빈 칸으로 걸어 나가면 다음 장면의 반대쪽 같은 줄로 들어간다. 그 칸도 비어 있어야 한다
      "things": [ { "cast": "keeper", "id": "keeper", "at": [2, 2] }, { "cast": "shell", "id": "shell", "at": [7, 4] } ],
      "rules": [
        { "on": "touch shell", "do": [ { "give": "shell" }, { "remove": "shell" } ] },
        { "on": "touch keeper", "once": false, "if": { "sword": false, "shell": 0 }, "do": [ { "say": "조개를 하나 가져오면 검을 주마.", "by": "keeper" } ] },
        { "on": "touch keeper", "if": { "shell": ">=1" }, "do": [ { "take": "shell" }, { "give": "sword" }, { "say": "고맙구나. 이 검을 가져가거라.", "by": "keeper" } ] }
      ] },
    { "id": "beach", "name": "바닷가", "about": "모래게가 열쇠를 지킨다",
      "map": ["##########", "#........#", "#........#", ".........#", "#........#", "#........#", "##########"],
      "sides": { "west": "field" },
      "things": [ { "cast": "crab", "id": "crab-1", "at": [6, 2] } ],
      "rules": [
        { "on": "clear", "do": [ { "put": { "cast": "key", "id": "key", "at": [5, 4] } } ] },
        { "on": "touch key", "do": [ { "give": "key" }, { "remove": "key" } ] }
      ] },
    { "id": "tower", "name": "등대", "about": "꺼진 등이 있다",
      "map": ["##########", "#........#", "#........#", "#........#", "#........#", "#........#", "####D#####"],
      "doors": [ { "at": [4, 6], "to": "field", "arrive": [4, 1] } ],
      "things": [ { "cast": "lamp", "id": "lamp", "at": [4, 2] } ],
      "rules": [ { "on": "touch lamp", "do": [ { "look": "lamp", "as": "lamp_on" }, { "say": "등에 불이 켜졌다." }, { "win": "배들이 길을 찾았다" } ] } ] }
  ],
  "goal": "등대에 불을 켠다",
  "demo": [ "touch shell", "touch keeper", "leave east", "fight", "touch key", "leave west", "door tower", "touch lamp" ]
}

- cast 의 적: role 은 "enemy" · hits = 몇 번 맞으면 쓰러지나 · move = wander · chase · pace · still · size 2 = 2×2 칸 · flies true = 막힌 칸 위도 지난다. throws = 던지는 오브젝트 · every = 몇 초마다 · shot = 날아가는 빠르기 · spread 3 = 주인공 쪽으로 세 갈래. 던진 것은 막힌 칸에서 사라지고 물(~)만 넘어간다. 한 장면의 적은 ${MOST.foes}까지다(규칙으로 나타나는 적까지).
- 문: arrive 는 들어가서 설 칸 · face 는 그때 보는 쪽(up · down · left · right).
- on: "enter"(장면에 들어올 때) · "clear"(그 장면의 적이 모두 쓰러질 때) · "touch <id>"(그것에 닿을 때 — 한 번 다가서면 한 번이다. 떨어졌다가 다시 가야 또 닿는다).
- if · unless: { "sword": true } 는 같을 때, { "key": ">=1" } 은 견줄 때(>= · <= · > · <). 여럿이면 모두 맞아야 한다. 배열로 적으면 하나만 맞아도 된다.
- do 의 일은 한 칸에 하나씩 적는다: say(by 는 말하는 cast) · give(count) · take(가진 것을 줄인다 · count) · heal(하트를 채운다 · more 는 최대 하트를 늘림) · open([x, y], as 글자) · look(id, as 오브젝트 이름 — 그림만 바꾼다) · put({cast, id, at}) · remove(id) · win("끝 글"). 아래 절의 speed · strike · lose · wait · chance 도 있다. 개수는 10억까지다.
- 줍는 것은 do 에 give 와 remove 를 함께 적는다. 이야기는 win 으로 끝낸다.

# 규칙이 일어나는 차례
- 일이 하나 일어나면 그 장면의 rules 를 적은 차례대로 모두 본다. 조건은 그 일이 일어난 순간에 가진 것으로 따진다. 앞 규칙이 준 것은 다음 일부터 보인다. 그래서 위의 keeper 규칙 둘은 한꺼번에 일어나지 않는다.
- do 는 적은 차례대로 한다. say 가 나오면 사람이 넘길 때까지 나머지가 기다린다.
- 규칙은 한 번만 일어난다. 조건이 안 맞아 지나간 것은 한 번으로 치지 않는다. 할 때마다 일어나게 하려면 "once": false 를 적는다.
- 나갔다 와도 남는 것: 가진 것 · 없앤 것 · 놓은 것 · 바꾼 그림 · 연 칸 · 쓰러뜨린 적 · 이미 일어난 규칙. 아직 서 있는 적은 처음 자리에서 다시 시작하고, 던진 것은 사라진다.

# 시간 · 확률 · 가진 것 쓰기
이 보기도 그대로 저장되는 게임이다.

{
  "kind": "game", "title": "해 지기 전에", "about": "산딸기를 바쳐 부적을 얻고 늑대를 쫓는다",
  "size": [10, 7], "tiles": { ".": "grass", "#": "tree" }, "solid": "#", "names": { "berry": "산딸기", "charm": "부적", "wolf": "늑대" },
  "cast": { "hero": { "look": "hero" }, "wolf": { "look": "wolf", "role": "enemy", "hits": 2, "move": "still" }, "berry": { "look": "berry" }, "shrine": { "look": "shrine", "solid": true }, "nest": { "look": "nest" } },
  "has": { "berry": 1, "charm": false },
  "use": [                                  // 주인공이 단추로 쓰는 것
    { "id": "eat", "label": "산딸기 먹기", "needs": { "berry": 1 }, "do": [ { "heal": 1 }, { "speed": 7 }, { "wait": 10, "do": [ { "speed": 4.5 } ] } ] },   // 10초 동안만 빠르다
    { "id": "charm", "label": "부적 쓰기", "needs": { "charm": true }, "every": 2, "do": [ { "strike": 3 } ] } ],
  "start": { "scene": "wood", "at": [2, 3] },
  "scenes": [
    { "id": "wood", "name": "숲", "map": ["##########", "#........#", "#........#", "#........#", "#........#", "#........#", "##########"],
      "things": [ { "cast": "nest", "at": [4, 0] }, { "cast": "berry", "id": "berry", "at": [3, 1] }, { "cast": "shrine", "id": "shrine", "at": [2, 5] }, { "cast": "wolf", "id": "wolf", "at": [5, 4] } ],
      "rules": [
        { "on": "enter", "do": [ { "wait": 90, "show": "해 지기까지", "unless": { "charm": true }, "do": [ { "lose": "해가 졌다" } ] } ] },          // 제한 시간: 부적을 얻으면 풀린다
        { "on": "touch berry", "once": false, "do": [ { "give": "berry" }, { "remove": "berry" }, { "wait": 5, "do": [ { "put": { "cast": "berry", "id": "berry", "at": [3, 1] } } ] } ] },   // 5초 뒤 다시 열린다
        { "on": "touch shrine", "once": false, "if": { "berry": ">=1", "charm": false }, "do": [ { "take": "berry" },
          { "chance": 0.5, "do": [ { "give": "charm" }, { "look": "hero", "as": "hero_charm" } ], "else": [ { "say": "아무 일도 없다." } ] } ] },
        { "on": "clear", "do": [ { "win": "숲이 조용해졌다" } ] } ] } ],
  "goal": "해 지기 전에 늑대를 쫓는다",
  "demo": [ "use eat", "touch berry", "miss", "touch shrine", "wait 5", "touch berry", "touch shrine", "use charm", "use charm" ]
}

- 나중에 하거나 갈라지는 일은 자기 do 를 가진 일 하나로 적는다. 그 뒤에 적은 일은 기다리지 않고 바로 한다. 일 안에 일은 ${MOST.nested}겹까지 적는다.
- wait: 몇 초(0.1 ~ 600) 뒤에 do 를 한다. 말이 떠 있거나 장면이 바뀌는 동안에는 시계가 멈춘다. show 를 적으면 남은 초가 그 글과 함께 보인다. if · unless 는 기다리는 내내 맞아야 하고, 어긋나는 순간 그 기다림은 사라진다. 한꺼번에 ${MOST_WAITS}개까지 기다린다.
- 장면을 떠나도 기다림은 이어진다. 장면에 매인 일(open · look · put · remove)은 그 규칙이 적힌 장면에, 나머지는 주인공이 있는 곳에 일어난다.
- chance: do 가 일어날 확률(0 과 1 사이). 빗나가면 else 를 한다(없어도 된다). 무엇을 쓰고 해 보는 일이면 take 를 그 앞에 적는다.
- use: ${MOST.uses}개까지. needs 는 문과 같다: 수는 쓴 만큼 줄고 true 는 가지고만 있으면 된다. every = 다시 쓰기까지의 초. 장면에 매인 일은 쓸 수 없다.
- 주인공: look 의 id 로 "hero" 를 적으면 주인공의 그림이, speed 를 적으면 빠르기가 바뀐다. 둘 다 다음에 바꿀 때까지 장면이 바뀌어도 남는다. strike 3 = 둘레 3칸 안의 적을 한 번씩 때린다. lose = 진 끝.
- touch 규칙이 없는 things 는 막힌 칸 위에도 놓을 수 있다. 위의 nest 같은 장식이다.

# 시연
demo 는 허브가 저장할 때 그대로 해 보는 순서다: door <장면> · leave <north|south|east|west> · touch <id> · fight(적을 모두 쓰러뜨릴 때까지) · use <id>(쓸 수 있을 때까지 기다렸다가 쓴다) · wait <초> · miss. 시연에서 chance 는 늘 맞고, miss 를 적으면 바로 다음 하나가 빗나간다. 처음부터 win 까지 이어지게 적는다. 같은 touch 를 바로 이어 적어도 한 번만 닿는다. 없앴다가 다시 놓는 것은 그때까지 wait 를 적은 뒤에 touch 한다. 셋을 한꺼번에 바꿀 때는 규칙의 take 와 give 에 count 를 적는다. 문은 그 문이 있는 장면에서만 쓸 수 있다. 처음부터 끝까지 ${MOST_SECS / 60}분을 넘을 수 없다.

# 오브젝트
tiles · cast 의 look · throws · blade 와 규칙 · use 의 look 에 쓴 이름마다 하나씩 그린다. 그림은 글자로 적는다. "." 은 투명이다. 지도 칸으로 쓰는 것은 16×16 을 모두 채운다. 아직 올리지 않은 것은 이름표를 단 네모로 보인다.
{ "name": "key", "label": "열쇠", "how": "pixels", "palette": { "k": "#1a1b2e", "y": "#f9d24f" }, "fps": 6, "poses": { "idle": [ ["................", ... 16줄, 한 줄 16글자] ] } }
주인공은 poses 에 down · up · left · right 를 둘 수 있다. size 2 인 것은 2×2 칸을 차지하고 32×32 로 그린다(적이 아니어도 된다). 던지는 것은 8×8 도 된다.
PNG 로 올릴 때는 "how": "sheet", "image": "올린 이미지의 번호", "cell": [16, 16], "poses": { "idle": [[0, 0]] } 처럼 몇째 칸인지 적는다. 여러 그림을 한 장에 모은다.
그림 하나는 글자로 적은 것이든 PNG 의 칸이든 ${MOST.points}×${MOST.points} 점까지, 자세마다 ${MOST.frames}장까지다. 가로가 16점보다 큰 그림은 그것이 차지하는 칸(한 칸, size 2 면 2×2 칸)에 맞춰 그려지므로 16×16 보다 자세히 보인다. 3D 도구에서 뽑은 그림도 이 크기로 줄여 배경이 투명한 PNG 로 올리면 쓸 수 있다.
바닥까지 칠한 지도 칸(풀밭 위의 바위 같은 것)은 그 바닥에서만 쓴다. 모래밭에 놓으면 바위 둘레에 풀색 네모가 남는다. 다른 바닥에는 배경이 투명한 오브젝트를 things 로 놓고, 지나갈 수 없는 것이면 cast 에 "solid": true 를 적는다.

바깥 주소는 어디에도 넣을 수 없다. 허브는 틀린 곳을 모두 찾아 어디가 왜 틀렸는지 답한다.

# 허브에 저장하기
- 오브젝트부터 put_scenario_objects 로 올린다. 이름은 워크스페이스의 모든 시나리오가 함께 쓴다. 이미 있는 것은 그대로 쓸 수 있고, 다른 그림이면 이야기 이름을 앞에 붙여 겹치지 않게 한다: "lighthouse-key".
- create_scenario 로 첫 판을 저장한다. 거절되면 problems 에 적힌 곳을 고쳐 다시 보낸다. 저장된 뒤의 demo.stopped 는 시연이 어디서 왜 멈췄는지다.
- 저장하면 장면 그림 한 장이 함께 온다. 장면마다 막 들어섰을 때의 모습이다. 지도와 오브젝트가 뜻대로 보이는지 보고 어긋난 곳을 고친다. 고친 뒤에는 앞 판과 다르게 보이는 장면만 온다. 다시 보려면 get_scenario 에 look: true 를 적는다.
- 고칠 때는 update_scenario 에 base_version 과 고친 장면만 보낸다. 앞 판은 그대로 남는다. 새 판은 오브젝트의 가장 새 판으로 그리므로, 오브젝트만 고쳤으면 장면 없이 새 판을 낸다.
- 큰 이야기는 여러 편으로 나눈다. 한 편은 장면 ${MOST.places}개, 자료 ${MOST.chars}자까지다. 편마다 "series": { "name": "이야기 이름", "part": 2 } 를 적으면 목록에서 한 묶음이 된다. 가진 것은 다음 편으로 이어지지 않는다.
- 사람은 대시보드에서 실행해 보다가 고칠 곳을 캡처하고 파일 번호(f_...)를 알려 준다. get_scenario 의 capture 에 그 번호를 적으면 그때의 그림과 장면, 상태가 온다.
`;

export const APP_GUIDE_KO = `# 웹앱 시나리오 쓰는 법
눌러 볼 수 있는 앱 화면을 JSON 자료로 적는다. 코드는 넣지 않는다. 자리(좌표)는 적지 않는다. 줄(row)과 칸(col)을 겹쳐 놓으면 허브가 배치한다.

{
  "kind": "app", "title": "빵 주문 받기", "about": "빵을 담고 메모를 적어 주문한다",
  "device": "hub",                          // hub = 이 허브의 틀(메뉴 · 위 막대)을 허브가 그린다 · phone = 폭 390 폰 화면 · window = 틀 없는 빈 창. 뒤의 둘은 메뉴도 직접 그린다
  "workspace": "shop-app",
  "data": { "count": 0, "price": 0, "memo": "", "ask": false, "wait": 1,                    // 바뀌는 값. 쓰는 값은 모두 여기에 처음 값을 적는다
            "orders": [ { "what": "소금빵 2개", "note": "봉투는 하나로", "state": "준비 중" } ] },   // 되풀이할 목록
  "names": { "count": "담은 빵", "price": "합계", "ask": { "name": "확인 창", "values": { "true": "열림", "false": "닫힘" } } },   // 상태 칸에 보일 이름. 적은 것만 이 차례로 보인다
  "badges": { "kanban": "wait" },           // 메뉴 배지에 보일 값 — hub 틀에서만 · 이름은 아래 tab 의 것
  "start": "shop",
  "screens": [
    { "id": "shop", "tab": "kanban", "name": "주문", "about": "빵을 담고 메모를 적는다",   // tab = flow · kanban · scenarios · explorer · reports · files · guides · machines · tech · tools
      "body": { "col": [
        { "row": [ { "text": "빵 주문", "size": "xl", "bold": true, "tone": "strong" }, { "gap": 1, "grow": 1 }, { "text": "{price:,}원", "tone": "action", "size": "l" } ], "align": "middle" },
        { "row": [ { "text": "소금빵 3,000원", "grow": 1 }, { "text": "{count}개" }, { "id": "plus", "button": "담기", "tap": [ { "add": { "count": 1, "price": 3000 } } ] } ], "align": "middle", "gap": 12 },
        { "id": "memo", "input": "메모를 적어 주세요", "value": "{memo}" },
        { "text": "지난 주문 {orders}건", "tone": "muted", "size": "s" },
        { "each": "orders", "show": { "id": "order", "col": [ { "text": "{what}", "bold": true }, { "text": "{note}", "tone": "muted", "unless": { "note": "" } }, { "tag": "{state}" } ],
            "gap": 6, "pad": 16, "fill": "surface", "line": true, "round": 6, "tap": [ { "set": { "state": "완료" } } ] } }
      ], "gap": 14, "pad": 24 },
      "foot": { "row": [ { "id": "ask", "button": "주문하기", "look": "main", "grow": 1, "dim": { "count": 0 }, "tap": [ { "set": { "ask": true } } ] } ], "pad": 16 },   // 화면 아래에 붙는 줄
      "over": [ { "col": [                  // 앞에 뜨는 창 — if 가 맞는 동안 떠 있고, 그동안 뒤의 것은 눌리지 않는다
          { "text": "소금빵 {count}개, {price:,}원입니다", "bold": true },
          { "row": [ { "id": "no", "button": "취소", "tap": [ { "set": { "ask": false } } ] },
                     { "id": "yes", "button": "주문", "look": "main", "tap": [
                       { "add": { "orders": { "what": "소금빵 {count}개", "note": "{memo}", "state": "준비 중" }, "wait": 1 } },
                       { "set": { "ask": false, "count": 0, "price": 0, "memo": "" } }, { "toast": "주문했습니다" }, { "go": "done" } ] } ], "gap": 10 }
        ], "w": 460, "pad": 24, "gap": 16, "fill": "surface", "line": true, "round": 8, "if": { "ask": true } } ] },
    { "id": "done", "tab": "kanban", "name": "주문 끝", "about": "주문이 들어갔다",
      "body": { "col": [ { "icon": "check" }, { "text": "주문을 받았습니다", "size": "l", "bold": true, "tone": "good" }, { "id": "back", "button": "더 주문하기", "tap": [ { "go": "shop" } ] } ], "gap": 14, "pad": 24 } }
  ],
  "goal": { "orders": 2, "count": 0 },      // 시연이 끝났을 때 이 값이어야 한다
  "demo": [ "tap plus", "tap plus", "type memo 봉투는 둘로 주세요", "tap ask", "tap yes", "tap back", "tap order-2" ]
}

- 부품 하나에는 이 가운데 하나만: text · button(look: main · plain · ghost) · tag(look: warn) · icon(이름 = 메뉴 이름 · search · close · check) · input(안내 글 · id · value 는 "{값 이름}") · meter([["값 이름", "색"], ...]) · image(올린 그림의 번호 · alt) · gap(빈 자리) · row([...]) · col([...]) · each(목록 이름 · show).
- 어느 부품에나: id · tap · if · unless · w · h · grow(남는 자리를 차지) · pad(숫자 또는 [위아래, 좌우]) · gap(사이) · fill · line(true 또는 색) · round · align("middle" · "fill") · stretch(true = 높이를 채움).
- text: size s · m · l · xl · bold · tone · nowrap(줄을 바꾸지 않음).
- 글과 아이콘의 색(tone): strong · primary · secondary · muted · subtle · accent · good · action · noticeText(notice 위에) · onAction(action 위에). 바탕의 색(fill)과 선의 색(line): base · surface · raised · line · control · notice(경고 상자) · noticeLine · action. 바탕의 색을 글에 쓰면 묻혀서 안 보인다.
- 여러 칸으로 나눈 화면은 row 안에 col 을 놓고, 넓은 쪽에 grow: 1 을, 좁은 쪽에 w 와 stretch: true 를 준다. 그 row 에는 align: "fill" 을 준다. 좁은 화면에서는 허브가 줄을 저절로 아래로 쌓는다.
- 글 속의 {wait} 는 지금 값으로 바뀐다. {price:,} 는 쉼표를 넣고, 목록은 건수로 바뀐다.
- tap(누르면 차례로 · 한 칸에 한 가지): go(화면) · set({값}) · add({값: 더할 수}) · toast("알림 글"), 그리고 아래 절의 wait · chance. tap 이 있으면 id 도 적는다. set 에 "{memo}" 를 적으면 그 값을 옮겨 담는다.
- 목록: each 는 row 나 col 안에 적고, show 를 한 건마다 그린다. show 안의 {what} 은 그 건의 값이고, set 과 add 도 그 건을 바꾼다. 누를 때의 이름은 몇째인지를 붙여 order-1 · order-2 다. 한 건 더하기는 add 에 { "목록 이름": { ... } } 로 적고 맨 뒤에 붙는다.
- if · unless · dim: { "open": true } 는 같을 때, { "wait": ">=1" } 은 견줄 때. 여럿이면 모두 맞아야 한다. 배열로 적으면 하나만 맞아도 된다: "dim": [ { "who": "" }, { "day": "" } ] 는 둘 중 하나라도 비었으면 흐리다.
- dim 은 tap 이나 input 이 있는 부품에만 적는다. 맞는 동안 흐리게 보이고, 누르거나 적을 수 없다. 이미 찬 자리처럼 처음부터 못 누르는 것에도 tap 과 dim 을 함께 적는다. 숨기려면 if 를 쓴다.
- input 에 사람이 적은 글은 value 의 값에 담긴다. 비밀번호나 인증 번호를 묻는 칸은 만들 수 없다.
- demo 는 허브가 저장할 때 그대로 눌러 보는 순서다: "tap <id>" · "tap <그림의 id> <가로> <세로>" · "type <id> <글>" · "wait <초>" · "miss". 시간은 wait 만큼만 간다. chance 는 늘 맞고, miss 를 적으면 바로 다음 하나가 빗나간다. 메뉴는 nav-<tab> 이고, 그 tab 의 화면이 있을 때만 눌린다. 그때 화면에 보이고 흐리지 않은 것만 누를 수 있다. ${Math.floor(MOST_SECS / APP_SECS)}줄까지이고, wait 을 더해 ${MOST_SECS / 60}분을 넘을 수 없다.
- 링크와 바깥 주소는 넣을 수 없다. 글에도 안 된다. 허브는 틀린 곳을 모두 찾아 어디가 왜 틀렸는지 답한다.

# 시간 · 확률 · 그림 위의 자리
이 보기도 그대로 저장되는 웹앱이다.

{
  "kind": "app", "title": "배달 로봇 보내기", "about": "지도에서 자리를 골라 로봇을 보낸다",
  "data": { "x": 20, "y": 75, "goalX": 50, "goalY": 50, "state": "대기", "plan": "", "fee": 0, "boxes": "", "sum": 0,
            "stops": [ { "name": "창고", "sx": 20, "sy": 75 }, { "name": "정문", "sx": 80, "sy": 20 } ] },
  "names": { "state": "로봇", "sum": "낸 돈" },
  "start": "map",
  "screens": [
    { "id": "map", "name": "지도", "body": { "col": [
        { "id": "floor", "image": "1층 지도", "alt": "1층 지도", "w": 480, "h": 300,      // 올린 그림의 번호(img_...)를 적으면 그 그림이 보인다
          "tap": [ { "set": { "goalX": "{@x}", "goalY": "{@y}" } } ],                     // 그림의 어디를 눌렀는지
          "pins": [                                                                        // 그림 위에 놓는 것
            { "each": "stops", "show": { "at": [ "{sx}", "{sy}" ], "id": "stop", "tag": "{name}", "tap": [ { "set": { "goalX": "{sx}", "goalY": "{sy}" } } ] } },
            { "at": [ "{goalX}", "{goalY}" ], "icon": "close", "tone": "action" },
            { "at": [ "{x}", "{y}" ], "glide": 2, "tag": "로봇", "look": "warn" } ] },       // 자리가 바뀌면 2초 동안 미끄러져 간다
        { "row": [
            { "id": "slow", "button": "보통 1,000원", "picked": { "plan": "slow" }, "tap": [ { "set": { "plan": "slow", "fee": 1000 } } ] },      // picked 가 맞는 동안 고른 것으로 보인다
            { "id": "fast", "button": "빠르게 1,500원", "picked": { "plan": "fast" }, "tap": [ { "set": { "plan": "fast", "fee": 1500 } } ] },
            { "id": "boxes", "input": "상자 수", "value": "{boxes}", "number": true } ], "gap": 8, "align": "middle" },                             // 수만 적힌다
        { "id": "go", "button": "보내기", "look": "main", "dim": [ { "plan": "" }, { "boxes": "" }, { "state": "가는 중" } ], "tap": [
            { "set": { "x": "{goalX}", "y": "{goalY}", "state": "가는 중" } },
            { "add": { "sum": "{fee}*{boxes}" } },                                          // 곱해서 더한다
            { "wait": 2, "do": [ { "chance": 0.8, "do": [ { "set": { "state": "도착" } }, { "toast": "로봇이 도착했습니다" } ], "else": [ { "set": { "state": "길이 막힘" } } ] } ] } ] },
        { "text": "{state} · {sum:,}원" }
      ], "gap": 14, "pad": 24 } } ],
  "goal": { "state": "도착", "sum": 6000 },
  "demo": [ "tap floor 60 40", "tap fast", "type boxes 2", "miss", "tap go", "wait 2", "tap stop-2", "tap go", "wait 2" ]
}

- image 에 허브에 올린 그림의 번호(img_ 로 시작)를 적으면 그 그림이 보이고, 다른 글자는 이름을 적은 네모로 보인다. w 만 적으면 높이는 그림의 비율을 따른다. image 의 tap 안에서만 {@x} · {@y} 를 쓴다: 왼쪽 위가 0, 오른쪽 아래가 100 이다.
- pins 는 image 위에 놓는 보통 부품이다. at = 부품의 한가운데가 올 자리([가로, 세로], 저마다 0 ~ 100 의 수나 "{이름}"). glide = 새 자리까지 가는 초(0.1 ~ 60). 뒤에 적은 것이 위에 놓인다. 빈 자리에 tap 을 적으면 그림의 한 구역을 누르게 된다: { "at": [30, 40], "gap": 0, "w": 90, "h": 60, "id": "room", "tap": [ ... ] }.
- wait 과 chance 는 자기 do 를 가진 일 하나로 적는다. 그 뒤에 적은 일은 기다리지 않는다. wait 은 0.1 ~ 600초 · if · unless 는 기다리는 내내 맞아야 하고 · 화면이 바뀌어도 이어지며 · 한꺼번에 ${MOST_WAITS}개까지다. chance 는 0 과 1 사이이고, 빗나가면 else 를 한다(없어도 된다). 일 안에 일은 ${MOST.nested}겹까지 적는다.
- add 에 글을 적으면 셈해서 더한다: "{이름}" 과 수를 * 로 넷까지 잇고, 뺄 때는 맨 앞에 - 를 적는다: "-{price}*{count}". 곱은 소수 둘째 자리까지이고, 수로 읽을 수 없는 값은 0 이다. set 은 셈하지 않고 적은 글을 그대로 담는다.

# 허브에 저장하기
- create_scenario 로 첫 판을 저장한다. 거절되면 problems 에 적힌 곳을 고쳐 다시 보낸다. 저장된 뒤의 demo.stopped 는 시연이 어디서 왜 멈췄는지다.
- 저장하면 화면마다 보이는 글과 누를 것의 목록이 함께 온다. [주문 → yes] 는 tap yes 로 누를 수 있는 것이고, 앞에 ~ 가 붙은 것은 지금 흐린 것, * 가 붙은 것은 고른 것으로 보이는 것이다. 시연이 멈췄으면 그 순간의 화면이 맨 앞에 온다. 고친 뒤에는 앞 판과 다르게 보이는 화면만 온다. 다시 보려면 get_scenario 에 look: true 를 적는다.
- 고칠 때는 update_scenario 에 base_version 과 고친 화면만 보낸다. 앞 판은 그대로 남는다.
- 큰 앱은 여러 편으로 나눈다. 한 편은 화면 ${MOST.places}개, 자료 ${MOST.chars}자까지다. 편마다 "series": { "name": "앱 이름", "part": 2 } 를 적으면 목록에서 한 묶음이 된다. 값은 다음 편으로 이어지지 않는다.
- 사람은 대시보드에서 눌러 보다가 고칠 곳을 캡처하고 파일 번호(f_...)를 알려 준다. get_scenario 의 capture 에 그 번호를 적으면 그때의 그림과 화면, 값이 온다. 사람이 적은 글도 들어 있다.
`;
