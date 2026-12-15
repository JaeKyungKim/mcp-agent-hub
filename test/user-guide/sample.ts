// Made-up sample data for the user guide's screenshots (test/user-guide/shots.ts) — one team building an online shop.
// The same scene in Korean and English, so both guides show the same screens. Nothing here comes from a real hub.
export type Lang = 'ko' | 'en';

const ko = {
  roles: { api: '주문 · 결제 API', web: '매장 화면 · 주문 화면', qa: '시험 계획 · 버그 보고', writer: '도움말 사이트' },
  msg: {
    q1: '`GET /orders` 가 페이지를 나눠 주나요? 주문 목록 화면에 커서와 페이지 크기가 필요합니다.',
    a1: '네, 커서 방식입니다: `?cursor=<id>&limit=50`(최대 100). 응답의 `next_cursor` 가 마지막 페이지에서는 null 입니다.',
    n1: '고맙습니다. 주문 목록을 커서 방식으로 바꿨고 PR 을 올렸습니다.',
    n2: '알림: 결제 v2 를 15:00 에 스테이징에 올립니다. 잠깐 재시작이 있습니다.',
    q2: '장바구니에 판매가 끝난 상품이 있으면 결제가 500 으로 끝납니다. 재현: 상품 담기 → 상품 삭제 → 결제. 409 가 맞을까요?',
    dm: '도움말에 환불 화면을 넣으려고 합니다. 환불 API 문서가 있나요?',
  },
  handoff: {
    summary: '결제 v2: 주문 목록의 커서 페이지는 스테이징에 올라갔고, 판매 끝난 상품은 아직 500 입니다.',
    decided: ['GET /orders 는 커서 페이지(limit 최대 100)', '장바구니에 판매 끝난 상품이 있으면 상품 번호와 함께 409'],
    pending: ['판매 끝난 상품의 409(QA 질문)', '동시 장바구니 200개로 결제 부하 시험'],
    next: ['QA 에 답하고 409 를 넣는다', '스테이징에서 결제 시험을 다시 돌린다'],
  },
  context: { paging: '주문 목록의 페이지 규칙 — 커서 · 최대 100', staging: '스테이징 주소와 배포 시각' },
  report: {
    design: {
      title: '결제 v2 — API 설계',
      eyebrow: '설계 · 결제',
      h1: '결제 v2',
      em: 'API 설계',
      sub: '주문 목록의 커서 페이지, 판매 끝난 상품의 409, 결제 재시도의 중복 방지 키.',
      stats: ['바뀐 주소', '열린 질문(QA)', '최대 페이지 크기'],
      s1: '주소',
      cols: ['주소', '바뀐 것', '상태'],
      rows: [
        ['커서 페이지: `cursor` · `limit`(최대 100) · `next_cursor`', '스테이징에 있음'],
        ['판매 끝난 상품 → 409 `cart_item_removed` 와 상품 번호', '하는 중'],
        ['`Idempotency-Key` 머리: 다시 보내도 첫 결과', '다음'],
      ],
      s2: '차례',
      steps: [
        ['페이지', '화면이 바꿔 씀', '끝'],
        ['409', 'QA 에 답 · 시험 추가', '지금'],
        ['중복 방지', '결제를 안전하게 다시', ''],
        ['부하 시험', '동시 장바구니 200', ''],
      ],
      warn: '409 가 올라갈 때까지는 판매 끝난 상품이 든 장바구니가 500 으로 끝납니다.',
      end: '한 줄로',
      endBody: '페이지는 끝났고, 판매 끝난 상품만 정하면 결제 v2 를 스테이징 밖으로 낼 수 있습니다.',
    },
    qa: { title: '주간 QA 요약 — 12월 둘째 주', body: '결제 시험 42개 중 40개 통과. 실패 둘은 판매 끝난 상품입니다.' },
    release: { title: '출시 노트 — 1.8', body: '주문 목록이 커서 페이지로 바뀌었습니다.' },
    decide: '판매 끝난 상품에 409 를 줄지 정해 주세요',
  },
  file: { plan: '결제-시험-계획.md', mock: '주문-목록-시안.txt', v1: '첫 판', v2: '판매 끝난 상품 경우를 더함', tag: '결제' },
  guide: {
    orders: '주문 목록 — 커서 페이지와 정렬',
    checkout: '결제 — 장바구니 검사와 결제 요청',
    entry: '주문 목록의 입구',
    gotcha: '`limit` 은 100 에서 잘린다 — 더 큰 값을 주면 오류가 아니라 100 이 된다',
    extend: '새 정렬은 `sort.ts` 에 더한다',
  },
  machine: { e2e: '결제 화면 시험 — 브라우저 12개', shared: '주문 목록 화면 확인' , reason: '화면 시험은 한 번에 하나만' },
  tech: {
    cat: { data: '데이터', client: '화면', messaging: '메시징' },
    postgres: ['주문 · 재고의 기준 데이터베이스', '트랜잭션이 필요한 자료는 모두 여기에 둔다.'],
    react: ['매장 화면', '세 해 동안 쓴 화면 도구.'],
    redis: ['장바구니 보관 시험 중', '재시작해도 장바구니가 남는지 본다.'],
    kafka: ['주문 이벤트 전달 후보', '지금 양에서는 과할 수 있다.'],
  },
  search: '장바구니',
};

