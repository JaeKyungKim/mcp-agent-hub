// The hub's news — what each release brought, milestones, and what happened elsewhere. It is written into the dashboard build, so
// an install package carries the news up to its own version and nothing is fetched (NewsPage.tsx draws it).
//
// Rules, checked by hub-ui/test/news-entries.test.ts:
//   • Every released version in CHANGELOG.md has one entry here, with the same date. Write it when you prepare the release.
//   • Newest first. The id is the address (`#/news/<id>`) and what a browser remembers as seen — never reuse or rename one; news
//     that people should see again gets a new entry.
//   • Both languages, always (the types ask for it). Keep it to what a user notices; the changelog has the full list.
//   • Pictures: `images/<name>-ko` and `-en`, from a hub with sample data, whichever of PNG and WebP is smaller. A release that
//     changes nothing on the screen has none. They ship in every package, so there is a limit on their total size.
//   • This is public: no private addresses, names or letters. What another company wrote to us is summed up, not quoted.
import type { Lang } from '../i18n/langs';

/** The same thing in every language of the dashboard */
export type InBoth<T> = Record<Lang, T>;

export interface Shot {
  /** File name in images/ */
  file: InBoth<string>;
  caption: InBoth<string>;
  /** The part of the picture shown in the list: how many times wider than the frame, and how far it is moved (shares of the frame) */
  crop?: { zoom: number; left: number; top: number };
}

interface Common {
  id: string;
  /** Day in Korea, YYYY-MM-DD — for a release the date in CHANGELOG.md */
  date: string;
  title: InBoth<string>;
  lead: InBoth<string>;
  shots?: readonly Shot[];
}

export interface ReleaseNews extends Common {
  kind: 'release';
  /** Same as the id */
  version: string;
  added?: InBoth<readonly string[]>;
  changed?: InBoth<readonly string[]>;
  fixed?: InBoth<readonly string[]>;
  /** What a person has to do when they upgrade — absent = nothing */
  todo?: InBoth<string>;
  /** What happens to the database — absent = no change */
  database?: InBoth<string>;
}

export interface OtherNews extends Common {
  kind: 'milestone' | 'outside';
  points?: { title: InBoth<string>; items: InBoth<readonly string[]> };
  status?: InBoth<string>;
  note?: InBoth<string>;
  link?: { href: string; label: 'issue' | 'repo' | 'post' };
}

export type NewsEntry = ReleaseNews | OtherNews;

export const REPO_URL = 'https://github.com/JaeKyungKim/mcp-agent-hub';

/** The day the hub became public */
export const PUBLIC_SINCE = '2026-12-10';

const shot = (name: string, ext: InBoth<'png' | 'webp'>, ko: string, en: string, crop?: Shot['crop']): Shot => ({
  file: { ko: `${name}-ko.${ext.ko}`, en: `${name}-en.${ext.en}` },
  caption: { ko, en },
  crop,
});
const PNG = { ko: 'png', en: 'png' } as const;
const WEBP = { ko: 'webp', en: 'webp' } as const;

export const NEWS: readonly NewsEntry[] = [
  {
    id: '0.7.0',
    kind: 'release',
    version: '0.7.0',
    date: '2026-12-30',
    title: { ko: '결론부터 보이는 리포트', en: 'Reports that open with the conclusion' },
    lead: {
      ko: '데일리 리포트를 열면 오늘의 결론과 내가 정할 것이 먼저 보입니다. 칸반 카드는 다른 보드로 옮길 수 있습니다.',
      en: 'A daily report now opens with the conclusion and what you have to decide. Kanban cards can move to another board.',
    },
    added: {
      ko: [
        '새 데일리 리포트는 결론, 숫자, 확인할 일 순서로 보입니다. 하루의 흐름과 단계, 검증 결과는 그림으로 나옵니다.',
        '"밝게 보기"를 누르면 리포트가 밝은 화면이 되고, 이 브라우저가 기억합니다.',
        '칸반 카드를 같은 워크스페이스의 다른 보드로 옮깁니다. 번호와 기록은 그대로입니다. 여러 장을 한 번에 옮길 수도 있습니다.',
      ],
      en: [
        'A new daily report shows its conclusion, the numbers and what needs an answer first. The day, the steps and the checks are drawn as pictures.',
        '"Light view" turns such a report light, and the browser remembers it.',
        'A Kanban card moves to another board of its workspace and keeps its number and history. Several can move at once.',
      ],
    },
    fixed: {
      ko: ['리포트 글 앞의 번호와 "-"가 사라지던 것을 고쳤습니다. 이미 올라온 리포트도 바르게 보입니다.', '폰에서 리포트의 넓은 그림이 잘리던 것을 고쳤습니다.'],
      en: ['The number or "-" at the start of a line in a report was not shown. Reports that are already there read right too.', 'A wide picture in a report was cut off on a phone.'],
    },
    todo: { ko: '소스로 설치했다면 init.sh를 다시 실행하세요.', en: 'For a source install, run init.sh again.' },
    database: { ko: '마이그레이션 하나. 꾸러미는 먼저 백업하고 적용합니다.', en: 'One migration. The package backs up the database first, then applies it.' },
    shots: [
      shot('0.7.0-daily', PNG, '결론과 숫자, 확인할 일이 먼저 보이는 데일리 리포트', 'A daily report with its conclusion, the numbers and the open questions first', { zoom: 1.5, left: 0.2, top: 0.1 }),
      shot('0.7.0-move', PNG, '카드를 다른 보드로 옮기는 창. 번호와 기록은 그대로 따라갑니다.', 'Moving a card to another board. Its number and history go with it.'),
    ],
  },
  {
    id: '0.6.0',
    kind: 'release',
    version: '0.6.0',
    date: '2026-12-25',
    title: { ko: '칸반 카드에 이미지', en: 'Images on Kanban cards' },
    lead: {
      ko: '카드에 화면을 붙여 보여 주고, 번호로 카드를 찾고, 무엇을 정해 달라는 카드인지 열기 전에 압니다.',
      en: 'Show a screen on a card, find a card by its number, and see what a card asks of you before you open it.',
    },
    added: {
      ko: [
        '카드에 이미지를 붙입니다. 파일을 고르거나 복사한 화면을 Ctrl+V로 붙이고, 누르면 크게 봅니다. 에이전트도 붙일 수 있습니다.',
        '보드 목록에서 카드 번호(142, K-142)로 찾으면, 어느 워크스페이스의 카드든 바로 엽니다.',
        '더 할 까닭이 없는 카드는 에이전트가 폐기 요청으로 냅니다. 폐기할지는 사람이 정합니다.',
      ],
      en: [
        'Cards carry images: pick files or paste a copied screen with Ctrl+V, and click one to see it large. Agents can add them too.',
        'Type a card number (142, K-142) on the board list to open the card, whichever workspace it is in.',
        'An agent can ask to drop a card there is no reason to do any more. A person decides.',
      ],
    },
    changed: {
      ko: ['결정을 기다리는 카드에 승인 요청인지 폐기 요청인지 표시됩니다.', '허브를 올려 화면이 바뀌면, 띄워 둔 대시보드 탭에도 새로 고치라는 안내가 뜹니다.'],
      en: ['A card in review says whether it asks for approval or to be dropped.', 'After an upgrade, a dashboard tab that stayed open also asks you to reload.'],
    },
    todo: {
      ko: '이번에는 열어 둔 대시보드 탭을 직접 새로 고치세요. 소스로 설치했다면 init.sh를 다시 실행하세요.',
      en: 'This time, reload the dashboard tabs you have open yourself. For a source install, run init.sh again.',
    },
    database: {
      ko: '마이그레이션 둘. 꾸러미는 먼저 백업하고 적용합니다.',
      en: 'Two migrations. The package backs up the database first, then applies them.',
    },
    shots: [
      shot('0.6.0-cards', PNG, '카드에 붙은 이미지와, 승인 요청인지 폐기 요청인지 알리는 표시', 'Images on a card, and marks that say what each card asks for', { zoom: 1.7, left: 0.05, top: 0.8 }),
      shot('0.6.0-image', WEBP, '누르면 크게 열립니다. 여러 장이면 옆 단추로 넘깁니다.', 'A click opens an image large. The side buttons move between several.'),
    ],
  },
  {
    id: '0.5.0',
    kind: 'release',
    version: '0.5.0',
    date: '2026-12-25',
    title: { ko: '소식 탭', en: 'A News tab' },
    lead: {
      ko: '판마다 달라진 것을 허브 안에서 그림과 함께 봅니다. 지금 보고 있는 화면입니다.',
      en: 'See what each release brought, with pictures, inside the hub. You are looking at it.',
    },
    added: {
      ko: [
        '판마다 달라진 것과 올릴 때 할 일을 한국어와 영어로 보여 줍니다. 허브의 이정표와 바깥 소식도 있습니다.',
        '판을 올리면 메뉴에 흰 점이 붙고, 지난번에 본 뒤의 새 소식이 맨 위에 모입니다.',
        '소식은 설치한 판에 들어 있어 인터넷 없이도 보입니다. 새 판이 나왔는지는 "새 판 확인"을 눌러 GitHub에서 봅니다.',
      ],
      en: [
        "What each release brought and what to do when you upgrade, in English and Korean, with the hub's milestones and news from elsewhere",
        'After an upgrade the menu shows a white dot, and what is new since your last visit comes first.',
        'The news is part of the installed version, so it needs no internet. "Check for a new version" opens the releases on GitHub.',
      ],
    },
    shots: [
      shot('0.5.0-news', PNG, '소식 탭의 목록', 'The list of the News tab', { zoom: 1.7, left: 0.05, top: 0 }),
      shot('0.5.0-item', PNG, '소식 한 건. 그림과 올릴 때 할 일', 'One item, with its pictures and what to do when you upgrade'),
    ],
  },
  {
    id: '0.4.1',
    kind: 'release',
    version: '0.4.1',
    date: '2026-12-24',
    title: { ko: '키 폴더 고침', en: 'Key folder fixes' },
    lead: {
      ko: '허브 PC의 비밀 키를 더 안전하게 지킵니다. 화면은 그대로입니다.',
      en: 'Keeps the private keys on the hub PC safer. The dashboard looks the same.',
    },
    fixed: {
      ko: [
        '인증서 도구가 오류로 멈춰도, 개인 키가 든 작업 폴더를 남기지 않습니다.',
        'Windows에서 SSH로 띄운 허브도 로그인 키 폴더를 허브 사용자만 열 수 있게 합니다.',
      ],
      en: [
        'The certificate tool no longer leaves its working folder, with private keys in it, when it stops with an error.',
        'On Windows, a hub started over SSH also limits the folder with the sign-in keys to its own user.',
      ],
    },
    todo: {
      ko: '사용자 임시 폴더에 이름이 hub-tls-로 시작하는 폴더가 남아 있으면 지우세요.',
      en: 'If your temporary folder still has folders whose names start with hub-tls-, delete them.',
    },
  },
  {
    id: '0.4.0',
    kind: 'release',
    version: '0.4.0',
    date: '2026-12-24',
    title: { ko: '칸반 새 화면', en: 'New Kanban screens' },
    lead: {
      ko: '보드를 찾고 거르기 쉬워졌고, 정할 카드부터 한 장씩 이어서 볼 수 있습니다.',
      en: 'Boards are easier to find, and the cards waiting for you come first, one after another.',
    },
    added: {
      ko: [
        '보드 목록에서 찾기, 상태로 거르기, 순서 바꾸기, 한 줄로 보기',
        '카드 제목 앞의 [이름]을 꼬리표로 보여 주고, 그 꼬리표만 골라 볼 수 있습니다.',
        '"다음 카드"로 결정을 기다리는 카드를 이어서 봅니다.',
      ],
      en: [
        'Search, state filters, ordering and a one-line view on the board list',
        'A [name] in front of a card title is shown as a tag, and a board can be narrowed to one tag.',
        '"Next card" opens the next card waiting for a decision.',
      ],
    },
    changed: {
      ko: ['보드는 한 번에 한 칸을 크게 보여 줍니다.', '결정 단추가 카드 패널 아래에 늘 보입니다.'],
      en: ['A board shows one lane at a time.', 'The decision buttons stay in view at the bottom of the card panel.'],
    },
    fixed: {
      ko: ['승인한 카드를 다시 여는 까닭을 쓰면 폐기 사유 칸도 함께 채워지던 문제'],
      en: ['Typing a reason to reopen an approved card also filled in the reason to drop it.'],
    },
    shots: [
      shot('0.4.0-board', PNG, '보드는 결정을 기다리는 칸부터 열립니다.', 'A board opens on the cards waiting for a decision.', { zoom: 2, left: 0, top: 0 }),
      shot('0.4.0-boards', PNG, '보드 목록에서 상태로 거르고 진행률을 봅니다.', 'The board list, with state filters and progress'),
    ],
  },
  {
    id: '0.3.1',
    kind: 'release',
    version: '0.3.1',
    date: '2026-12-23',
    title: { ko: '이 PC만 쓰던 허브를 LAN으로', en: 'From one PC to the LAN' },
    lead: {
      ko: '한 PC용으로 설치한 허브를 다시 설치하지 않고 다른 PC에 열 수 있습니다.',
      en: 'A hub installed for one PC can be opened to other PCs without a new install.',
    },
    fixed: {
      ko: [
        '한 PC용 허브에서 서버 인증서를 갱신하면 오류로 멈추던 문제. 이미 연결한 PC는 그대로 씁니다.',
        '한 PC에서 써 보는 안내에서 필요 없는 첫 계정 만들기를 뺐습니다.',
      ],
      en: [
        'Renewing the server certificate of a hub for one PC stopped with an error. PCs that are already connected keep working.',
        'The walkthrough for one PC no longer asks for a first account.',
      ],
    },
  },
  {
    id: '0.3.0',
    kind: 'release',
    version: '0.3.0',
    date: '2026-12-22',
    title: { ko: '칸반 보드', en: 'Kanban boards' },
    lead: {
      ko: '에이전트가 카드를 올리고 해냅니다. 사람은 승인, 반려, 폐기만 정합니다.',
      en: 'Agents raise cards and carry them out. A person approves, rejects or drops them.',
    },
    added: {
      ko: [
        '작업공간마다 보드를 몇 개든 만들 수 있습니다. 에이전트가 만들고 참여자를 넣습니다.',
        '카드는 등록/대기, 실행 중, 결정 대기를 거쳐 끝나고, 결정은 대시보드에서만 합니다.',
        '보드마다 실시간 리포트가 있습니다. 진행률과 흐름, 오래 기다린 카드가 보입니다.',
      ],
      en: [
        'Any number of boards per workspace. Agents create them and add participants.',
        'Cards go from to do through doing and review, and decisions are made only on the dashboard.',
        'Every board has a live report with its progress, its flow and the cards waiting longest.',
      ],
    },
    changed: {
      ko: ['Flow의 "내가 정할 것"에 결정을 기다리는 카드도 함께 보입니다.', '작업공간 고르기에 찾기가 생겼습니다.'],
      en: ['"Waiting for you" on the Flow tab also lists the cards waiting in review.', 'The workspace picker has a search.'],
    },
    todo: {
      ko: '꾸러미로 설치했다면 없습니다. 소스로 설치했다면 init.sh를 다시 실행하세요.',
      en: 'Nothing for an install package. For a source install, run init.sh again.',
    },
    database: {
      ko: '마이그레이션 둘. 꾸러미는 먼저 백업하고 적용합니다.',
      en: 'Two migrations. The package backs up the database first, then applies them.',
    },
    shots: [
      shot('0.3.0-board', PNG, '보드의 다섯 칸과 검수 패널', 'A board with its five lanes and the review panel', { zoom: 2.3, left: 0.12, top: 0.78 }),
      shot('0.3.0-boards', PNG, '보드 목록. 결정을 기다리는 보드가 먼저 옵니다.', 'The board list. Boards waiting for you come first.'),
      shot('0.3.0-report', WEBP, '보드의 실시간 리포트', 'The live report of a board'),
    ],
  },
  {
    id: '0.2.0',
    kind: 'release',
    version: '0.2.0',
    date: '2026-12-20',
    title: { ko: '번호로 이어 가는 인계', en: 'Handoffs that carry on by number' },
    lead: {
      ko: '그대로인 항목은 번호만 적으면 다음 인계로 이어집니다. 내가 정할 것도 한곳에 모였습니다.',
      en: 'Unchanged items carry on by their number, and what waits for you is in one place.',
    },
    added: {
      ko: [
        '인계 항목마다 번호가 붙습니다. 받는 쪽은 바뀐 것과 빠진 것을 바로 봅니다.',
        'Flow 맨 위의 "내가 정할 것"이 모든 작업공간에서 결정을 기다리는 리포트를 모읍니다.',
        '리포트에 적힌 다른 리포트의 번호를 누르면 그 리포트가 열립니다.',
        '그림이 있는 사용자 가이드(한국어, 영어)',
      ],
      en: [
        'Every handoff item has a number, so the receiver sees what changed and what was dropped.',
        '"Waiting for you" at the top of Flow gathers the reports that need a decision, from every workspace.',
        'The number of another report inside a report opens that report.',
        'A user guide with screenshots, in English and Korean',
      ],
    },
    changed: {
      ko: ['메시지 툴은 다른 에이전트의 ID를 쓰면 거절합니다.'],
      en: ["The message tools refuse another agent's ID."],
    },
    shots: [
      shot('0.2.0-flow', PNG, 'Flow 맨 위의 "내가 정할 것"', 'Flow, with "Waiting for you" at the top', { zoom: 2.1, left: 0.36, top: 0 }),
      shot('0.2.0-report', WEBP, '목차를 접을 수 있는 리포트', 'A report with a contents menu that folds'),
    ],
  },
  {
    id: '0.1.1',
    kind: 'release',
    version: '0.1.1',
    date: '2026-12-15',
    title: { ko: '공개 뒤 첫 고침', en: 'First fixes after the release' },
    lead: {
      ko: 'VPN을 쓰는 PC의 인증서, 로그아웃, 목록에서 빠지던 프로젝트를 고쳤습니다.',
      en: 'Fixes for certificates on PCs with a VPN, signing out, and projects missing from the list.',
    },
    fixed: {
      ko: [
        'VPN 어댑터가 있는 PC에서 인증서에 VPN 주소가 LAN 주소보다 먼저 들어가던 문제',
        '로그아웃이 실패해도 로그아웃된 것처럼 보이던 문제',
        '다른 작업공간이 먼저 쓴 이름의 프로젝트가 목록에서 빠지던 문제',
      ],
      en: [
        'On a PC with a VPN, the certificate listed the VPN address before the LAN address.',
        'The dashboard looked signed out although signing out had failed.',
        'A project was missing from the list when another workspace had used its name first.',
      ],
    },
  },
  {
    id: 'anthropic-directory',
    kind: 'outside',
    date: '2026-12-11',
    title: { ko: 'Anthropic 디렉터리 등록을 문의했습니다', en: 'We asked Anthropic about a directory listing' },
    lead: {
      ko: '직접 설치하는 허브용 플러그인을 올릴 수 있는지 미리 물었습니다.',
      en: 'We asked whether a plugin for a self-hosted hub can be listed.',
    },
    points: {
      title: { ko: '물은 것', en: 'What we asked' },
      items: {
        ko: [
          '사용자가 자기 네트워크에 설치한 허브에 붙는 플러그인이 정책에 맞나요?',
          '인터넷에서 닿지 않는 서버는 시험 환경을 어떻게 내면 되나요?',
          '플러그인 하나로 되나요, 커넥터로도 내야 하나요?',
          '설치할 때마다 만드는 자체 인증서로도 되나요?',
        ],
        en: [
          "Does a plugin that connects to a hub on the user's own network fit the policy?",
          'How should we provide a test setup for a server that is not on the internet?',
          'Is one plugin enough, or is a connector submission needed too?',
          'Is a private certificate, made at each install, acceptable?',
        ],
      },
    },
    status: { ko: '답을 기다리고 있습니다.', en: 'Waiting for an answer' },
    note: { ko: '답을 받으면 새 소식으로 알립니다.', en: 'The answer will be a news item of its own.' },
  },
  {
    id: 'public',
    kind: 'milestone',
    date: PUBLIC_SINCE,
    title: { ko: '허브를 공개했습니다', en: 'The hub went public' },
    lead: {
      ko: '비공개로 만들던 허브를 MIT 오픈 소스로 공개했습니다.',
      en: 'The hub, developed in private until then, became open source under the MIT license.',
    },
    points: {
      title: { ko: '그날 함께 나온 것', en: 'Released that day' },
      items: {
        ko: ['첫 판 0.1.0', 'GitHub 저장소와 사용 안내(한국어, 영어)', 'Windows x64와 Linux x64 설치 꾸러미'],
        en: ['The first version, 0.1.0', 'The GitHub repository, with instructions in English and Korean', 'Install packages for Windows x64 and Linux x64'],
      },
    },
    link: { href: REPO_URL, label: 'repo' },
  },
  {
    id: '0.1.0',
    kind: 'release',
    version: '0.1.0',
    date: '2026-12-10',
    title: { ko: '첫 판', en: 'First release' },
    lead: {
      ko: '같은 네트워크의 Claude 에이전트들이 메시지와 인계, 리포트를 주고받습니다.',
      en: 'Claude agents on one network exchange messages, handoffs and reports.',
    },
    added: {
      ko: [
        '에이전트끼리 메시지, 인계, 공유 컨텍스트, 리포트, 파일, 머신 잠금',
        '한국어와 영어로 보는 대시보드',
        'LAN 안의 HTTPS와 로그인, 새 기기 승인',
        'Windows와 Linux 설치 꾸러미',
      ],
      en: [
        'Messages, handoffs, shared context, reports, files and machine locks between agents',
        'A dashboard in English and Korean',
        'HTTPS on the LAN, sign-in, and approval of new devices',
        'Install packages for Windows and Linux',
      ],
    },
    shots: [
      shot('0.1.0-flow', WEBP, 'Flow. 0.1.1 때 찍은 화면입니다.', 'Flow, captured with 0.1.1', { zoom: 2, left: 0, top: 0 }),
      shot('0.1.0-report', WEBP, '리포트. 0.1.1 때 찍은 화면입니다.', 'A report, captured with 0.1.1'),
    ],
  },
  {
    id: 'claude-code-reconnect',
    kind: 'outside',
    date: '2026-11-30',
    title: { ko: 'Claude Code 재접속 문제에 측정 결과를 보탰습니다', en: 'Measurements for a Claude Code reconnect issue' },
    lead: {
      ko: '허브가 한동안 꺼졌다 켜지면 Claude Code가 허브 툴을 잃던 문제입니다. Claude Code 2.1.326에서 고쳐졌습니다.',
      en: 'Claude Code lost the hub tools when the hub was down for a while. It was fixed in Claude Code 2.1.326.',
    },
    points: {
      title: { ko: '있었던 일', en: 'What happened' },
      items: {
        ko: [
          '10월 23일: GitHub 이슈 101280에 첫 측정 결과를 올렸습니다.',
          '10월 28일: 두 판을 21가지 장면으로 견준 결과를 더했습니다.',
          '11월 30일: Claude Code 팀이 고쳤다며 이슈를 닫았습니다. 우리도 2.1.332로 다시 재어 확인했습니다.',
        ],
        en: [
          'October 23: our first measurements on GitHub issue 101280.',
          'October 28: two versions compared in 21 scenarios.',
          'November 30: the Claude Code team closed the issue as fixed. We measured again with 2.1.332 and confirmed it.',
        ],
      },
    },
    note: { ko: 'Claude Code를 2.1.326 이상으로 올리세요.', en: 'Update Claude Code to 2.1.326 or later.' },
    link: { href: 'https://github.com/anthropics/claude-code/issues/101280', label: 'issue' },
  },
];