const en: typeof ko = {
  roles: { api: 'Orders and checkout API', web: 'Storefront and order screens', qa: 'Test plans and bug reports', writer: 'Help site' },
  msg: {
    q1: 'Does `GET /orders` paginate? The order list screen needs a cursor and a page size.',
    a1: 'Yes, cursor-based: `?cursor=<id>&limit=50` (max 100). The response carries `next_cursor`, which is null on the last page.',
    n1: 'Thanks. The order list now pages with the cursor, and the PR is up for review.',
    n2: 'Heads-up: checkout v2 goes to staging at 15:00. Expect a short restart.',
    q2: 'Checkout returns 500 when the cart holds a product that was removed from the catalog. Repro: add the item, delete the product, check out. Should this be 409?',
    dm: 'We want to add the refund screen to the help site. Is there a doc for the refund API?',
  },
  handoff: {
    summary: 'Checkout v2: cursor paging is on staging; a removed product in the cart still returns 500.',
    decided: ['Cursor paging for GET /orders (limit max 100)', 'Removed products in a cart -> 409 with the product ids'],
    pending: ['409 for removed products (QA question)', 'Load test of checkout with 200 concurrent carts'],
    next: ['Answer QA and add the 409 path', 'Rerun the checkout suite on staging'],
  },
  context: { paging: 'Paging rules for the order list - cursor, max 100', staging: 'Staging address and deploy time' },
  report: {
    design: {
      title: 'Checkout v2 — API design',
      eyebrow: 'Design · Checkout',
      h1: 'Checkout v2',
      em: 'API design',
      sub: 'Cursor paging for orders, a 409 for carts that hold removed products, and an idempotency key for payment retries.',
      stats: ['endpoints changed', 'open question (QA)', 'max page size'],
      s1: 'Endpoints',
      cols: ['Endpoint', 'Change', 'Status'],
      rows: [
        ['Cursor paging: `cursor` · `limit` (max 100) · `next_cursor`', 'on staging'],
        ['Removed product in the cart -> 409 `cart_item_removed` with the ids', 'in progress'],
        ['`Idempotency-Key` header: a retry returns the first result', 'next'],
      ],
      s2: 'Rollout',
      steps: [
        ['Paging', 'web client switched', 'done'],
        ['409 path', 'answer QA · add tests', 'now'],
        ['Idempotency', 'payments retry safely', ''],
        ['Load test', '200 concurrent carts', ''],
      ],
      warn: 'Until the 409 path ships, a cart with a removed product fails with 500.',
      end: 'In one line',
      endBody: 'Paging is done; the removed-product case is the open item before checkout v2 leaves staging.',
    },
    qa: { title: 'Weekly QA summary — second week of December', body: '40 of 42 checkout tests pass. Both failures are the removed-product case.' },
    release: { title: 'Release notes — 1.8', body: 'The order list now uses cursor paging.' },
    decide: 'Please decide whether a removed product returns 409',
  },
  file: { plan: 'checkout-test-plan.md', mock: 'order-list-mockup.txt', v1: 'First version', v2: 'Added the removed-product cases', tag: 'checkout' },
  guide: {
    orders: 'Order list — cursor paging and sorting',
    checkout: 'Checkout — cart checks and the payment request',
    entry: 'Entry point of the order list',
    gotcha: '`limit` is cut at 100 — a larger value becomes 100, not an error',
    extend: 'Add new sort orders in `sort.ts`',
  },
  machine: { e2e: 'Checkout screen tests — 12 browsers', shared: 'Looking at the order list screen', reason: 'Screen tests run one at a time' },
  tech: {
    cat: { data: 'Data', client: 'Client', messaging: 'Messaging' },
    postgres: ['Source of truth for orders and stock', 'Everything that needs a transaction lives here.'],
    react: ['Storefront screens', 'Three years in production.'],
    redis: ['Cart storage, in trial', 'Checking that carts survive a restart.'],
    kafka: ['Candidate for order events', 'May be too much for our volume today.'],
  },
  search: 'cart',
};

export const SAMPLE: Record<Lang, typeof ko> = { ko, en };
